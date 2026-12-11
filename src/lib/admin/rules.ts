/**
 * 后台管理（需求 3.10）的纯逻辑：入口路径的校验与比对、按北京时间分天、配置值校验、封禁对象解析与几个显示格式。
 * 不碰库、不读请求，单测在 tests/admin.test.ts。
 */
import { isIP } from "node:net";
import { createHash, timingSafeEqual } from "node:crypto";

/** 入口路径：32–128 位字母、数字、- 与 _（不需要百分号编码，路由参数解码前后一样） */
export const ADMIN_PATH_RE = /^[A-Za-z0-9_-]{32,128}$/;

/** 环境变量里的值合格就返回它，否则 null（= 后台整个关掉） */
export function adminPathFrom(raw: string | null | undefined): string | null {
  const v = raw?.trim();
  return v && ADMIN_PATH_RE.test(v) ? v : null;
}

const digest = (s: string) => createHash("sha256").update(s).digest();

/** 地址里的那一段是不是入口路径：比对两边的哈希，耗时与内容无关；没配入口一律不是 */
export function keyMatches(key: string | null | undefined, secret: string | null): boolean {
  if (!secret || typeof key !== "string" || !key) return false;
  return timingSafeEqual(digest(key), digest(secret));
}

/** 登录后只回到同一后台内的页面。 */
export function adminReturnPath(base: string, path?: string | null): string {
  if (!path || (!path.startsWith(base + "/") && !path.startsWith(base + "?"))) return base;
  const url = new URL(path, "https://localhost");
  if (url.pathname !== base && !url.pathname.startsWith(base + "/")) return base;
  if ([base + "/login", base + "/api"].includes(url.pathname.replace(/\/+$/, "")) || url.pathname.startsWith(base + "/api/")) return base;
  url.searchParams.delete("_rsc");
  return url.pathname + url.search;
}

/** 后台的「今天」与时间显示一律按北京时间 */
export const ADMIN_TZ = "Asia/Shanghai";

const timeFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: ADMIN_TZ, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

function parts(d: Date) {
  return Object.fromEntries(timeFormatter.formatToParts(d).map((x) => [x.type, x.value]));
}

/** 北京时间的日期 YYYY-MM-DD */
export function bjDate(d: Date): string {
  const p = parts(d);
  return `${p.year}-${p.month}-${p.day}`;
}

/** 北京时间某天 0 点对应的时刻（北京没有夏令时，固定 +08:00） */
export function bjDayStart(day: string): Date {
  return new Date(`${day}T00:00:00+08:00`);
}

/** 后台各列表与概览共用北京时间零点，近 7 日和近 30 日都含今天。 */
export function ranges(now = new Date()) {
  const t0 = bjDayStart(bjDate(now));
  const daysBefore = (days: number) => new Date(t0.getTime() - days * 86_400_000);
  return { t0, yesterday: daysBefore(1), d7: daysBefore(6), d30: daysBefore(29) };
}

/** 北京时间「2026-12-11 14:05」；空值显示「—」 */
export function fmtTime(d: Date | string | null | undefined): string {
  if (!d) return "—";
  const p = parts(typeof d === "string" ? new Date(d) : d);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

/** 截至 today（含）的最近 n 天，从早到晚 */
export function lastDays(n: number, today: string): string[] {
  const end = new Date(`${today}T00:00:00Z`).getTime();
  return Array.from({ length: n }, (_, i) => new Date(end - (n - 1 - i) * 86_400_000).toISOString().slice(0, 10));
}

/** 按天的统计补齐没有数据的日子（记 0），顺序跟 days 走；days 以外的行丢掉 */
export function fillDays(rows: Array<{ day: string; n: number }>, days: string[]): Array<{ day: string; n: number }> {
  const m = new Map(rows.map((r) => [r.day, Number(r.n) || 0]));
  return days.map((day) => ({ day, n: m.get(day) ?? 0 }));
}

const INT_RE = /^-?\d+$/;
/** 配置值最长多少字（服务条款正文也放得下） */
export const CONFIG_VALUE_MAX = 200_000;

/**
 * 改配置前的校验：代码里没有的键不让改（表里残留的旧键只读）；默认值是整数的键只收整数；太长的不收。
 * 返回错误文案，合格返回 null
 */
export function checkConfigValue(key: string, value: string, defaults: Record<string, string>): string | null {
  if (!Object.hasOwn(defaults, key)) return `代码里没有「${key}」这个配置项，不能改`;
  if (value.length > CONFIG_VALUE_MAX) return `值太长了（最多 ${CONFIG_VALUE_MAX} 字）`;
  if (INT_RE.test(defaults[key]) && !INT_RE.test(value.trim())) return `「${key}」只收整数`;
  return null;
}

/** 截到 n 个字，超出的加「…」（操作记录里存配置的旧值 / 新值） */
export function clip(s: string, n = 200): string {
  return s.length > n ? s.slice(0, n) + "…" : s;
}

/** 手工封禁填的对象：带 @ 的按邮箱（小写），像 IPv4 / IPv6 的按 IP，都不是返回 null */
export function parseBanTarget(input: string): { kind: "email"; value: string } | { kind: "ip"; value: string } | null {
  const v = input.trim();
  if (!v) return null;
  if (v.includes("@")) return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) ? { kind: "email", value: v.toLowerCase() } : null;
  if (!v.includes("%") && isIP(v)) return { kind: "ip", value: v.toLowerCase() };
  return null;
}

/** 字节数显示成 KB / MB / GB */
export function fmtBytes(n: number | bigint | null | undefined): string {
  const v = Number(n ?? 0);
  if (v < 1024) return `${v} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let x = v / 1024, i = 0;
  while (x >= 1024 && i < units.length - 1) { x /= 1024; i++; }
  return `${x >= 100 ? x.toFixed(0) : x.toFixed(1)} ${units[i]}`;
}

/** 秒数显示成「3 天 4 小时」「5 小时 12 分」「8 分」 */
export function fmtDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  if (d) return `${d} 天 ${h} 小时`;
  if (h) return `${h} 小时 ${m} 分`;
  return `${m} 分`;
}

/** 百分比：分母为 0 时「—」 */
export function pct(n: number, total: number): string {
  if (!total) return "—";
  const v = (n / total) * 100;
  // 差一点到 100% 的不四舍五入成 100%（28,499 / 28,507 写 99.9%，不然看不出还有没覆盖到的）
  if (n < total && v >= 99.5) return `${(Math.floor(v * 10) / 10).toFixed(1)}%`;
  return `${v >= 10 || v === 0 ? v.toFixed(0) : v.toFixed(1)}%`;
}

/** 页码参数：不是正整数按第 1 页，超过最后一页按最后一页 */
export function clampPage(raw: string | string[] | undefined, total: number, size: number): number {
  const last = Math.max(1, Math.ceil(total / size));
  const text = (Array.isArray(raw) ? raw[0] : raw) ?? "";
  return /^\d+$/.test(text) ? Math.min(last, Math.max(1, Number(text))) : 1;
}

/** 查询参数取第一个值（Next 的 searchParams 可能给数组） */
export const qp = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] : v) ?? "";

/** 从白名单里取值，不在里面用第一个 */
export function pick<T extends string>(v: string, allowed: readonly T[]): T {
  return (allowed as readonly string[]).includes(v) ? (v as T) : allowed[0];
}

/** 短请求保留毫秒，避免把成功返回的请求显示成 0 秒。 */
export function fmtLatency(ms: number | null): string {
  if (ms === null) return "—";
  return ms < 1000 ? `${ms} 毫秒` : `${Number((ms / 1000).toFixed(1))} 秒`;
}
