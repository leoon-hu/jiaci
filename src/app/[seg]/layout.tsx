/**
 * 后台管理（需求 3.10）：地址第一段要等于服务器环境变量 ADMIN_PATH，不对就 notFound()——和随便一个不存在的地址一样 404。
 * 这一层是顶层的动态段：/login、/dict、/api 这些静态段优先匹配，不受影响；不存在的路径会落到这里再 404。
 * 布局与页面在 App Router 里是并行渲染的，所以每个页面（和每个接口）都要自己再校验一遍，不能只靠这里。
 */
import type { Metadata } from "next";
import { adminPath, requireAdminPath } from "@/lib/admin/server";
import { getAdmin } from "@/lib/admin/auth";
import Logo from "@/components/Logo";
import { keyMatches } from "@/lib/admin/rules";
import { AdminLogout, AdminNav } from "./_components/client";
import { ADMIN_CSS } from "./_components/styles";

export const dynamic = "force-dynamic";

/** 入口不对时什么都不加（让 404 页的标题与别处一样）；对了才标后台、不让收录、不带 Referer */
export async function generateMetadata({ params }: { params: Promise<{ seg: string }> }): Promise<Metadata> {
  const { seg } = await params;
  if (!keyMatches(seg, adminPath())) return {};
  return { title: { absolute: "后台 · AI加词" }, robots: { index: false, follow: false }, referrer: "no-referrer" };
}

export default async function AdminLayout({ children, params }: { children: React.ReactNode; params: Promise<{ seg: string }> }) {
  const base = await requireAdminPath(params);
  const operator = await getAdmin();
  if (!operator) return children;

  return (
    <div className={process.env.NODE_ENV === "development" ? "adm adm-dev" : "adm"}>
      <style dangerouslySetInnerHTML={{ __html: ADMIN_CSS }} />
      <a className="adm-skip" href="#admin-content">跳到主要内容</a>
      <aside className="adm-sidebar">
        <a className="adm-brand" href={base} aria-label="AI加词后台概览"><Logo size={30} /><span>AI加词 后台</span></a>
        <AdminNav base={base} />
        <AdminLogout base={base} username={operator.username} />
      </aside>
      <main id="admin-content" tabIndex={-1} className="adm-main">{children}</main>
    </div>
  );
}
