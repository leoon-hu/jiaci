import { describe, expect, it } from "vitest";
import {
  DATASET_FILE_KEYS, DATASET_FORMAT, bySpelling, datasetVersion, fromJsonl, isPrivateBook, packBooks, packCategories,
  parseManifest, sha256, shouldImport, toJsonl, unpackBooks, unpackCategories,
} from "../src/lib/dataset";

const hashes = Object.fromEntries(DATASET_FILE_KEYS.map((k) => [k, sha256(k)]));
const counts = Object.fromEntries(DATASET_FILE_KEYS.map((k) => [k, 1]));
const manifest = () => ({ format: DATASET_FORMAT, migration: "20261212090000_admin_account", counts: { ...counts }, sha256: { ...hashes }, version: datasetVersion(hashes) });

describe("数据包：JSON Lines", () => {
  it("往返一致，空数组是空串", () => {
    const rows = [{ spelling: "a", tags: ["cet4"] }, { spelling: "give up", core: null }];
    expect(fromJsonl(toJsonl(rows))).toEqual(rows);
    expect(toJsonl([])).toBe("");
    expect(fromJsonl("")).toEqual([]);
  });
  it("坏行报出文件与行号", () => {
    expect(() => fromJsonl('{"a":1}\n{oops\n', "word.jsonl.gz")).toThrow("word.jsonl.gz 第 2 行");
  });
  it("按码点排序，与数据库排序规则无关", () => {
    expect(bySpelling([{ spelling: "b" }, { spelling: "a b" }, { spelling: "a" }, { spelling: "a-b" }]).map((r) => r.spelling))
      .toEqual(["a", "a b", "a-b", "b"]);
  });
});

describe("数据包：版本号与 manifest", () => {
  it("版本号与文件名顺序无关、任何一个文件变了就变", () => {
    const reversed = Object.fromEntries(Object.entries(hashes).reverse());
    expect(datasetVersion(reversed)).toBe(datasetVersion(hashes));
    expect(datasetVersion({ ...hashes, word: sha256("x") })).not.toBe(datasetVersion(hashes));
    expect(datasetVersion(hashes)).toMatch(/^[0-9a-f]{16}$/);
  });
  it("合格的 manifest 原样返回", () => {
    expect(parseManifest(manifest()).version).toBe(datasetVersion(hashes));
  });
  it("格式版本不对、缺文件、版本号对不上都拒绝", () => {
    expect(() => parseManifest({ ...manifest(), format: 2 })).toThrow("格式");
    const m = manifest();
    delete (m.sha256 as Record<string, string>).word_category;
    expect(() => parseManifest(m)).toThrow("word_category");
    expect(() => parseManifest({ ...manifest(), version: "0000000000000000" })).toThrow("对不上");
    expect(() => parseManifest({ ...manifest(), migration: "" })).toThrow("migration");
    expect(() => parseManifest(null)).toThrow();
  });
  it("库里记的版本一样就跳过，--force 照样导", () => {
    expect(shouldImport(null, "v1")).toBe(true);
    expect(shouldImport("v0", "v1")).toBe(true);
    expect(shouldImport("v1", "v1")).toBe(false);
    expect(shouldImport("v1", "v1", true)).toBe(true);
  });
});

describe("数据包：内置词库与同类词", () => {
  const books = [
    { id: "b2", name: "高频进阶", sort_order: 1 },
    { id: "nce", name: "新概念英语第 1 册配套词汇", sort_order: 5 },
    { id: "b1", name: "高频核心", sort_order: 0 },
  ];
  const members = [
    { name: "高频核心", spelling: "the", sort_order: 1 },
    { name: "高频核心", spelling: "be", sort_order: 0 },
    { name: "高频进阶", spelling: "abandon", sort_order: 0 },
    { name: "新概念英语第 1 册配套词汇", spelling: "excuse", sort_order: 0 },
  ];

  it("教材的逐课词表不分发", () => {
    expect(isPrivateBook("新概念英语第 3 册配套词汇")).toBe(true);
    expect(isPrivateBook("高频核心")).toBe(false);
  });
  it("打包按词库顺序、成员按 sort_order，去掉新概念", () => {
    expect(packBooks(books, members)).toEqual([
      { id: "b1", name: "高频核心", sort_order: 0, words: ["be", "the"] },
      { id: "b2", name: "高频进阶", sort_order: 1, words: ["abandon"] },
    ]);
  });
  it("解包的成员顺序从 0 起按数组下标；混进来的新概念也不导", () => {
    const lines = [...packBooks(books, members), { id: "x", name: "新概念英语第 2 册配套词汇", sort_order: 9, words: ["a"] }];
    const { books: b, members: m } = unpackBooks(lines);
    expect(b.map((x) => x.name)).toEqual(["高频核心", "高频进阶"]);
    expect(m).toEqual([
      { name: "高频核心", spelling: "be", sort_order: 0 },
      { name: "高频核心", spelling: "the", sort_order: 1 },
      { name: "高频进阶", spelling: "abandon", sort_order: 0 },
    ]);
  });
  it("同类词：指定了释义的写成 [拼写, 释义]，往返一致", () => {
    const cats = [{ id: "c1", name: "法律职业", sort_order: 0 }];
    const cm = [
      { name: "法律职业", spelling: "judge", sort_order: 1, gloss: "法官" },
      { name: "法律职业", spelling: "lawyer", sort_order: 0, gloss: null },
    ];
    const packed = packCategories(cats, cm);
    expect(packed).toEqual([{ id: "c1", name: "法律职业", sort_order: 0, words: ["lawyer", ["judge", "法官"]] }]);
    expect(unpackCategories(packed)).toEqual({ cats, members: [
      { name: "法律职业", spelling: "lawyer", sort_order: 0, gloss: null },
      { name: "法律职业", spelling: "judge", sort_order: 1, gloss: "法官" },
    ] });
  });
});
