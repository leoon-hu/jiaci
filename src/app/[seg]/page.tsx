import { requireAdmin, type AdminParams } from "@/lib/admin/server";
import { fmtTime } from "@/lib/admin/rules";
import { overviewStats } from "@/lib/admin/stats";
import { T, num } from "./_components/ui";
import { OverviewTrends } from "./_components/OverviewTrends";

export const dynamic = "force-dynamic";

export default async function AdminHome({ params }: AdminParams) {
  const base = await requireAdmin(params);
  const s = await overviewStats();
  return (
    <>
      <header className="adm-title"><h1>概览</h1><time dateTime={s.asOf.toISOString()}>截至 {fmtTime(s.asOf)}（北京时间）</time></header>
      <OverviewTrends days={s.trend} />
      <section className="adm-inbox" aria-labelledby="inbox-title">
        <h2 id="inbox-title">运营待办</h2>
        <div>
          <a href={base + "/feedback?state=open"}><span>待处理反馈</span><strong>{num(s.feedbackOpen)}</strong><span aria-hidden="true">→</span></a>
          <a href={base + "/ai?status=failed&period=today#requests"}><span>今日生成失败</span><strong>{num(s.aiFailed)}</strong><span aria-hidden="true">→</span></a>
          <a href={base + "/content?tab=audio&status=failed"}><span>音频合成失败</span><strong>{num(s.audioFailed)}</strong><span aria-hidden="true">→</span></a>
        </div>
      </section>
      <h2>待处理最久的反馈</h2>
      <div className="adm-tw"><table className="adm-table">
        <thead><tr><th>词条</th><th>反馈内容</th><th>提交时间</th></tr></thead>
        <tbody>{s.recentFeedback.map(f => <tr key={f.id}><td><a href={base + "/feedback?record=" + f.id}>{f.word.spelling}</a></td><td className="wrap">{f.content}</td><td><T d={f.createdAt} /></td></tr>)}
          {!s.recentFeedback.length && <tr><td colSpan={3} className="adm-empty">待处理反馈已清空</td></tr>}
        </tbody></table></div>
    </>
  );
}
