import { cookies } from "next/headers";
import { activationConfig, attachRegistration, consentCookie } from "@/lib/activation";
import { z } from "zod";
import { handle, ok, readJson } from "@/lib/api";
import { createSession, verifyOtp } from "@/lib/auth";

export const POST = handle(async (req) => {
  const { email, code } = z.object({ email: z.string(), code: z.string().regex(/^\d{6}$/, "验证码为 6 位数字") }).parse(await readJson(req));
  const r = await verifyOtp(email, code);
  await createSession(r.userId);
  if (r.isNew && process.env.SEO_ACTIVATION_ENABLED === "1") {
    try {
      const cookie = (await cookies()).get(consentCookie)?.value;
      const cfg = cookie && activationConfig();
      if (cfg && req.headers.get("origin") === cfg.url) await attachRegistration(cfg, cookie, r.userId, r.createdAt);
    } catch { console.warn("统计台账写入失败，该窗口不得标记为完整"); }
  }
  return ok({ userId: r.userId, isNew: r.isNew });
});
