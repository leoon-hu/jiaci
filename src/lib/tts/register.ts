/**
 * 登记允许合成的文本：一词要朗读哪些文本、写进 audio_text。
 * 单独一个文件、不引合成引擎——建词条（dict-db.ts）也要用，公开词条页与搜索都引 dict-db，别把 msedge-tts 带进去。
 */
import type { Prisma } from "@prisma/client";
import { AiExamplesSchema, parseAi } from "../ai/schema";
import { wordCore } from "../word-view";
import { normalizeText, textHash, type AudioKind } from "./text";

/**
 * 要朗读的一段文本。translation = 例句的中文译文：跑步模式读完英文例句接着读它（需求 3.2.6），
 * 与中文释义同一种音频（definition 类型、中文音色），只是量大（每词三五句），批量生成时默认不带
 */
export type AudioTarget = { kind: AudioKind; text: string; translation?: boolean };

/**
 * 一词要朗读的文本：拼写 + 各厂商行的例句（examples[].en）与其译文（examples[].zh）+ 中文释义，各自去重。
 * 释义按 wordCore 的口径取，与列表行显示的 def 完全一致：各厂商的 core 都生成一份（用户可以切「词条资料来源」，
 * 挑中哪家就播哪家的），一家都没有时才用词典 translation 的第一段兜底。
 */
export function targetsOfWord(
  spelling: string,
  aiRows: Array<{ examples?: unknown; core?: string | null } | null | undefined>,
  dict?: { translation?: string | null } | null,
): AudioTarget[] {
  const out: AudioTarget[] = [{ kind: "word", text: normalizeText(spelling) }];
  const seen = new Set<string>();
  const defs = new Set<string>();
  for (const r of aiRows) {
    for (const e of parseAi(AiExamplesSchema, r?.examples) ?? []) {
      const t = normalizeText(e.en);
      if (t && !seen.has(t)) { seen.add(t); out.push({ kind: "sentence", text: t }); }
      const zh = normalizeText(e.zh);
      if (zh && !defs.has(zh)) { defs.add(zh); out.push({ kind: "definition", text: zh, translation: true }); }
    }
    const core = normalizeText(r?.core ?? "");
    if (core && !defs.has(core)) { defs.add(core); out.push({ kind: "definition", text: core }); }
  }
  if (!defs.size) {
    const fallback = normalizeText(wordCore({ translation: dict?.translation ?? null }).def ?? "");
    if (fallback) out.push({ kind: "definition", text: fallback });
  }
  return out;
}

/** 登记到 audio_text（已有的跳过）：只有登记过的例句才允许按需合成 */
export async function registerTexts(db: Prisma.TransactionClient, targets: AudioTarget[]) {
  if (!targets.length) return;
  await db.audioText.createMany({ data: targets.map((t) => ({ textHash: textHash(t.text), kind: t.kind, text: t.text })), skipDuplicates: true });
}
