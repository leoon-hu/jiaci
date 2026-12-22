import { describe, expect, it } from "vitest";
import { SettingsSchema } from "@/lib/settings";
import { AI_PROVIDERS, CLOSED_PROVIDERS, isClosedProvider } from "@/lib/ai/providers";

const provider = (v: unknown) => SettingsSchema.partial().safeParse({ aiProvider: v });

describe("词条资料来源", () => {
  it("暂不开放的厂商一律按 DeepSeek 认：库里的旧值、还没刷新的旧页面提交的都算", () => {
    for (const p of CLOSED_PROVIDERS) expect(provider(p).data).toEqual({ aiProvider: "deepseek" });
  });
  it("开放的选项原样保存，乱填的拒绝；只改别的设置时不带出这一项", () => {
    for (const p of ["auto", ...AI_PROVIDERS.filter((x) => !isClosedProvider(x))]) expect(provider(p).data).toEqual({ aiProvider: p });
    expect(provider("gpt").success).toBe(false);
    expect(SettingsSchema.partial().parse({ newWords: 20 })).toEqual({ newWords: 20 });
  });
});
