import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { buildAdminCsp, inlineScriptHashes, needsAdminCsp, newNonce, sha256Base64 } from "@/lib/csp";
import { INLINE_SCRIPTS } from "@/lib/inline-scripts";

describe("needsAdminCsp", () => {
  it("第一段长得像后台入口才加", () => {
    const seg = "a".repeat(32);
    expect(needsAdminCsp(`/${seg}`)).toBe(true);
    expect(needsAdminCsp(`/${seg}/users/x`)).toBe(true);
    expect(needsAdminCsp(`/${seg}/api/session`)).toBe(true);
    expect(needsAdminCsp(`/${"a".repeat(31)}`)).toBe(false);
    expect(needsAdminCsp(`/${"a".repeat(129)}`)).toBe(false);
    for (const p of ["/", "/login", "/dict/apple", "/home", `/dict/${seg}`, `/x/${seg}`]) expect(needsAdminCsp(p), p).toBe(false);
  });
});

describe("buildAdminCsp", () => {
  it("脚本只认 nonce 与内联脚本的哈希，不放行 unsafe-inline / eval", () => {
    const csp = buildAdminCsp({ nonce: "N0nce==", scriptHashes: ["h1", "h2"], dev: false });
    const script = csp.split("; ").find((d) => d.startsWith("script-src "))!;
    expect(script).toBe("script-src 'self' 'nonce-N0nce==' 'strict-dynamic' 'sha256-h1' 'sha256-h2'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).not.toContain("unsafe-eval");
  });
  it("开发模式放行热更新要用的 eval 与 WebSocket", () => {
    const csp = buildAdminCsp({ nonce: "n", scriptHashes: [], dev: true });
    expect(csp).toContain("'unsafe-eval'");
    expect(csp).toContain("connect-src 'self' ws: wss:");
  });
});

describe("哈希与 nonce", () => {
  it("哈希与 Node 算的一致，三段内联脚本都有", async () => {
    expect(await sha256Base64("alert(1)")).toBe(createHash("sha256").update("alert(1)").digest("base64"));
    const hs = await inlineScriptHashes();
    expect(hs).toEqual(INLINE_SCRIPTS.map((s) => createHash("sha256").update(s).digest("base64")));
    expect(hs).toHaveLength(3);
  });
  it("nonce 每次不同、16 字节", () => {
    const a = newNonce();
    expect(a).not.toBe(newNonce());
    expect(Buffer.from(a, "base64")).toHaveLength(16);
  });
});
