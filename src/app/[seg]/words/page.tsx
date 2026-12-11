/** 后台 · 词条（需求 3.10 G6）：按拼写查一个词，可以删掉某一家的 AI 资料 */
import { requireAdmin } from "@/lib/admin/server";
import { RECORDS_PAGE, wordInfo } from "@/lib/admin/stats";
import { wordList } from "@/lib/admin/records";
import { fmtLatency, pick, qp } from "@/lib/admin/rules";
import { normalizeWord } from "@/lib/words";
import { dictUrl } from "@/lib/dict-url";
import { AI_PROVIDERS, AI_PROVIDER_LABEL } from "@/lib/ai/providers";
import { ActionButton, FeedbackActions, RecordEditor } from "../_components/client";
import { EditPanel, FeedbackStatus, Pager, RecordFilter, RecordTable, recordHref, T, GEN_BADGE, GEN_LABEL } from "../_components/ui";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ seg: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function WordsPage({ params, searchParams }: Props) {
  const base = await requireAdmin(params);
  const sp = await searchParams;
  const raw = qp(sp.w).trim().slice(0, 100);
  const q = qp(sp.q).trim().slice(0, 100);
  const kind = pick(qp(sp.kind), ["all", "word", "phrase"] as const);
  const coverage = pick(qp(sp.list), ["all", "missing", "manual"] as const);
  const filters = { q, kind, list: coverage };
  const path = base + "/words";
  const back = recordHref(path, { ...filters, page: qp(sp.page) });
  const queue = raw ? null : await wordList(q, kind, coverage, qp(sp.page));
  const spelling = raw ? normalizeWord(raw).toLowerCase() : "";
  const r = spelling ? await wordInfo(spelling) : null;
  return (
    <>
      {!r?.word && <h1>词条</h1>}
      {queue ? <>
        <RecordFilter action={path} q={q} total={queue.total} placeholder="搜索拼写或中文释义" clearHref={q || kind !== "all" || coverage !== "all" ? path : undefined}>
          <select name="kind" aria-label="词条类型" defaultValue={kind}><option value="all">全部类型</option><option value="word">单词</option><option value="phrase">短语</option></select>
          <select name="list" aria-label="资料范围" defaultValue={coverage}><option value="all">全部资料</option><option value="missing">缺少 AI 资料</option><option value="manual">后台已校订</option></select>
        </RecordFilter>
        <RecordTable columns={["词条", "类型", "中文释义", "AI 资料"]} rows={queue.rows.map(w => ({ id: w.spelling, cells: [
          <a key="detail" href={recordHref(path, { ...filters, page: String(queue.page), w: w.spelling })}>{w.display ?? w.spelling}</a>, w.kind === "phrase" ? "短语" : "单词",
          w.translation?.split("\n")[0] || "—", [w.aiDeepseek && "DeepSeek", w.aiOpenai && "OpenAI"].filter(Boolean).join(" / ") || "暂无",
        ] }))} /><Pager {...queue} size={RECORDS_PAGE} params={filters} />
      </> : <p className="small"><a href={back}>← 返回词条列表</a></p>}
      {r && !r.word && <p className="adm-empty adm-box">没有「{spelling}」这个词条{r.inDict ? "；ECDICT 词典里有，用户添加 / 备注 / 生成时会建词条行" : "，词典里也没有"}。</p>}
      {r?.word && (() => {
        const w = r.word;
        const ai = { deepseek: w.aiDeepseek, openai: w.aiOpenai };
        return (
          <>
            <h1>{w.display ?? w.spelling} <span className="small muted">{w.kind === "phrase" ? "短语" : "单词"}{w.phonetic ? ` · ${w.phonetic}` : ""}</span></h1>
            <div className="adm-actions">
              <a className="btn btn-sm btn-secondary" href={recordHref(base + "/content", { tab: "books", word: w.spelling })}>所在词库</a>
              <a className="btn btn-sm btn-secondary" href={recordHref(base + "/content", { tab: "audio", q: w.spelling })}>相关发音</a>
              <a className="btn btn-sm btn-secondary" href={dictUrl(w.spelling)} target="_blank" rel="noopener noreferrer">公开词条页 ↗</a>
            </div>
            <div className="adm-cols mt-12">
              <div className="adm-box">
                <h3>词典字段</h3>
                <dl className="adm-kv">
                  <dt>释义</dt><dd className="wrap">{w.translation ?? "—"}</dd>
                  <dt>柯林斯 / 牛津</dt><dd>{w.collins ? `${w.collins} 星` : "—"} / {w.oxford ? "牛津 3000" : "—"}</dd>
                  <dt>词频</dt><dd>当代 {w.frq ?? "—"} · BNC {w.bnc ?? "—"}</dd>
                  <dt>标签</dt><dd>{w.tags.join(" ") || "—"}</dd>
                  <dt>词形</dt><dd className="mono small">{w.exchange ?? "—"}</dd>
                  <dt>来源</dt><dd>{w.dictSource === "admin" ? "后台校订" : w.dictSource ?? "—"} · 建于 {<T key="createdAt" d={w.createdAt} />}</dd>
                </dl>
                <EditPanel className="mt-12" label="编辑词典字段">
                  <RecordEditor key={w.dictUpdatedAt?.toISOString() ?? w.id} url={base + "/api/words/" + w.id} label="保存词典字段" extra={{ version: w.dictUpdatedAt?.toISOString() ?? null }}
                    fields={[{ name: "phonetic", label: "音标", value: w.phonetic ?? "", max: 200 }, { name: "translation", label: "中文释义", value: w.translation ?? "", max: 16000, required: true, multiline: true }]} />
                </EditPanel>
              </div>
              <div className="adm-box">
                <h3>AI 资料</h3>
                {AI_PROVIDERS.map((p) => {
                  const row = ai[p];
                  return (
                    <div key={p} className="mb-12">
                      <b>{AI_PROVIDER_LABEL[p]}</b>{" "}
                      {row ? (
                        <>
                          <span className="adm-badge ok">有</span>
                          <div className="small mt-8">{row.corePos ? <i>{row.corePos} </i> : null}{row.core ?? "（没有核心义）"}</div>
                          <div className="small muted">{row.source} · <T key="generatedAt" d={row.generatedAt} /></div>
                          <div className="mt-8"><ActionButton url={`${base}/api/words/ai`} method="DELETE" body={{ spelling: w.spelling, provider: p }} label={`删掉 ${AI_PROVIDER_LABEL[p]} 资料`} variant="danger-soft" confirm={`删掉 ${w.spelling} 的 ${AI_PROVIDER_LABEL[p]} 资料？两家都没有时用户可以重新生成。`} /></div>
                        </>
                      ) : <span className="adm-badge">没有</span>}
                    </div>
                  );
                })}
              </div>
            </div>
            <h2>反馈<span className="muted">最近 50 条</span></h2>
            <div className="adm-tw">
              <table className="adm-table">
                <thead><tr><th>时间</th><th>账号</th><th>内容</th><th>状态</th><th>操作</th></tr></thead>
                <tbody>
                  {r.feedback.map((f) => <tr key={f.id}><td><T key="createdAt" d={f.createdAt} /></td><td><a href={`${base}/users/${f.user.id}`}>{f.user.email}</a></td><td className="wrap"><a href={recordHref(base + "/feedback", { state: "all", record: f.id })}>{f.content}</a></td><td><FeedbackStatus handledAt={f.handledAt} handledBy={f.handledBy} /></td><td><FeedbackActions url={`${base}/api/feedback/${f.id}`} handled={!!f.handledAt} word={w.spelling} /></td></tr>)}
                  {!r.feedback.length && <tr><td colSpan={5} className="adm-empty">没有反馈</td></tr>}
                </tbody>
              </table>
            </div>
            {r.requests.length > 0 && (
              <>
                <h2>生成记录<span className="muted">最近 10 条</span></h2>
                <div className="adm-tw">
                  <table className="adm-table">
                    <thead><tr><th>时间</th><th>账号</th><th>状态</th><th>原因</th><th className="n">耗时</th></tr></thead>
                    <tbody>{r.requests.map((q) => <tr key={q.id}><td><a href={recordHref(base + "/ai", { record: q.id })}><T d={q.createdAt} /></a></td><td><a href={`${base}/users/${q.user.id}`}>{q.user.email}</a></td><td><span className={`adm-badge ${GEN_BADGE[q.status]}`}>{GEN_LABEL[q.status]}</span></td><td>{q.reason ?? ""}</td><td className="n">{fmtLatency(q.durationMs)}</td></tr>)}</tbody>
                  </table>
                </div>
              </>
            )}
          </>
        );
      })()}
    </>
  );
}
