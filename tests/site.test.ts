import { describe, expect, it } from "vitest";
import { shareMeta } from "../src/lib/site";

describe("分享卡片 shareMeta", () => {
  it("Open Graph 与 X 两份给全，标题描述一致，图片带尺寸", () => {
    const m = shareMeta({ title: "四级词汇表 · AI加词", description: "共 4,602 词", url: "/dict/book/cet4" });
    expect(m.openGraph).toEqual({
      type: "website", siteName: "AI加词", locale: "zh_CN",
      title: "四级词汇表 · AI加词", description: "共 4,602 词", url: "/dict/book/cet4",
      images: [{ url: "/og.png", width: 1200, height: 630, alt: "AI加词" }],
    });
    expect(m.twitter).toEqual({ card: "summary_large_image", title: "四级词汇表 · AI加词", description: "共 4,602 词", images: ["/og.png"] });
  });
  it("词条页用 article；不给 url 就不写 og:url（根布局）", () => {
    expect(shareMeta({ title: "abandon · AI加词", description: "放弃", type: "article" }).openGraph).toMatchObject({ type: "article" });
    expect(shareMeta({ title: "AI加词", description: "x" }).openGraph).not.toHaveProperty("url");
  });
});
