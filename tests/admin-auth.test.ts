import { beforeEach, describe, expect, it, vi } from "vitest";
import { base32Decode, base32Encode, newTotpSecret, otpauthUri, totpCode, totpStep, verifyTotp } from "@/lib/admin/totp";
import { hashPassword, passwordProblem, randomPassword, verifyPassword } from "@/lib/admin/password";

describe("动态码（RFC 6238）", () => {
  // RFC 6238 附录 B 的 SHA1 测试向量（密钥 ASCII "12345678901234567890"，8 位）
  const rfcKey = Buffer.from("12345678901234567890");
  it("与 RFC 的测试向量一致", () => {
    for (const [t, code] of [[59, "94287082"], [1111111109, "07081804"], [1234567890, "89005924"], [20000000000, "65353130"]] as const) {
      expect(totpCode(rfcKey, totpStep(t * 1000), 8)).toBe(code);
    }
  });
  it("base32 来回不变，能读带空格与小写的密钥", () => {
    const s = newTotpSecret();
    expect(s).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Encode(base32Decode(s)!)).toBe(s);
    expect(base32Decode("gezd gnbv gy3t qojq gezd gnbv gy3t qojq")).toEqual(rfcKey);
    expect(base32Decode("ABC1")).toBeNull();
  });
  it("前后各容一档，更远的不收；同一档用过就不再收", () => {
    const secret = base32Encode(rfcKey);
    const now = 1_765_000_000_000;
    const step = totpStep(now);
    const at = (d: number) => totpCode(rfcKey, step + d);
    expect(verifyTotp(secret, at(0), now, null)).toBe(step);
    expect(verifyTotp(secret, at(-1), now, null)).toBe(step - 1);
    expect(verifyTotp(secret, at(1), now, null)).toBe(step + 1);
    expect(verifyTotp(secret, at(2), now, null)).toBeNull();
    expect(verifyTotp(secret, at(0), now, step)).toBeNull();
    expect(verifyTotp(secret, at(-1), now, step - 1)).toBeNull();
    expect(verifyTotp(secret, at(1), now, step)).toBe(step + 1);
    expect(verifyTotp(secret, "12345", now, null)).toBeNull();
    expect(verifyTotp(secret, "abcdef", now, null)).toBeNull();
  });
  it("扫码地址带发行方、算法、位数与周期", () => {
    const uri = otpauthUri("AI加词后台", "ops", "ABCD");
    expect(uri.startsWith("otpauth://totp/" + encodeURIComponent("AI加词后台:ops") + "?")).toBe(true);
    expect(new URL(uri).searchParams.get("secret")).toBe("ABCD");
    expect(new URL(uri).searchParams.get("period")).toBe("30");
  });
});

describe("密码", () => {
  it("哈希能验证，错的与格式不对的都不通过", async () => {
    const h = await hashPassword("correct horse battery");
    expect(h).toMatch(/^scrypt\$32768\$8\$1\$/);
    expect(await verifyPassword("correct horse battery", h)).toBe(true);
    expect(await verifyPassword("correct horse batterY", h)).toBe(false);
    expect(await verifyPassword("x", "plain-text")).toBe(false);
    expect(await verifyPassword("x", "scrypt$99999999$8$1$aa$bb")).toBe(false);
    expect(await hashPassword("same")).not.toBe(await hashPassword("same"));
  });
  it("新密码至少 12 位、不能太单调；随机初始密码满足要求", () => {
    expect(passwordProblem("short")).toContain("12");
    expect(passwordProblem("aaaaaaaaaaaaaaaa")).toContain("太简单");
    expect(passwordProblem("a-long-enough-pass")).toBeNull();
    const p = randomPassword();
    expect(p).toHaveLength(20);
    expect(passwordProblem(p)).toBeNull();
  });
});

// ---- 登录流程：库、Cookie、请求头都换成假的 ----
const db = vi.hoisted(() => ({
  adminAccount: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  adminSession: { create: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() },
  $transaction: vi.fn(),
}));
const jar = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: db }));
vi.mock("next/headers", () => ({ cookies: async () => jar, headers: async () => new Headers({ "x-forwarded-proto": "https" }) }));

const { changeAdminPassword, loginAdmin, MAX_FAILURES } = await import("@/lib/admin/auth");

describe("后台登录", () => {
  const seg = "a".repeat(32);
  const key = Buffer.from("12345678901234567890");
  const secret = base32Encode(key);
  let passwordHash = "";
  let n = 0;
  const req = () => new Request("http://localhost/", { headers: { "x-real-ip": `10.0.0.${++n}` } });
  const account = (extra: Record<string, unknown> = {}) => ({ id: "acc", username: "ops", passwordHash, totpSecret: secret, lastTotpStep: null, failedCount: 0, lockedUntil: null, ...extra });
  const code = () => totpCode(key, totpStep(Date.now()));

  beforeEach(async () => {
    vi.resetAllMocks();
    passwordHash ||= await hashPassword("right-password-123");
    db.adminAccount.update.mockResolvedValue({ failedCount: 1 });
    db.adminAccount.updateMany.mockResolvedValue({ count: 1 });
  });

  it("三项都对：占住这一档、建会话、Cookie 只在后台路径下发且 HttpOnly / Strict / Secure", async () => {
    db.adminAccount.findUnique.mockResolvedValue(account());
    const actor = await loginAdmin(req(), seg, { username: " OPS ", password: "right-password-123", code: code() });
    expect(actor.username).toBe("ops");
    expect(db.adminAccount.findUnique).toHaveBeenCalledWith({ where: { username: "ops" } });
    expect(db.adminAccount.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ lastTotpStep: totpStep(Date.now()), failedCount: 0 }) }));
    expect(db.adminSession.create).toHaveBeenCalledOnce();
    const [name, token, opts] = jar.set.mock.calls[0];
    expect(name).toBe("aiword_admin");
    expect(token).toMatch(/^[\w-]{40,}$/);
    expect(opts).toMatchObject({ httpOnly: true, sameSite: "strict", secure: true, path: "/" + seg });
    // 库里存的是哈希，不是 Cookie 原值
    expect(db.adminSession.create.mock.calls[0][0].data.id).not.toBe(token);
  });

  it("密码错或动态码错都只说「不对」，记一次失败，不建会话", async () => {
    db.adminAccount.findUnique.mockResolvedValue(account());
    for (const input of [{ password: "wrong-password-123", code: code() }, { password: "right-password-123", code: "000000" }]) {
      await expect(loginAdmin(req(), seg, { username: "ops", ...input })).rejects.toMatchObject({ status: 401, message: "用户名、密码或动态码不对" });
    }
    expect(db.adminAccount.update).toHaveBeenCalledWith({ where: { id: "acc" }, data: { failedCount: { increment: 1 } }, select: { failedCount: true } });
    expect(db.adminSession.create).not.toHaveBeenCalled();
    expect(jar.set).not.toHaveBeenCalled();
  });

  it("没有这个用户名：同一句话，不碰账号表的计数", async () => {
    db.adminAccount.findUnique.mockResolvedValue(null);
    await expect(loginAdmin(req(), seg, { username: "nobody", password: "x", code: "123456" })).rejects.toMatchObject({ status: 401, message: "用户名、密码或动态码不对" });
    expect(db.adminAccount.update).not.toHaveBeenCalled();
  });

  it(`连续错到第 ${MAX_FAILURES} 次锁定；锁定期间对的也不放行`, async () => {
    db.adminAccount.findUnique.mockResolvedValue(account({ failedCount: MAX_FAILURES - 1 }));
    db.adminAccount.update.mockResolvedValueOnce({ failedCount: MAX_FAILURES });
    await expect(loginAdmin(req(), seg, { username: "ops", password: "nope-nope-nope", code: code() })).rejects.toMatchObject({ status: 429 });
    expect(db.adminAccount.update).toHaveBeenLastCalledWith({ where: { id: "acc" }, data: { failedCount: 0, lockedUntil: expect.any(Date) } });
    db.adminAccount.findUnique.mockResolvedValue(account({ lockedUntil: new Date(Date.now() + 60_000) }));
    await expect(loginAdmin(req(), seg, { username: "ops", password: "right-password-123", code: code() })).rejects.toMatchObject({ status: 429 });
    expect(db.adminSession.create).not.toHaveBeenCalled();
  });

  it("用过的动态码不能再用（并发时条件更新没占到也不建会话）", async () => {
    db.adminAccount.findUnique.mockResolvedValue(account({ lastTotpStep: totpStep(Date.now()) + 1 }));
    await expect(loginAdmin(req(), seg, { username: "ops", password: "right-password-123", code: code() })).rejects.toMatchObject({ status: 401 });
    db.adminAccount.findUnique.mockResolvedValue(account());
    db.adminAccount.updateMany.mockResolvedValue({ count: 0 });
    await expect(loginAdmin(req(), seg, { username: "ops", password: "right-password-123", code: code() })).rejects.toMatchObject({ status: 401 });
    expect(db.adminSession.create).not.toHaveBeenCalled();
  });

  it("同一 IP 15 分钟内超过次数直接 429，不再查账号", async () => {
    db.adminAccount.findUnique.mockResolvedValue(null);
    const fixed = () => new Request("http://localhost/", { headers: { "x-real-ip": "10.9.9.9" } });
    for (let i = 0; i < 10; i++) await loginAdmin(fixed(), seg, { username: "nobody", password: "x", code: "1" }).catch(() => {});
    db.adminAccount.findUnique.mockClear();
    await expect(loginAdmin(fixed(), seg, { username: "nobody", password: "x", code: "1" })).rejects.toMatchObject({ status: 429 });
    expect(db.adminAccount.findUnique).not.toHaveBeenCalled();
  });
});

describe("改后台密码", () => {
  const key = Buffer.from("12345678901234567890");
  const actor = { id: "acc", username: "ops", sessionId: "current" };
  let passwordHash = "";
  beforeEach(async () => {
    vi.resetAllMocks();
    passwordHash ||= await hashPassword("right-password-123");
    db.$transaction.mockImplementation((run: (tx: typeof db) => unknown) => run(db));
    db.adminAccount.updateMany.mockResolvedValue({ count: 1 });
    db.adminAccount.update.mockResolvedValue({ failedCount: 1 });
    db.adminSession.deleteMany.mockResolvedValue({ count: 2 });
    db.adminAccount.findUnique.mockResolvedValue({ id: "acc", passwordHash, totpSecret: base32Encode(key), lastTotpStep: null, lockedUntil: null });
  });
  it("当前密码与动态码都对才改，改完别的会话下线、当前会话保留", async () => {
    const code = totpCode(key, totpStep(Date.now()));
    expect(await changeAdminPassword(actor, { current: "right-password-123", code, next: "a-brand-new-pass" })).toBe(2);
    const data = db.adminAccount.updateMany.mock.calls[0][0].data;
    expect(await verifyPassword("a-brand-new-pass", data.passwordHash)).toBe(true);
    expect(db.adminSession.deleteMany).toHaveBeenCalledWith({ where: { accountId: "acc", id: { not: "current" } } });
  });
  it("当前密码错、新密码太弱或与旧的相同都不改", async () => {
    const code = totpCode(key, totpStep(Date.now()));
    await expect(changeAdminPassword(actor, { current: "nope-nope-nope", code, next: "a-brand-new-pass" })).rejects.toMatchObject({ status: 400 });
    await expect(changeAdminPassword(actor, { current: "right-password-123", code, next: "short" })).rejects.toMatchObject({ status: 400 });
    await expect(changeAdminPassword(actor, { current: "right-password-123", code, next: "right-password-123" })).rejects.toMatchObject({ status: 400 });
    expect(db.adminAccount.updateMany).not.toHaveBeenCalled();
  });
});
