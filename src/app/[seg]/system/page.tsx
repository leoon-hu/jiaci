/** 后台 · 系统（需求 3.10 G9 + G10）：进程与服务器状态、数据库大小、手动维护、后台操作记录 */
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireAdmin, type AdminParams, type AdminSearch } from "@/lib/admin/server";
import { systemStats, RECORDS_PAGE } from "@/lib/admin/stats";
import { qp } from "@/lib/admin/rules";
import { ActionButton } from "../_components/client";
import { RecordDetail, recordHref, SectionLinks, Pager, RecordFilter, T, num } from "../_components/ui";

export const dynamic = "force-dynamic";

const ACTION_LABEL: Record<string, string> = {
  "user.logout": "强制下线", "user.delete": "注销账号", "user.restore": "恢复账号", "ban.add": "封禁 AI 生成", "ban.remove": "解封",
  "book.add": "词库添加成员", "book.remove": "词库移出成员", "word.edit": "编辑词典字段", "book.rename": "修改词库名称", "audio.clear": "清除单条音频失败记录", "account.login": "后台登录", "account.password": "修改后台密码", "feedback.resolve": "处理反馈", "feedback.reopen": "重新打开反馈", "feedback.delete": "删除反馈", "ai.delete": "删 AI 资料", "config.set": "改配置", "maint.purge": "运行清理任务", "maint.audio_failed": "清音频失败记录",
};

export default async function SystemPage({ params, searchParams }: AdminParams & AdminSearch) {
  const base = await requireAdmin(params);
  const sp = await searchParams;
  const q = qp(sp.q).trim().slice(0, 100);
  const action = Object.hasOwn(ACTION_LABEL, qp(sp.action)) ? qp(sp.action) : "";
  const record = qp(sp.record);
  const path = base + "/system";
  if (record) {
    const log = await prisma.adminLog.findUnique({ where: { id: record } });
    if (!log) notFound();
    return <RecordDetail title="操作记录详情" back={recordHref(path, { q, action, page: qp(sp.page) })} backLabel="返回操作记录" fields={[
      ["操作", ACTION_LABEL[log.action] ?? log.action], ["操作人", log.actor ?? "历史记录未登记"], ["对象", log.target],
      ["操作时间", <T key="time" d={log.createdAt} />], ["IP", log.ip], ["记录编号", log.id],
    ]}>{log.detail && <section className="adm-box mt-12"><h2>操作明细</h2><pre className="adm-pre">{JSON.stringify(log.detail, null, 2)}</pre></section>}</RecordDetail>;
  }
  const s = await systemStats({ q, action, page: qp(sp.page) });
  const audit = base + "/system#audit";
  return (
    <>
      <h1>系统</h1>
      <SectionLinks items={[["audit", "操作记录"], ["maintenance", "维护"]]} />
      <h2 id="audit">后台操作记录<span className="muted">保留一年</span></h2>
      <RecordFilter action={audit} q={q} placeholder="搜索操作人、对象或 IP" total={s.logs.total} clearHref={q || action ? audit : undefined}>
        <select name="action" aria-label="操作类型" defaultValue={action}><option value="">全部操作</option>{Object.entries(ACTION_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      </RecordFilter>
      <div className="adm-tw adm-list-cards">
        <table className="adm-table">
          <thead><tr><th>时间</th><th>操作人</th><th>操作</th><th>对象</th><th>IP</th></tr></thead>
          <tbody>
            {s.logs.rows.map((l) => (
              <tr key={l.id}>
                <td data-label="时间"><T d={l.createdAt} /></td><td data-label="操作人">{l.actor ?? "历史记录未登记"}</td><td data-label="操作类型" className="nw"><a href={recordHref(path, { q, action, page: String(s.logs.page), record: l.id })}>{ACTION_LABEL[l.action] ?? l.action}</a></td><td data-label="对象">{l.target ?? "—"}</td>
                <td data-label="IP" className="mono">{l.ip}</td>
              </tr>
            ))}
            {!s.logs.rows.length && <tr><td colSpan={5} className="adm-empty">没有符合条件的操作记录</td></tr>}
          </tbody>
        </table>
      </div>
      <Pager {...s.logs} size={RECORDS_PAGE} params={{ q, action }} anchor="#audit" />

      <h2 id="maintenance">维护</h2>
      <div className="adm-actions">
        <ActionButton url={`${base}/api/maint/purge`} label="运行清理任务" variant="danger-soft" confirm="现在运行清理任务？注销满 30 天的账号会被彻底删除，另外删过期会话与验证码、旧的生成记录与封禁、一年前的后台操作记录。" />
        <ActionButton url={`${base}/api/maint/audio-failed`} label={`清除音频失败记录（${num(s.failedClips)}）`} variant="danger-soft" confirm="删掉全部合成失败的记录？下次用到时会重新合成。" />
      </div>
      <p className="adm-note">清理任务平时由服务器的定时任务每天跑；这里与它是同一份逻辑。</p>

    </>
  );
}
