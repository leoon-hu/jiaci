/**
 * 后台页面的内容安全策略（需求 4.3）：万一哪里漏了转义、页面里被塞进脚本，浏览器也不执行。
 *
 * - 中间件读不到运行时的 ADMIN_PATH（Edge 中间件在构建时内联环境变量），所以按格式判断：第一段长得像后台入口
 *   （32–128 位字母数字 - _）的地址都加，真入口与随便一个这种长度的地址拿到的是同一种响应头，看不出哪个是真的。
 * - 脚本用一次一个的 nonce + 'strict-dynamic'：中间件把策略放进请求头，Next 渲染时从里面取 nonce 加到自己的脚本上；
 *   根布局里直接内联的三段脚本（lib/inline-scripts.ts）按 SHA-256 放行，公开页面不用改成动态渲染。
 * - 样式放行内联（后台的样式表就是布局里内联的一段 <style>），图片 / 音频只认本站与 data: / blob:。
 * 纯函数，单测在 tests/csp.test.ts。
 */
import { ADMIN_PATH_RE } from "./admin/path";
import { INLINE_SCRIPTS } from "./inline-scripts";

/** 地址第一段长得像后台入口就要加 */
export function needsAdminCsp(pathname: string): boolean {
  return ADMIN_PATH_RE.test(pathname.split("/")[1] ?? "");
}

/** 16 字节随机数的 base64 */
export function newNonce(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...b));
}

export async function sha256Base64(text: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return btoa(String.fromCharCode(...d));
}

let hashes: Promise<string[]> | null = null;
/** 根布局三段内联脚本的哈希，每个进程只算一次 */
export function inlineScriptHashes(): Promise<string[]> {
  return (hashes ??= Promise.all(INLINE_SCRIPTS.map(sha256Base64)));
}

export function buildAdminCsp({ nonce, scriptHashes, dev }: { nonce: string; scriptHashes: string[]; dev: boolean }): string {
  const script = ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...scriptHashes.map((h) => `'sha256-${h}'`)];
  // 开发模式的热更新要 eval 与 WebSocket
  if (dev) script.push("'unsafe-eval'");
  return [
    "default-src 'self'",
    `script-src ${script.join(" ")}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "font-src 'self' data:",
    `connect-src 'self'${dev ? " ws: wss:" : ""}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}
