/**
 * 后台管理（需求 3.10）的服务端门禁与操作记录。
 * 入口是 src/app/[seg]/：地址第一段要等于环境变量 ADMIN_PATH，否则页面 notFound()、接口回 404，
 * 与随便一个不存在的地址看起来一样。环境变量在运行时读（服务器 .env），不在构建时内联。
 */
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Prisma } from "@prisma/client";
import { siteUrl } from "@/lib/site";
import { ApiError, handle } from "@/lib/api";
import { clientIp } from "@/lib/rate-limit";
import { getAdmin, type AdminActor } from "./auth";
import { adminPathFrom, adminReturnPath, keyMatches } from "./rules";

let warned = false;
/** 合格的入口路径；没配或不合格返回 null（后台关掉），配了但不合格打一次警告 */
export function adminPath(): string | null {
  const raw = process.env.ADMIN_PATH;
  const v = adminPathFrom(raw);
  if (!v && raw?.trim() && !warned) {
    warned = true;
    console.warn("[admin] ADMIN_PATH 不合格（要 32–128 位字母、数字、- 或 _），后台已关闭");
  }
  return v;
}

export type AdminSearch = { searchParams: Promise<Record<string, string | string[] | undefined>> };
export type AdminParams = { params: Promise<{ seg: string }> };

/** 页面 / 布局用：入口不对就 404；对了返回后台的根地址「/<路径>」，页面里拼链接用 */
export async function requireAdminPath(params: Promise<{ seg: string }>): Promise<string> {
  const { seg } = await params;
  if (!keyMatches(seg, adminPath())) notFound();
  return `/${seg}`;
}

/** 各页面在读取业务数据之前调用：只认后台账号的会话（需求 3.10 G1），与站点用户登没登录无关 */
export async function requireAdmin(params: AdminParams["params"]): Promise<string> {
  return (await requireAdminActor(params)).base;
}

/** 同 requireAdmin，另外给出当前后台账号（「账号」页要用户名） */
export async function requireAdminActor(params: AdminParams["params"]): Promise<{ base: string; actor: AdminActor }> {
  const base = await requireAdminPath(params);
  const actor = await getAdmin();
  if (!actor) {
    const path = adminReturnPath(base, (await headers()).get("x-pathname"));
    redirect(path === base ? `${base}/login` : `${base}/login?next=${encodeURIComponent(path)}`);
  }
  return { base, actor };
}

const notFoundRes = () => new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });

/** 生产反代可能把请求 URL 改成内网地址；有配置时使用站点对外地址作为可信来源。 */
function sameOriginWrite(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin || origin === "null") return false;
  if (process.env.NODE_ENV === "production" && (process.env.SITE_URL?.trim() || process.env.SITE_HOST?.trim())) {
    return origin === new URL(siteUrl()).origin;
  }
  const url = new URL(req.url);
  const host = req.headers.get("host") ?? url.host;
  return origin === `${url.protocol}//${host}`;
}

type Ctx<P> = { params: Promise<P & { seg: string }> };

/** 入口对、写操作来自本站才往下走；不看会话（登录、退出用） */
export function withAdminPath<P extends Record<string, string | string[]>>(fn: (req: Request, ctx: Ctx<P>, seg: string) => Promise<Response>) {
  return handle<Ctx<P>>(async (req, ctx) => {
    const { seg } = await ctx.params;
    if (!keyMatches(seg, adminPath())) return notFoundRes();
    if (req.method !== "GET" && req.method !== "HEAD" && !sameOriginWrite(req)) {
      throw new ApiError(403, "写操作需要来自本站的请求", "invalid_origin");
    }
    return fn(req, ctx, seg);
  });
}

/** 接口用：入口不对回空的 404；对了要有后台会话，再走通用的错误处理（ApiError / zod 校验） */
export function withAdmin<P extends Record<string, string | string[]>>(fn: (req: Request, ctx: Ctx<P>, actor: string, account: AdminActor) => Promise<Response>) {
  return withAdminPath<P>(async (req, ctx) => {
    const account = await getAdmin();
    if (!account) throw new ApiError(401, "请先登录后台", "unauthorized");
    return fn(req, ctx, account.username, account);
  });
}

/** actor：后台账号的用户名 */
export function auditEntry(req: Request, actor: string, action: string, target: string | null, detail?: Record<string, unknown>) {
  return { action, actor, target, detail: detail as Prisma.InputJsonValue | undefined, ip: clientIp(req).slice(0, 64) };
}
