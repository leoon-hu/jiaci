import { redirect } from "next/navigation";
import { adminReturnPath } from "@/lib/admin/rules";
import { requireAdminPath, type AdminParams } from "@/lib/admin/server";
import { getAdmin } from "@/lib/admin/auth";
import { AdminLoginForm } from "../_components/LoginForm";

export const dynamic = "force-dynamic";

/** 后台登录（需求 3.10 G1）：后台账号 + 密码 + 动态码；已登录直接回目标页 */
export default async function AdminLogin({ params, searchParams }: AdminParams & {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const base = await requireAdminPath(params);
  const { next } = await searchParams;
  const destination = adminReturnPath(base, typeof next === "string" ? next : null);
  if (await getAdmin()) redirect(destination);
  return <AdminLoginForm base={base} destination={destination} />;
}
