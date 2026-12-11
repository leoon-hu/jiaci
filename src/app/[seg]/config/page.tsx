import { notFound } from "next/navigation";
import { requireAdmin, type AdminParams } from "@/lib/admin/server";
import { clampPage, qp } from "@/lib/admin/rules";
import { configList, RECORDS_PAGE } from "@/lib/admin/stats";
import { ConfigEditor } from "../_components/client";
import { Pager, RecordDetail, RecordTable, recordHref, T, num } from "../_components/ui";

const MODULES: Record<string, string> = {
  site: "站点", mail: "邮件", otp: "验证码", session: "会话", ai: "AI 生成", study: "学习",
  import: "导入", public: "公开词条", detail: "词条详情", wordbook: "词库", tts: "发音", legal: "协议",
};

export const dynamic = "force-dynamic";

type Props = AdminParams & { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function ConfigPage({ params, searchParams }: Props) {
  const base = await requireAdmin(params);
  const { known, stale } = await configList();
  const sp = await searchParams;
  const q = qp(sp.q).trim().slice(0, 100);
  const modules = [...new Set([...known, ...stale].map(c => c.key.split(".")[0]))].sort();
  const group = modules.includes(qp(sp.group)) ? qp(sp.group) : "";
  const modified = qp(sp.view) === "changed";
  const matches = (c: { key: string; description: string | null }) =>
    (!group || c.key.split(".")[0] === group) && (c.key + " " + (c.description ?? "")).toLowerCase().includes(q.toLowerCase());
  const rows = known.filter(c => matches(c) && (!modified || (c.value !== null && c.value !== c.def)));
  const old = modified ? [] : stale.filter(matches);
  const matchesList = [...rows, ...old];
  const page = clampPage(qp(sp.page), matchesList.length, RECORDS_PAGE);
  const path = base + "/config";
  const context = { q, group, view: modified ? "changed" : "" };
  const listContext = { ...context, page: String(page) };
  const key = qp(sp.key);
  if (key) {
    const setting = known.find(c => c.key === key);
    const entry = setting ?? stale.find(c => c.key === key);
    if (!entry) notFound();
    const changed = setting && setting.value !== null && setting.value !== setting.def;
    const moduleKey = key.split(".")[0];
    return <RecordDetail title={key} back={recordHref(path, listContext)} backLabel="返回配置列表" fields={[
      ["模块", MODULES[moduleKey] ?? moduleKey], ["说明", entry.description], ["状态", setting ? changed ? "已修改" : "默认" : "历史配置 · 只读"],
      ["更新时间", <T key="time" d={entry.updatedAt} />], ...(setting ? [["默认值", setting.def || "（空）"] as [string,string]] : [["历史值", entry.value ?? "（空）"] as [string,string]]),
    ]}>{setting && <section className="adm-box mt-12 adm-config-detail"><h2>当前值</h2>
      <ConfigEditor key={setting.value} api={base + "/api"} k={setting.key} value={setting.value} def={setting.def} />
    </section>}</RecordDetail>;
  }
  return (
    <>
      <h1>配置</h1>
      <form className="adm-form" method="get">
        <input type="search" name="q" aria-label="搜索配置" placeholder="搜索配置键或说明" maxLength={100} defaultValue={q} />
        <select name="group" aria-label="配置模块" defaultValue={group}><option value="">全部模块</option>
          {modules.map(k => <option key={k} value={k}>{MODULES[k] ?? k}</option>)}
        </select>
        <select name="view" aria-label="配置状态" defaultValue={modified ? "changed" : "all"}>
          <option value="all">全部配置</option><option value="changed">仅看已修改</option>
        </select>
        <button className="btn btn-sm btn-primary" type="submit">查询</button>
        {(q || modified || group) && <a href={base + "/config"}>清除筛选</a>}
        <span className="adm-count">共 {num(rows.length + old.length)} 项</span>
      </form>
      <RecordTable columns={["配置键", "说明", "当前值", "状态"]} empty="没有符合条件的配置项" rows={matchesList.slice((page - 1) * RECORDS_PAGE, page * RECORDS_PAGE).map(c => {
        const value = c.value ?? ("def" in c ? c.def : "");
        return { id: c.key, cells: [<a key="setting" id={c.key} href={recordHref(path, { ...listContext, key: c.key })}>{c.key}</a>,
          c.description ?? "—", value.length > 70 ? value.slice(0, 70) + "…" : value || "（空）",
          "def" in c ? c.value !== null && c.value !== c.def ? "已修改" : "默认" : "历史 · 只读"] };
      })} />
      <Pager page={page} size={RECORDS_PAGE} total={matchesList.length} params={context} />
    </>
  );
}
