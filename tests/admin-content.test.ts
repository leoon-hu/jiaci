import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearFailedClip, editWord, manageBook } from "@/lib/admin/content-actions";

const tx = vi.hoisted(() => ({
  word: { findUnique: vi.fn(), updateMany: vi.fn() },
  wordbook: { findUnique: vi.fn(), updateMany: vi.fn() },
  audioClip: { deleteMany: vi.fn() },
  audioText: { createMany: vi.fn() },
  adminLog: { create: vi.fn() },
}));
vi.mock("@/lib/db", () => ({ prisma: { $transaction: (run: (client: typeof tx) => unknown) => run(tx) } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const actor = "operator@example.com";
const version = "2026-12-11T09:00:00.000Z";
function request(body: Record<string, unknown>, method = "PATCH") {
  return new Request("http://localhost/", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}
beforeEach(() => vi.resetAllMocks());

describe("后台内容编辑", () => {
  it("旧版词条不能覆盖新校订，也不产生成功审计", async () => {
    tx.word.findUnique.mockResolvedValue({ spelling: "garden", phonetic: null, translation: "花园" });
    tx.word.updateMany.mockResolvedValue({ count: 0 });
    await expect(editWord(request({ phonetic: "", translation: "园地", version }), ["word-id"], actor)).rejects.toMatchObject({ status: 409 });
    expect(tx.word.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "word-id", dictUpdatedAt: new Date(version) } }));
    expect(tx.adminLog.create).not.toHaveBeenCalled();
  });
  it("没有 AI 资料的词改了释义，新释义登记进音频文本，按需合成才放行", async () => {
    tx.word.findUnique.mockResolvedValue({ spelling: "garden", phonetic: null, translation: "n. 花园", aiDeepseek: null, aiOpenai: null });
    tx.word.updateMany.mockResolvedValue({ count: 1 });
    await editWord(request({ phonetic: "", translation: "n. 园地；菜园", version }), ["word-id"], actor);
    const { data } = tx.audioText.createMany.mock.calls[0][0] as { data: Array<{ kind: string; text: string }> };
    expect(data.map(({ kind, text }) => ({ kind, text }))).toEqual([{ kind: "word", text: "garden" }, { kind: "definition", text: "园地" }]);
    expect(tx.adminLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: "word.edit" }) });
  });
  it("改名写入时按原名核对，并将操作者与词库编号写进审计", async () => {
    tx.wordbook.findUnique.mockResolvedValue({ name: "旧名", type: "custom", ownerId: "user" });
    tx.wordbook.updateMany.mockResolvedValue({ count: 1 });
    await manageBook(request({ name: "新名", previous: "旧名" }), ["book"], actor);
    expect(tx.wordbook.updateMany).toHaveBeenCalledWith({ where: { id: "book", name: "旧名" }, data: { name: "新名" } });
    expect(tx.adminLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: "book.rename", actor, detail: { bookId: "book", old: "旧名", new: "新名" } }) });
  });
  it("内置词库名称和成员均由站点词表维护", async () => {
    tx.wordbook.findUnique.mockResolvedValue({ name: "内置", type: "builtin", ownerId: null });
    for (const args of [["book"], ["book", "members"]]) {
      await expect(manageBook(request({ name: "新名" }), args, actor)).rejects.toMatchObject({ status: 400 });
    }
    expect(tx.wordbook.updateMany).not.toHaveBeenCalled();
  });
  it("只清除管理员看到的那次失败，保留随后重新合成的记录", async () => {
    tx.audioClip.deleteMany.mockResolvedValue({ count: 0 });
    await expect(clearFailedClip(request({ textHash: "hash", voice: "voice", updatedAt: version }, "DELETE"), ["failed"], actor)).rejects.toMatchObject({ status: 409 });
    expect(tx.audioClip.deleteMany).toHaveBeenCalledWith({ where: { textHash: "hash", voice: "voice", status: "failed", updatedAt: new Date(version) } });
    expect(tx.adminLog.create).not.toHaveBeenCalled();
  });
});
