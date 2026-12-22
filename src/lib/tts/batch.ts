/**
 * 批量生成用的公共逻辑（运营脚本 ai:fill / audio:generate 共用）：文本 → 音色、按并发生成；文本与登记在 ./register.ts。
 */
import type { PrismaClient } from "@prisma/client";
import { ensureClip, type TtsConfig } from "./index";
import { registerTexts, targetsOfWord, type AudioTarget } from "./register";
import { VOICE_KEYS, type VoiceKey } from "./text";

export { registerTexts, targetsOfWord, type AudioTarget };
export type AudioJob = AudioTarget & { voice: string };

/**
 * 文本 → 要生成的音色：单词四种都生成，例句只生成 batchVoices（或指定的 only），中文释义只有中文音色一种；
 * 例句译文只在 translations = true 时生成（不生成也已登记，用户跑步时按需合成）
 */
export function jobsOf(cfg: TtsConfig, targets: AudioTarget[], only?: VoiceKey[], translations = false): AudioJob[] {
  const jobs: AudioJob[] = [];
  for (const t of targets) {
    if (t.translation && !translations) continue;
    if (t.kind === "definition") { jobs.push({ ...t, voice: cfg.defVoice }); continue; }
    const keys = t.kind === "word" ? [...VOICE_KEYS] : (only ?? cfg.batchVoices);
    for (const k of keys) jobs.push({ ...t, voice: cfg.voices[k] });
  }
  return jobs;
}

export type GenStats = { done: number; created: number; skipped: number; failed: number; bytes: number; errors: string[] };

/** 生成一批音频（已有文件的跳过），并发 concurrency；onEach 用于打印进度 */
export async function generateClips(cfg: TtsConfig, jobs: AudioJob[], db: PrismaClient, concurrency = cfg.concurrency, onEach?: (j: AudioJob, r: { created: boolean; bytes: number } | Error) => void): Promise<GenStats> {
  const st: GenStats = { done: 0, created: 0, skipped: 0, failed: 0, bytes: 0, errors: [] };
  let i = 0;
  const worker = async () => {
    while (i < jobs.length) {
      const j = jobs[i++];
      try {
        const r = await ensureClip(cfg, j.kind, j.text, j.voice, db);
        st.done++; if (r.created) { st.created++; st.bytes += r.bytes; } else st.skipped++;
        onEach?.(j, r);
      } catch (e) {
        st.failed++; st.errors.push(`${j.voice} ${j.kind === "word" ? j.text : j.text.slice(0, 40)}：${(e as Error).message}`);
        onEach?.(j, e as Error);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, jobs.length)) }, worker));
  return st;
}
