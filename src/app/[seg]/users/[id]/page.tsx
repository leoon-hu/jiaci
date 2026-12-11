/** 后台 · 用户详情（需求 3.10 G3） */
import { notFound } from "next/navigation";
import { requireAdmin, type AdminSearch } from "@/lib/admin/server";
import { userDetail } from "@/lib/admin/stats";
import { PURGE_AFTER_DAYS } from "@/lib/purge";
import { fmtTime, qp } from "@/lib/admin/rules";
import { ActionButton, BanForm } from "../../_components/client";
import { SectionLinks, FeedbackStatus, Stat, T, num, BOOK_TYPE, GEN_BADGE, GEN_LABEL, RESULT_LABEL, SOURCE_LABEL } from "../../_components/ui";

export const dynamic = "force-dynamic";

export default async function UserPage({ params, searchParams }: AdminSearch & { params: Promise<{ seg: string; id: string }> }) {
  const base = await requireAdmin(params);
  const { id } = await params;
  const sp = await searchParams;
  const listQuery = new URLSearchParams();
  for (const k of ["q", "filter", "sort", "page"]) {
    const value = qp(sp[k]).slice(0, 100);
    if (value) listQuery.set(k, value);
  }
  const d = await userDetail(id);
  if (!d) notFound();
  const { user: u } = d;
  const api = `${base}/api`;
  const purgeAt = u.deletedAt ? new Date(u.deletedAt.getTime() + PURGE_AFTER_DAYS * 86_400_000) : null;
  const wordOf = (w: { spelling: string; display: string | null }) => <a href={`${base}/words?w=${encodeURIComponent(w.spelling)}`}>{w.display ?? w.spelling}</a>;
  return (
    <>
      <p className="small"><a href={`${base}/users${listQuery.size ? "?" + listQuery : ""}`}>← 用户列表</a></p>
      <h1>{u.email} {u.deletedAt ? <span className="adm-badge bad">已注销</span> : <span className="adm-badge ok">有效</span>}</h1>
      <div className="adm-actions">
        <ActionButton url={`${api}/users/${u.id}/logout`} label={`强制下线（${d.activeSessions} 个会话）`} confirm={`删掉 ${u.email} 的全部会话？对方要重新登录。`} />
        {u.deletedAt
          ? <ActionButton url={`${api}/users/${u.id}/restore`} label="恢复账号" variant="soft" confirm={`撤回 ${u.email} 的注销？`} />
          : <ActionButton url={`${api}/users/${u.id}/delete`} label="注销账号" variant="danger-soft" confirm={`注销 ${u.email}？立即不能登录，${PURGE_AFTER_DAYS} 天后彻底删除（期间可恢复）。`} />}
      </div>
      {purgeAt && <p className="adm-note">注销于 {fmtTime(u.deletedAt)}，{fmtTime(purgeAt)} 之后由清理任务彻底删除。</p>}

      <SectionLinks items={[["profile", "学习概况"], ["activity", "学习记录"], ["sessions", "会话"], ["generation", "AI 生成"], ["feedback", "反馈"]]} />
      <h2 id="profile">概况</h2>
      <div className="adm-grid">
        <Stat label="打分总数" href={base + "/study?q=" + encodeURIComponent(u.email)} value={d.ratingsTotal} />
        <Stat label="学习中" value={d.status.learning ?? 0} />
        <Stat label="已掌握" value={d.status.mastered ?? 0} />
        <Stat label="已移出" value={d.status.removed ?? 0} />
        <Stat label="备注" value={d.notes} />
        <Stat label="自己的词库" value={d.books.length} />
      </div>
      <div className="adm-cols mt-12">
        <div className="adm-box">
          <h3>账号</h3>
          <dl className="adm-kv">
            <dt>注册</dt><dd><T d={u.createdAt} /></dd>
            <dt>条款</dt><dd>{u.termsVersion ? `第 ${u.termsVersion} 版，${fmtTime(u.termsAcceptedAt)} 同意` : "—"}</dd>
            <dt>当前词库</dt><dd>{d.current ? <a href={base + "/content?tab=books&record=" + d.current.id}>{d.current.name}（{BOOK_TYPE[d.current.type]}）</a> : "—"}</dd>
            <dt>账号 ID</dt><dd className="mono small">{u.id}</dd>
          </dl>
          <h3>设置</h3>
          <pre className="adm-pre">{JSON.stringify(u.settings, null, 2)}</pre>
        </div>
        <div className="adm-box">
          <h3>自己的词库</h3>
          {d.books.length ? (
            <div className="adm-table-scroll"><table className="adm-table"><tbody>
              {d.books.map((b) => <tr key={b.id}><td><a href={base + "/content?tab=books&record=" + b.id}>{b.name}</a></td><td>{BOOK_TYPE[b.type]}</td><td className="n">{num(b.wordCount)} 词</td><td><T d={b.createdAt} /></td></tr>)}
            </tbody></table></div>
          ) : <div className="adm-empty">没有</div>}
        </div>
      </div>


      <h2 id="activity">最近 50 条学习记录</h2>
      <div className="adm-tw">
        <table className="adm-table">
          <thead><tr><th>时间</th><th>词</th><th>结果</th><th>来源</th><th className="n">下次间隔</th><th>进度</th></tr></thead>
          <tbody>
            {d.logs.map((l) => (
              <tr key={l.id}><td><a href={base + "/study?record=" + l.id}><T d={l.studiedAt} /></a></td><td>{wordOf(l.word)}</td><td>{RESULT_LABEL[l.result]}</td><td>{SOURCE_LABEL[l.source]}</td><td className="n">{l.nextInterval} 天</td><td>{l.scope ? "独立进度" : "全局"}</td></tr>
            ))}
            {!d.logs.length && <tr><td colSpan={6} className="adm-empty">还没有学习记录</td></tr>}
          </tbody>
        </table>
      </div>

      <h2 id="sessions">会话</h2>
      <div className="adm-tw">
        <table className="adm-table">
          <thead><tr><th>登录</th><th>最近使用</th><th>到期</th><th>状态</th></tr></thead>
          <tbody>
            {d.sessions.map((s, i) => <tr key={i}><td><T d={s.createdAt} /></td><td><T d={s.lastSeen} /></td><td><T d={s.expiresAt} /></td><td>{s.expiresAt > new Date() ? <span className="adm-badge ok">有效</span> : <span className="adm-badge">过期</span>}</td></tr>)}
            {!d.sessions.length && <tr><td colSpan={4} className="adm-empty">没有会话</td></tr>}
          </tbody>
        </table>
      </div>

      <h2 id="generation">AI 生成<span className="muted">最近 20 条</span></h2>
      <div className="adm-box">
        {d.activeBan
          ? <div className="adm-actions"><span className="adm-badge bad">封禁中，到 {fmtTime(d.activeBan.until)}</span><span className="small muted">{d.activeBan.reason}</span><ActionButton url={`${api}/bans/${d.activeBan.id}`} method="DELETE" label="解封" confirm="解除这条封禁？" /></div>
          : <BanForm api={api} target={u.email} />}
        {d.aiReqs.length ? (
          <div className="adm-table-scroll"><table className="adm-table mt-12">
            <thead><tr><th>时间</th><th>词</th><th>IP</th><th>状态</th><th>原因</th></tr></thead>
            <tbody>{d.aiReqs.map((r) => <tr key={r.id}><td><a href={base + "/ai?record=" + r.id}><T d={r.createdAt} /></a></td><td><a href={`${base}/words?w=${encodeURIComponent(r.spelling)}`}>{r.spelling}</a></td><td className="mono">{r.ip}</td><td><span className={`adm-badge ${GEN_BADGE[r.status]}`}>{GEN_LABEL[r.status]}</span></td><td>{r.reason ?? ""}</td></tr>)}</tbody>
          </table></div>
        ) : <div className="adm-empty">没有生成记录</div>}
      </div>

      <h2 id="feedback">反馈<span className="muted">最近 20 条</span></h2>
      <div className="adm-tw">
        <table className="adm-table">
          <thead><tr><th>时间</th><th>词</th><th>内容</th><th>状态</th></tr></thead>
          <tbody>
            {d.feedback.map((f) => <tr key={f.id}><td><T d={f.createdAt} /></td><td>{wordOf(f.word)}</td><td className="wrap"><a href={base + "/feedback?state=all&record=" + f.id}>{f.content}</a></td><td><FeedbackStatus handledAt={f.handledAt} handledBy={f.handledBy} /></td></tr>)}
            {!d.feedback.length && <tr><td colSpan={4} className="adm-empty">没有反馈</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="adm-note">各状态的词数按全局进度算（不含开了独立进度的词库）。</p>
    </>
  );
}
