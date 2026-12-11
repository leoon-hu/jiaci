/**
 * 后台账号的密码（需求 3.10 G1）：scrypt 加盐哈希，存成「scrypt$N$r$p$盐$哈希」，参数随记录保存，以后调高也认得旧的。
 * 只用 Node 自带的 crypto，运营脚本与服务端共用；单测在 tests/admin-auth.test.ts。
 */
import { randomBytes, randomInt, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";

const N = 1 << 15, R = 8, P = 1, KEYLEN = 32;
/** N=2^15、r=8 要 32 MB，Node 默认 maxmem 也是 32 MB，留点余量 */
const MAXMEM = 64 * 1024 * 1024;
export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 200;

function derive(password: string, salt: Buffer, opts: ScryptOptions, keylen: number): Promise<Buffer> {
  return new Promise((resolve, reject) => scrypt(password.normalize("NFKC"), salt, keylen, opts, (e, key) => (e ? reject(e) : resolve(key))));
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, { N, r: R, p: P, maxmem: MAXMEM }, KEYLEN);
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

/** 格式不对一律当密码错，不抛错 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const m = /^scrypt\$(\d+)\$(\d+)\$(\d+)\$([\w-]+)\$([\w-]+)$/.exec(stored);
  if (!m) return false;
  const [n, r, p] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (n > 1 << 20 || r > 32 || p > 16) return false;
  const expected = Buffer.from(m[5], "base64url");
  if (!expected.length) return false;
  const key = await derive(password, Buffer.from(m[4], "base64url"), { N: n, r, p, maxmem: MAXMEM * 4 }, expected.length);
  return timingSafeEqual(key, expected);
}

/**
 * 账号不存在时也算一次哈希再说「不对」，让响应时间看不出账号存不存在。
 * 哈希在第一次用到时现算（不写死在代码里，免得像个泄露的凭据）。
 */
let dummy: Promise<string> | null = null;
export async function burnPasswordCheck(password: string): Promise<false> {
  dummy ??= hashPassword(randomBytes(16).toString("hex"));
  await verifyPassword(password, await dummy);
  return false;
}

/** 新密码的要求，合格返回 null */
export function passwordProblem(password: string): string | null {
  if (password.length < PASSWORD_MIN) return `密码至少 ${PASSWORD_MIN} 位`;
  if (password.length > PASSWORD_MAX) return `密码最多 ${PASSWORD_MAX} 位`;
  if (new Set(password).size < 6) return "密码太简单了（不同的字符至少 6 个）";
  return null;
}

/** 运营脚本发初始密码用：大小写字母与数字，去掉容易看混的 0 O 1 l I */
export function randomPassword(length = 20): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  return Array.from({ length }, () => chars[randomInt(chars.length)]).join("");
}
