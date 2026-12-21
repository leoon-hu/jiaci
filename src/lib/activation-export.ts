import type { PrismaClient } from "@prisma/client";
import { readVisits, type ActivationConfig } from "./activation";

const iso = (time: number) => new Date(time).toISOString();
const day = 86400000;

interface Coverage {
  start: number;
  end: number;
  complete: boolean;
}

// 服务端用注册时刻筛出候选，再按脱敏标识核对。只为成功关联、未注销的账号读取第一条学习打分。
export async function exportActivation(cfg: ActivationConfig, db: Pick<PrismaClient, "user">,
  { start, end, complete }: Coverage) {
  const observed = Date.now();
  if (!(start < end && end <= observed && start >= observed - 30 * day && end - start <= 7 * day))
    throw Error("请在最近 30 天内选择已结束且不超过 7 天的访问窗口");
  const rows = await readVisits(cfg, start, end);
  if (!rows.length || rows.length > 50000) throw Error("访问为空或过多，无法核实");
  const events = [];
  const pending = new Map<string, { registered: number; deadline: number }>();
  for (const row of rows) {
    const { session, at, path, origin, campaign, account, registered } = row;
    events.push({ type: "visit", session, at: iso(at), path, origin, ...(campaign ? { campaign } : {}) });
    if (!account || !registered || registered > observed) continue;
    events.push({ type: "register", session, account, at: iso(registered) });
    pending.set(account, { registered, deadline: Math.min(observed, at + day) });
  }
  const times = [...new Set([...pending.values()].map(r => r.registered))];
  for (let i = 0; i < times.length; i += 500) {
    const users = await db.user.findMany({
      where: { deletedAt: null, createdAt: { in: times.slice(i, i + 500).map(t => new Date(t)) } },
      select: { id: true, createdAt: true },
    });
    const ids = users.filter(user => pending.get(cfg.digest("account", user.id))?.registered === user.createdAt.getTime())
      .map(user => user.id);
    if (!ids.length) continue;
    const linked = await db.user.findMany({
      where: { id: { in: ids }, deletedAt: null },
      select: { id: true, logs: {
        where: { source: "study", result: { in: ["know", "fuzzy", "master"] }, studiedAt: { lte: new Date(observed) } },
        orderBy: [{ studiedAt: "asc" }, { id: "asc" }], take: 1,
        select: { studiedAt: true, result: true, source: true },
      } },
    });
    for (const user of linked) {
      const account = cfg.digest("account", user.id);
      const first = user.logs[0], entry = pending.get(account);
      if (!entry) throw Error("关联证据不完整");
      if (first && first.studiedAt.getTime() <= entry.deadline)
        events.push({ type: "study", account, at: first.studiedAt.toISOString(), source: first.source, result: first.result });
      pending.delete(account);
    }
  }
  // 注册账号已注销、缺失或被更正时，不能把它当成“未学习”。
  if (pending.size) throw Error("关联账号不可核对，暂停导出");
  const { version, site, synthetic, sourceId, windowHours } = cfg.plan;
  const payload = { version, site, synthetic, sourceId, windowHours, observedAt: iso(observed), startAt: iso(start), endAt: iso(end), complete, events };
  return { payload, signature: cfg.sign(payload) };
}
