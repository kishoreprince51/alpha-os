import "server-only";
import { db } from "@/lib/db";
import { ingestDocument } from "./ingestion";
import { isCollection } from "./collections";

// Seed catalog: title, author, edition (only where stated in the addendum), subjectCategory, collection.
// Publisher/ISBN/publisherUrl are NOT invented; left null for verification.
type SeedBook = {
  title: string;
  author: string;
  edition?: string;
  subjectCategory: string;
  collection: string;
};

const SEED_BOOKS: SeedBook[] = [
  // A. Quantitative and Algorithmic Trading
  { title: "Quantitative Trading", author: "Ernest P. Chan", edition: "revised second edition", subjectCategory: "Quantitative and Algorithmic Trading", collection: "STRATEGY_RESEARCH" },
  { title: "Algorithmic Trading: Winning Strategies and Their Rationale", author: "Ernest P. Chan", subjectCategory: "Quantitative and Algorithmic Trading", collection: "STRATEGY_RESEARCH" },
  { title: "Algorithmic Trading and Quantitative Strategies", author: "Raja Velu, Maxence Hardy and Daniel Nehren", subjectCategory: "Quantitative and Algorithmic Trading", collection: "STRATEGY_RESEARCH" },
  { title: "Quantitative Trading Strategies Using Python", author: "Peng Liu", subjectCategory: "Quantitative and Algorithmic Trading", collection: "STRATEGY_RESEARCH" },
  { title: "The Science of Algorithmic Trading and Portfolio Management", author: "Robert Kissell", subjectCategory: "Quantitative and Algorithmic Trading", collection: "STRATEGY_RESEARCH" },
  // B. Trading Systems and Strategy Development
  { title: "Trading Systems and Methods", author: "Perry J. Kaufman", edition: "sixth edition", subjectCategory: "Trading Systems and Strategy Development", collection: "STRATEGY_RESEARCH" },
  { title: "The Evaluation and Optimization of Trading Strategies", author: "Robert Pardo", subjectCategory: "Trading Systems and Strategy Development", collection: "BACKTEST_VALIDATION" },
  { title: "Evidence-Based Technical Analysis", author: "David Aronson", subjectCategory: "Trading Systems and Strategy Development", collection: "BACKTEST_VALIDATION" },
  { title: "The New Trading for a Living", author: "Alexander Elder", subjectCategory: "Trading Systems and Strategy Development", collection: "STRATEGY_RESEARCH" },
  { title: "Expected Returns", author: "Antti Ilmanen", subjectCategory: "Trading Systems and Strategy Development", collection: "MARKET_RESEARCH" },
  { title: "A Random Walk Down Wall Street", author: "Burton G. Malkiel", subjectCategory: "Trading Systems and Strategy Development", collection: "MARKET_RESEARCH" },
  // C. Technical Analysis and Indicators
  { title: "Technical Analysis of the Financial Markets", author: "John J. Murphy", subjectCategory: "Technical Analysis and Indicators", collection: "INDICATOR_RESEARCH" },
  { title: "The Encyclopedia of Technical Market Indicators", author: "Robert W. Colby", subjectCategory: "Technical Analysis and Indicators", collection: "INDICATOR_RESEARCH" },
  { title: "Technical Analysis Explained", author: "Martin J. Pring", subjectCategory: "Technical Analysis and Indicators", collection: "INDICATOR_RESEARCH" },
  // D. Financial Machine Learning and Statistics
  { title: "Advances in Financial Machine Learning", author: "Marcos López de Prado", subjectCategory: "Financial Machine Learning and Statistics", collection: "ML_EXPERIMENT" },
  { title: "The Econometrics of Financial Markets", author: "John Y. Campbell, Andrew W. Lo and A. Craig MacKinlay", subjectCategory: "Financial Machine Learning and Statistics", collection: "ML_EXPERIMENT" },
  { title: "Analysis of Financial Time Series", author: "Ruey S. Tsay", subjectCategory: "Financial Machine Learning and Statistics", collection: "ML_EXPERIMENT" },
  { title: "An Introduction to Statistical Learning with Applications in Python", author: "Gareth James, Daniela Witten, Trevor Hastie, Robert Tibshirani and Jonathan Taylor", subjectCategory: "Financial Machine Learning and Statistics", collection: "ML_EXPERIMENT" },
  // E. Options and Derivatives
  { title: "Option Volatility and Pricing", author: "Sheldon Natenberg", edition: "second edition", subjectCategory: "Options and Derivatives", collection: "STRATEGY_RESEARCH" },
  { title: "Volatility Trading", author: "Euan Sinclair", edition: "second edition", subjectCategory: "Options and Derivatives", collection: "STRATEGY_RESEARCH" },
  { title: "Options, Futures, and Other Derivatives", author: "John C. Hull", subjectCategory: "Options and Derivatives", collection: "STRATEGY_RESEARCH" },
  { title: "Dynamic Hedging", author: "Nassim Nicholas Taleb", subjectCategory: "Options and Derivatives", collection: "STRATEGY_RESEARCH" },
  // F. Market Microstructure and Execution
  { title: "Trading and Exchanges: Market Microstructure for Practitioners", author: "Larry Harris", subjectCategory: "Market Microstructure and Execution", collection: "MARKET_RESEARCH" },
  { title: "Market Microstructure Theory", author: "Maureen O'Hara", subjectCategory: "Market Microstructure and Execution", collection: "MARKET_RESEARCH" },
  { title: "Algorithmic and High-Frequency Trading", author: "Álvaro Cartea, Sebastian Jaimungal and José Penalva", subjectCategory: "Market Microstructure and Execution", collection: "MARKET_RESEARCH" },
  // G. Portfolio and Risk Management
  { title: "Active Portfolio Management", author: "Richard Grinold and Ronald Kahn", subjectCategory: "Portfolio and Risk Management", collection: "STRATEGY_RESEARCH" },
  { title: "Quantitative Equity Portfolio Management", author: "Qian, Hua and Sorensen", subjectCategory: "Portfolio and Risk Management", collection: "STRATEGY_RESEARCH" },
  { title: "Financial Risk Forecasting", author: "Jon Danielsson", subjectCategory: "Portfolio and Risk Management", collection: "BACKTEST_VALIDATION" },
  { title: "Security Analysis", author: "Benjamin Graham and David Dodd", subjectCategory: "Portfolio and Risk Management", collection: "MARKET_RESEARCH" },
  { title: "The Intelligent Investor", author: "Benjamin Graham", subjectCategory: "Portfolio and Risk Management", collection: "MARKET_RESEARCH" },
];

const INDIAN_PLACEHOLDERS: SeedBook[] = [
  { title: "Indian stock-market textbook (verify bibliographic details)", author: "TBD — verify before registration", subjectCategory: "Indian Market Knowledge", collection: "MARKET_RESEARCH" },
  { title: "NSE official documentation", author: "National Stock Exchange of India", subjectCategory: "Indian Market Knowledge", collection: "MARKET_RESEARCH" },
  { title: "BSE official documentation", author: "Bombay Stock Exchange", subjectCategory: "Indian Market Knowledge", collection: "MARKET_RESEARCH" },
  { title: "SEBI regulations and circulars", author: "Securities and Exchange Board of India", subjectCategory: "Indian Market Knowledge", collection: "CONSTITUTIONAL_GOVERNANCE" },
  { title: "Broker API documentation, contract specs, lot sizes, expiry, tick sizes, margins, charges", author: "Broker / exchange (verify)", subjectCategory: "Indian Market Knowledge", collection: "MARKET_RESEARCH" },
];

export async function seedBookCatalog() {
  let created = 0;
  const all = [...SEED_BOOKS, ...INDIAN_PLACEHOLDERS];
  for (const b of all) {
    const coll = isCollection(b.collection) ? b.collection : "STRATEGY_RESEARCH";
    const existing = await db.knowledgeBook.findUnique({ where: { title_author: { title: b.title, author: b.author } } }).catch(() => null);
    if (existing) continue;
    await db.knowledgeBook.create({
      data: {
        title: b.title,
        author: b.author,
        edition: b.edition ?? null,
        subjectCategory: b.subjectCategory,
        collection: coll,
        acquisitionStatus: "REGISTERED",
        copyrightStatus: "UNKNOWN",
        notes: b === INDIAN_PLACEHOLDERS.find((x) => x.title === b.title)
          ? "Placeholder entry: verify bibliographic details, edition and relevance before use."
          : "Bibliographic details (publisher, ISBN, publisher URL) require verification before acquisition.",
      },
    });
    created++;
  }
  return { total: all.length, created };
}

export async function listBooks(filter?: { category?: string; status?: string }) {
  await seedBookCatalog();
  const where: any = {};
  if (filter?.category) where.subjectCategory = filter.category;
  if (filter?.status) where.acquisitionStatus = filter.status;
  return db.knowledgeBook.findMany({ where, orderBy: [{ subjectCategory: "asc" }, { title: "asc" }] });
}

export async function getBook(id: string) {
  return db.knowledgeBook.findUnique({ where: { id } });
}

export async function registerBook(input: any) {
  const title = String(input.title ?? "").trim();
  const author = String(input.author ?? "").trim();
  if (!title || !author) return { ok: false, error: "title and author required" };
  const collection = isCollection(String(input.collection ?? "STRATEGY_RESEARCH")) ? String(input.collection) : "STRATEGY_RESEARCH";
  const created = await db.knowledgeBook.upsert({
    where: { title_author: { title, author } },
    create: {
      title,
      author,
      edition: input.edition ?? null,
      publisher: input.publisher ?? null,
      isbn: input.isbn ?? null,
      publisherUrl: input.publisherUrl ?? null,
      subjectCategory: input.subjectCategory ?? "General",
      collection,
      acquisitionStatus: input.acquisitionStatus ?? "REGISTERED",
      copyrightStatus: input.copyrightStatus ?? "UNKNOWN",
      notes: input.notes ?? null,
    },
    update: {
      edition: input.edition ?? undefined,
      publisher: input.publisher ?? undefined,
      isbn: input.isbn ?? undefined,
      publisherUrl: input.publisherUrl ?? undefined,
      subjectCategory: input.subjectCategory ?? undefined,
      collection,
      notes: input.notes ?? undefined,
    },
  });
  return { ok: true, book: created };
}

export async function updateBookStatus(id: string, patch: any) {
  const allowedStatuses = ["REGISTERED","LEGALLY_AVAILABLE","ACQUIRED","EXTRACTED","INDEXED","RETRIEVAL_TESTED","APPROVED_FOR_KNOWLEDGE_USE","UNAVAILABLE"];
  const data: any = {};
  if (patch.acquisitionStatus && allowedStatuses.includes(patch.acquisitionStatus)) data.acquisitionStatus = patch.acquisitionStatus;
  if (patch.copyrightStatus) data.copyrightStatus = patch.copyrightStatus;
  if (typeof patch.localFileAvailable === "boolean") data.localFileAvailable = patch.localFileAvailable;
  if (patch.localFilePath) data.localFilePath = patch.localFilePath;
  if (patch.ingestionStatus) data.ingestionStatus = patch.ingestionStatus;
  if (patch.extractionStatus) data.extractionStatus = patch.extractionStatus;
  if (typeof patch.indexedChapterCount === "number") data.indexedChapterCount = patch.indexedChapterCount;
  if (typeof patch.indexedPageCount === "number") data.indexedPageCount = patch.indexedPageCount;
  if (patch.notes) data.notes = patch.notes;
  if (patch.lastVerificationDate) data.lastVerificationDate = new Date(patch.lastVerificationDate);
  const updated = await db.knowledgeBook.update({ where: { id }, data });
  return { ok: true, book: updated };
}

// Ingest extracted text for a book into KIS and update catalog statuses.
export async function ingestBookText(bookId: string, text: string, opts?: { chapters?: number; pages?: number }) {
  const book = await db.knowledgeBook.findUnique({ where: { id: bookId } });
  if (!book) return { ok: false, error: "BOOK_NOT_FOUND" };
  if (!text || !text.trim()) return { ok: false, error: "EMPTY_TEXT" };

  await db.knowledgeBook.update({ where: { id: bookId }, data: { ingestionStatus: "IN_PROGRESS", extractionStatus: "COMPLETED" } });

  const res = await ingestDocument({
    collection: book.collection,
    title: `${book.title} — ${book.author}`,
    content: text,
    sourceUrl: book.publisherUrl ?? undefined,
    sourceType: "PAPER",
    version: book.edition ?? "1.0.0",
    licence: book.copyrightStatus,
    validationStatus: "UNVERIFIED",
    trustLevel: "REVIEWED",
    verified: false,
    metadata: {
      bookId: book.id,
      title: book.title,
      author: book.author,
      edition: book.edition,
      category: book.subjectCategory,
      kind: "book",
    },
  });

  if (res.ok && res.status === "STORED") {
    await db.knowledgeBook.update({
      where: { id: bookId },
      data: {
        acquisitionStatus: "INDEXED",
        ingestionStatus: "COMPLETED",
        extractionStatus: "COMPLETED",
        indexedChapterCount: opts?.chapters ?? book.indexedChapterCount,
        indexedPageCount: opts?.pages ?? book.indexedPageCount,
        lastVerificationDate: new Date(),
      },
    });
  } else if (res.status === "DUPLICATE") {
    await db.knowledgeBook.update({
      where: { id: bookId },
      data: { ingestionStatus: "COMPLETED", lastVerificationDate: new Date() },
    });
  } else {
    await db.knowledgeBook.update({
      where: { id: bookId },
      data: { ingestionStatus: "FAILED" },
    });
  }
  return res;
}

export async function bookCatalogStats() {
  await seedBookCatalog();
  const total = await db.knowledgeBook.count();
  const byStatus = await db.knowledgeBook.groupBy({ by: ["acquisitionStatus"], _count: { _all: true } });
  const byCategory = await db.knowledgeBook.groupBy({ by: ["subjectCategory"], _count: { _all: true } });
  const indexed = await db.knowledgeBook.count({ where: { acquisitionStatus: { in: ["INDEXED","RETRIEVAL_TESTED","APPROVED_FOR_KNOWLEDGE_USE"] } } });
  return {
    total,
    indexed,
    byStatus: Object.fromEntries(byStatus.map((b) => [b.acquisitionStatus, b._count._all])),
    byCategory: Object.fromEntries(byCategory.map((b) => [b.subjectCategory, b._count._all])),
  };
}
