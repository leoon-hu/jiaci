import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAdmin } from "@/lib/admin/auth";
import { getCurrentUser } from "@/lib/auth";
import { requireAdmin, withAdmin } from "@/lib/admin/server";
import { adminReturnPath } from "@/lib/admin/rules";

vi.mock("@/lib/admin/auth", () => ({ getAdmin: vi.fn() }));
vi.mock("@/lib/auth", async (original) => ({
  ...await original<typeof import("@/lib/auth")>(),
  getCurrentUser: vi.fn(),
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-pathname": `/${"a".repeat(32)}/users?page=2` }),
}));

const seg = "a".repeat(32);
const base = "/" + seg;
const params = Promise.resolve({ seg });
const account = { id: "1", username: "ops", sessionId: "s" };
const siteUser = { id: "u", email: "someone@example.com", settings: {}, termsVersion: null, createdAt: new Date() };
const handler = vi.fn(async () => new Response(null, { status: 204 }));
const api = withAdmin(handler);
const req = new Request("http://localhost/", { method: "POST", headers: { origin: "http://localhost" } });

beforeEach(() => {
  vi.stubEnv("ADMIN_PATH", seg);
  vi.mocked(getAdmin).mockResolvedValue(null);
  vi.mocked(getCurrentUser).mockResolvedValue(null);
});
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

describe("后台页面与接口的服务端门禁", () => {
  it("入口不对先返回 404，不读取会话", async () => {
    const wrong = Promise.resolve({ seg: "wrong" });
    await expect(requireAdmin(wrong)).rejects.toMatchObject({ digest: expect.stringContaining("404") });
    expect((await api(req, { params: wrong })).status).toBe(404);
    expect(getAdmin).not.toHaveBeenCalled();
    expect(handler).not.toHaveBeenCalled();
  });
  it("缺少有效会话时，页面跳管理员登录并保留目标，接口回 401", async () => {
    await expect(requireAdmin(params)).rejects.toMatchObject({
      digest: expect.stringContaining(base + "/login?next=" + encodeURIComponent(base + "/users?page=2")),
    });
    expect((await api(req, { params })).status).toBe(401);
    expect(handler).not.toHaveBeenCalled();
  });
  it("站点用户的会话不算后台登录", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(siteUser);
    vi.stubEnv("ADMIN_EMAILS", siteUser.email);
    await expect(requireAdmin(params)).rejects.toMatchObject({ digest: expect.stringContaining("/login?next=") });
    expect((await api(req, { params })).status).toBe(401);
    expect(handler).not.toHaveBeenCalled();
  });
  it("有后台会话才可以访问，操作人是后台用户名", async () => {
    vi.mocked(getAdmin).mockResolvedValue(account);
    expect(await requireAdmin(params)).toBe(base);
    expect((await api(req, { params })).status).toBe(204);
    expect(handler).toHaveBeenCalledWith(req, { params }, "ops", account);
  });
  it("所有写方法均校验来源，缺失或来自同站的其它子域时拒绝执行", async () => {
    vi.mocked(getAdmin).mockResolvedValue(account);
    for (const method of ["POST", "PATCH", "PUT", "DELETE"]) {
      for (const origin of [null, "null", "https://reader.example.org", "http://admin.example.org"]) {
        const headers = origin ? { origin } : undefined;
        const request = new Request("https://admin.example.org", { method, headers });
        expect((await api(request, { params })).status).toBe(403);
      }
    }
    expect(handler).not.toHaveBeenCalled();
    expect((await api(new Request("https://admin.example.org"), { params })).status).toBe(204);
  });
  it("生产反代接收来自已配置外部站点的写操作", async () => {
    vi.mocked(getAdmin).mockResolvedValue(account);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SITE_URL", "https://admin.example.org");
    for (const [origin, status] of [["https://admin.example.org", 204], ["http://localhost", 403]] as const) {
      const request = new Request("http://localhost/internal", { method: "POST", headers: { origin } });
      expect((await api(request, { params })).status).toBe(status);
    }
  });
  it("登录回到后台原页面，忽略外部目标、登录页和接口", () => {
    expect(adminReturnPath(base, base + "/users?page=2&_rsc=abc")).toBe(base + "/users?page=2");
    for (const path of ["//example.com", base + "/../login", base + "/api/config", base + "/login/"]) {
      expect(adminReturnPath(base, path)).toBe(base);
    }
  });
});
