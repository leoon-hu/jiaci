import { jsonLdScript } from "@/lib/safe-markup";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { bookBySlug, bookListTitle } from "@/lib/public-books";
import { BOOK_PAGE_SIZE, loadPublicBook } from "@/lib/public-dict";
import { shareMeta, siteUrl } from "@/lib/site";
import BookList from "@/components/public/BookList";
import { bookPageUrl } from "@/lib/dict-url";

const fmt = (n: number) => n.toLocaleString("zh-CN");

/** /dict/book/<slug> 与 /dict/book/<slug>/<page> 共用：取数、元数据、结构化数据 */
export async function bookMetadata(slug: string, page: number): Promise<Metadata> {
  const book = bookBySlug(slug);
  const data = book ? await loadPublicBook(book, page) : null;
  if (!data) return { title: "没有这个词库", robots: { index: false } };
  const suffix = page > 1 ? `（第 ${page} 页）` : "";
  const label = bookListTitle(data.book.name) + suffix;
  const title = `${label}：共 ${fmt(data.wordCount)} 词`;
  const offset = (page - 1) * BOOK_PAGE_SIZE;
  const sample = data.rows.slice(0, 3).map((r) => r.display ?? r.spelling).join("、");
  const range = data.rows.length === 1 ? fmt(offset + 1) : `${fmt(offset + 1)}–${fmt(offset + data.rows.length)}`;
  const description = page > 1 && sample
    ? `${label}，第 ${range} 词。本页可查阅 ${sample} 等词的音标和释义，点击单词查看详情。`
    : `${label}，共 ${fmt(data.wordCount)} 词。${data.book.blurb}`;
  const url = bookPageUrl(slug, page);
  return { title, description, ...(!data.rows.length && { robots: { index: false } }), alternates: { canonical: url }, ...shareMeta({ title: `${label} · AI加词`, description, url }) };
}

export async function BookPage({ slug, page }: { slug: string; page: number }) {
  const book = bookBySlug(slug);
  const data = book ? await loadPublicBook(book, page) : null;
  if (!data) notFound();
  const base = siteUrl();
  const ld = [
    { "@context": "https://schema.org", "@type": "DefinedTermSet", name: bookListTitle(data.book.name), description: data.book.blurb, url: base + bookPageUrl(slug, 1), numberOfItems: data.wordCount },
    { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
      { "@type": "ListItem", position: 1, name: "首页", item: `${base}/` },
      { "@type": "ListItem", position: 2, name: "词典", item: `${base}/dict` },
      { "@type": "ListItem", position: 3, name: data.book.name, item: base + bookPageUrl(slug, 1) },
      ...(page > 1 ? [{ "@type": "ListItem", position: 4, name: `第 ${page} 页`, item: base + bookPageUrl(slug, page) }] : []),
    ] },
  ];
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(ld) }} />
      <BookList data={data} />
    </>
  );
}
