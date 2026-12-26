"""Local vector database for semantic retrieval.

Implements document ingestion, chunking, embedding, storage, and search
using a pure-Python TF-IDF approach with JSON persistence. No external
vector database dependency required. Local-first, ₹0 operation.

This is a functional semantic retrieval capability, not a full Qdrant
replacement. For production scale, replace the storage backend with Qdrant
or ChromaDB while keeping the same API.
"""
from __future__ import annotations

import hashlib
import json
import math
import os
import re
from pathlib import Path
from typing import Any

from . import EngineError


class VectorStore:
    """Local persistent vector store with TF-IDF embeddings."""

    def __init__(self, store_path: str = "data/vectordb"):
        self.store_path = Path(store_path)
        self.store_path.mkdir(parents=True, exist_ok=True)
        self.index_file = self.store_path / "index.json"
        self._load()

    def _load(self):
        if self.index_file.exists():
            try:
                with open(self.index_file, "r", encoding="utf-8") as f:
                    self.data = json.load(f)
            except Exception:
                self.data = {"chunks": [], "vocab": {}, "idf": {}}
        else:
            self.data = {"chunks": [], "vocab": {}, "idf": {}}

    def _save(self):
        with open(self.index_file, "w", encoding="utf-8") as f:
            json.dump(self.data, f, ensure_ascii=False, indent=2)

    def _tokenize(self, text: str) -> list[str]:
        return re.findall(r"\w+", text.lower())

    def _compute_tf(self, tokens: list[str]) -> dict[str, float]:
        tf = {}
        for t in tokens:
            tf[t] = tf.get(t, 0) + 1
        total = len(tokens) if tokens else 1
        return {k: v / total for k, v in tf.items()}

    def _build_vocab(self):
        """Rebuild vocabulary and IDF from all chunks."""
        df = {}
        n = len(self.data["chunks"])
        for chunk in self.data["chunks"]:
            tokens = set(self._tokenize(chunk["text"]))
            for t in tokens:
                df[t] = df.get(t, 0) + 1
        vocab = {}
        idf = {}
        for i, (term, count) in enumerate(sorted(df.items())):
            vocab[term] = i
            idf[term] = math.log((n + 1) / (count + 1)) + 1
        self.data["vocab"] = vocab
        self.data["idf"] = idf

    def _embed(self, text: str) -> list[float]:
        tokens = self._tokenize(text)
        tf = self._compute_tf(tokens)
        vocab = self.data["vocab"]
        idf = self.data["idf"]
        vec = [0.0] * len(vocab)
        for term, tf_val in tf.items():
            if term in vocab:
                vec[vocab[term]] = tf_val * idf.get(term, 1.0)
        # normalize
        norm = math.sqrt(sum(v * v for v in vec)) or 1.0
        return [v / norm for v in vec]

    def _chunk_text(self, text: str, chunk_size: int = 500, overlap: int = 50) -> list[str]:
        """Split text into overlapping chunks."""
        words = text.split()
        chunks = []
        i = 0
        while i < len(words):
            chunk = " ".join(words[i:i + chunk_size])
            if chunk.strip():
                chunks.append(chunk)
            i += chunk_size - overlap
            if i >= len(words):
                break
        if not chunks and text.strip():
            chunks = [text.strip()]
        return chunks

    def ingest(self, doc_id: str, text: str, metadata: dict | None = None,
               chunk_size: int = 500, overlap: int = 50) -> dict:
        """Ingest a document: chunk, embed, store."""
        # remove existing chunks for this doc
        self.data["chunks"] = [c for c in self.data["chunks"] if c.get("doc_id") != doc_id]
        chunks = self._chunk_text(text, chunk_size, overlap)
        meta = metadata or {}
        for i, chunk in enumerate(chunks):
            self.data["chunks"].append({
                "doc_id": doc_id,
                "chunk_id": f"{doc_id}_{i}",
                "text": chunk,
                "metadata": {**meta, "chunk_index": i, "total_chunks": len(chunks)},
            })
        self._build_vocab()
        # embed all chunks
        for chunk in self.data["chunks"]:
            chunk["embedding"] = self._embed(chunk["text"])
        self._save()
        return {
            "doc_id": doc_id,
            "chunks_created": len(chunks),
            "total_chunks": len(self.data["chunks"]),
            "vocab_size": len(self.data["vocab"]),
        }

    def search(self, query: str, top_k: int = 5, mode: str = "hybrid") -> list[dict]:
        """Search: semantic (cosine), keyword, or hybrid."""
        if not self.data["chunks"]:
            return []
        q_vec = self._embed(query)
        q_tokens = set(self._tokenize(query))

        results = []
        for chunk in self.data["chunks"]:
            emb = chunk.get("embedding", [])
            # cosine similarity
            cos_sim = sum(a * b for a, b in zip(q_vec, emb)) if emb else 0.0
            # keyword overlap
            chunk_tokens = set(self._tokenize(chunk["text"]))
            kw_overlap = len(q_tokens & chunk_tokens) / max(len(q_tokens), 1)
            if mode == "semantic":
                score = cos_sim
            elif mode == "keyword":
                score = kw_overlap
            else:  # hybrid
                score = 0.6 * cos_sim + 0.4 * kw_overlap
            results.append({
                "doc_id": chunk["doc_id"],
                "chunk_id": chunk["chunk_id"],
                "text": chunk["text"],
                "metadata": chunk["metadata"],
                "score": round(score, 4),
                "cosine_sim": round(cos_sim, 4),
                "keyword_overlap": round(kw_overlap, 4),
            })

        results.sort(key=lambda x: x["score"], reverse=True)
        # deduplicate by doc_id (keep best chunk per doc)
        seen_docs = set()
        deduped = []
        for r in results:
            if r["doc_id"] in seen_docs:
                continue
            seen_docs.add(r["doc_id"])
            deduped.append(r)
            if len(deduped) >= top_k:
                break
        return deduped

    def delete(self, doc_id: str) -> dict:
        before = len(self.data["chunks"])
        self.data["chunks"] = [c for c in self.data["chunks"] if c.get("doc_id") != doc_id]
        after = len(self.data["chunks"])
        if before != after:
            self._build_vocab()
            for chunk in self.data["chunks"]:
                chunk["embedding"] = self._embed(chunk["text"])
            self._save()
        return {"doc_id": doc_id, "chunks_removed": before - after, "remaining": after}

    def list_docs(self) -> list[dict]:
        docs = {}
        for chunk in self.data["chunks"]:
            did = chunk["doc_id"]
            if did not in docs:
                docs[did] = {"doc_id": did, "chunks": 0, "metadata": chunk.get("metadata", {})}
            docs[did]["chunks"] += 1
        return list(docs.values())

    def stats(self) -> dict:
        return {
            "total_chunks": len(self.data["chunks"]),
            "total_docs": len(set(c["doc_id"] for c in self.data["chunks"])),
            "vocab_size": len(self.data["vocab"]),
            "store_path": str(self.store_path),
        }


# CLI-friendly functions
def create_store(store_path: str = "data/vectordb") -> VectorStore:
    return VectorStore(store_path)


def ingest_document(store_path: str, doc_id: str, text: str, metadata: dict | None = None) -> dict:
    store = VectorStore(store_path)
    return store.ingest(doc_id, text, metadata)


def search_documents(store_path: str, query: str, top_k: int = 5, mode: str = "hybrid") -> list[dict]:
    store = VectorStore(store_path)
    return store.search(query, top_k, mode)


def delete_document(store_path: str, doc_id: str) -> dict:
    store = VectorStore(store_path)
    return store.delete(doc_id)


def list_documents(store_path: str) -> list[dict]:
    store = VectorStore(store_path)
    return store.list_docs()


def store_stats(store_path: str) -> dict:
    store = VectorStore(store_path)
    return store.stats()
