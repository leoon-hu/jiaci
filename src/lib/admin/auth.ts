/**
 * 后台账号的登录、会话与改密码（需求 3.10 G1）。与站点用户的会话（lib/auth.ts）完全分开：
 * 自己的表 admin_account / admin_session、自己的 Cookie（只在 /<入口> 下发送、SameSite=Strict）。
 */
import { cache } from "react";
import { createHash, randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { prisma } from "@/lib/db";
import { ApiError } from "@/lib/api";
import { allow, clientIp } from "@/lib/rate-limit";
import { burnPasswordCheck, hashPassword, passwordProblem, verifyPassword } from "./password";
import { verifyTotp } from "./totp";

export const ADMIN_COOKIE = "aiword_admin";
export const ADMIN_SESSION_HOURS = 12;
/** 同一账号连续输错这么多次锁定 LOCK_MINUTES 分钟 */
export const MAX_FAILURES = 5;
export const LOCK_MINUTES = 15;
/** 同一 IP 每 15 分钟最多试这么多次 */
export const IP_ATTEMPTS = 10;
const IP_WINDOW = 15 * 60_000;

export type AdminActor = { id: string; username: string; sessionId: string };

const sessionKey = (token: string) => createHash("sha256").update(token).digest("hex");
export const normalizeUsername = (s: string) => s.trim().toLowerCase();
export const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,31}$/;

const WRONG = "用户名、密码或动态码不对";
const LOCKED = `尝试次数太多，请 ${LOCK_MINUTES} 分钟后再试`;

async function secureCookie() {
  const proto = ((await headers()).get("x-forwarded-proto") ?? "").split(",")[0].trim();
  return proto === "https" || process.env.NODE_ENV === "production";
}

/** 当前请求的后台会话；没有、过期或账号已删返回 null。同一请求里只查一次 */
export const getAdmin = cache(async (): Promise<AdminActor | null> => {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!token || token.length > 200) return null;
  const id = sessionKey(token);
  const s = await prisma.adminSession.findUnique({ where: { id }, include: { account: { select: { id: true, username: true } } } });
  if (!s || s.expiresAt <= new Date()) return null;
  if (Date.now() - s.lastSeen.getTime() > 5 * 60_000) await prisma.adminSession.updateMany({ where: { id }, data: { lastSeen: new Date() } });
  return { id: s.account.id, username: s.account.username, sessionId: id };
});

/** 记一次失败（原子自增），到了上限就锁定并清零计数。返回这次是否锁定了 */
async function recordFailure(id: string, now: Date): Promise<boolean> {
  const a = await prisma.adminAccount.update({ where: { id }, data: { failedCount: { increment: 1 } }, select: { failedCount: true } });
  if (a.failedCount < MAX_FAILURES) return false;
  await prisma.adminAccount.update({ where: { id }, data: { failedCount: 0, lockedUntil: new Date(now.getTime() + LOCK_MINUTES * 60_000) } });
  return true;
}

type Account = { id: string; passwordHash: string; totpSecret: string; lastTotpStep: number | null; lockedUntil: Date | null };

/** 密码与动态码都对返回动态码的档序号；锁定中直接 429；不对记一次失败并返回 null（passOk 给日志用） */
async function checkSecrets(account: Account, password: string, code: string, now: Date): Promise<{ step: number | null; passOk: boolean; locked: boolean }> {
  if (account.lockedUntil && account.lockedUntil > now) throw new ApiError(429, LOCKED, "too_many");
  const passOk = await verifyPassword(password, account.passwordHash);
  const step = passOk ? verifyTotp(account.totpSecret, code, now.getTime(), account.lastTotpStep) : null;
  if (passOk && step !== null) return { step, passOk, locked: false };
  return { step: null, passOk, locked: await recordFailure(account.id, now) };
}

export type LoginInput = { username: string; password: string; code: string };

/**
 * 三项一起验证，任何一项不对都只说「不对」。账号不存在也照样算一次密码哈希，耗时看不出来。
 * 成功：清零失败次数、记下用过的动态码档、建会话写 Cookie（路径限定在后台入口下）。
 */
export async function loginAdmin(req: Request, seg: string, input: LoginInput): Promise<AdminActor> {
  const ip = clientIp(req).slice(0, 64);
  if (!allow(`admin-login:${ip}`, IP_ATTEMPTS, IP_WINDOW)) throw new ApiError(429, LOCKED, "too_many");
  const username = normalizeUsername(input.username);
  const account = USERNAME_RE.test(username) ? await prisma.adminAccount.findUnique({ where: { username } }) : null;
  if (!account) {
    await burnPasswordCheck(input.password);
    console.warn(`[admin] 登录失败：没有这个用户名（IP ${ip}）`);
    throw new ApiError(401, WRONG, "wrong");
  }
  const now = new Date();
  const { step, passOk, locked } = await checkSecrets(account, input.password, input.code, now);
  if (step === null) {
    console.warn(`[admin] 登录失败：${username}（${passOk ? "动态码" : "密码"}不对，IP ${ip}）${locked ? `，锁定 ${LOCK_MINUTES} 分钟` : ""}`);
    throw new ApiError(locked ? 429 : 401, locked ? LOCKED : WRONG, locked ? "too_many" : "wrong");
  }
  // 条件更新占住这一档：两个请求拿同一个动态码并发登录，只有一个成功
  const taken = await prisma.adminAccount.updateMany({
    where: { id: account.id, OR: [{ lastTotpStep: null }, { lastTotpStep: { lt: step } }] },
    data: { lastTotpStep: step, failedCount: 0, lockedUntil: null, lastLoginAt: now },
  });
  if (!taken.count) throw new ApiError(401, WRONG, "wrong");

  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + ADMIN_SESSION_HOURS * 3_600_000);
  const sessionId = sessionKey(token);
  await prisma.adminSession.create({ data: { id: sessionId, accountId: account.id, ip, expiresAt } });
  (await cookies()).set(ADMIN_COOKIE, token, { httpOnly: true, sameSite: "strict", secure: await secureCookie(), path: `/${seg}`, expires: expiresAt });
  return { id: account.id, username: account.username, sessionId };
}

export async function logoutAdmin(seg: string) {
  const jar = await cookies();
  const token = jar.get(ADMIN_COOKIE)?.value;
  if (token) await prisma.adminSession.deleteMany({ where: { id: sessionKey(token) } });
  jar.set(ADMIN_COOKIE, "", { httpOnly: true, sameSite: "strict", secure: await secureCookie(), path: `/${seg}`, expires: new Date(0) });
}

/** 改自己的密码：当前密码 + 动态码都对才改；改完别的会话全部下线（本会话保留）。返回下线了几个 */
export async function changeAdminPassword(actor: AdminActor, input: { current: string; code: string; next: string }): Promise<number> {
  const problem = passwordProblem(input.next);
  if (problem) throw new ApiError(400, problem, "weak");
  if (input.next === input.current) throw new ApiError(400, "新密码不能与当前密码相同", "same");
  const account = await prisma.adminAccount.findUnique({ where: { id: actor.id } });
  if (!account) throw new ApiError(401, "请重新登录", "unauthorized");
  const now = new Date();
  const { step, locked } = await checkSecrets(account, input.current, input.code, now);
  if (step === null) throw new ApiError(locked ? 429 : 400, locked ? LOCKED : "当前密码或动态码不对", locked ? "too_many" : "wrong");
  const passwordHash = await hashPassword(input.next);
  return prisma.$transaction(async tx => {
    const taken = await tx.adminAccount.updateMany({
      where: { id: account.id, OR: [{ lastTotpStep: null }, { lastTotpStep: { lt: step } }] },
      data: { passwordHash, passwordChangedAt: now, lastTotpStep: step, failedCount: 0, lockedUntil: null },
    });
    if (!taken.count) throw new ApiError(400, "当前密码或动态码不对", "wrong");
    const { count } = await tx.adminSession.deleteMany({ where: { accountId: account.id, id: { not: actor.sessionId } } });
    return count;
  });
}
