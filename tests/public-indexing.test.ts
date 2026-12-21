import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import PublicWordPage, { generateMetadata } from "@/app/(public)/dict/[spelling]/page";
import { bookMetadata } from "@/app/(public)/dict/book/[slug]/book";
import { bookBySlug } from "@/lib/public-books";
import { GET as sitemapIndex } from "@/app/sitemap.xml/route";
import { GET as sitemapShard } from "@/app/sitemap/[name]/route";
import { wordView } from "@/lib/word-view";
import { wordFreq } from "@/lib/dict";
import { lockedOf } from "@/lib/locked";
import { createElement } from "react";
import PubTokens from "@/components/public/PubTokens";
import BookList from "@/components/public/BookList";

const db = vi.hoisted(() => ({
  loadPublicWord: vi.fn(), loadPublicBook: vi.fn(), loadPublicBooks: vi.fn(), listPublicWords: vi.fn(), countPublicWords: vi.fn(),
}));
vi.mock("@/lib/public-dict", () => ({ ...db, SITEMAP_SHARD: 5000, BOOK_PAGE_SIZE: 100 }));

afterEach(() => { vi.resetAllMocks(); vi.unstubAllEnvs(); });

describe("公开词条的收录与描述", () => {
  const metadata = () => generateMetadata({ params: Promise.resolve({ spelling: "booking_form" }) });
  const word = { spelling: "booking form", display: null };

  it("未收录和已入库但无释义的页面都不索引，补齐资料后恢复", async () => {
    db.loadPublicWord.mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ ...word, view: wordView({ translation: "  " }, { core: "\t" }) })
      .mockResolvedValueOnce({ ...word, view: wordView({}, {
        core: "预订表", examples: [{ en: "Fill in the booking form.", zh: "填写预订表。" }],
        collocations: [{ en: "online booking form", zh: "在线预订表" }],
      }) });
    expect((await metadata()).robots).toMatchObject({ index: false });
    const blank = await metadata();
    expect(blank.robots).toMatchObject({ index: false });
    expect(blank.title).not.toMatch(/例句|搭配/);
    const filled = await metadata();
    expect(filled.robots).toBeUndefined();
    expect(filled.alternates?.canonical).toBe("/dict/booking_form");
    expect(filled.description).toContain("Fill in the booking form.");
    expect(filled.description).toContain("online booking form");
    expect(filled.openGraph?.description).toBe(filled.description);
  });

  it("只有词典释义时仍允许索引，标题和摘要只说明实际内容", async () => {
    db.loadPublicWord.mockResolvedValue({ ...word, view: wordView({ translation: "n. 预订表" }, null) });
    const meta = await metadata();
    expect(meta.robots).toBeUndefined();
    expect(meta.description).toContain("预订表");
    expect([meta.title, meta.description].join(" ")).not.toMatch(/例句|搭配|词族/);
  });

  it("空页保留学习入口，只有出现释义后才输出 DefinedTerm", async () => {
    const render = async (translation: string | null) => {
      const view = wordView({ translation }, null);
      db.loadPublicWord.mockResolvedValueOnce({
        ...word, view, kind: "phrase", freq: wordFreq({}), locked: lockedOf(view), books: [], neighbors: [], categories: [], links: {},
      });
      return renderToStaticMarkup(await PublicWordPage({ params: Promise.resolve({ spelling: "booking_form" }) }));
    };
    const blank = await render(null);
    expect(blank).toContain("免费学习这个词");
    expect(blank).not.toContain("DefinedTerm");
    const filled = await render("n. 预订表");
    expect(filled).toContain('"@type":"DefinedTerm"');
    expect(filled).toContain('"description":"n. 预订表"');
    expect(filled).not.toContain("由 AI 生成");
  });

  it("独立词条不被短前缀吞掉，本词及没有独立释义的变形仍加粗", () => {
    const html = renderToStaticMarkup(createElement(PubTokens, {
      headword: "lead", text: "Lead leaders leading", links: { leaders: "leader" },
    }));
    expect(html).toContain('href="/dict/leader"');
    expect(html).toContain('class="w hw">Lead</b>');
    expect(html).toContain('class="w hw">leading</b>');
    expect(html).not.toContain('href="/dict/lead"');
  });

  it("相邻词和所在词库页都有可直接访问的链接，词库中的锚点与词条链接一致", async () => {
    const view = wordView({ translation: "预订表" }, null);
    const book = bookBySlug("ielts")!;
    db.loadPublicWord.mockResolvedValueOnce({
      ...word, view, kind: "phrase", freq: wordFreq({}), locked: lockedOf(view), books: [{ ...book, page: 2 }],
      categories: [], links: {}, neighbors: [
        { direction: "prev", spelling: "booking", gloss: "预订" },
        { direction: "next", spelling: "booking office", gloss: "售票处" },
      ],
    });
    const entry = renderToStaticMarkup(await PublicWordPage({ params: Promise.resolve({ spelling: "booking_form" }) }));
    expect(entry).toContain('href="/dict/booking"');
    expect(entry).toContain('href="/dict/booking_office"');
    expect(entry).toContain('href="/dict/book/ielts/2#word-booking_form"');
    const list = renderToStaticMarkup(createElement(BookList, { data: {
      book, page: 2, pages: 2, wordCount: 101, rows: [{ ...word, phonetic: null, pos: "n.", def: "预订表" }],
    } }));
    expect(list).toContain('id="word-booking_form"');
    expect(list).toContain('href="/dict/booking_form"');
  });
});

describe("站点地图", () => {
  const shard = (name: string) => sitemapShard(new Request("https://jiaci.app/sitemap/" + name), { params: Promise.resolve({ name }) });

  it("每个非空词库都列出全部规范分页，没有 /1 或越界页", async () => {
    vi.stubEnv("SITE_URL", "https://jiaci.app");
    db.loadPublicBooks.mockResolvedValue([{ slug: "core", wordCount: 100 }, { slug: "ielts", wordCount: 201 }, { slug: "gre", wordCount: 0 }]);
    const xml = await (await shard("pages.xml")).text();
    expect([...xml.matchAll(/<loc>https:\/\/jiaci\.app\/dict\/book\/([^<]+)<\/loc>/g)].map((m) => m[1]))
      .toEqual(["core", "ielts", "ielts/2", "ielts/3"]);
  });

  it("词库分页标明本页的词和真实范围，空页不索引", async () => {
    const book = bookBySlug("ielts");
    db.loadPublicBook.mockResolvedValueOnce({ book, wordCount: 102, rows: [{ spelling: "apple" }, { spelling: "china", display: "China" }] })
      .mockResolvedValueOnce({ book, wordCount: 0, rows: [] });
    const page = await bookMetadata("ielts", 2);
    expect(page.title).toContain("雅思词汇表（第 2 页）");
    expect(page.description).toContain("101–102");
    expect(page.description).toContain("apple、China");
    expect(page.alternates?.canonical).toBe("/dict/book/ielts/2");
    expect((await bookMetadata("ielts", 1)).robots).toMatchObject({ index: false });
  });

  it("按可收录词数分片，规范短语地址和真实更新时间都保留", async () => {
    db.countPublicWords.mockResolvedValueOnce(5000).mockResolvedValueOnce(5001);
    expect(await (await sitemapIndex()).text()).not.toContain("words-1.xml");
    expect(await (await sitemapIndex()).text()).toContain("words-1.xml");
    db.listPublicWords.mockResolvedValue([{ spelling: "give up", updatedAt: new Date("2026-12-18T01:00:00Z") }]);
    const xml = await (await shard("words-1.xml")).text();
    expect(db.listPublicWords).toHaveBeenCalledWith(1);
    expect(xml).toContain("/dict/give_up</loc><lastmod>2026-12-18</lastmod>");
  });
});
