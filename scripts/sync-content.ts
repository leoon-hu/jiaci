/**
 * 把本机的「内容数据」同步到线上库（审计 NO03）。
 *
 * 为什么不能按主键 upsert：word.id / wordbook.id 是 Prisma 的 cuid()，两个库各自生成。
 * 线上用户查一个本机没有的词，getOrCreateWord 就会在线上造出同拼写、不同 id 的行；
 * 之后本机对这个词跑 ai:fill，word_ai_*.word_id 指向的是本机 id，按主键同步必然撞
 * spelling 唯一键或外键。所以这里一律以**业务键**同步：
 *   word           → spelling
 *   word_ai_*      → 拼写（写入前按 spelling 查回线上的 word_id）
 *   audio_text     → text_hash（内容哈希，两边天然一致）
 *   audio_clip     → (text_hash, voice)
 *   wordbook(内置) → name
 *   wordbook_word  → (词库名, 拼写)
 *   word_category  → name（类别名）
 *   word_category_member → (类别名, 拼写)
 *
 * 只同步内容，绝不碰用户数据：user_*、session、study_log、otp_code、system_config 都不在范围内。
 * word 只增不改删（线上用户查出来的词保留）；内置词库的成员按本机为准增删，这与本机
 * wordbooks:build 的「按名称整表刷新」一致——学习进度挂在 word 上，不受影响。
 * 内置词库本身只增不删：删词库会级联清掉用户的「当前词库」，要删请人工确认。
 *
 * 用法（TARGET_DATABASE_URL 指向线上库，通常经 SSH 隧道访问）：
 *   npm run sync:content                      只比对、打印差异，不写（默认）
 *   npm run sync:content -- --apply           实际写入
 *   npm run sync:content -- --only ai,audio   只同步部分：word / ai / audio / books / categories
 *
 * 比对方式：两边各算一遍「可比较列」的 md5 签名（不含 id、不含 created_at / updated_at），
 * 只把签名不同或线上没有的行取全量发过去；重复执行不会产生无谓的写入。按业务键写入的 SQL 在 content-sql.ts（数据包导入也用它）。
 */
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import {
  AI_SIG, AI_TABLES, CHUNK, WORD_SIG, WORD_WHERE, applyBooks, applyCategories, buildValues, chunks, migrationCount,
  selectAi, selectBookMembers, selectBooks, selectCategories, selectCategoryMembers, selectWords, sigSql, upsert, upsertAi, upsertWords,
  type AiTable, type Db,
} from "./content-sql";

const args = process.argv.slice(2);
const APPLY = args.includes("--apply");
const ONLY = (args.find((a) => a.startsWith("--only="))?.slice(7) ?? (args.includes("--only") ? args[args.indexOf("--only") + 1] : "") ?? "")
  .split(",").map((s) => s.trim()).filter(Boolean);
const want = (name: string) => !ONLY.length || ONLY.includes(name);

function log(...a: unknown[]) { console.log(...a); }

/* ---------------- word ---------------- */

async function syncWords(local: Db, remote: Db) {
  type Snapshot = { spelling: string; sig: string; dict_source: string | null; dict_updated_at: Date | null };
  const cols = `w.spelling, w.dict_source, w.dict_updated_at, ${sigSql(WORD_SIG)} AS sig`;
  const [ls, rs] = await Promise.all([
    local.$queryRawUnsafe<Snapshot[]>(`SELECT ${cols} FROM word w WHERE ${WORD_WHERE}`),
    remote.$queryRawUnsafe<Snapshot[]>(`SELECT ${cols} FROM word w`),
  ]);
  const rmap = new Map(rs.map(r => [r.spelling, r]));
  const todo = ls.filter(l => {
    const r = rmap.get(l.spelling);
    if (!r) return true;
    const newerEdit = l.dict_source === "admin" && Number(l.dict_updated_at) > Number(r.dict_updated_at);
    return r.sig !== l.sig && (r.dict_source !== "admin" || newerEdit);
  }).map(l => l.spelling);
  const added = todo.filter((s) => !rmap.has(s)).length;
  log(`word：本机可同步 ${ls.length}，线上 ${rs.length}，需要写入 ${todo.length}（新增 ${added}，内容有变 ${todo.length - added}）`);
  if (!todo.length || !APPLY) return;
  let ins = 0, upd = 0;
  for (const part of chunks(todo, CHUNK.word)) {
    const r = await upsertWords(remote, await selectWords(local, `w.spelling = ANY($1::text[])`, [part]));
    ins += r.ins; upd += r.upd;
  }
  log(`  → 新增 ${ins}，更新 ${upd}`);
}

/* ---------------- word_ai_* ---------------- */

async function syncAi(local: Db, remote: Db, table: AiTable) {
  const sel = `SELECT w.spelling, ${sigSql(AI_SIG)} AS sig FROM ${table} a JOIN word w ON w.id = a.word_id`;
  const [ls, rs] = await Promise.all([
    local.$queryRawUnsafe<Array<{ spelling: string; sig: string }>>(sel),
    remote.$queryRawUnsafe<Array<{ spelling: string; sig: string }>>(sel),
  ]);
  const rmap = new Map(rs.map((r) => [r.spelling, r.sig]));
  const todo = ls.filter((l) => rmap.get(l.spelling) !== l.sig).map((l) => l.spelling);
  const added = todo.filter((s) => !rmap.has(s)).length;
  log(`${table}：本机 ${ls.length}，线上 ${rs.length}，需要写入 ${todo.length}（新增 ${added}，内容有变 ${todo.length - added}）`);
  if (!todo.length || !APPLY) return;
  let ins = 0, upd = 0, skipped = 0;
  for (const part of chunks(todo, CHUNK.ai)) {
    // 线上没有这个拼写就跳过（word 那一步没同步到，多半是被 WORD_WHERE 排除的孤词）
    const r = await upsertAi(remote, table, await selectAi(local, table, `w.spelling = ANY($1::text[])`, [part]));
    ins += r.ins; upd += r.upd; skipped += r.skipped;
  }
  log(`  → 新增 ${ins}，更新 ${upd}${skipped ? `，跳过 ${skipped}（线上无此拼写）` : ""}`);
}

/* ---------------- 音频登记 ---------------- */

const CLIP_SIG = ["provider", "path", "bytes", "status::text", "error"];

async function syncAudio(local: Db, remote: Db) {
  const [lt, rt] = await Promise.all([
    local.$queryRawUnsafe<Array<{ text_hash: string; kind: string; text: string }>>(`SELECT text_hash, kind::text AS kind, text FROM audio_text`),
    remote.$queryRawUnsafe<Array<{ text_hash: string }>>(`SELECT text_hash FROM audio_text`),
  ]);
  const have = new Set(rt.map((r) => r.text_hash));
  const newText = lt.filter((r) => !have.has(r.text_hash));
  log(`audio_text：本机 ${lt.length}，线上 ${rt.length}，需要新增 ${newText.length}`);
  if (APPLY && newText.length) {
    for (const part of chunks(newText, CHUNK.text)) {
      const v = buildValues(part.map((r) => [r.text_hash, r.kind, r.text]), ["::text", '::"AudioKind"', "::text"]);
      await remote.$executeRawUnsafe(`INSERT INTO audio_text (text_hash, kind, text) VALUES ${v.sql} ON CONFLICT (text_hash) DO NOTHING`, ...v.params);
    }
  }

  const sel = `SELECT text_hash, voice, ${sigSql(CLIP_SIG)} AS sig FROM audio_clip`;
  const [lc, rc] = await Promise.all([
    local.$queryRawUnsafe<Array<{ text_hash: string; voice: string; sig: string }>>(sel),
    remote.$queryRawUnsafe<Array<{ text_hash: string; voice: string; sig: string }>>(sel),
  ]);
  const rmap = new Map(rc.map((r) => [`${r.text_hash} ${r.voice}`, r.sig]));
  const todo = lc.filter((l) => rmap.get(`${l.text_hash} ${l.voice}`) !== l.sig);
  log(`audio_clip：本机 ${lc.length}，线上 ${rc.length}，需要写入 ${todo.length}`);
  if (!APPLY || !todo.length) return;
  let ins = 0, upd = 0;
  for (const part of chunks(todo, CHUNK.clip)) {
    const rows = await local.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT text_hash, voice, provider, path, bytes, status::text AS status, error FROM audio_clip
       WHERE text_hash || ' ' || voice = ANY($1::text[])`, part.map((r) => `${r.text_hash} ${r.voice}`));
    const v = buildValues(rows.map((r) => [r.text_hash, r.voice, r.provider, r.path, r.bytes, r.status, r.error]),
      ["::text", "::text", "::text", "::text", "::int", '::"AudioStatus"', "::text"]);
    // audio_clip 的外键指向 audio_text，上一步没登记的文本会被这里的 EXISTS 挡掉
    // updated_at 是 Prisma 的 @updatedAt，数据库端没有默认值也没有触发器，裸 INSERT 必须自己给
    const sql = `INSERT INTO audio_clip (text_hash, voice, provider, path, bytes, status, error, updated_at)
      SELECT t.*, now() FROM (VALUES ${v.sql}) AS t(text_hash, voice, provider, path, bytes, status, error)
      WHERE EXISTS (SELECT 1 FROM audio_text x WHERE x.text_hash = t.text_hash)
      ON CONFLICT (text_hash, voice) DO UPDATE SET provider = EXCLUDED.provider, path = EXCLUDED.path, bytes = EXCLUDED.bytes,
        status = EXCLUDED.status, error = EXCLUDED.error, updated_at = now()
      RETURNING (xmax = 0) AS inserted`;
    const r = await upsert(remote, sql, v.params);
    ins += r.ins; upd += r.upd;
  }
  log(`  → 新增 ${ins}，更新 ${upd}`);
}

/* ---------------- 内置词库 ---------------- */

async function syncBooks(local: Db, remote: Db) {
  const [books, members] = await Promise.all([selectBooks(local), selectBookMembers(local)]);
  const r = await applyBooks(remote, books, members, APPLY);
  log(`wordbook(内置)：本机 ${books.length}，新增 ${r.added}`);
  if (r.gone.length) log(`  ! 线上多出 ${r.gone.length} 本本机已没有的词库：${r.gone.join("、")}。不自动删除（会级联清掉用户的「当前词库」），要删请人工执行 SQL`);
  log(`wordbook_word(内置)：本机 ${r.sourceMembers}，线上 ${r.targetMembers}，写入 ${r.put}，删除 ${r.del}`);
  if (APPLY) log(`  → 词数订正 ${r.fixed} 本`);
}

/* ---------------- 同类词类别 ---------------- */

/** 同类词（需求 3.4 I7）：类别按名字、成员按 (类别名, 拼写)，本机为准增删（规则见 content-sql.ts 的 applyCategories） */
async function syncCategories(local: Db, remote: Db) {
  const [cats, members] = await Promise.all([selectCategories(local), selectCategoryMembers(local)]);
  const r = await applyCategories(remote, cats, members, APPLY);
  log(`word_category：本机 ${cats.length}，新增 ${r.added}，删除 ${r.gone.length}`);
  log(`word_category_member：本机 ${r.sourceMembers}，线上 ${r.targetMembers}，写入 ${r.put}，删除 ${r.del}`);
  if (APPLY && r.put !== r.written) log(`  ! ${r.put - r.written} 条成员线上没有对应拼写，跳过（先同步 word）`);
}

/* ---------------- 入口 ---------------- */

async function main() {
  const target = process.env.TARGET_DATABASE_URL;
  const source = process.env.DATABASE_URL;
  if (!target) throw new Error("请设置 TARGET_DATABASE_URL（线上库地址，通常经 ssh -L 隧道访问）");
  if (!source) throw new Error("请设置 DATABASE_URL（本机库）");
  if (target === source) throw new Error("TARGET_DATABASE_URL 与 DATABASE_URL 相同，拒绝执行");
  const local = new PrismaClient({ datasourceUrl: source });
  const remote = new PrismaClient({ datasourceUrl: target });
  try {
    const [lv, rv] = await Promise.all([migrationCount(local), migrationCount(remote)]);
    if (lv !== rv) throw new Error(`迁移版本不一致：本机 ${lv} 条、线上 ${rv} 条。先对线上跑 prisma migrate deploy，再同步内容`);
    log(APPLY ? "== 实际写入线上库 ==" : "== 只比对，不写入（加 --apply 才真的写）==");
    if (want("word")) await syncWords(local, remote);
    if (want("ai")) for (const t of AI_TABLES) await syncAi(local, remote, t);
    if (want("audio")) await syncAudio(local, remote);
    if (want("books")) await syncBooks(local, remote);
    if (want("categories")) await syncCategories(local, remote);
    log(APPLY
      ? "\n完成。音频文件要另外用 rsync 传到线上的 AUDIO_DIR"
      : "\n以上都没有写入。确认无误后加 --apply 重跑。");
  } finally {
    await local.$disconnect();
    await remote.$disconnect();
  }
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
