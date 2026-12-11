/**
 * 后台的全部写操作（需求 3.10）：/<入口>/api/<操作>。只有一个兜底路由、所有方法都导出——
 * 入口不对时任何方法都是同一个空的 404，不会因为「这个地址只收 POST」回 405 而露出接口的存在。
 * 每个操作做完记一条 admin_log（G10），回 { message } 给页面 toast。
 */
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { LONG_TX, prisma } from "@/lib/db";
import { ok, readJson, ApiError } from "@/lib/api";
import { clearConfigCache, CONFIG_DEFAULTS } from "@/lib/config";
import { purgeExpired } from "@/lib/purge";
import { dictUrl } from "@/lib/dict-url";
import { AI_PROVIDERS, AI_PROVIDER_LABEL } from "@/lib/ai/providers";
import { clearFailedClip, editWord, manageBook, previewAudio } from "@/lib/admin/content-actions";
import { auditEntry, withAdmin, withAdminPath } from "@/lib/admin/server";
import { changeAdminPassword, loginAdmin, logoutAdmin, type AdminActor } from "@/lib/admin/auth";
import { PASSWORD_MAX } from "@/lib/admin/password";
import { checkConfigValue, clip, fmtTime, parseBanTarget } from "@/lib/admin/rules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ seg: string; op: string[] }> };
/** actor：后台账号的用户名，记进操作记录与反馈的处理人 */
type Op = (req: Request, args: string[], actor: string, account: AdminActor) => Promise<Response>;

type Change = { target: string | null; detail?: Record<string, unknown>; message: string };

/** 业务写入和审计一起提交；调用方在提交之后刷新缓存。 */
function audited(req: Request, actor: string, action: string, change: (tx: Prisma.TransactionClient) => Promise<Change>, options?: typeof LONG_TX) {
  return prisma.$transaction(async tx => {
    const { target, detail, message } = await change(tx);
    await tx.adminLog.create({ data: auditEntry(req, actor, action, target, detail) });
    return message;
  }, options);
}

const BanBody = z.object({
  target: z.string().max(200).optional(),
  userId: z.string().max(64).optional(),
  hours: z.number().int().min(1).max(24 * 365 * 10),
  reason: z.string().trim().min(1, "要写原因").max(200),
});

const ops: Record<string, Partial<Record<string, Op>>> = {
  users: {
    POST: async (req, [id, action], actor) => {
      if (!id || !["logout", "delete", "restore"].includes(action)) throw new ApiError(404, "没有这个操作");
      const message = await audited(req, actor, "user." + action, async tx => {
        const user = await tx.user.findUnique({ where: { id }, select: { email: true, deletedAt: true } });
        if (!user) throw new ApiError(404, "没有这个账号");
        const target = user.email;
        if (action === "logout") {
          const { count } = await tx.session.deleteMany({ where: { userId: id } });
          return { target, detail: { sessions: count }, message: `已让 ${target} 下线（删掉 ${count} 个会话）` };
        }
        if (action === "restore") {
          if (!user.deletedAt) throw new ApiError(409, "这个账号没有注销");
          const r = await tx.user.updateMany({ where: { id, deletedAt: user.deletedAt }, data: { deletedAt: null } });
          if (!r.count) throw new ApiError(409, "账号状态已变更，请刷新");
          return { target, detail: { deletedAt: user.deletedAt.toISOString() }, message: `已恢复 ${target}，可以用同一邮箱登录了` };
        }
        const r = await tx.user.updateMany({ where: { id, deletedAt: null }, data: { deletedAt: new Date() } });
        if (!r.count) throw new ApiError(409, "这个账号已经注销了");
        await tx.session.deleteMany({ where: { userId: id } });
        return { target, message: `已注销 ${target}，30 天后由清理任务彻底删除` };
      });
      return ok({ message });
    },
  },
  /** AI 生成的封禁：手工封（邮箱 / IP / 账号 id）与解封 */
  bans: {
    POST: async (req, _args, actor) => {
      const b = BanBody.parse(await readJson(req));
      const until = new Date(Date.now() + b.hours * 3_600_000);
      const message = await audited(req, actor, "ban.add", async tx => {
        const target = b.userId ? null : parseBanTarget(b.target ?? "");
        let data: { ip: string } | { userId: string }, label: string;
        if (target?.kind === "ip") {
          data = { ip: target.value }; label = target.value;
        } else {
          if (!b.userId && !target) throw new ApiError(400, "填邮箱或 IP");
          const where = target ? { email: target.value } : { id: b.userId };
          const user = await tx.user.findUnique({ where, select: { id: true, email: true } });
          if (!user) throw new ApiError(404, "没有这个账号");
          data = { userId: user.id }; label = user.email;
        }
        await tx.wordAiBan.create({ data: { ...data, until, reason: `后台手工封禁：${b.reason}` } });
        return { target: label, detail: { hours: b.hours, reason: b.reason }, message: `已封禁 ${label} 的 AI 生成，到 ${fmtTime(until)}` };
      });
      return ok({ message });
    },
    DELETE: async (req, [id], actor) => {
      const message = await audited(req, actor, "ban.remove", async tx => {
        const ban = await tx.wordAiBan.findUnique({ where: { id: id ?? "" }, include: { user: { select: { email: true } } } });
        if (!ban) throw new ApiError(404, "没有这条封禁");
        const now = new Date();
        const changed = await tx.wordAiBan.updateMany({ where: { id, until: { gt: now } }, data: { until: now } });
        if (!changed.count) throw new ApiError(409, "这条封禁已到期");
        const label = ban.user?.email ?? ban.ip ?? "?";
        return { target: label, detail: { until: ban.until.toISOString(), reason: ban.reason }, message: `已解封 ${label}` };
      });
      return ok({ message });
    },
  },
  feedback: {
    PATCH: async (req, [id], actor) => {
      if (!id) throw new ApiError(400, "缺少反馈编号");
      const { state } = z.object({ state: z.enum(["open", "done"]) }).parse(await readJson(req));
      const done = state === "done";
      await prisma.$transaction(async (tx) => {
        const f = await tx.wordFeedback.findUnique({ where: { id }, select: { word: { select: { spelling: true } } } });
        if (!f) throw new ApiError(404, "这条反馈已经没有了");
        const changed = await tx.wordFeedback.updateMany({
          where: { id, handledAt: done ? null : { not: null } },
          data: { handledAt: done ? new Date() : null, handledBy: done ? actor : null },
        });
        if (changed.count) await tx.adminLog.create({ data: auditEntry(req, actor, done ? "feedback.resolve" : "feedback.reopen", f.word.spelling, { feedbackId: id }) });
      });
      return ok({ message: done ? "反馈已标为已处理" : "反馈已回到待处理列表" });
    },
    DELETE: async (req, [id], actor) => {
      const message = await audited(req, actor, "feedback.delete", async tx => {
        const f = await tx.wordFeedback.findUnique({ where: { id: id ?? "" }, include: { word: { select: { spelling: true } }, user: { select: { email: true } } } });
        if (!f || !(await tx.wordFeedback.deleteMany({ where: { id: f.id } })).count) throw new ApiError(404, "这条反馈已经没有了");
        return { target: f.word.spelling, detail: { feedbackId: f.id, user: f.user.email, content: clip(f.content) }, message: "已删除" };
      });
      return ok({ message });
    },
  },
  /** 改自己的密码（需求 3.10 G1）：当前密码 + 动态码 + 新密码；改完别的会话下线 */
  account: {
    PUT: async (req, [part], actor, account) => {
      if (part !== "password") throw new ApiError(404, "没有这个操作");
      const b = z.object({ current: z.string().max(PASSWORD_MAX), code: z.string().max(12), next: z.string().max(PASSWORD_MAX) }).parse(await readJson(req));
      const others = await changeAdminPassword(account, b);
      await prisma.adminLog.create({ data: auditEntry(req, actor, "account.password", actor, { otherSessions: others }) });
      return ok({ message: others ? `密码已修改，另外 ${others} 个登录已下线` : "密码已修改" });
    },
  },
  config: {
    PUT: async (req, _args, actor) => {
      const { key, value } = z.object({ key: z.string().max(100), value: z.string() }).parse(await readJson(req));
      const err = checkConfigValue(key, value, CONFIG_DEFAULTS);
      if (err) throw new ApiError(400, err);
      const v = /^-?\d+$/.test(CONFIG_DEFAULTS[key]) ? value.trim() : value;
      const message = await audited(req, actor, "config.set", async tx => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('admin.config'), hashtext(${key}))`;
        const old = await tx.systemConfig.findUnique({ where: { key } });
        await tx.systemConfig.upsert({ where: { key }, update: { value: v }, create: { key, value: v } });
        return { target: key, detail: { old: old ? clip(old.value) : null, new: clip(v) }, message: `已保存 ${key}` };
      });
      clearConfigCache();
      return ok({ message, value: v });
    },
  },
  /** 删掉某一家厂商的 AI 资料（G6）：两家都没有之后用户又能点「生成 AI 资料」 */
  books: { PATCH: manageBook, DELETE: manageBook },
  audio: { GET: previewAudio, DELETE: clearFailedClip },
  words: {
    PATCH: editWord,
    DELETE: async (req, [sub], actor) => {
      if (sub !== "ai") throw new ApiError(404, "没有这个操作");
      const { spelling, provider } = z.object({ spelling: z.string().min(1).max(100), provider: z.enum(AI_PROVIDERS) }).parse(await readJson(req));
      const message = await audited(req, actor, "ai.delete", async tx => {
        const word = await tx.word.findUnique({ where: { spelling }, select: { id: true } });
        if (!word) throw new ApiError(404, "没有这个词条");
        const r = provider === "deepseek"
          ? await tx.wordAiDeepseek.deleteMany({ where: { wordId: word.id } })
          : await tx.wordAiOpenai.deleteMany({ where: { wordId: word.id } });
        if (!r.count) throw new ApiError(404, `${spelling} 没有 ${AI_PROVIDER_LABEL[provider]} 的资料`);
        return { target: spelling, detail: { provider }, message: `已删掉 ${spelling} 的 ${AI_PROVIDER_LABEL[provider]} 资料` };
      });
      try { revalidatePath(dictUrl(spelling)); } catch { /* 无缓存上下文时由 ISR 更新 */ }
      return ok({ message });
    },
  },
  maint: {
    POST: async (req, [task], actor) => {
      if (task === "purge") {
        const message = await audited(req, actor, "maint.purge", async tx => {
          const r = await purgeExpired(tx);
          return { target: null, detail: r, message: `清理完成：注销账号 ${r.users}，过期会话 ${r.sessions}，验证码 ${r.otps}，生成记录 ${r.aiRequests}，封禁 ${r.aiBans}，后台操作记录 ${r.adminLogs}，后台会话 ${r.adminSessions}` };
        }, LONG_TX);
        return ok({ message });
      }
      if (task === "audio-failed") {
        const message = await audited(req, actor, "maint.audio_failed", async tx => {
          // 成功音频采用临时文件原子改名发布。清理失败标记无需删除磁盘文件。
          const { count } = await tx.audioClip.deleteMany({ where: { status: "failed" } });
          return { target: null, detail: { rows: count }, message: `已清除 ${count} 条音频失败记录` };
        });
        return ok({ message });
      }
      throw new ApiError(404, "没有这个操作");
    },
  },
};

const dispatch = withAdmin<{ op: string[] }>(async (req, ctx: Ctx, actor, account) => {
  const { op } = await ctx.params;
  const [name, ...args] = op;
  const fn = Object.hasOwn(ops, name) ? ops[name][req.method] : undefined;
  if (!fn) throw new ApiError(404, "没有这个操作");
  return fn(req, args, actor, account);
});

const LoginBody = z.object({ username: z.string().max(64), password: z.string().max(PASSWORD_MAX), code: z.string().max(12) });

/** 登录（POST）与退出（DELETE）：/<入口>/api/session，不要求已有会话，入口与来源照样校验 */
const session = withAdminPath<{ op: string[] }>(async (req, ctx: Ctx, seg) => {
  const { op } = await ctx.params;
  if (op.length !== 1) throw new ApiError(404, "没有这个操作");
  if (req.method === "POST") {
    const account = await loginAdmin(req, seg, LoginBody.parse(await readJson(req)));
    await prisma.adminLog.create({ data: auditEntry(req, account.username, "account.login", account.username) });
    return ok({ message: "已登录" });
  }
  if (req.method === "DELETE") {
    await logoutAdmin(seg);
    return ok({ message: "已退出" });
  }
  throw new ApiError(404, "没有这个操作");
});

async function route(req: Request, ctx: Ctx) {
  const { op } = await ctx.params;
  return (op[0] === "session" ? session : dispatch)(req, ctx);
}

export const GET = route, POST = route, PUT = route, PATCH = route, DELETE = route;
