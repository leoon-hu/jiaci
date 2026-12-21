import { randomUUID } from "node:crypto";
import { lstatSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ActivationConfig } from "./activation";
import type { exportActivation } from "./activation-export";

// 最新的完整 UTC 访问日，留出随后一整天核对学习事件。
export function matureDay(now: number) {
  const day = 86400000;
  const end = Math.floor(now / day) * day - day;
  return { start: end - day, end };
}

export function publishDaily(cfg: ActivationConfig, data: Awaited<ReturnType<typeof exportActivation>>) {
  const root = dirname(cfg.dbPath);
  const current = join(root, "daily.json"), lock = join(root, "daily.lock");
  const temp = join(root, "daily-" + randomUUID() + ".tmp");
  const { site, sourceId, windowHours } = cfg.plan;
  const check = (v: typeof data) => {
    const p = v.payload;
    if (p.site !== site || p.sourceId !== sourceId || p.windowHours !== windowHours ||
        !p.complete || cfg.sign(p) !== v.signature) throw Error("统计范围或签名不符");
  };
  check(data);
  writeFileSync(lock, String(process.pid), { flag: "wx", mode: 0o600 });
  try {
    const info = lstatSync(current, { throwIfNoEntry: false });
    if (info) {
      if (!info.isFile() || info.nlink !== 1 || info.size > 48 * 1024 * 1024 || (info.mode & 0o077))
        throw Error("请检查统计文件");
      const old = JSON.parse(readFileSync(current, "utf8"));
      check(old);
      if (old.payload.observedAt > data.payload.observedAt || old.payload.endAt > data.payload.endAt)
        throw Error("已有更新的统计记录");
    }
    writeFileSync(temp, JSON.stringify(data) + "\n", { flag: "wx", mode: 0o600, flush: true });
    try { renameSync(temp, current); }
    catch (error) { unlinkSync(temp); throw error; }
  } finally { unlinkSync(lock); }
}
