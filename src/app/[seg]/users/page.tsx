/** 后台 · 用户列表（需求 3.10 G3） */
import { requireAdmin } from "@/lib/admin/server";
import { listUsers, USER_FILTERS, USER_SORTS, USERS_PAGE } from "@/lib/admin/stats";
import { pick, qp } from "@/lib/admin/rules";
import { Pager, T, num } from "../_components/ui";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ seg: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function UsersPage({ params, searchParams }: Props) {
  const base = await requireAdmin(params);
  const sp = await searchParams;
  const q = qp(sp.q).trim().slice(0, 100);
  const filter = pick(qp(sp.filter), USER_FILTERS);
  const sort = pick(qp(sp.sort), USER_SORTS);
  const { total, rows, page } = await listUsers({ q, filter, sort, page: qp(sp.page) });
  const listQuery = new URLSearchParams({ q, filter, sort, page: String(page) }).toString();
  return (
    <>
      <h1>用户</h1>
      <form className="adm-form" method="get">
        <input type="search" name="q" aria-label="搜索用户邮箱" defaultValue={q} placeholder="按邮箱搜索" />
        <select name="filter" defaultValue={filter} aria-label="状态">
          <option value="all">全部</option><option value="active">有效</option><option value="deleted">已注销</option>
        </select>
        <select name="sort" defaultValue={sort} aria-label="排序">
          <option value="created">按注册时间</option><option value="active">按最近学习</option><option value="ratings">按打分次数</option>
        </select>
        <button className="btn btn-sm btn-primary" type="submit">查询</button>
        {(q || filter !== "all" || sort !== "created") && <a href={base + "/users"}>清除筛选</a>}
        <span className="adm-count">共 {num(total)} 个账号</span>
      </form>
      <div className="adm-tw adm-list-cards">
        <table className="adm-table">
          <thead><tr><th>邮箱</th><th>注册</th><th>最近学习</th><th>最近打开</th><th className="n">打分</th><th className="n">在学的词</th><th className="n">自己的词库</th><th>当前词库</th><th>状态</th></tr></thead>
          <tbody>
            {rows.map((u) => (
              <tr key={u.id}>
                <td data-label="邮箱"><a href={`${base}/users/${u.id}?${listQuery}`}>{u.email}</a></td>
                <td data-label="注册"><T d={u.created_at} /></td>
                <td data-label="最近学习"><T d={u.last_study} /></td>
                <td data-label="最近打开"><T d={u.last_seen} /></td>
                <td data-label="打分" className="n">{num(u.ratings)}</td>
                <td data-label="在学的词" className="n">{num(u.words)}</td>
                <td data-label="自己的词库" className="n">{num(u.books)}</td>
                <td data-label="当前词库">{u.current ?? "—"}</td>
                <td data-label="状态">{u.deleted_at ? <span className="adm-badge bad">已注销</span> : <span className="adm-badge ok">有效</span>}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={9} className="adm-empty">没有符合条件的账号</td></tr>}
          </tbody>
        </table>
      </div>
      <Pager page={page} total={total} size={USERS_PAGE} params={{ q, filter, sort }} />
    </>
  );
}
