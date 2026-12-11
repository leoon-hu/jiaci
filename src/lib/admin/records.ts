import { Prisma, type StudyResult, type StudySource, type WordKind, type WordbookType } from "@prisma/client";
import { prisma } from "@/lib/db";
import { literalSearch, pageRecords } from "./stats";
import { ranges } from "./rules";

const owner = { select: { id: true, email: true } } as const;
const wordFields = { spelling: true, display: true, translation: true, kind: true } as const;
const wordSummary = { select: wordFields } as const;

export function wordList(q: string, kind: WordKind | "all", coverage: "all" | "missing" | "manual", page: string) {
  const search = literalSearch(q);
  const where: Prisma.WordWhereInput = {
    kind: kind === "all" ? undefined : kind,
    ...(coverage === "missing" && { aiDeepseek: null, aiOpenai: null }),
    ...(coverage === "manual" && { dictSource: "admin" }),
    OR: q ? [{ spelling: search }, { translation: search }] : undefined,
  };
  return pageRecords(prisma.word.count({ where }), page, limits => prisma.word.findMany({
    ...limits, where, orderBy: { spelling: "asc" },
    select: { ...wordFields, aiDeepseek: { select: { wordId: true } }, aiOpenai: { select: { wordId: true } } },
  }));
}

function bookSearch(q: string, spelling: string): Prisma.WordbookWhereInput {
  const search = literalSearch(q);
  return {
    words: spelling ? { some: { word: { spelling } } } : undefined,
    OR: q ? [{ name: search }, { owner: { email: search } }] : undefined,
  };
}

export const BOOK_TYPES = ["builtin", "custom", "import"] as const;

/** 从词条或旧的跨类型搜索进入时，优先打开有匹配结果的列表。 */
export async function firstBookType(q: string, spelling: string): Promise<WordbookType> {
  const matches = await prisma.wordbook.groupBy({ by: ["type"], where: bookSearch(q, spelling) });
  return BOOK_TYPES.find(type => matches.some(row => row.type === type)) ?? "builtin";
}

export function bookList(q: string, type: WordbookType, page: string, spelling: string) {
  const where = { ...bookSearch(q, spelling), type };
  return pageRecords(prisma.wordbook.count({ where }), page, limits => prisma.wordbook.findMany({
    ...limits, where, include: { owner }, orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }, { id: "asc" }],
  }));
}

export function bookMembers(wordbookId: string, q: string, page: string) {
  const where = { wordbookId, word: q ? { spelling: literalSearch(q) } : undefined };
  return pageRecords(prisma.wordbookWord.count({ where }), page, limits => prisma.wordbookWord.findMany({
    ...limits, where, include: { word: wordSummary }, orderBy: [{ sortOrder: "asc" }, { wordId: "asc" }],
  }));
}

export function categories(q: string, page: string) {
  const where = q ? { name: literalSearch(q) } : {};
  return pageRecords(prisma.wordCategory.count({ where }), page, limits => prisma.wordCategory.findMany({
    ...limits, where, include: { _count: { select: { members: true } } }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
  }));
}

export function categoryMembers(categoryId: string, q: string, page: string) {
  const where = { categoryId, word: q ? { spelling: literalSearch(q) } : undefined };
  return pageRecords(prisma.wordCategoryMember.count({ where }), page, limits => prisma.wordCategoryMember.findMany({
    ...limits, where, include: { word: wordSummary }, orderBy: [{ sortOrder: "asc" }, { wordId: "asc" }],
  }));
}

export function audioList(q: string, status: "all" | "failed" | "ok", page: string) {
  const search = literalSearch(q);
  const where: Prisma.AudioClipWhereInput = { status: status === "all" ? undefined : status, OR: q ? [{ text: { text: search } }, { voice: search }, { error: search }] : undefined };
  return pageRecords(prisma.audioClip.count({ where }), page, limits => prisma.audioClip.findMany({
    ...limits, where, include: { text: { select: { text: true, kind: true } } }, orderBy: [{ updatedAt: "desc" }, { textHash: "asc" }, { voice: "asc" }],
  }));
}

export function studyRecords(q: string, result: StudyResult | "all", source: StudySource | "all", days: string, page: string) {
  const search = literalSearch(q);
  const { t0, d7, d30 } = ranges();
  const since = days === "1" ? t0 : days === "7" ? d7 : days === "30" ? d30 : undefined;
  const where: Prisma.StudyLogWhereInput = {
    source: source === "all" ? undefined : source, result: result === "all" ? undefined : result,
    studiedAt: since ? { gte: since } : undefined,
    OR: q ? [{ user: { email: search } }, { word: { spelling: search } }] : undefined,
  };
  return pageRecords(prisma.studyLog.count({ where }), page, limits => prisma.studyLog.findMany({
    ...limits, where, orderBy: [{ studiedAt: "desc" }, { id: "asc" }], include: { user: owner, word: wordSummary },
  }));
}
