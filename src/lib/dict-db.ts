import { PrismaClient } from "@prisma/client";
import { prisma } from "./db";
import { inflectionOf, mergeDictRows, wordCreateData, type DictFields, type DictRow } from "./dict";
import { registerTexts, targetsOfWord } from "./tts/register";

/** 按小写拼写批量查 dict_entry，大小写变体合并后返回可写入 word 表的词典字段 */
export async function lookupDictFields(spellings: string[], db: PrismaClient = prisma): Promise<Map<string, DictFields>> {
  const out = new Map<string, DictFields>();
  if (!spellings.length) return out;
  const rows = await db.dictEntry.findMany({ where: { spelling: { in: spellings } }, select: { word: true, spelling: true, phonetic: true, definition: true, translation: true, collins: true, oxford: true, tag: true, bnc: true, frq: true, exchange: true } });
  const groups = new Map<string, DictRow[]>();
  for (const r of rows) (groups.get(r.spelling) ?? groups.set(r.spelling, []).get(r.spelling)!).push(r);
  for (const [spelling, g] of groups) out.set(spelling, mergeDictRows(g));
  return out;
}

/** 词典里这些拼写各自写着的原形（exchange 的 0:，plumes → plume，小写）；不是变形的不在结果里。有小写那行就只看它 */
export async function dictLemmas(spellings: string[], db: PrismaClient = prisma): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!spellings.length) return out;
  const rows = await db.dictEntry.findMany({ where: { spelling: { in: spellings } }, select: { word: true, spelling: true, exchange: true } });
  rows.sort((a, b) => Number(b.word === b.spelling) - Number(a.word === a.spelling));
  const seen = new Set<string>();
  for (const r of rows) {
    if (seen.has(r.spelling)) continue;
    seen.add(r.spelling);
    const base = inflectionOf(r);
    if (base) out.set(r.spelling, base.toLowerCase());
  }
  return out;
}

/**
 * 批量建词条（导入 / 手动添加 / 收藏共用）：词表里已有的跳过，新建的带上词典字段，不调用 AI。
 * 没有 AI 资料的词，中文释义按词典第一条朗读，要登记进 audio_text 按需合成接口才放行——
 * 不登记的话列表退到浏览器嗓子、跑步模式直接跳过这段。按库里的 translation 登记（后台可能校订过），已有的词也顺带补上。
 */
export async function createWords(spellings: string[]) {
  if (!spellings.length) return;
  const dict = await lookupDictFields(spellings);
  await prisma.word.createMany({ data: spellings.map((s) => wordCreateData(s, dict.get(s))), skipDuplicates: true });
  const bare = await prisma.word.findMany({ where: { spelling: { in: spellings }, aiDeepseek: null, aiOpenai: null }, select: { spelling: true, translation: true } });
  await registerTexts(prisma, bare.flatMap((w) => targetsOfWord(w.spelling, [], w)).filter((t) => t.kind === "definition"));
}

/** 取词条，没有则新建（见 createWords）；并发下另一个请求刚插入了同一拼写也不会报错，读回那一行（审计 F179） */
export async function getOrCreateWord(spelling: string) {
  const found = await prisma.word.findUnique({ where: { spelling } });
  if (found) return found;
  await createWords([spelling]);
  const created = await prisma.word.findUnique({ where: { spelling } });
  if (!created) throw new Error(`建词失败：${spelling}`);
  return created;
}

/**
 * 详情页用：优先取 word 行；词表里没有就用 dict_entry 合成一个「虚拟词条」（id 为空，没有个人记录），
 * 读接口不再往全局共享的 word 表写行（审计 F011）。词典也没有收录时返回 null。
 */
export async function findWordOrDict(spelling: string) {
  const found = await prisma.word.findUnique({ where: { spelling } });
  if (found) return found;
  const dict = (await lookupDictFields([spelling])).get(spelling);
  return dict ? { id: "", ...wordCreateData(spelling, dict) } : null;
}

/** 备注 / 反馈用：只给词表或词典里有的词建行，挡住用任意合法拼写灌全局词表（审计 F011） */
export async function getOrCreateKnownWord(spelling: string) {
  const found = await prisma.word.findUnique({ where: { spelling } });
  if (found) return found;
  const dict = (await lookupDictFields([spelling])).get(spelling);
  return dict ? getOrCreateWord(spelling) : null;
}
