/**
 * 登录验证码怎么交给用户（需求 3.1 A6）：
 * - 有 RESEND_API_KEY：发邮件；
 * - 没有 Key、非生产环境（本机开发、e2e）：把验证码回给登录页显示；
 * - 没有 Key、生产环境：默认拒绝发码——「没 Key 就回显」的判定条件与生产漏配完全重合，
 *   任何人都能从接口响应里读到别人的验证码（审计 F001）。只有明确开了 OTP_SHOW_CODE 的自用部署
 *   （本机 / 内网的 Docker，登录页只有自己打得开）才回显；对公网开放的部署不能开。
 */
export type OtpDelivery = "mail" | "show" | "refuse";

const isOn = (v: string | undefined) => /^(1|true|yes|on)$/i.test((v ?? "").trim());

export function otpDelivery(env: { RESEND_API_KEY?: string; NODE_ENV?: string; OTP_SHOW_CODE?: string }): OtpDelivery {
  if ((env.RESEND_API_KEY ?? "").trim()) return "mail";
  if (env.NODE_ENV !== "production") return "show";
  return isOn(env.OTP_SHOW_CODE) ? "show" : "refuse";
}
