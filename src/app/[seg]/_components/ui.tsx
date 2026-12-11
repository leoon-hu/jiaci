/** 后台的统计卡片、列表、分页与记录详情。 */
import { fmtTime } from "@/lib/admin/rules";

export const num = (n: number | null | undefined) => (n ?? 0).toLocaleString("en-US");

export function Stat({ label, value, sub, href }: { label: string; value: React.ReactNode; sub?: React.ReactNode; href?: string }) {
  const content = <>
    <div className="adm-stat-l">{label}{href && <span aria-hidden="true">↗</span>}</div>
    <div className="adm-stat-v">{typeof value === "number" ? num(value) : value}</div>
    {sub != null && <div className="adm-stat-s">{sub}</div>}
  </>;
  return href ? <a className="adm-stat" href={href}>{content}</a> : <div className="adm-stat">{content}</div>;
}

/** 分页：保留其它查询参数，只换 page */
export function Pager({ page, total, size, params, anchor = "", pageKey = "page" }: { anchor?: string; pageKey?: string; page: number; total: number; size: number; params: Record<string, string> }) {
  const last = Math.max(1, Math.ceil(total / size));
  if (last <= 1) return null;
  const href = (p: number) => "?" + new URLSearchParams({ ...params, [pageKey]: String(p) }).toString() + anchor;
  return (
    <div className="adm-pager">
      {page > 1 ? <a className="btn btn-sm btn-secondary" href={href(page - 1)}>上一页</a> : <span className="btn btn-sm btn-secondary" aria-disabled="true" style={{ opacity: 0.4 }}>上一页</span>}
      <span className="muted">第 {page} / {last} 页 · 共 {num(total)} 条</span>
      {page < last ? <a className="btn btn-sm btn-secondary" href={href(page + 1)}>下一页</a> : <span className="btn btn-sm btn-secondary" aria-disabled="true" style={{ opacity: 0.4 }}>下一页</span>}
    </div>
  );
}

export const T = ({ d }: { d: Date | string | null | undefined }) => <span className="nw">{fmtTime(d)}</span>;

/** 打分结果、进度状态、生成状态的中文 */
export const RESULT_LABEL: Record<string, string> = { know: "认识", fuzzy: "模糊", master: "已掌握", reset: "重新记", remove: "移出" };
export const SOURCE_LABEL: Record<string, string> = { study: "学习卡片", list: "列表 / 跑步模式" };
export const STATUS_LABEL: Record<string, string> = { new: "未开始", learning: "学习中", mastered: "已掌握", removed: "已移出" };
export const GEN_LABEL: Record<string, string> = { pending: "生成中", ok: "成功", failed: "出错", refused: "没放行" };
export const GEN_BADGE: Record<string, string> = { pending: "info", ok: "ok", failed: "bad", refused: "warn" };
export const BOOK_TYPE: Record<string, string> = { builtin: "内置", import: "导入", custom: "自建" };

/** 保留 URL 中的筛选条件，允许收藏和从概览直接进入同一组结果。 */
export function RecordFilter({ action, q, placeholder, children, total, clearHref, name = "q" }: {
  name?: string;
  action: string; q: string; placeholder: string; total: number; children: React.ReactNode; clearHref?: string;
}) {
  return <form className="adm-form" action={action} method="get" role="search">
    <input type="search" name={name} aria-label={placeholder} placeholder={placeholder} maxLength={100} defaultValue={q} />
    {children}
    <button className="btn btn-sm btn-primary" type="submit">查询</button>
    {clearHref && <a href={clearHref}>清除筛选</a>}
    <span className="adm-count">共 {num(total)} 条</span>
  </form>;
}

export function FeedbackStatus({ handledAt, handledBy }: { handledAt: Date | null; handledBy: string | null }) {
  return <>
    <span className={handledAt ? "adm-badge ok" : "adm-badge warn"}>{handledAt ? "已处理" : "待处理"}</span>
    {handledAt && <div className="adm-record-meta">{handledBy}<br /><T d={handledAt} /></div>}
  </>;
}

export function SectionLinks({ items }: { items: [string, string][] }) {
  return <nav className="adm-section-links" aria-label="本页导航">{items.map(([id, name]) => <a key={id} href={"#" + id}>{name}</a>)}</nav>;
}

/** URL 仅由本页已解析的条件组成，详情链接与返回链接共用同一组条件。 */
export function recordHref(path: string, params: Record<string, string>) {
  const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== ""));
  return path + (query.size ? "?" + query : "");
}

export function HiddenParams({ values }: { values: Record<string, string> }) {
  return Object.entries(values).map(([k, v]) => v && <input key={k} type="hidden" name={k} value={v} />);
}

export function RecordTable({ columns, rows, empty = "没有符合条件的记录" }: {
  columns: string[]; rows: { id: string; cells: React.ReactNode[] }[]; empty?: string;
}) {
  return <div className="adm-tw adm-list-cards"><table className="adm-table">
    <thead><tr>{columns.map(title => <th scope="col" key={title}>{title}</th>)}</tr></thead>
    <tbody>{rows.map(row => <tr key={row.id}>{row.cells.map((cell, i) => <td key={columns[i]} data-label={columns[i]} className="adm-record-cell">{cell}</td>)}</tr>)}
      {!rows.length && <tr><td colSpan={columns.length} className="adm-empty">{empty}</td></tr>}
    </tbody></table></div>;
}

export function RecordDetail({ title, back, backLabel, fields, children }: {
  title: string; back: string; backLabel: string; fields: [string, React.ReactNode][]; children?: React.ReactNode;
}) {
  return <>
    <p className="small"><a href={back}>← {backLabel}</a></p><h1>{title}</h1>
    <div className="adm-box"><dl className="adm-kv adm-record-fields">{fields.map(([label, value]) =>
      <div key={label}><dt>{label}</dt><dd>{value ?? "—"}</dd></div>)}</dl></div>
    {children}
  </>;
}

/** 原生展开支持脚本尚在下载时操作。浏览器可以在接管前自行改变此元素的 open 属性。 */
export function EditPanel({ label, className, children }: { label: string; className: string; children: React.ReactNode }) {
  return <details className={className} suppressHydrationWarning>
    <summary>{label}</summary>
    <div className="mt-12">{children}</div>
  </details>;
}
