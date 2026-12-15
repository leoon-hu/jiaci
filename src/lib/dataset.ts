/**
 * 词条数据包：仓库里的 dataset/ 目录，装着词条（词典字段）、两家厂商的 AI 资料、内置词库与同类词，
 * 自己部署时 `npm run dataset:import` 一次导入（Docker 启动时自动导），运营方用 `npm run dataset:export` 从库里导出。
 * 读写库的部分在 scripts/dataset.ts 与 scripts/content-sql.ts；这里是纯函数（tests/dataset.test.ts）。
 *
 * 文件都是 gzip 压缩的 JSON Lines（一行一条），按拼写 / 顺序排好，同样的数据导出两次字节相同（gzip 头里不写时间）。
 * manifest.json 记格式版本、导出时库里最后一条迁移、各文件的行数与 sha256，以及由这些 sha256 算出的数据包版本号：
 * 导入成功后把版本号写进 system_config 的 dataset.version，下次版本没变就跳过。
 */
import { createHash } from "node:crypto";

export const DATASET_FORMAT = 1;

export const DATASET_FILES = {
  word: "word.jsonl.gz",
  word_ai_deepseek: "word_ai_deepseek.jsonl.gz",
  word_ai_openai: "word_ai_openai.jsonl.gz",
  wordbook: "wordbook.jsonl.gz",
  word_category: "word_category.jsonl.gz",
} as const;
export type DatasetFile = keyof typeof DATASET_FILES;
export const DATASET_FILE_KEYS = Object.keys(DATASET_FILES) as DatasetFile[];

/** 导入成功后记版本号的配置键 */
export const DATASET_VERSION_KEY = "dataset.version";

/**
 * 不随数据包分发的内置词库：新概念英语配套词汇是教材的逐课生词，属于教材内容，
 * 只在运营方本机有词表文件、构建出来的部署里才有这几本。
 */
export function isPrivateBook(name: string): boolean {
  return name.startsWith("新概念英语");
}

export function toJsonl(rows: unknown[]): string {
  return rows.map((r) => JSON.stringify(r)).join("\n") + (rows.length ? "\n" : "");
}

export function fromJsonl<T>(text: string, file = "数据"): T[] {
  const out: T[] = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    try { out.push(JSON.parse(line) as T); }
    catch { throw new Error(`${file} 第 ${i + 1} 行不是合法的 JSON`); }
  }
  return out;
}

/** 按拼写排序：用码点比较，不受数据库排序规则（collation）影响，两个库导出来顺序一样 */
export function bySpelling<T extends { spelling: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => (a.spelling < b.spelling ? -1 : a.spelling > b.spelling ? 1 : 0));
}

export const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");

/** 数据包版本号：各文件 sha256 按文件名排好再算一次，取前 16 位 */
export function datasetVersion(hashes: Partial<Record<string, string>>): string {
  const lines = Object.keys(hashes).sort().map((k) => `${k}:${hashes[k]}`).join("\n");
  return sha256(`format:${DATASET_FORMAT}\n${lines}`).slice(0, 16);
}

export type Manifest = {
  format: number;
  /** 导出时库里最后一条已应用的迁移：导入前要求目标库也有这一条（表结构对得上） */
  migration: string;
  counts: Record<DatasetFile, number>;
  sha256: Record<DatasetFile, string>;
  version: string;
};

export function parseManifest(raw: unknown): Manifest {
  const m = raw as Partial<Manifest> | null;
  if (!m || typeof m !== "object") throw new Error("manifest.json 格式不对");
  if (m.format !== DATASET_FORMAT) throw new Error(`数据包格式是 ${String(m.format)}，这一版程序只认 ${DATASET_FORMAT}，请更新代码或重新导出`);
  if (typeof m.migration !== "string" || !m.migration) throw new Error("manifest.json 缺 migration");
  if (typeof m.version !== "string" || !m.version) throw new Error("manifest.json 缺 version");
  for (const k of DATASET_FILE_KEYS) {
    if (typeof m.sha256?.[k] !== "string") throw new Error(`manifest.json 缺 ${k} 的 sha256`);
    if (typeof m.counts?.[k] !== "number") throw new Error(`manifest.json 缺 ${k} 的行数`);
  }
  if (datasetVersion(m.sha256!) !== m.version) throw new Error("manifest.json 里的 version 与各文件的 sha256 对不上");
  return m as Manifest;
}

/** 要不要导入：库里记的版本与数据包一样就跳过（--force 照样导） */
export function shouldImport(current: string | null | undefined, version: string, force = false): boolean {
  return force || current !== version;
}

/* ---------------- 内置词库与同类词：一行一本 / 一个类别，成员按顺序列出 ---------------- */

type Group = { id: string; name: string; sort_order: number };
type BookMemberRow = { name: string; spelling: string; sort_order: number };
type CategoryMemberRow = BookMemberRow & { gloss: string | null };

export type BookLine = Group & { words: string[] };
/** 成员带指定释义的写成 [拼写, 释义]（lists/同类词.tsv 的「词=释义」），否则只写拼写 */
export type CategoryLine = Group & { words: Array<string | [string, string]> };

function grouped<M extends { name: string; sort_order: number }>(members: M[]): Map<string, M[]> {
  const by = new Map<string, M[]>();
  for (const m of members) {
    const list = by.get(m.name);
    if (list) list.push(m); else by.set(m.name, [m]);
  }
  for (const list of by.values()) list.sort((a, b) => a.sort_order - b.sort_order);
  return by;
}
const byOrder = <G extends Group>(gs: G[]) => [...gs].sort((a, b) => a.sort_order - b.sort_order || (a.name < b.name ? -1 : 1));

/** 内置词库打包：去掉不分发的（isPrivateBook），成员按 sort_order 排成数组 */
export function packBooks(books: Group[], members: BookMemberRow[]): BookLine[] {
  const by = grouped(members);
  return byOrder(books).filter((b) => !isPrivateBook(b.name))
    .map((b) => ({ id: b.id, name: b.name, sort_order: b.sort_order, words: (by.get(b.name) ?? []).map((m) => m.spelling) }));
}

/** 解包：成员的 sort_order 按数组下标从 0 排 */
export function unpackBooks(lines: BookLine[]): { books: Group[]; members: BookMemberRow[] } {
  const books = lines.filter((b) => !isPrivateBook(b.name));
  return {
    books: books.map(({ id, name, sort_order }) => ({ id, name, sort_order })),
    members: books.flatMap((b) => b.words.map((spelling, i) => ({ name: b.name, spelling, sort_order: i }))),
  };
}

export function packCategories(cats: Group[], members: CategoryMemberRow[]): CategoryLine[] {
  const by = grouped(members);
  return byOrder(cats).map((c) => ({
    id: c.id, name: c.name, sort_order: c.sort_order,
    words: (by.get(c.name) ?? []).map((m): string | [string, string] => (m.gloss ? [m.spelling, m.gloss] : m.spelling)),
  }));
}

export function unpackCategories(lines: CategoryLine[]): { cats: Group[]; members: CategoryMemberRow[] } {
  return {
    cats: lines.map(({ id, name, sort_order }) => ({ id, name, sort_order })),
    members: lines.flatMap((c) => c.words.map((w, i) => (typeof w === "string"
      ? { name: c.name, spelling: w, sort_order: i, gloss: null }
      : { name: c.name, spelling: w[0], sort_order: i, gloss: w[1] }))),
  };
}
