/**
 * 内容数据（词条、AI 资料、内置词库、同类词）按业务键读写的 SQL，两个脚本共用：
 *   sync-content.ts  一个库 → 另一个库（比对签名后只发有变化的行）
 *   dataset.ts       数据包的导出（库 → 文件）与导入（文件 → 库）
 *
 * 为什么按业务键而不是主键：word.id / wordbook.id 是 Prisma 的 cuid()，两个库各自生成。
 * 一个库里用户查了另一个库没有的词，就会造出同拼写、不同 id 的行；按主键写必然撞 spelling 唯一键或外键。所以
 *   word → spelling；word_ai_* → 拼写（写入时按 spelling 查回目标库的 word_id）；
 *   wordbook(内置) → name；wordbook_word → (词库名, 拼写)；word_category → name；word_category_member → (类别名, 拼写)
 * 只碰内容表，用户数据（user_*、session、study_log、otp_code、system_config）一律不在这里。
 */
import type { PrismaClient } from "@prisma/client";

export type Db = PrismaClient;

/** 一条 INSERT 里最多带多少行：Postgres 单条语句最多 65535 个参数 */
export const CHUNK = { word: 400, ai: 150, text: 800, clip: 500, member: 2000 };

export function chunks<T>(xs: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}
/** ROW(...)::text 的 md5：判断两边的行内容是否一致 */
export function sigSql(cols: string[]) {
  return `md5(ROW(${cols.join(", ")})::text)`;
}
/** 多行 VALUES：每列的类型转换按下标给（参数不带类型时 Postgres 无法从 VALUES 推断） */
export function buildValues(rows: unknown[][], cast: string[]) {
  const params: unknown[] = [];
  const parts = rows.map((r) => `(${r.map((v, i) => { params.push(v); return `$${params.length}${cast[i]}`; }).join(", ")})`);
  return { sql: parts.join(", "), params };
}
/** 执行一批 upsert，返回真正插入 / 更新的行数（xmax = 0 即新插入） */
export async function upsert(db: Db, sql: string, params: unknown[]) {
  const rows = await db.$queryRawUnsafe<Array<{ inserted: boolean }>>(sql, ...params);
  return { ins: rows.filter((r) => r.inserted).length, upd: rows.filter((r) => !r.inserted).length };
}
export type Written = { ins: number; upd: number; skipped: number };

/* ---------------- word ---------------- */

export type WordRow = {
  id: string; spelling: string; kind: string; phonetic: string | null; translation: string | null; definition: string | null;
  collins: number | null; oxford: boolean; tags: string[]; bnc: number | null; frq: number | null; exchange: string | null;
  display: string | null; dict_source: string | null; dict_updated_at: Date | string | null;
};

const WORD_COLS = ["kind", "phonetic", "translation", "definition", "collins", "oxford", "tags", "bnc", "frq", "exchange", "display", "dict_source"];
/** 可比较列：不含 id、不含时间戳 */
export const WORD_SIG = ["kind::text", "phonetic", "translation", "definition", "collins", "oxford", "tags::text", "bnc", "frq", "exchange", "display", "dict_source"];
const WORD_CAST = ["::text", "::text", '::"WordKind"', "::text", "::text", "::text", "::int", "::boolean", "::jsonb", "::int", "::int", "::text", "::text", "::text", "::timestamp"];

/** 值得同步的词：有词典字段、或有 AI 资料、或在某本内置词库里。dev 查词 / 测试导入造出来的孤词不发。 */
export const WORD_WHERE = `(w.dict_source IS NOT NULL
  OR EXISTS (SELECT 1 FROM word_ai_openai a WHERE a.word_id = w.id)
  OR EXISTS (SELECT 1 FROM word_ai_deepseek a WHERE a.word_id = w.id)
  OR EXISTS (SELECT 1 FROM wordbook_word m JOIN wordbook b ON b.id = m.wordbook_id AND b.type = 'builtin' WHERE m.word_id = w.id))`;

/** 取完整的词条行（where 里用别名 w），按拼写排序 */
export async function selectWords(db: Db, where: string, params: unknown[] = []): Promise<WordRow[]> {
  return db.$queryRawUnsafe<WordRow[]>(
    `SELECT w.id, w.spelling, w.kind::text AS kind, w.phonetic, w.translation, w.definition, w.collins, w.oxford,
            w.tags, w.bnc, w.frq, w.exchange, w.display, w.dict_source, w.dict_updated_at
     FROM word w WHERE ${where} ORDER BY w.spelling`, ...params);
}

/**
 * 按拼写写入词条：没有的新建（用行里的 id），有的只更新词典字段。
 * 目标库里后台校订过的（dict_source = admin）不被覆盖，除非来源也是校订、而且更晚。
 */
export async function upsertWords(db: Db, rows: WordRow[]): Promise<Written> {
  let ins = 0, upd = 0;
  for (const part of chunks(rows, CHUNK.word)) {
    const v = buildValues(
      part.map((r) => [r.id, r.spelling, r.kind, r.phonetic, r.translation, r.definition, r.collins, r.oxford, JSON.stringify(r.tags ?? []), r.bnc, r.frq, r.exchange, r.display, r.dict_source, r.dict_updated_at]),
      WORD_CAST,
    );
    const sql = `INSERT INTO word (id, spelling, kind, phonetic, translation, definition, collins, oxford, tags, bnc, frq, exchange, display, dict_source, dict_updated_at)
      SELECT id, spelling, kind, phonetic, translation, definition, collins, oxford,
             ARRAY(SELECT jsonb_array_elements_text(tags)),
             bnc, frq, exchange, display, dict_source, dict_updated_at
      FROM (VALUES ${v.sql}) AS t(id, spelling, kind, phonetic, translation, definition, collins, oxford, tags, bnc, frq, exchange, display, dict_source, dict_updated_at)
      ON CONFLICT (spelling) DO UPDATE SET ${WORD_COLS.map((c) => `${c} = EXCLUDED.${c}`).join(", ")}, dict_updated_at = EXCLUDED.dict_updated_at
      WHERE (word.dict_source IS DISTINCT FROM 'admin' OR (EXCLUDED.dict_source = 'admin' AND EXCLUDED.dict_updated_at > word.dict_updated_at)) AND (${WORD_SIG.map((c) => `word.${c}`).join(", ")}) IS DISTINCT FROM (${WORD_SIG.map((c) => `EXCLUDED.${c}`).join(", ")})
      RETURNING (xmax = 0) AS inserted`;
    const r = await upsert(db, sql, v.params);
    ins += r.ins; upd += r.upd;
  }
  return { ins, upd, skipped: rows.length - ins - upd };
}

/* ---------------- word_ai_* ---------------- */

export const AI_TABLES = ["word_ai_deepseek", "word_ai_openai"] as const;
export type AiTable = (typeof AI_TABLES)[number];
export const AI_COLS = ["phonetic_us", "phonetic_uk", "core", "core_pos", "meanings", "examples", "collocations", "phrases", "patterns", "usage",
  "synonyms", "antonyms", "confusables", "mistakes", "family", "cognates", "mnemonic", "etymology", "generated_at", "source"] as const;
export type AiRow = { spelling: string } & Record<(typeof AI_COLS)[number], unknown>;
const AI_JSON = new Set<string>(["meanings", "examples", "collocations", "phrases", "patterns", "synonyms", "antonyms", "confusables", "mistakes", "family", "cognates", "etymology"]);
/** 可比较列（别名 a）：不含 generated_at */
export const AI_SIG = AI_COLS.filter((c) => c !== "generated_at").map((c) => (AI_JSON.has(c) ? `a.${c}::text` : `a.${c}`));
const AI_CAST = ["::text", ...AI_COLS.map((c) => (AI_JSON.has(c) ? "::jsonb" : c === "generated_at" ? "::timestamp" : "::text"))];

/** 取完整的 AI 行（where 里用别名 a / w），按拼写排序；JSON 列是解析好的对象 */
export async function selectAi(db: Db, table: AiTable, where = "TRUE", params: unknown[] = []): Promise<AiRow[]> {
  return db.$queryRawUnsafe<AiRow[]>(
    `SELECT w.spelling, ${AI_COLS.map((c) => `a."${c}"`).join(", ")} FROM ${table} a JOIN word w ON w.id = a.word_id WHERE ${where} ORDER BY w.spelling`, ...params);
}

/** 按拼写写入 AI 资料；目标库没有这个拼写的跳过（计入 skipped） */
export async function upsertAi(db: Db, table: AiTable, rows: AiRow[]): Promise<Written> {
  let ins = 0, upd = 0;
  for (const part of chunks(rows, CHUNK.ai)) {
    const v = buildValues(
      part.map((r) => [r.spelling, ...AI_COLS.map((c) => (AI_JSON.has(c) ? (r[c] == null ? null : JSON.stringify(r[c])) : r[c]))]),
      AI_CAST,
    );
    const sql = `INSERT INTO ${table} (word_id, ${AI_COLS.map((c) => `"${c}"`).join(", ")})
      SELECT w.id, ${AI_COLS.map((c) => `t."${c}"`).join(", ")}
      FROM (VALUES ${v.sql}) AS t(spelling, ${AI_COLS.map((c) => `"${c}"`).join(", ")}) JOIN word w ON w.spelling = t.spelling
      ON CONFLICT (word_id) DO UPDATE SET ${AI_COLS.map((c) => `"${c}" = EXCLUDED."${c}"`).join(", ")}
      WHERE (${AI_SIG.map((c) => c.replace("a.", `${table}.`)).join(", ")}) IS DISTINCT FROM (${AI_SIG.map((c) => c.replace("a.", "EXCLUDED.")).join(", ")})
      RETURNING (xmax = 0) AS inserted`;
    const r = await upsert(db, sql, v.params);
    ins += r.ins; upd += r.upd;
  }
  return { ins, upd, skipped: rows.length - ins - upd };
}

/* ---------------- 内置词库 ---------------- */

export type BookRow = { id: string; name: string; sort_order: number };
export type BookMember = { name: string; spelling: string; sort_order: number };

export async function selectBooks(db: Db): Promise<BookRow[]> {
  return db.$queryRawUnsafe<BookRow[]>(`SELECT id, name, sort_order FROM wordbook WHERE type = 'builtin' ORDER BY sort_order, name`);
}
export async function selectBookMembers(db: Db): Promise<BookMember[]> {
  return db.$queryRawUnsafe<BookMember[]>(`SELECT b.name, w.spelling, m.sort_order FROM wordbook_word m
    JOIN wordbook b ON b.id = m.wordbook_id AND b.type = 'builtin' JOIN word w ON w.id = m.word_id ORDER BY b.sort_order, b.name, m.sort_order`);
}

export type BooksResult = {
  added: number; gone: string[]; sourceMembers: number; targetMembers: number; put: number; del: number; fixed: number;
};

/**
 * 把一组内置词库写进目标库：词库按名称只增不删（删词库会级联清掉用户的「当前词库」，目标库多出的只报告），
 * 顺序跟来源；成员按 (词库名, 拼写) 以来源为准增删（只动来源里有的那几本），最后订正词数。apply = false 只算不写。
 */
export async function applyBooks(db: Db, books: BookRow[], members: BookMember[], apply: boolean): Promise<BooksResult> {
  const [tb, tm] = await Promise.all([selectBooks(db), selectBookMembers(db)]);
  const tnames = new Set(tb.map((b) => b.name));
  const names = new Set(books.map((b) => b.name));
  const res: BooksResult = {
    added: books.filter((b) => !tnames.has(b.name)).length,
    gone: tb.filter((b) => !names.has(b.name)).map((b) => b.name),
    sourceMembers: members.length, targetMembers: tm.length, put: 0, del: 0, fixed: 0,
  };
  const key = (r: { name: string; spelling: string }) => `${r.name}\u0000${r.spelling}`;
  const tmem = new Map(tm.map((r) => [key(r), r.sort_order]));
  const keys = new Set(members.map(key));
  const put = members.filter((r) => tmem.get(key(r)) !== r.sort_order);
  const del = tm.filter((r) => !keys.has(key(r)) && names.has(r.name));
  res.put = put.length; res.del = del.length;
  if (!apply) return res;
  for (const b of books) {
    await db.$executeRawUnsafe(
      `INSERT INTO wordbook (id, name, type, sort_order, word_count)
       SELECT $1::text, $2::text, 'builtin', $3::int, 0 WHERE NOT EXISTS (SELECT 1 FROM wordbook WHERE type = 'builtin' AND name = $2::text)`,
      b.id, b.name, b.sort_order);
    await db.$executeRawUnsafe(`UPDATE wordbook SET sort_order = $2::int WHERE type = 'builtin' AND name = $1::text AND sort_order <> $2::int`, b.name, b.sort_order);
  }
  for (const part of chunks(put, CHUNK.member)) {
    const v = buildValues(part.map((r) => [r.name, r.spelling, r.sort_order]), ["::text", "::text", "::int"]);
    await db.$executeRawUnsafe(
      `INSERT INTO wordbook_word (wordbook_id, word_id, sort_order)
       SELECT b.id, w.id, t.sort_order FROM (VALUES ${v.sql}) AS t(name, spelling, sort_order)
       JOIN wordbook b ON b.type = 'builtin' AND b.name = t.name JOIN word w ON w.spelling = t.spelling
       ON CONFLICT (wordbook_id, word_id) DO UPDATE SET sort_order = EXCLUDED.sort_order`, ...v.params);
  }
  for (const part of chunks(del, CHUNK.member)) {
    const v = buildValues(part.map((r) => [r.name, r.spelling]), ["::text", "::text"]);
    await db.$executeRawUnsafe(
      `DELETE FROM wordbook_word m USING wordbook b, word w, (VALUES ${v.sql}) AS t(name, spelling)
       WHERE b.id = m.wordbook_id AND w.id = m.word_id AND b.type = 'builtin' AND b.name = t.name AND w.spelling = t.spelling`, ...v.params);
  }
  res.fixed = await db.$executeRawUnsafe(
    `UPDATE wordbook b SET word_count = COALESCE(c.n, 0) FROM wordbook x LEFT JOIN (SELECT wordbook_id, count(*)::int n FROM wordbook_word GROUP BY 1) c ON c.wordbook_id = x.id
     WHERE x.id = b.id AND b.type = 'builtin' AND b.word_count <> COALESCE(c.n, 0)`);
  return res;
}

/* ---------------- 同类词 ---------------- */

export type CategoryRow = { id: string; name: string; sort_order: number };
export type CategoryMember = { name: string; spelling: string; sort_order: number; gloss: string | null };

export async function selectCategories(db: Db): Promise<CategoryRow[]> {
  return db.$queryRawUnsafe<CategoryRow[]>(`SELECT id, name, sort_order FROM word_category ORDER BY sort_order, name`);
}
export async function selectCategoryMembers(db: Db): Promise<CategoryMember[]> {
  return db.$queryRawUnsafe<CategoryMember[]>(`SELECT c.name, w.spelling, m.sort_order, m.gloss FROM word_category_member m
    JOIN word_category c ON c.id = m.category_id JOIN word w ON w.id = m.word_id ORDER BY c.sort_order, c.name, m.sort_order`);
}

export type CategoriesResult = { added: number; gone: string[]; sourceMembers: number; targetMembers: number; put: number; del: number; written: number };

/**
 * 同类词（需求 3.4 I7）：类别按名字、成员按 (类别名, 拼写)，以来源为准增删——这两张表上没有用户数据，
 * 与 categories:build 的「按名字整表刷新、文件里没有的删掉」一致。目标库没有的拼写跳过（put - written）。
 */
export async function applyCategories(db: Db, cats: CategoryRow[], members: CategoryMember[], apply: boolean): Promise<CategoriesResult> {
  const [tc, tm] = await Promise.all([selectCategories(db), selectCategoryMembers(db)]);
  const tnames = new Set(tc.map((c) => c.name));
  const names = new Set(cats.map((c) => c.name));
  const gone = tc.filter((c) => !names.has(c.name)).map((c) => c.name);
  const key = (r: { name: string; spelling: string }) => `${r.name}\u0000${r.spelling}`;
  const val = (r: CategoryMember) => `${r.sort_order}\u0000${r.gloss ?? ""}`;
  const tmem = new Map(tm.map((r) => [key(r), val(r)]));
  const keys = new Set(members.map(key));
  const put = members.filter((r) => tmem.get(key(r)) !== val(r));
  const del = tm.filter((r) => !keys.has(key(r)) && names.has(r.name));
  const res: CategoriesResult = { added: cats.filter((c) => !tnames.has(c.name)).length, gone, sourceMembers: members.length, targetMembers: tm.length, put: put.length, del: del.length, written: 0 };
  if (!apply) return res;
  for (const c of cats) {
    await db.$executeRawUnsafe(
      `INSERT INTO word_category (id, name, sort_order) SELECT $1::text, $2::text, $3::int WHERE NOT EXISTS (SELECT 1 FROM word_category WHERE name = $2::text)`,
      c.id, c.name, c.sort_order);
    await db.$executeRawUnsafe(`UPDATE word_category SET sort_order = $2::int WHERE name = $1::text AND sort_order <> $2::int`, c.name, c.sort_order);
  }
  // 成员表的外键 ON DELETE CASCADE，删类别连成员一起删
  if (gone.length) await db.$executeRawUnsafe(`DELETE FROM word_category WHERE name = ANY($1::text[])`, gone);
  for (const part of chunks(put, CHUNK.member)) {
    const v = buildValues(part.map((r) => [r.name, r.spelling, r.sort_order, r.gloss]), ["::text", "::text", "::int", "::text"]);
    res.written += await db.$executeRawUnsafe(
      `INSERT INTO word_category_member (category_id, word_id, sort_order, gloss)
       SELECT c.id, w.id, t.sort_order, t.gloss FROM (VALUES ${v.sql}) AS t(name, spelling, sort_order, gloss)
       JOIN word_category c ON c.name = t.name JOIN word w ON w.spelling = t.spelling
       ON CONFLICT (category_id, word_id) DO UPDATE SET sort_order = EXCLUDED.sort_order, gloss = EXCLUDED.gloss`, ...v.params);
  }
  for (const part of chunks(del, CHUNK.member)) {
    const v = buildValues(part.map((r) => [r.name, r.spelling]), ["::text", "::text"]);
    await db.$executeRawUnsafe(
      `DELETE FROM word_category_member m USING word_category c, word w, (VALUES ${v.sql}) AS t(name, spelling)
       WHERE c.id = m.category_id AND w.id = m.word_id AND c.name = t.name AND w.spelling = t.spelling`, ...v.params);
  }
  return res;
}

/** 已应用的迁移条数（两个库的表结构对不上时拒绝写） */
export async function migrationCount(db: Db): Promise<number> {
  const [r] = await db.$queryRawUnsafe<Array<{ n: bigint }>>(`SELECT count(*) n FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`);
  return Number(r.n);
}
