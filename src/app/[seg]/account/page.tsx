/** 后台 · 账号（需求 3.10 G1）：当前后台账号的信息、有效的登录与改密码 */
import { prisma } from "@/lib/db";
import { requireAdminActor, type AdminParams } from "@/lib/admin/server";
import { PasswordForm } from "../_components/client";
import { T } from "../_components/ui";

export const dynamic = "force-dynamic";

export default async function AccountPage({ params }: AdminParams) {
  const { base, actor } = await requireAdminActor(params);
  const [account, sessions] = await Promise.all([
    prisma.adminAccount.findUnique({ where: { id: actor.id }, select: { username: true, createdAt: true, passwordChangedAt: true, lastLoginAt: true } }),
    prisma.adminSession.findMany({ where: { accountId: actor.id, expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" }, select: { id: true, ip: true, createdAt: true, expiresAt: true } }),
  ]);
  return (
    <>
      <h1>账号</h1>
      <div className="adm-cols">
        <div className="adm-box">
          <h3>当前账号</h3>
          <dl className="adm-kv">
            <dt>用户名</dt><dd>{account?.username ?? actor.username}</dd>
            <dt>建立</dt><dd><T d={account?.createdAt} /></dd>
            <dt>密码修改</dt><dd><T d={account?.passwordChangedAt} /></dd>
            <dt>最近登录</dt><dd><T d={account?.lastLoginAt} /></dd>
          </dl>
          <h3 className="mt-12">有效的登录（{sessions.length}）</h3>
          <div className="adm-table-scroll"><table className="adm-table"><tbody>
            {sessions.map((s) => <tr key={s.id}><td><T d={s.createdAt} /></td><td className="mono">{s.ip}</td><td>到 <T d={s.expiresAt} /></td><td>{s.id === actor.sessionId ? "当前" : ""}</td></tr>)}
          </tbody></table></div>
        </div>
        <div className="adm-box">
          <h3>修改密码</h3>
          <PasswordForm api={base + "/api"} />
          <p className="adm-note">要填当前密码与验证器 App 里的动态码。改完后，除了当前这一个，其它登录全部下线。手机丢了或换了验证器，由运营脚本重置密码与动态码。</p>
        </div>
      </div>
    </>
  );
}
