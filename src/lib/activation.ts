import { createHmac, randomBytes } from "node:crypto";
import { closeSync, constants, fstatSync, openSync, readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { siteUrl } from "./site";

export const consentCookie = "__Host-jiaci-activation";
const day = 86400000;
export const ttl = day / 1000;
const token = /^[a-f0-9]{64}$/;
const tag = z.string().regex(/^[\p{L}\p{N}._-]{1,64}$/u);
const path = z.string().max(120).regex(/^\/(?:dict(?:\/book\/[a-z0-9-]+(?:\/(?:[2-9]|[1-9][0-9]+))?)?)?$/);
const origin = z.enum(["google", "bing", "baidu", "duckduckgo", "chatgpt", "perplexity", "gemini",
  "copilot", "deepseek", "x", "facebook", "instagram", "linkedin", "reddit", "youtube", "tiktok", "weibo",
  "wechat", "referral", "internal", "unknown", "conflict"]);
export const consentRequest = z.discriminatedUnion("consent", [
  z.object({ consent: z.literal(false) }).strict(),
  z.object({ consent: z.literal(true), path, origin,
    campaign: z.object({ id: tag, channel: tag, medium: tag }).strict().optional() }).strict(),
]);
type Consent = z.infer<typeof consentRequest>;
const schema = z.object({
  version: z.literal(1), synthetic: z.literal(false),
  site: z.string().max(253).regex(/^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/),
  sourceId: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/), landingUrls: z.array(path).min(1).max(2000),
  windowHours: z.literal(24).default(24),
  campaigns: z.array(z.object({ id: tag, channel: tag, url: z.string().max(1024) }).strict()).max(1000).default([]),
}).strict();

export function activationConfig(env = process.env, url = siteUrl()) {
  if (env.SEO_ACTIVATION_ENABLED !== "1") return null;
  const directory = env.SEO_ACTIVATION_DIR, secret = env.SEO_ACTIVATION_HMAC_KEY;
  if (!directory || !isAbsolute(directory) || !secret || !/^[a-f0-9]{64}$/i.test(secret)) throw Error("统计配置缺失");
  if (realpathSync(directory) !== directory || /\/(?:public|static|\.next|node_modules)(?:\/|$)/.test(directory) ||
    (statSync(directory).mode & 0o777) !== 0o700) throw Error("统计目录须独立且限当前用户访问");
  const key = Buffer.from(secret, "hex");
  const file = openSync(join(directory, "plan.json"), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  let plan;
  try {
    const info = fstatSync(file);
    if (!info.isFile() || info.size > 1048576) throw Error("统计计划无效");
    plan = schema.parse(JSON.parse(readFileSync(file, "utf8")));
  } finally { closeSync(file); }
  if (url !== "https://" + plan.site) throw Error("统计站点不符");
  if (plan.landingUrls.some(path => /(?:^|\/)(?:[a-z0-9_-]{32,}|\d{8,})(?:\/|$)/i.test(path))) throw Error("入口路径不可识别");
  const campaigns = new Map<string, { channel: string; medium: string; path: string }>();
  for (const c of plan.campaigns) {
    const u = new URL(c.url);
    const medium = tag.parse(u.searchParams.get("utm_medium"));
    if (u.origin !== url || u.username || u.password || u.hash || !plan.landingUrls.includes(u.pathname) ||
      campaigns.has(c.id) || u.searchParams.size !== 3 || u.searchParams.get("utm_campaign") !== c.id ||
      u.searchParams.get("utm_source") !== c.channel) throw Error("活动计划不符");
    campaigns.set(c.id, { channel: c.channel, medium, path: u.pathname });
  }
  const digest = (purpose: string, value: string) => createHmac("sha256", key)
    .update(JSON.stringify(["activation-v1", plan.site, plan.sourceId, purpose, value])).digest("hex");
  const dbPath = join(directory, digest("scope", "first-study-24").slice(0, 32) + ".sqlite");
  return { plan, url, digest, dbPath, campaigns, sign: (payload: unknown) =>
    createHmac("sha256", key).update(JSON.stringify(payload)).digest("hex") };
}
export type ActivationConfig = NonNullable<ReturnType<typeof activationConfig>>;

// 本机独立台账。Node 24 的内置 SQLite 只在启用时加载，业务库不新增字段。
async function ledger<T>(cfg: ActivationConfig, write: boolean, run: (db: DatabaseSync) => T) {
  const { DatabaseSync } = await import("node:sqlite");
  const fd = openSync(cfg.dbPath, constants.O_NOFOLLOW | constants.O_NONBLOCK |
    (write ? constants.O_RDWR | constants.O_CREAT : constants.O_RDONLY), 0o600);
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.nlink !== 1 || (info.mode & 0o077)) throw Error("非专用文件");
  } finally { closeSync(fd); }
  const db = new DatabaseSync(cfg.dbPath, { readOnly: !write });
  try {
    db.exec("PRAGMA busy_timeout=250");
    if (write) {
      db.exec("PRAGMA secure_delete=ON");
      db.exec("CREATE TABLE IF NOT EXISTS visits (session TEXT PRIMARY KEY, at INTEGER NOT NULL, path TEXT NOT NULL, origin TEXT NOT NULL, campaign TEXT, account TEXT UNIQUE, registered INTEGER) STRICT");
      db.exec("CREATE INDEX IF NOT EXISTS visit_at ON visits(at)");
      db.prepare("DELETE FROM visits WHERE at < ?").run(Date.now() - 30 * day);
    }
    return run(db);
  } finally { db.close(); }
}

export async function setConsent(cfg: ActivationConfig, body: Consent, cookie?: string) {
  const previous = cookie && token.test(cookie) ? cfg.digest("visit", cookie) : null;
  if (!body.consent) {
    if (previous) await ledger(cfg, true, db => db.prepare("DELETE FROM visits WHERE session=?").run(previous));
    return "";
  }
  if (!cfg.plan.landingUrls.includes(body.path)) throw Error("页面不在统计范围");
  const ad = body.campaign, entry = ad && cfg.campaigns.get(ad.id);
  const invalid = ad && (!entry || entry.path !== body.path || ad.channel !== entry.channel || ad.medium !== entry.medium);
  const source = invalid ? "conflict" : body.origin;
  return ledger(cfg, true, db => {
    const now = Date.now();
    if (previous && db.prepare("SELECT 1 FROM visits WHERE session=? AND at>?").get(previous, now - day)) return cookie!;
    const value = randomBytes(32).toString("hex");
    db.prepare("INSERT INTO visits(session,at,path,origin,campaign) VALUES(?,?,?,?,?)")
      .run(cfg.digest("visit", value), now, body.path, source, source === "conflict" ? null : ad?.id ?? null);
    return value;
  });
}

// 仅接受成功创建的新账号。Cookie 和原始用户 ID 都不进入台账。
export async function attachRegistration(cfg: ActivationConfig, cookie: string, id: string, created: Date) {
  if (!token.test(cookie)) return;
  const time = created.getTime();
  await ledger(cfg, true, db => db.prepare(
    "UPDATE visits SET account=?, registered=? WHERE session=? AND account IS NULL AND at<? AND at>=?"
  ).run(cfg.digest("account", id), time, cfg.digest("visit", cookie), time, time - day));
}

export interface Visit {
  session: string; at: number; path: string; origin: string; campaign: string | null;
  account: string | null; registered: number | null;
}

export async function readVisits(cfg: ActivationConfig, start: number, end: number) {
  return ledger(cfg, false, db => db.prepare(
    "SELECT session, at, path, origin, campaign, account, registered FROM visits WHERE at>=? AND at<? ORDER BY at, session LIMIT 50001"
  ).all(start, end) as unknown as Visit[]);
}
