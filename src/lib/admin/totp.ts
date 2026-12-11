/**
 * 后台二次验证的动态码（需求 3.10 G1）：RFC 6238 TOTP，HMAC-SHA1、30 秒一档、6 位，
 * 与 Google Authenticator、Microsoft Authenticator 等验证器 App 通用。不碰库，单测在 tests/admin-auth.test.ts。
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const TOTP_PERIOD = 30;
export const TOTP_DIGITS = 6;
/** 前后各容一档：手机与服务器的时钟差一点也能过 */
export const TOTP_WINDOW = 1;

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buf: Buffer): string {
  let bits = 0, value = 0, out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

/** 解码时忽略空格与大小写、去掉末尾的 =；有非法字符返回 null */
export function base32Decode(input: string): Buffer | null {
  const s = input.replace(/[\s=]/g, "").toUpperCase();
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const ch of s) {
    const i = ALPHABET.indexOf(ch);
    if (i < 0) return null;
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** 新的密钥：20 字节（160 位，RFC 4226 推荐长度），base32 写出 */
export function newTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

export function totpStep(nowMs: number): number {
  return Math.floor(nowMs / 1000 / TOTP_PERIOD);
}

/** 某一档的动态码（RFC 4226 动态截断） */
export function totpCode(secret: Buffer, step: number, digits = TOTP_DIGITS): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", secret).update(counter).digest();
  const offset = mac[mac.length - 1] & 15;
  const bin = ((mac[offset] & 0x7f) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3];
  return String(bin % 10 ** digits).padStart(digits, "0");
}

/**
 * 校验动态码：对上了返回那一档的序号（调用方存下来，同一档以及更早的不再接受，防止重放），否则 null。
 * lastStep 是这个账号上一次用过的档。
 */
export function verifyTotp(secretB32: string, code: string, nowMs: number, lastStep: number | null): number | null {
  const secret = base32Decode(secretB32);
  const c = code.replace(/\s/g, "");
  if (!secret || !secret.length || !/^\d{6}$/.test(c)) return null;
  const now = totpStep(nowMs);
  let hit: number | null = null;
  // 每一档都算一遍、比较耗时与哪一档对上无关
  for (let d = -TOTP_WINDOW; d <= TOTP_WINDOW; d++) {
    const step = now + d;
    if (timingSafeEqual(Buffer.from(totpCode(secret, step)), Buffer.from(c)) && (lastStep === null || step > lastStep)) hit = step;
  }
  return hit;
}

/** 验证器 App 扫码用的地址（otpauth://totp/…） */
export function otpauthUri(issuer: string, account: string, secretB32: string): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  const q = new URLSearchParams({ secret: secretB32, issuer, algorithm: "SHA1", digits: String(TOTP_DIGITS), period: String(TOTP_PERIOD) });
  return `otpauth://totp/${label}?${q}`;
}
