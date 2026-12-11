import { afterEach, describe, expect, it, vi } from "vitest";
import { otpSecret } from "../src/lib/auth";
import { jsonLdScript, renderLegalMarkdown } from "../src/lib/safe-markup";

afterEach(() => vi.unstubAllEnvs());

describe("公开内容的安全输出", () => {
  it("JSON-LD 在脚本中保持为文本，解析后无损还原词条", () => {
    const term = { name: "garden", description: "甲 < 乙，文本含 </script> 和引号 \"" };
    const serialized = jsonLdScript(term);
    expect(serialized).not.toContain("<");
    expect(JSON.parse(serialized)).toEqual(term);
  });
  it("法务 Markdown 保留标题、表格、邮件与站内链接，拒绝未授权协议和原始 HTML", () => {
    const html = renderLegalMarkdown([
      "# 服务条款", "[邮箱](mailto:a@example.com) [隐私](/legal/privacy) [示例](custom:example)",
      "[远端](//cdn.example.com) [编码](custom&#58;example)", "<aside>正文</aside>",
      "| 项 | 值 |\n| --- | --- |\n| A | B |",
    ].join("\n\n"));
    expect(html).toContain("<h1>服务条款</h1>");
    expect(html).toContain("<table>");
    expect(html).toContain('href="mailto:a@example.com"');
    expect(html).toContain('href="/legal/privacy"');
    expect(html).toContain("&lt;aside&gt;");
    expect(html).not.toMatch(/href="(?:custom|\/\/)/);
    expect(html).not.toContain("<aside>");
  });
});

describe("生产验证码密钥", () => {
  it("拒绝空值、过短值和旧样例，同时接受独立配置", () => {
    vi.stubEnv("NODE_ENV", "production");
    for (const key of ["", "dev-secret", "replace-with-a-long-random-string"]) {
      vi.stubEnv("SESSION_SECRET", key);
      expect(otpSecret).toThrow("SESSION_SECRET");
    }
    vi.stubEnv("SESSION_SECRET", "x".repeat(48));
    expect(otpSecret()).toBe("x".repeat(48));
  });
});
