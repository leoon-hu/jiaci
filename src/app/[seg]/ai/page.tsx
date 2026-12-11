import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { hasGenerateKey } from "@/lib/ai/generate-state";
import { requireAdmin, type AdminParams, type AdminSearch } from "@/lib/admin/server";
import { aiRequests, literalSearch, pageRecords, RECORDS_PAGE } from "@/lib/admin/stats";
import { fmtLatency, pick, qp } from "@/lib/admin/rules";
import { ActionButton, BanForm } from "../_components/client";
import { EditPanel, HiddenParams, Pager, RecordDetail, RecordFilter, RecordTable, recordHref, T, GEN_BADGE, GEN_LABEL } from "../_components/ui";

export const dynamic = "force-dynamic";
const reasons: Record<string, string> = { limit_daily: "超过每日次数", limit_minute: "超过每分钟次数", limit_ip: "超过 IP 每日次数", busy: "服务器忙", exists: "已有资料", unknown: "查无此词" };
const reasonLabel = (value: string | null) => value ? reasons[value] ?? value : "—";

export default async function AiPage({ params, searchParams }: AdminParams & AdminSearch) {
  const base = await requireAdmin(params);
  const sp = await searchParams;
  const path = base + "/ai";
  const q = qp(sp.q).trim().slice(0, 100);
  const status = pick(qp(sp.status), ["all", "pending", "ok", "failed", "refused"] as const);
  const period = pick(qp(sp.period), ["all", "today", "week"] as const);
  const filters = { q, status, period };
  const record = qp(sp.record);
  if (record) {
    const r = await prisma.wordAiRequest.findUnique({ where: { id: record }, include: { user: { select: { id: true, email: true } } } });
    if (!r) notFound();
    return <RecordDetail title="生成请求详情" back={recordHref(path, { ...filters, page: qp(sp.page) })} backLabel="返回生成请求" fields={[
      ["词条", <a key="word" href={recordHref(base + "/words", { w: r.spelling })}>{r.spelling}</a>], ["账号", <a key="user" href={base + "/users/" + r.userId}>{r.user.email}</a>],
      ["状态", GEN_LABEL[r.status]], ["原因", reasonLabel(r.reason)], ["请求时间", <T key="createdAt" d={r.createdAt} />],
      ["耗时", fmtLatency(r.durationMs)], ["IP", r.ip], ["请求编号", r.id],
    ]} />;
  }
  const bans = qp(sp.tab) === "bans";
  let body;
  if (bans) {
    const state = pick(qp(sp.state), ["active", "expired", "all"] as const);
    const now = new Date();
    const search = literalSearch(q);
    const where = { until: state === "active" ? { gt: now } : state === "expired" ? { lte: now } : undefined,
      OR: q ? [{ user: { email: search } }, { ip: search }, { reason: search }] : undefined };
    const list = await pageRecords(prisma.wordAiBan.count({ where }), qp(sp.page), limits => prisma.wordAiBan.findMany({
      ...limits, where, include: { user: { select: { id: true, email: true } } }, orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    }));
    body = <section id="bans">
      <EditPanel className="adm-box" label="新增封禁"><BanForm api={base + "/api"} /></EditPanel>
      <h2>封禁记录</h2><RecordFilter action={path} q={q} total={list.total} placeholder="搜索邮箱、IP 或原因" clearHref={q || state !== "active" ? path + "?tab=bans" : undefined}>
        <HiddenParams values={{ tab: "bans" }} /><select name="state" aria-label="封禁状态" defaultValue={state}><option value="active">生效中</option><option value="expired">已到期</option><option value="all">全部状态</option></select>
      </RecordFilter>
      <RecordTable columns={["对象", "原因", "封禁时间", "到期时间", "操作"]} rows={list.rows.map(b => ({ id: b.id, cells: [
        b.user ? <a key="user" href={base + "/users/" + b.user.id}>{b.user.email}</a> : b.ip, b.reason, <T key="createdAt" d={b.createdAt} />, <T key="until" d={b.until} />,
        b.until > now ? <ActionButton url={base + "/api/bans/" + b.id} method="DELETE" label="解封" confirm={`解除对 ${b.user?.email ?? b.ip} 的这条封禁？`} /> : "已到期",
      ] }))} /><Pager {...list} params={{ tab: "bans", q, state }} size={RECORDS_PAGE} />
    </section>;
  } else {
    const list = await aiRequests({ ...filters, page: qp(sp.page) });
    body = <section id="requests">
      <RecordFilter action={path} q={q} total={list.total} placeholder="搜索词条、邮箱或 IP" clearHref={q || status !== "all" || period !== "all" ? path : undefined}>
        <select name="status" aria-label="请求状态" defaultValue={status}><option value="all">全部状态</option>{Object.entries(GEN_LABEL).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select name="period" aria-label="请求时间" defaultValue={period}><option value="all">全部时间</option><option value="today">今天</option><option value="week">近 7 天</option></select>
      </RecordFilter>
      <RecordTable columns={["请求时间", "账号", "词条", "状态", "原因", "耗时"]} rows={list.rows.map(r => ({ id: r.id, cells: [
        <a key="detail" href={recordHref(path, { ...filters, page: String(list.page), record: r.id })}><T key="createdAt" d={r.createdAt} /></a>,
        <a key="user" href={base + "/users/" + r.userId}>{r.user.email}</a>, <a key="word" href={recordHref(base + "/words", { w: r.spelling })}>{r.spelling}</a>,
        <span key="status" className={"adm-badge " + GEN_BADGE[r.status]}>{GEN_LABEL[r.status]}</span>, reasonLabel(r.reason), fmtLatency(r.durationMs),
      ] }))} /><Pager {...list} params={filters} size={RECORDS_PAGE} />
    </section>;
  }
  return <><h1>AI 生成</h1>
    {!hasGenerateKey() && <p className="adm-notice">AI 生成尚未启用。配置 DEEPSEEK_API_KEY 后可生成资料。</p>}
    <nav aria-label="AI 生成管理" className="adm-data-tabs"><a href={path} aria-current={bans ? undefined : "page"}>生成请求</a>
      <a href={path + "?tab=bans"} aria-current={bans ? "page" : undefined}>封禁管理</a><a href={base + "/config?group=ai"}>生成配置 →</a></nav>{body}
  </>;
}
