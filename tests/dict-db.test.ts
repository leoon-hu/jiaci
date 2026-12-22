import { beforeEach, describe, expect, it, vi } from "vitest";
import { createWords, getOrCreateWord } from "@/lib/dict-db";
import { textHash } from "@/lib/tts/text";

const db = vi.hoisted(() => ({
  dictEntry: { findMany: vi.fn() },
  word: { findUnique: vi.fn(), findMany: vi.fn(), createMany: vi.fn() },
  audioText: { createMany: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ prisma: db }));
beforeEach(() => { vi.resetAllMocks(); db.dictEntry.findMany.mockResolvedValue([]); });

describe("建词条时登记词典释义", () => {
  it("没有 AI 资料的词把词典第一条释义登记进 audio_text；没有释义的词不登记", async () => {
    db.word.findMany.mockResolvedValue([{ spelling: "fine arts", translation: "美术" }, { spelling: "corn box", translation: null }]);
    await createWords(["fine arts", "corn box"]);
    expect(db.word.createMany).toHaveBeenCalledWith(expect.objectContaining({ skipDuplicates: true }));
    // 只挑两家都没有资料的词：有 AI 资料的读核心义，不读词典释义
    expect(db.word.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { spelling: { in: ["fine arts", "corn box"] }, aiDeepseek: null, aiOpenai: null } }));
    expect(db.audioText.createMany).toHaveBeenCalledWith({ data: [{ textHash: textHash("美术"), kind: "definition", text: "美术" }], skipDuplicates: true });
  });
  it("收藏一个新词同样登记，并读回建好的那一行", async () => {
    const row = { id: "w1", spelling: "fine arts", translation: "美术" };
    db.word.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(row);
    db.word.findMany.mockResolvedValue([row]);
    await expect(getOrCreateWord("fine arts")).resolves.toBe(row);
    expect(db.audioText.createMany).toHaveBeenCalledTimes(1);
  });
  it("词表里已有的词直接返回，不写库", async () => {
    db.word.findUnique.mockResolvedValue({ id: "w1", spelling: "abandon" });
    await getOrCreateWord("abandon");
    expect(db.word.createMany).not.toHaveBeenCalled();
    expect(db.audioText.createMany).not.toHaveBeenCalled();
  });
});
