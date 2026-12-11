import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PUT, POST } from "../src/app/[seg]/api/[...op]/route";
import { clearConfigCache } from "@/lib/config";

const tx = vi.hoisted(() => ({
  $executeRaw: vi.fn(),
  systemConfig: { findUnique: vi.fn(), upsert: vi.fn() },
  audioClip: { deleteMany: vi.fn() },
  adminLog: { create: vi.fn() },
}));
vi.mock("@/lib/db", () => ({
  prisma: { $transaction: (write: (client: typeof tx) => unknown) => write(tx) },
}));
vi.mock("@/lib/config", () => ({ CONFIG_DEFAULTS: { "site.name": "AI加词" }, clearConfigCache: vi.fn() }));
vi.mock("@/lib/admin/auth", () => ({ getAdmin: async () => ({ id: "a", username: "ops", sessionId: "s" }) }));

const seg = "a".repeat(32);
const origin = "http://localhost";
const context = (...op: string[]) => ({ params: Promise.resolve({ seg, op }) });
beforeEach(() => {
  vi.stubEnv("ADMIN_PATH", seg);
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.resetAllMocks(); });

it("审计失败使配置事务失败，保留已提交配置对应的缓存", async () => {
  tx.systemConfig.findUnique.mockResolvedValue({ value: "旧名" });
  tx.adminLog.create.mockRejectedValue(new Error("audit unavailable"));
  vi.spyOn(console, "error").mockImplementation(() => {});
  const request = new Request(origin, { method: "PUT", headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({ key: "site.name", value: "新名" }) });
  expect((await PUT(request, context("config"))).status).toBe(500);
  expect(tx.systemConfig.upsert).toHaveBeenCalledOnce();
  expect(tx.adminLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({
    actor: "ops", action: "config.set", detail: { old: "旧名", new: "新名" },
  }) });
  expect(clearConfigCache).not.toHaveBeenCalled();
});

it("批量清理只删除仍为失败状态的行，审计记录实际删除数", async () => {
  tx.audioClip.deleteMany.mockResolvedValue({ count: 2 });
  const request = new Request(origin, { method: "POST", headers: { origin } });
  expect((await POST(request, context("maint", "audio-failed"))).status).toBe(200);
  expect(tx.audioClip.deleteMany).toHaveBeenCalledWith({ where: { status: "failed" } });
  expect(tx.adminLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({
    action: "maint.audio_failed", detail: { rows: 2 },
  }) });
});
