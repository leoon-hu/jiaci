import { z } from "zod";
import { withUser, ok, readJson, ApiError, type Params } from "@/lib/api";
import { LONG_TX, prisma } from "@/lib/db";
import { getCurrentWordbookId, ownProgressOf, wordbookProgress, lockWordbookMembers, wordsOnlyIn } from "@/lib/study";

async function ownedOrBuiltin(userId: string, id: string) {
  const book = await prisma.wordbook.findFirst({ where: { id, OR: [{ type: "builtin" }, { ownerId: userId }] } });
  if (!book) throw new ApiError(404, "词库不存在");
  return book;
}

export const GET = withUser(async (_req, ctx: Params<{ id: string }>, user) => {
  const { id } = await ctx.params;
  const book = await ownedOrBuiltin(user.id, id);
  const [p, currentId, ownProgress] = await Promise.all([wordbookProgress(user.id, id), getCurrentWordbookId(user.id), ownProgressOf(user.id, id)]);
  return ok({ id: book.id, name: book.name, type: book.type, wordCount: book.wordCount, learned: p.learned, mastered: p.mastered, isCurrent: currentId === id, ownProgress });
});

/**
 * 词库的个人设置（需求 3.3.6）：目前只有「独立进度」开关。只改「读写哪一套进度」，
 * 两套记录都保留——开了独立进度这本从零开始，关掉又回到全局那套，来回切换互不影响
 */
export const PATCH = withUser(async (req, ctx: Params<{ id: string }>, user) => {
  const { id } = await ctx.params;
  await ownedOrBuiltin(user.id, id);
  const { ownProgress } = z.object({ ownProgress: z.boolean() }).parse(await readJson(req));
  await prisma.userWordbookSetting.upsert({
    where: { userId_wordbookId: { userId: user.id, wordbookId: id } },
    create: { userId: user.id, wordbookId: id, ownProgress },
    update: { ownProgress },
  });
  return ok({ ownProgress });
});

/** 删除导入 / 自建词库：该词库独有单词的学习记录，以及这本的独立进度（scope = 词库 id）一并删除（需求 3.3.1） */
export const DELETE = withUser(async (_req, ctx: Params<{ id: string }>, user) => {
  const { id } = await ctx.params;
  return prisma.$transaction(async tx => {
    const book = await tx.wordbook.findFirst({ where: { id, ownerId: user.id }, select: { id: true } });
    if (!book) throw new ApiError(404, "词库不存在或不可删除");
    await lockWordbookMembers(tx, id);
    const members = await tx.wordbookWord.findMany({ where: { wordbookId: id }, select: { wordId: true } });
    const onlyHere = await wordsOnlyIn(user.id, id, members.map(m => m.wordId), tx);
    const mine = { userId: user.id, OR: [{ wordId: { in: onlyHere } }, { scope: id }] };
    await tx.userWordProgress.deleteMany({ where: mine });
    await tx.userWordNote.deleteMany({ where: { userId: user.id, wordId: { in: onlyHere } } });
    await tx.studyLog.deleteMany({ where: mine });
    await tx.userCurrentWordbook.deleteMany({ where: { userId: user.id, wordbookId: id } });
    const deleted = await tx.wordbook.deleteMany({ where: { id, ownerId: user.id } });
    if (!deleted.count) throw new ApiError(404, "词库不存在或不可删除");
    return ok({ deleted: true, clearedWords: onlyHere.length });
  }, LONG_TX);
});
