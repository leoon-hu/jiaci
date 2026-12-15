import { describe, expect, it } from "vitest";
import { otpDelivery } from "../src/lib/otp-delivery";

describe("验证码交付方式", () => {
  it("有 Key 一律发邮件", () => {
    expect(otpDelivery({ RESEND_API_KEY: "re_x", NODE_ENV: "production" })).toBe("mail");
    expect(otpDelivery({ RESEND_API_KEY: "re_x", NODE_ENV: "development", OTP_SHOW_CODE: "1" })).toBe("mail");
  });
  it("没 Key：开发环境回显，生产默认拒绝（审计 F001）", () => {
    expect(otpDelivery({ NODE_ENV: "development" })).toBe("show");
    expect(otpDelivery({ RESEND_API_KEY: "  ", NODE_ENV: "test" })).toBe("show");
    expect(otpDelivery({ NODE_ENV: "production" })).toBe("refuse");
    expect(otpDelivery({ RESEND_API_KEY: "", NODE_ENV: "production", OTP_SHOW_CODE: "" })).toBe("refuse");
    expect(otpDelivery({ NODE_ENV: "production", OTP_SHOW_CODE: "0" })).toBe("refuse");
  });
  it("生产环境只有明确开了 OTP_SHOW_CODE 才回显", () => {
    for (const v of ["1", "true", "YES", " on "]) expect(otpDelivery({ NODE_ENV: "production", OTP_SHOW_CODE: v })).toBe("show");
  });
});
