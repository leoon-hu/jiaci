/** 后台 · 反馈（需求 3.10 G8）：按状态分流，保留处理记录 */
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/admin/server";
import { feedbackList, RECORDS_PAGE } from "@/lib/admin/stats";
import { qp, pick } from "@/lib/admin/rules";
import { FeedbackActions } from "../_components/client";
import { FeedbackStatus, RecordDetail, recordHref, Pager, RecordFilter, T } from "../_components/ui";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ seg: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function FeedbackPage({ params, searchParams }: Props) {
  const base = await requireAdmin(params);
  const sp = await searchParams;
  const state = pick(qp(sp.state), ["open", "done", "all"] as const);
  const q = qp(sp.q).trim().slice(0, 100);
  const path = base + "/feedback";
  const context = { q, state, page: qp(sp.page) };
  const record = qp(sp.record);
  if (record) {
    const f = await prisma.wordFeedback.findUnique({ where: { id: record }, include: { user: { select: { id: true, email: true } }, word: { select: { spelling: true } } } });
    if (!f) notFound();
    const back = recordHref(path, context);
    return <RecordDetail title="反馈详情" back={back} backLabel="返回反馈列表" fields={[
      ["反馈内容", f.content], ["账号", <a key="user" href={base + "/users/" + f.userId}>{f.user.email}</a>],
      ["词条", <a key="word" href={recordHref(base + "/words", { w: f.word.spelling })}>{f.word.spelling}</a>],
      ["提交时间", <T key="createdAt" d={f.createdAt} />], ["处理状态", <FeedbackStatus key="status" handledAt={f.handledAt} handledBy={f.handledBy} />], ["反馈编号", f.id],
    ]}><div className="mt-12"><FeedbackActions url={base + "/api/feedback/" + f.id} handled={!!f.handledAt} word={f.word.spelling} afterDelete={back} /></div></RecordDetail>;
  }
  const { total, rows, page } = await feedbackList({ state, q, page: qp(sp.page) });
  return (
    <>
      <h1>反馈</h1>
      <RecordFilter action={base + "/feedback"} q={q} placeholder="搜索反馈内容、词条或邮箱" total={total} clearHref={q || state !== "open" ? base + "/feedback" : undefined}>
        <select name="state" aria-label="反馈状态" defaultValue={state}>
          <option value="open">待处理</option><option value="done">已处理</option><option value="all">全部状态</option>
        </select>
      </RecordFilter>
      <div className="adm-tw adm-list-cards">
        <table className="adm-table">
          <thead><tr><th>时间</th><th>账号</th><th>词</th><th>内容</th><th>处理状态</th><th>操作</th></tr></thead>
          <tbody>
            {rows.map((f) => (
              <tr key={f.id}>
                <td data-label="时间"><T key="createdAt" d={f.createdAt} /></td>
                <td data-label="账号"><a href={`${base}/users/${f.user.id}`}>{f.user.email}</a></td>
                <td data-label="词条" className="nw"><a href={`${base}/words?w=${encodeURIComponent(f.word.spelling)}`}>{f.word.display ?? f.word.spelling}</a></td>
                <td data-label="反馈内容" className="wrap"><a key="detail" href={recordHref(path, { q, state, page: String(page), record: f.id })}>{f.content}</a></td>
                <td data-label="处理状态"><FeedbackStatus handledAt={f.handledAt} handledBy={f.handledBy} /></td>
                <td data-label="操作"><FeedbackActions url={`${base}/api/feedback/${f.id}`} handled={!!f.handledAt} word={f.word.spelling} /></td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={6} className="adm-empty">{q ? "没有符合搜索条件的反馈" : state === "open" ? "待处理反馈已清空" : "没有反馈记录"}</td></tr>}
          </tbody>
        </table>
      </div>
      <Pager page={page} total={total} size={RECORDS_PAGE} params={{ q, state }} />
    </>
  );
}
