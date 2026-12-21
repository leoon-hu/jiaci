import { NextResponse, type NextRequest } from "next/server";
import { classifyPath } from "@/lib/routes";
import { buildAdminCsp, inlineScriptHashes, needsAdminCsp, newNonce } from "@/lib/csp";

/** 未登录仅可见登录页、静态页与公开词条页（需求 A5）：这里只检查 Cookie 是否存在，具体有效性由页面 / API 校验 */
export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  // 把路径透给 Server Component：会话过期（Cookie 还在但已失效）时页面要靠它拼出带 next 的登录地址（审计 NU09）
  // 后台入口格式的地址加内容安全策略（lib/csp.ts）：请求头里的那份让 Next 取 nonce 加到自己的脚本上，响应头里的那份给浏览器
  const csp = needsAdminCsp(pathname)
    ? buildAdminCsp({ nonce: newNonce(), scriptHashes: await inlineScriptHashes(), dev: process.env.NODE_ENV === "development" })
    : null;
  const pass = () => {
    const headers = new Headers(req.headers);
    headers.set("x-pathname", pathname + req.nextUrl.search);
    if (csp) headers.set("content-security-policy", csp);
    const res = NextResponse.next({ request: { headers } });
    // 部署端为每个运行实例绑定制品摘要。只对公开页面回传，不信任请求中的同名头。
    const artifact = process.env.SEO_RELEASE_ARTIFACT;
    if (artifact && /^[a-f0-9]{64}$/.test(artifact) && /^\/(?:dict(?:\/.*)?|legal\/(?:terms|privacy))?$/.test(pathname))
      res.headers.set("X-SEO-Artifact", artifact);
    if (csp) res.headers.set("Content-Security-Policy", csp);
    return res;
  };
  // 反向代理后 req.nextUrl 的主机是内部的 localhost:3000，跳转地址要按代理传来的协议与主机拼。
  // 主机名来自请求头、攻击者可控，所以配了 SITE_HOST 就只认它，避免把登录页指到别的站（审计 F006）
  const origin = () => {
    const proto = req.headers.get("x-forwarded-proto")?.split(",")[0].trim() || req.nextUrl.protocol.replace(":", "");
    const claimed = req.headers.get("x-forwarded-host") || req.headers.get("host") || req.nextUrl.host;
    const allowed = process.env.SITE_HOST?.trim();
    return `${proto}://${allowed && claimed !== allowed ? allowed : claimed}`;
  };
  // 末尾带斜杠的地址：Next 默认在进中间件之前就把 /x/ 308 到 /x，于是不存在的路径也先「重定向」一次才 404，
  // 搜索引擎把这些都记成「网页会自动重定向」。改为自己处理（next.config 里 skipTrailingSlashRedirect）：
  // 确实有的页面照样 308 到不带斜杠的规范地址，没有的直接 404
  if (pathname.length > 1 && pathname.endsWith("/")) {
    const bare = pathname.replace(/\/+$/, "");
    if (classifyPath(bare) === "unknown") return pass();
    return NextResponse.redirect(new URL(bare + req.nextUrl.search, origin()), 308);
  }
  // 不存在的路径不跳登录，交给 Next 出 404（登录与否都一样）
  if (classifyPath(pathname) !== "app") return pass();
  if (!req.cookies.get("aiword_session")?.value) {
    // 分享出去的 /word/… 链接：没登录的人看公开词条页（URL 里空格写成下划线），页面上再引导登录
    if (pathname.startsWith("/word/")) return NextResponse.redirect(`${origin()}/dict/${pathname.slice(6).replace(/%20| /g, "_")}`);
    return NextResponse.redirect(`${origin()}/login?next=${encodeURIComponent(pathname)}`);
  }
  return pass();
}

// 静态文件不必进 middleware：线上这些路径已由 nginx 直接发送，本机开发下也只是白跑一次函数
export const config = { matcher: ["/((?!_next/static|_next/image|icons/|shots/|favicon\\.ico|apple-touch-icon\\.png|logo-wordmark\\.svg|og\\.png|wechat-qrcode\\.jpg|wechat-pay\\.jpg|robots\\.txt|sitemap\\.xml|manifest\\.webmanifest|sw\\.js).*)"] };
