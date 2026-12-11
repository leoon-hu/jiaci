/** 后台列表、用户和词条的详情查询。 */
import { Prisma, type AiRequestStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { CONFIG_DEFAULTS } from "@/lib/config";
import { bjDate, clampPage, ranges } from "./rules";

export type OverviewDay = {
  day: string;
  registrations: number;
  learners: number;
  ratings: number;
  feedback: number;
  requests: number;
  failed: number;
};

/** 各业务表先按北京时间分日聚合，每个账号在同一天只算一个学习者。 */
function operatingTrend(now: Date) {
  const { d30 } = ranges(now);
  // 业务时间列是 UTC timestamp(3)，只在分组时换算北京时间，筛选沿用原始时间列。
  const start = Prisma.sql`${d30.toISOString()}::timestamp`;
  const end = Prisma.sql`${now.toISOString()}::timestamp`;
  return prisma.$queryRaw<OverviewDay[]>`
    WITH days AS (
      SELECT generate_series(${bjDate(d30)}::timestamp, ${bjDate(now)}::timestamp, interval '1 day')::date AS day
    ), accounts AS (
      SELECT (created_at + interval '8 hours')::date AS day, count(*)::int AS registrations
      FROM user_profile WHERE created_at BETWEEN ${start} AND ${end} GROUP BY 1
    ), study AS (
      SELECT (studied_at + interval '8 hours')::date AS day,
        count(DISTINCT user_id)::int AS learners, count(*)::int AS ratings
      FROM study_log WHERE studied_at BETWEEN ${start} AND ${end} GROUP BY 1
    ), feedback AS (
      SELECT (created_at + interval '8 hours')::date AS day, count(*)::int AS submitted
      FROM word_feedback WHERE created_at BETWEEN ${start} AND ${end} GROUP BY 1
    ), ai AS (
      SELECT (created_at + interval '8 hours')::date AS day, count(*)::int AS requests,
        (count(*) FILTER (WHERE status = 'failed'))::int AS failed
      FROM word_ai_request WHERE created_at BETWEEN ${start} AND ${end} GROUP BY 1
    )
    SELECT to_char(days.day, 'YYYY-MM-DD') AS day,
      coalesce(accounts.registrations, 0) AS registrations, coalesce(study.learners, 0) AS learners,
      coalesce(study.ratings, 0) AS ratings, coalesce(feedback.submitted, 0) AS feedback,
      coalesce(ai.requests, 0) AS requests, coalesce(ai.failed, 0) AS failed
    FROM days LEFT JOIN accounts USING (day) LEFT JOIN study USING (day)
      LEFT JOIN feedback USING (day) LEFT JOIN ai USING (day)
    ORDER BY days.day`;
}

export async function overviewStats(now = new Date()) {
  const [trend, feedbackOpen, audioFailed, recentFeedback] = await Promise.all([
    operatingTrend(now),
    prisma.wordFeedback.count({ where: { handledAt: null } }),
    prisma.audioClip.count({ where: { status: "failed" } }),
    prisma.wordFeedback.findMany({
      where: { handledAt: null }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 5,
      select: { id: true, content: true, createdAt: true, word: { select: { spelling: true } } },
    }),
  ]);
  return { asOf: now, trend, feedbackOpen, aiFailed: trend[trend.length - 1].failed, audioFailed, recentFeedback };
}

/** 用户列表（G3） */
export const USER_SORTS = ["created", "active", "ratings"] as const;
export const USER_FILTERS = ["all", "active", "deleted"] as const;
export const USERS_PAGE = 50;
export type UserRow = { id: string; email: string; created_at: Date; deleted_at: Date | null; last_study: Date | null; last_seen: Date | null; ratings: number; words: number; books: number; current: string | null };

export async function listUsers(opts: { q: string; filter: (typeof USER_FILTERS)[number]; sort: (typeof USER_SORTS)[number]; page: string }) {
  const conds: Prisma.Sql[] = [];
  if (opts.q) conds.push(Prisma.sql`u.email ILIKE ${"%" + opts.q.replace(/[\\%_]/g, (c) => "\\" + c) + "%"}`);
  if (opts.filter === "active") conds.push(Prisma.sql`u.deleted_at IS NULL`);
  if (opts.filter === "deleted") conds.push(Prisma.sql`u.deleted_at IS NOT NULL`);
  const where = conds.length ? Prisma.sql`WHERE ${Prisma.join(conds, " AND ")}` : Prisma.empty;
  const order = { created: Prisma.raw("u.created_at DESC"), active: Prisma.raw("last_study DESC NULLS LAST, u.created_at DESC"), ratings: Prisma.raw("ratings DESC, u.created_at DESC") }[opts.sort];
  const [{ n }] = await prisma.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS n FROM user_profile u ${where}`;
  const page = clampPage(opts.page, n, USERS_PAGE);
  const rows = await prisma.$queryRaw<UserRow[]>`
    SELECT u.id, u.email, u.created_at, u.deleted_at,
      (SELECT max(l.studied_at) FROM study_log l WHERE l.user_id = u.id) AS last_study,
      (SELECT max(s.last_seen) FROM session s WHERE s.user_id = u.id) AS last_seen,
      (SELECT count(*)::int FROM study_log l WHERE l.user_id = u.id) AS ratings,
      (SELECT count(*)::int FROM user_word_progress p WHERE p.user_id = u.id AND p.scope = '' AND p.status IN ('learning', 'mastered')) AS words,
      (SELECT count(*)::int FROM wordbook w WHERE w.owner_id = u.id) AS books,
      (SELECT w.name FROM user_current_wordbook c JOIN wordbook w ON w.id = c.wordbook_id WHERE c.user_id = u.id) AS current
    FROM user_profile u ${where}
    ORDER BY ${order}, u.id
    LIMIT ${USERS_PAGE} OFFSET ${(page - 1) * USERS_PAGE}`;
  return { total: n, rows, page };
}

/** 用户详情（G3） */
export async function userDetail(id: string) {
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user) return null;
  const now = new Date();
  const [current, books, status, logs, sessions, aiReqs, activeBan, feedback, notes, ratingsTotal] = await Promise.all([
    prisma.userCurrentWordbook.findUnique({ where: { userId: id }, include: { wordbook: { select: { id: true, name: true, type: true } } } }),
    prisma.wordbook.findMany({ where: { ownerId: id }, orderBy: { createdAt: "asc" }, select: { id: true, name: true, type: true, wordCount: true, createdAt: true } }),
    prisma.userWordProgress.groupBy({ by: ["status"], where: { userId: id, scope: "" }, _count: { _all: true } }),
    prisma.studyLog.findMany({ where: { userId: id }, orderBy: { studiedAt: "desc" }, take: 50, include: { word: { select: { spelling: true, display: true } } } }),
    prisma.session.findMany({ where: { userId: id }, orderBy: { lastSeen: "desc" }, select: { createdAt: true, lastSeen: true, expiresAt: true } }),
    prisma.wordAiRequest.findMany({ where: { userId: id }, orderBy: { createdAt: "desc" }, take: 20 }),
    prisma.wordAiBan.findFirst({ where: { userId: id, until: { gt: now } }, orderBy: { until: "desc" } }),
    prisma.wordFeedback.findMany({ where: { userId: id }, orderBy: { createdAt: "desc" }, take: 20, include: { word: { select: { spelling: true, display: true } } } }),
    prisma.userWordNote.count({ where: { userId: id } }),
    prisma.studyLog.count({ where: { userId: id } }),
  ]);
  const count = <K extends string>(rows: Array<Record<K, string> & { _count: { _all: number } }>, k: K) => Object.fromEntries(rows.map((r) => [r[k], r._count._all])) as Record<string, number>;
  return {
    user, current: current?.wordbook ?? null, books,
    status: count(status, "status"), ratingsTotal,
    logs, sessions, activeSessions: sessions.filter((s) => s.expiresAt > now).length,
    aiReqs, activeBan, feedback, notes,
  };
}

/** 词条（G6）：按拼写查一个词；没有返回 null，另外告诉词典里有没有 */
export async function wordInfo(spelling: string) {
  const word = await prisma.word.findUnique({
    where: { spelling },
    include: {
      aiDeepseek: { select: { source: true, generatedAt: true, core: true, corePos: true } },
      aiOpenai: { select: { source: true, generatedAt: true, core: true, corePos: true } },
    },
  });
  if (!word) {
    const inDict = await prisma.dictEntry.count({ where: { spelling } });
    return { word: null, inDict: inDict > 0 } as const;
  }
  const [feedback, requests] = await Promise.all([
    prisma.wordFeedback.findMany({ where: { wordId: word.id }, orderBy: { createdAt: "desc" }, take: 50, include: { user: { select: { id: true, email: true } } } }),
    prisma.wordAiRequest.findMany({ where: { spelling }, orderBy: { createdAt: "desc" }, take: 10, include: { user: { select: { id: true, email: true } } } }),
  ]);
  return {
    word, inDict: true,
    feedback, requests,
  } as const;
}

export async function aiRequests(opts: { status: AiRequestStatus | "all"; period: "all" | "today" | "week"; q: string; page: string }) {
  const now = new Date();
  const { t0, d7 } = ranges(now);
  const search = literalSearch(opts.q);
  const where: Prisma.WordAiRequestWhereInput = {
    status: opts.status === "all" ? undefined : opts.status,
    createdAt: opts.period === "all" ? undefined : { gte: opts.period === "today" ? t0 : d7, lte: now },
    OR: opts.q ? [{ spelling: search }, { user: { email: search } }, { ip: search }] : undefined,
  };
  return pageRecords(prisma.wordAiRequest.count({ where }), opts.page, (limits) => prisma.wordAiRequest.findMany({
    ...limits, where, orderBy: [{ createdAt: "desc" }, { id: "asc" }], include: { user: { select: { id: true, email: true } } },
  }));
}

export const RECORDS_PAGE = 50;

/** PostgreSQL ILIKE 将 % 和 _ 作为通配符，这里的输入按原文匹配。 */
export function literalSearch(q: string) {
  return { contains: q.replace(/[\\%_]/g, (c) => "\\" + c), mode: "insensitive" as const };
}

export async function pageRecords<T>(count: Promise<number>, rawPage: string, read: (limits: { skip: number; take: number }) => Promise<T[]>) {
  const total = await count;
  const page = clampPage(rawPage, total, RECORDS_PAGE);
  const rows = await read({ skip: (page - 1) * RECORDS_PAGE, take: RECORDS_PAGE });
  return { total, page, rows };
}

export function feedbackList(opts: { state: "open" | "done" | "all"; q: string; page: string }) {
  const search = literalSearch(opts.q);
  const where: Prisma.WordFeedbackWhereInput = {
    handledAt: opts.state === "all" ? undefined : opts.state === "open" ? null : { not: null },
    OR: opts.q ? [{ content: search }, { word: { spelling: search } }, { user: { email: search } }] : undefined,
  };
  return pageRecords(prisma.wordFeedback.count({ where }), opts.page, (limits) => prisma.wordFeedback.findMany({
    ...limits, where, orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    include: { user: { select: { id: true, email: true } }, word: { select: { spelling: true, display: true } } },
  }));
}

/** 配置（G8）：代码里的全部键 + 表里多出来的旧键 */
export async function configList() {
  const rows = await prisma.systemConfig.findMany();
  const db = new Map(rows.map((r) => [r.key, r]));
  const known = Object.keys(CONFIG_DEFAULTS).map((key) => {
    const r = db.get(key);
    return { key, value: r?.value ?? null, def: CONFIG_DEFAULTS[key], description: r?.description ?? null, updatedAt: r?.updatedAt ?? null };
  });
  const stale = rows.filter((r) => !(r.key in CONFIG_DEFAULTS)).sort((a, b) => a.key.localeCompare(b.key));
  return { known, stale };
}

/** 系统（G9） */
export async function systemStats(opts: { q: string; action: string; page: string }) {
  const search = literalSearch(opts.q);
  const where: Prisma.AdminLogWhereInput = {
    action: opts.action || undefined,
    OR: opts.q ? [{ actor: search }, { target: search }, { ip: search }] : undefined,
  };
  const [failedClips, logs] = await Promise.all([
    prisma.audioClip.count({ where: { status: "failed" } }),
    pageRecords(prisma.adminLog.count({ where }), opts.page, (limits) => prisma.adminLog.findMany({
      ...limits, where, orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    })),
  ]);
  return { failedClips, logs };
}
