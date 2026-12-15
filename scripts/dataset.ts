/**
 * 词条数据包（dataset/）：词条的词典字段、两家厂商的 AI 资料、内置词库、同类词。不含发音音频（太大，按需合成或用 audio:generate 生成）。
 *
 *   npm run dataset:import [-- --dir dataset] [--force]
 *       导入到 DATABASE_URL 指向的库（先 prisma migrate deploy）。一律按业务键写（拼写 / 词库名 / 类别名），
 *       可以导进已经有数据的库：词条与 AI 资料按拼写新增或更新（后台校订过的词条不被覆盖），内置词库与同类词的成员以数据包为准；
 *       不碰任何用户数据。导完把例句、译文与释义登记到 audio_text（登记过的才允许按需合成发音）。
 *       库里记的版本（system_config 的 dataset.version）与数据包一样就跳过，--force 照样导。
 *   npm run dataset:export [-- --dir dataset]
 *       从 DATABASE_URL 指向的库导出（运营方更新数据包用）。导出的词条：有 AI 资料、在内置词库里、在同类词里，或手写 / 后台校订过的；
 *       只在词典里有、没人填过资料的词不导（ECDICT 本身就有）。新概念英语配套词汇是教材的逐课词表，不导出。
 */
import "dotenv/config";
import { promises as fs } from "node:fs";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { PrismaClient } from "@prisma/client";
import {
  AI_TABLES, applyBooks, applyCategories, selectAi, selectBookMembers, selectBooks, selectCategories, selectCategoryMembers,
  selectWords, upsertAi, upsertWords, type AiRow, type WordRow,
} from "./content-sql";
import {
  DATASET_FILES, DATASET_FILE_KEYS, DATASET_FORMAT, DATASET_VERSION_KEY, bySpelling, datasetVersion, fromJsonl, isPrivateBook,
  packBooks, packCategories, parseManifest, sha256, shouldImport, toJsonl, unpackBooks, unpackCategories,
  type BookLine, type CategoryLine, type DatasetFile, type Manifest,
} from "../src/lib/dataset";
import { registerTexts, targetsOfWord, type AudioTarget } from "../src/lib/tts/batch";

const prisma = new PrismaClient();
const cmd = process.argv[2];
const argv = process.argv.slice(3);
const has = (f: string) => argv.includes(`--${f}`);
const arg = (n: string, d: string) => { const i = argv.indexOf(`--${n}`); return i > -1 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : d; };
const DIR = path.resolve(arg("dir", "dataset"));
const since = (t0: number) => `${((Date.now() - t0) / 1000).toFixed(1)} 秒`;
const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`;

async function lastMigration(): Promise<string> {
  const [r] = await prisma.$queryRawUnsafe<Array<{ migration_name: string }>>(
    `SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name DESC LIMIT 1`);
  if (!r) throw new Error("库里还没有建表，先跑 npx prisma migrate deploy");
  return r.migration_name;
}

/* ---------------- 导出 ---------------- */

async function exportDataset() {
  const t0 = Date.now();
  const books = await selectBooks(prisma);
  const shared = books.filter((b) => !isPrivateBook(b.name)).map((b) => b.id);
  const words = bySpelling(await selectWords(prisma, `(
      EXISTS (SELECT 1 FROM word_ai_deepseek a WHERE a.word_id = w.id)
      OR EXISTS (SELECT 1 FROM word_ai_openai a WHERE a.word_id = w.id)
      OR EXISTS (SELECT 1 FROM wordbook_word m WHERE m.word_id = w.id AND m.wordbook_id = ANY($1::text[]))
      OR EXISTS (SELECT 1 FROM word_category_member m WHERE m.word_id = w.id)
      OR w.dict_source IN ('manual', 'admin'))`, [shared]));
  const rows: Record<DatasetFile, unknown[]> = {
    word: words,
    word_ai_deepseek: bySpelling(await selectAi(prisma, "word_ai_deepseek")),
    word_ai_openai: bySpelling(await selectAi(prisma, "word_ai_openai")),
    wordbook: packBooks(books, await selectBookMembers(prisma)),
    word_category: packCategories(await selectCategories(prisma), await selectCategoryMembers(prisma)),
  };
  await fs.mkdir(DIR, { recursive: true });
  const counts = {} as Record<DatasetFile, number>;
  const hashes = {} as Record<DatasetFile, string>;
  for (const k of DATASET_FILE_KEYS) {
    // gzip 头里不写时间，同样的数据导出两次字节相同（仓库里不会因为重新导出而多一份一样的大文件）
    const gz = gzipSync(Buffer.from(toJsonl(rows[k]), "utf8"), { level: 9 });
    await fs.writeFile(path.join(DIR, DATASET_FILES[k]), gz);
    counts[k] = rows[k].length;
    hashes[k] = sha256(gz);
    console.log(`${DATASET_FILES[k].padEnd(28)} ${String(counts[k]).padStart(6)} 行  ${mb(gz.length)}`);
  }
  const manifest: Manifest = { format: DATASET_FORMAT, migration: await lastMigration(), counts, sha256: hashes, version: datasetVersion(hashes) };
  await fs.writeFile(path.join(DIR, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  const skipped = books.length - (rows.wordbook as BookLine[]).length;
  console.log(`完成：版本 ${manifest.version}，迁移 ${manifest.migration}${skipped ? `；不导出的内置词库 ${skipped} 本（教材逐课词表）` : ""}，用时 ${since(t0)}，目录 ${DIR}`);
}

/* ---------------- 导入 ---------------- */

async function readPart<T>(m: Manifest, k: DatasetFile): Promise<T[]> {
  const file = DATASET_FILES[k];
  const gz = await fs.readFile(path.join(DIR, file));
  if (sha256(gz) !== m.sha256[k]) throw new Error(`${file} 的 sha256 与 manifest.json 对不上（文件不完整或被改过）`);
  const rows = fromJsonl<T>(gunzipSync(gz).toString("utf8"), file);
  if (rows.length !== m.counts[k]) throw new Error(`${file} 有 ${rows.length} 行，manifest.json 写的是 ${m.counts[k]} 行`);
  return rows;
}

async function importDataset() {
  const t0 = Date.now();
  const m = parseManifest(JSON.parse(await fs.readFile(path.join(DIR, "manifest.json"), "utf8")));
  const applied = await prisma.$queryRawUnsafe<Array<{ n: bigint }>>(
    `SELECT count(*) n FROM _prisma_migrations WHERE migration_name = $1 AND finished_at IS NOT NULL AND rolled_back_at IS NULL`, m.migration);
  if (!Number(applied[0]?.n)) throw new Error(`库里还没有迁移 ${m.migration}，先跑 npx prisma migrate deploy`);
  const current = (await prisma.systemConfig.findUnique({ where: { key: DATASET_VERSION_KEY } }))?.value;
  if (!shouldImport(current, m.version, has("force"))) { console.log(`数据包 ${m.version} 已导入过，跳过（要重导加 --force）`); return; }
  console.log(`导入数据包 ${m.version}（${DIR}）`);

  const words = await readPart<WordRow>(m, "word");
  let r = await upsertWords(prisma, words);
  console.log(`  word：${words.length} 行，新增 ${r.ins}，更新 ${r.upd}，没变 ${r.skipped}（${since(t0)}）`);
  const ai: Record<string, AiRow[]> = {};
  for (const t of AI_TABLES) {
    ai[t] = await readPart<AiRow>(m, t);
    r = await upsertAi(prisma, t, ai[t]);
    console.log(`  ${t}：${ai[t].length} 行，新增 ${r.ins}，更新 ${r.upd}，没变 ${r.skipped}（${since(t0)}）`);
  }
  const { books, members } = unpackBooks(await readPart<BookLine>(m, "wordbook"));
  const b = await applyBooks(prisma, books, members, true);
  console.log(`  内置词库：${books.length} 本（新增 ${b.added}），成员写入 ${b.put}、删除 ${b.del}${b.gone.length ? `；库里另有 ${b.gone.length} 本数据包里没有的，保留不动` : ""}`);
  const { cats, members: cm } = unpackCategories(await readPart<CategoryLine>(m, "word_category"));
  const c = await applyCategories(prisma, cats, cm, true);
  console.log(`  同类词：${cats.length} 个类别（新增 ${c.added}、删除 ${c.gone.length}），成员写入 ${c.written}、删除 ${c.del}`);

  // 登记发音文本：与 audio:generate --register-only 同一口径（例句、例句译文、核心义；没有 AI 资料的按词典释义）
  const byWord = new Map<string, Array<{ examples?: unknown; core?: string | null }>>();
  for (const t of AI_TABLES) for (const row of ai[t]) {
    const list = byWord.get(row.spelling) ?? [];
    list.push({ examples: row.examples, core: row.core as string | null });
    byWord.set(row.spelling, list);
  }
  const seen = new Set<string>();
  let targets: AudioTarget[] = [], registered = 0;
  for (const w of words) {
    for (const x of targetsOfWord(w.spelling, byWord.get(w.spelling) ?? [], w)) {
      const k = `${x.kind}:${x.text}`;
      if (!seen.has(k)) { seen.add(k); targets.push(x); }
    }
    if (targets.length >= 5000) { await registerTexts(prisma, targets); registered += targets.length; targets = []; }
  }
  await registerTexts(prisma, targets); registered += targets.length;
  console.log(`  发音文本登记：${registered} 条（已有的跳过；音频文件不在数据包里，用到时按需合成）`);

  await prisma.systemConfig.upsert({
    where: { key: DATASET_VERSION_KEY },
    create: { key: DATASET_VERSION_KEY, value: m.version, description: "已导入的词条数据包版本（npm run dataset:import 写入；与 dataset/manifest.json 的 version 相同时跳过导入）" },
    update: { value: m.version },
  });
  console.log(`完成，用时 ${since(t0)}`);
}

(async () => {
  if (cmd === "export") await exportDataset();
  else if (cmd === "import") await importDataset();
  else { console.error("用法：npx tsx scripts/dataset.ts import [--dir dataset] [--force] | export [--dir dataset]"); process.exit(1); }
})().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); }).finally(() => prisma.$disconnect());
