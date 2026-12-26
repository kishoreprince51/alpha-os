// Child process used by test_vector_rag.mjs to prove persistence across an
// application restart: a fresh process opens the same SQLite DB and searches.
process.env.LLM_PROVIDER = process.env.LLM_PROVIDER || "none";
const { searchKnowledgeDetailed } = await import("../src/lib/knowledge/retrieval.ts");
const query = process.argv[2] || "risk policy";
const out = await searchKnowledgeDetailed({ query, topK: 5, mode: "hybrid" });
console.log(JSON.stringify({ count: out.results.length, titles: out.results.map((r) => r.title), warnings: out.meta.warnings }));
process.exit(0);
