import Link from "next/link";
import { notFound } from "next/navigation";
import BackLink from "@/components/BackLink";
import { renderLegalMarkdown } from "@/lib/safe-markup";
import { getConfig } from "@/lib/config";
import "./legal.css";

const PAGES: Record<string, { title: string; configKey: string }> = {
  privacy: { title: "隐私政策", configKey: "legal.privacy_policy" },
  terms: { title: "服务条款", configKey: "legal.terms" },
};

/** 隐私政策 / 服务条款：正文来自 system_config（Markdown），运营方直接改库（需求 4.3） */
export default async function LegalPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const page = PAGES[key];
  if (!Object.hasOwn(PAGES, key)) notFound();
  const md = await getConfig(page.configKey);
  const html = md.trim() ? renderLegalMarkdown(md) : "<p>本页内容尚未发布，请稍后再来。</p>";
  return (
    <div className="legal-wrap">
      <div className="legal-top"><Link className="brand" href="/home"><span className="logo">Ai</span>AI加词</Link><BackLink href="/settings">返回</BackLink></div>
      <article className="doc"><h1>{page.title}</h1><div dangerouslySetInnerHTML={{ __html: html }} /></article>
    </div>
  );
}
