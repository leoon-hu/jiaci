import type { Metadata } from "next";
import Link from "next/link";
import BookCover from "@/components/BookCover";
import { IconChevron } from "@/components/Icons";
import { loadPublicBooks } from "@/lib/public-dict";
import { shareMeta } from "@/lib/site";

export const revalidate = 86400;

const fmt = (n: number) => n.toLocaleString("zh-CN");

const DESCRIPTION = "AI加词的公开词典：2.8 万个单词与短语的释义、例句、搭配、近反义辨析与词族，25 本内置词库——高频核心、考试大纲、新概念英语配套、学术词汇、常用短语与海外生活场景词汇表，无需登录即可查阅。";

export const metadata: Metadata = {
  title: "英语词典与词汇表：中高考、四六级、考研、托福、雅思、GRE",
  description: DESCRIPTION,
  alternates: { canonical: "/dict" },
  ...shareMeta({ title: "英语词典与词汇表 · AI加词", description: DESCRIPTION, url: "/dict" }),
};

/** 词典目录：25 本内置词库的入口（新概念英语四本只在有词表的部署里有）；词条本身靠词库页与站内链接被发现 */
export default async function DictIndex() {
  const books = await loadPublicBooks();
  const groups: Array<[string, string[]]> = [
    ["高频系列", ["高频核心", "高频进阶", "高频拓展"]],
    ["考试词汇", ["中考词汇", "高考词汇", "四级词汇", "六级词汇", "考研词汇", "托福词汇", "雅思核心", "雅思词汇", "GRE 词汇"]],
    ["课本配套", books.filter((b) => b.name.startsWith("新概念英语")).map((b) => b.name)],
    ["学术与短语", ["学术词汇", "常用短语", "常用词组"]],
    ["海外生活", books.filter((b) => b.name.startsWith("海外生活")).map((b) => b.name)],
  ];
  const byName = new Map(books.map((b) => [b.name, b]));
  const shelves = groups.map(([title, names]) => ({
    title, list: names.map((n) => byName.get(n)).filter((b): b is NonNullable<typeof b> => !!b),
  })).filter(({ list }) => list.length);

  return (
    <div className="pub-index">
      <header className="page-head">
        <h1 className="page-title">词典与词汇表</h1>
        <p className="page-sub">选一本词库浏览，或用顶部搜索查单词。释义、例句和搭配无需登录即可阅读。</p>
      </header>
      <div className="catalog">
        <nav aria-label="词库分类">
          {shelves.map(({ title, list }) => (
            <a href={`#${list[0].slug}`} key={title}>{title}<span>{list.length}</span></a>
          ))}
        </nav>
        <div>
          {shelves.map(({ title, list }) => (
            <section className="book-group" key={title} id={list[0].slug}>
              <h2>{title}</h2>
              {list.map((b) => (
                <Link className="book-card" href={`/dict/book/${b.slug}`} key={b.slug} prefetch={false}>
                  <BookCover name={b.name} />
                  <div>
                    <h3>{b.name}<span>{fmt(b.wordCount)} 词</span></h3>
                    <p>{b.blurb}</p>
                  </div>
                  <IconChevron />
                </Link>
              ))}
            </section>
          ))}
        </div>
      </div>
      <p className="small muted mt-24">AI 补充的词条资料会标明来源。登录后可查看助记、词源与构词、易混词和常见错误。</p>
    </div>
  );
}
