import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import { mkdtempSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server";
import type { PrismaClient } from "@prisma/client";
import { activationConfig, attachRegistration, consentCookie, readVisits, setConsent } from "@/lib/activation";
import { exportActivation } from "@/lib/activation-export";
import { POST } from "@/app/api/activation/route";

const start = Date.parse("2026-12-10T00:00:00.000Z"), day = 86400000, key = "be".repeat(32);
const site = "wordcards.example", url = "https://" + site;
const plan = { site, sourceId: "wordcards-v1", synthetic: false, version: 1, landingUrls: ["/", "/dict"],
  campaigns: [{ id: "vocab", channel: "sample", url: url + "/?utm_campaign=vocab&utm_medium=referral&utm_source=sample" }] };
const allowed = { consent: true, path: "/", origin: "google",
  campaign: { id: "vocab", channel: "sample", medium: "referral" } } as const;
let directory: string;
beforeEach(() => {
  directory = realpathSync(mkdtempSync(join(tmpdir(), "activation-")));
  writeFileSync(join(directory, "plan.json"), JSON.stringify(plan));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(start);
  vi.stubEnv("SITE_URL", url);
  vi.stubEnv("SEO_ACTIVATION_ENABLED", "1");
  vi.stubEnv("SEO_ACTIVATION_DIR", directory);
  vi.stubEnv("SEO_ACTIVATION_HMAC_KEY", key);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); rmSync(directory, { recursive: true, force: true }); });

const send = (request: unknown, token?: string, origin = url) => {
  const body = JSON.stringify(request);
  return POST(new NextRequest(url + "/api/activation", {
    method: "POST", body,
    headers: { "content-type": "application/json", "content-length": String(Buffer.byteLength(body)), origin,
      "sec-fetch-site": "same-origin", ...(token ? { cookie: consentCookie + "=" + token } : {}) },
  }));
};

it("未启用、跨域、非公开路径或伪造的业务事件不能写入统计", async () => {
  vi.stubEnv("SEO_ACTIVATION_ENABLED", undefined);
  expect(activationConfig()).toBeNull();
  expect((await send(allowed)).status).toBe(404);
  vi.stubEnv("SEO_ACTIVATION_ENABLED", "1");
  expect((await send(allowed, undefined, "https://other.example")).status).toBe(403);
  for (const action of [{ path: "/dict/unlisted" }, { path: "/login" }, { path: "/?id=123" }, { consent: 1 },
    { email: "hidden" }, { converted: true }, { origin: "https://example.org" }, { consent: false }])
    expect((await send({ ...allowed, ...action })).status).toBe(400);
  expect(readdirSync(directory)).toEqual(["plan.json"]);
  expect(() => activationConfig(process.env, "https://other.example")).toThrow();
  chmodSync(directory, 0o755);
  expect(() => activationConfig()).toThrow();
});

it("明确同意后才建立专用 Cookie，重复授权不改写来源或延长时限，撤回清除关联", async () => {
  const cfg = activationConfig()!;
  const res = await send(allowed);
  expect(res.status).toBe(204);
  const cookie = res.cookies.get(consentCookie)!;
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: "strict", secure: true, maxAge: 86400 });
  const second = await send({ consent: true, path: "/dict", origin: "unknown" }, cookie.value);
  expect(second.cookies.has(consentCookie)).toBe(false);
  expect(statSync(cfg.dbPath).mode & 0o777).toBe(0o600);
  const rows = await readVisits(cfg, start, start + day);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ path: "/", campaign: "vocab", origin: "google" });
  expect(rows[0].session).not.toBe(cookie.value);
  await attachRegistration(cfg, cookie.value, "private-id", new Date(start + 1));
  const revoke = await send({ consent: false }, cookie.value);
  expect(revoke.cookies.get(consentCookie)?.maxAge).toBe(0);
  expect(await readVisits(cfg, start, start + day)).toEqual([]);
});

it("来源标签不符或未登记仅计入冲突，伪造和过期会话无法绑定新用户", async () => {
  const cfg = activationConfig()!;
  const value = await setConsent(cfg, { ...allowed, campaign: { ...allowed.campaign, channel: "guess" } });
  await attachRegistration(cfg, "00".repeat(32), "wrong", new Date(start + 1));
  await attachRegistration(cfg, value, "expired", new Date(start + day + 1));
  expect((await readVisits(cfg, start, start + day))[0]).toMatchObject({ origin: "conflict", campaign: null, account: null });
});

it("仅关联原有同意的新账号，先查注册再读取首条有效学习记录，签名输出无账号明文或单词", async () => {
  const cfg = activationConfig()!;
  const cookie = await setConsent(cfg, allowed);
  const id = "private-person", createdAt = new Date(start + 50);
  await attachRegistration(cfg, cookie, id, createdAt);
  await attachRegistration(cfg, cookie, "other", new Date(start + 60));
  vi.setSystemTime(start + 2 * day);
  const findMany = vi.fn()
    .mockResolvedValueOnce([{ id, createdAt }, { id: "not-consenting", createdAt }])
    .mockResolvedValueOnce([{ id, logs: [{ studiedAt: new Date(start + 100), result: "know", source: "study" }] }]);
  const db = { user: { findMany } } as unknown as Pick<PrismaClient, "user">;
  const range = { start, end: start + day, complete: true };
  const data = await exportActivation(cfg, db, range);
  expect(findMany.mock.calls[1][0]).toMatchObject({ where: { id: { in: [id] }, deletedAt: null }, select: {
    logs: { take: 1, where: { source: "study", result: { in: ["know", "fuzzy", "master"] } } },
  } });
  expect(data.payload.windowHours).toBe(24);
  expect(data.payload.events.map(e => e.type)).toEqual(["visit", "register", "study"]);
  expect(data.signature).toBe(createHmac("sha256", Buffer.from(key, "hex")).update(JSON.stringify(data.payload)).digest("hex"));
  for (const privateField of [id, "not-consenting", key, cookie, "wordId", "email"]) expect(JSON.stringify(data)).not.toContain(privateField);
  findMany.mockResolvedValueOnce([]);
  await expect(exportActivation(cfg, db, range)).rejects.toThrow(/不可核对/);
});

it("登记只允许 24 小时窗口、首页、词典入口和词表分页，不记录词条", () => {
  for (const patch of [{ windowHours: 12 }, { landingUrls: ["/dict/say"] }, { landingUrls: ["/dict/rhythm"] }, { landingUrls: ["/dict/book/cet4/1"] }]) {
    writeFileSync(join(directory, "plan.json"), JSON.stringify({ ...plan, ...patch }));
    expect(() => activationConfig()).toThrow();
  }
  writeFileSync(join(directory, "plan.json"), JSON.stringify({ ...plan, landingUrls: ["/", "/dict/book/cet4", "/dict/book/cet4/20"] }));
  expect(activationConfig()?.plan.windowHours).toBe(24);
});

it("每日导出只更新固定私有文件，拒绝旧版本和来源漂移", async () => {
  const { matureDay, publishDaily } = await import("@/lib/activation-daily");
  const cfg = activationConfig()!;
  await setConsent(cfg, allowed);
  vi.setSystemTime(start + day * 2 + 1);
  const window = matureDay(Date.now());
  expect(window).toEqual({ start, end: start + day });
  const db = { user: {} } as unknown as Pick<PrismaClient, "user">;
  const batch = await exportActivation(cfg, db, { ...window, complete: true });
  publishDaily(cfg, batch);
  vi.setSystemTime(start + day * 2 + 20);
  const next = await exportActivation(cfg, db, { ...window, complete: true });
  publishDaily(cfg, next);
  expect(() => publishDaily(cfg, batch)).toThrow();
  expect(() => publishDaily(cfg, { ...next, signature: "a".repeat(64) })).toThrow();
  expect(readdirSync(directory).filter(v => v.startsWith("daily"))).toEqual(["daily.json"]);
  expect(statSync(join(directory, "daily.json")).mode & 0o777).toBe(0o600);
});

it("公开页面仅从运行环境回显核准的制品版本，缺失、无效及 API 不回显", async () => {
  const { middleware } = await import("@/middleware");
  const read = async (path: string) => (await middleware(new NextRequest(url + path, {
    headers: { "x-seo-artifact": "b".repeat(64) },
  }))).headers.get("x-seo-artifact");
  vi.stubEnv("SEO_RELEASE_ARTIFACT", undefined);
  expect(await read("/")).toBeNull();
  vi.stubEnv("SEO_RELEASE_ARTIFACT", "invalid");
  expect(await read("/dict")).toBeNull();
  vi.stubEnv("SEO_RELEASE_ARTIFACT", "c".repeat(64));
  for (const path of ["/", "/dict", "/dict/book/cet4/2", "/legal/terms"]) expect(await read(path)).toBe("c".repeat(64));
  expect(await read("/api/version")).toBeNull();
});
