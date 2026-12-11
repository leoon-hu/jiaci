import fs from "node:fs/promises";
import path from "node:path";
import { audioDir } from "@/lib/tts";
import { clipUrlPath, clipRelPath, parseAudioPath } from "@/lib/tts/text";
import { serveAudioFile } from "@/lib/tts/serve-file";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { registerTexts, targetsOfWord } from "@/lib/tts/batch";
import { ApiError, ok, readJson } from "@/lib/api";
import { appendToWordbook, removeFromWordbook } from "@/lib/study";
import { dictUrl } from "@/lib/dict-url";
import { normalizeWord } from "@/lib/words";
import { auditEntry } from "./server";
import { clip } from "./rules";

const conflict = () => new ApiError(409, "记录已变更，请刷新页面后再操作");

export async function editWord(req: Request, [id]: string[], actor: string) {
  if (!id) throw new ApiError(400, "缺少词条编号");
  const b = z.object({ phonetic: z.string().trim().max(200), translation: z.string().trim().min(1).max(16000), version: z.string().datetime().nullable() }).parse(await readJson(req));
  const previous = b.version ? new Date(b.version) : null;
  const updatedAt = new Date(Math.max(Date.now(), (previous?.getTime() ?? 0) + 1));
  const spelling = await prisma.$transaction(async tx => {
    const old = await tx.word.findUnique({ where: { id }, select: {
      spelling: true, phonetic: true, translation: true,
      aiDeepseek: { select: { examples: true, core: true } }, aiOpenai: { select: { examples: true, core: true } },
    } });
    if (!old) throw new ApiError(404, "没有这个词条");
    const changed = await tx.word.updateMany({
      where: { id, dictUpdatedAt: previous },
      data: { phonetic: b.phonetic || null, translation: b.translation, dictSource: "admin", dictUpdatedAt: updatedAt },
    });
    if (!changed.count) throw conflict();
    // 没有 AI 资料的词，中文释义按词典 translation 兜底朗读；新释义要登记过，按需合成接口才放行
    await registerTexts(tx, targetsOfWord(old.spelling, [old.aiDeepseek, old.aiOpenai], { translation: b.translation }));
    await tx.adminLog.create({ data: auditEntry(req, actor, "word.edit", old.spelling, {
      old: { phonetic: old.phonetic, translation: clip(old.translation ?? "") }, new: { phonetic: b.phonetic, translation: clip(b.translation) },
    }) });
    return old.spelling;
  });
  revalidatePath(dictUrl(spelling));
  return ok({ message: "词典字段已保存" });
}

export async function manageBook(req: Request, [id, part]: string[], actor: string) {
  if (!id || (part && part !== "members") || (!part && req.method !== "PATCH")) throw new ApiError(404, "没有这个操作");
  const body = await readJson(req);
  return prisma.$transaction(async tx => {
    const book = await tx.wordbook.findUnique({ where: { id }, select: { name: true, type: true, ownerId: true } });
    if (!book) throw new ApiError(404, "词库不存在");
    if (book.type === "builtin" || !book.ownerId) throw new ApiError(400, "内置词库由站点词表维护");
    if (!part) {
      const b = z.object({ name: z.string().trim().min(1).max(30), previous: z.string() }).parse(body);
      const changed = await tx.wordbook.updateMany({ where: { id, name: b.previous }, data: { name: b.name } });
      if (!changed.count) throw conflict();
      await tx.adminLog.create({ data: auditEntry(req, actor, "book.rename", b.name, { bookId: id, old: book.name, new: b.name }) });
      return ok({ message: "词库名称已保存" });
    }
    if (book.type !== "custom") throw new ApiError(400, "只有自建词库支持增删成员");
    if (req.method === "PATCH") {
      const { spelling } = z.object({ spelling: z.string().trim().min(1).max(100) }).parse(body);
      const word = await tx.word.findUnique({ where: { spelling: normalizeWord(spelling).toLowerCase() }, select: { id: true, spelling: true } });
      if (!word) throw new ApiError(404, "没有找到这个词条");
      const { added } = await appendToWordbook(id, [word.id], tx);
      if (!added.length) return ok({ message: "该词条已在词库中" });
      await tx.adminLog.create({ data: auditEntry(req, actor, "book.add", book.name, { bookId: id, spelling: word.spelling }) });
      return ok({ message: "已添加词条" });
    }
    const { wordId } = z.object({ wordId: z.string().min(1).max(100) }).parse(body);
    const result = await removeFromWordbook(book.ownerId, id, [wordId], tx);
    if (result.removed) await tx.adminLog.create({ data: auditEntry(req, actor, "book.remove", book.name, { bookId: id, wordId, ...result }) });
    return ok({ message: result.removed ? "词条已移出" : "词条已不在词库中" });
  });
}

export async function clearFailedClip(req: Request, [part]: string[], actor: string) {
  if (part !== "failed") throw new ApiError(404, "没有这个操作");
  const b = z.object({ textHash: z.string().min(1).max(100), voice: z.string().min(1).max(200), updatedAt: z.string().datetime() }).parse(await readJson(req));
  await prisma.$transaction(async tx => {
    const changed = await tx.audioClip.deleteMany({ where: { textHash: b.textHash, voice: b.voice, status: "failed", updatedAt: new Date(b.updatedAt) } });
    if (!changed.count) throw conflict();
    await tx.adminLog.create({ data: auditEntry(req, actor, "audio.clear", b.voice, { textHash: b.textHash }) });
  });
  return ok({ message: "已清除失败记录" });
}

/** 管理员可试听已入库的历史音色。只读取现有文件，查看不会发起新的合成。 */
export async function previewAudio(req: Request, [part]: string[]) {
  if (part !== "preview") throw new ApiError(404, "没有这个操作");
  const params = new URL(req.url).searchParams;
  const textHash = params.get("hash") ?? "", voice = params.get("voice") ?? "";
  const clip = await prisma.audioClip.findUnique({ where: { textHash_voice: { textHash, voice } }, include: { text: true } });
  if (!clip || clip.status !== "ok") throw new ApiError(404, "这条音频不可试听");
  const { kind, text } = clip.text;
  if (!parseAudioPath(clipUrlPath(kind, voice, text).split("/"))) throw new ApiError(404, "音频文件名无效");
  const file = path.join(audioDir(), clipRelPath(kind, voice, text));
  const st = await fs.stat(file).catch(() => null);
  if (!st?.isFile()) throw new ApiError(404, "未找到音频文件");
  return serveAudioFile(req, file, st.size, st.mtimeMs, "private, no-store");
}
