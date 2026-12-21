import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import BackLink from "@/components/BackLink";
import { renderLegalMarkdown } from "@/lib/safe-markup";
import { getConfig } from "@/lib/config";
import { shareMeta } from "@/lib/site";
import "./legal.css";

const PAGES: Record<string, { title: string; configKey: string; description: string }> = {
  privacy: {
    title: "隐私政策",
    configKey: "legal.privacy_policy",
    description: "了解 AI加词如何收集、使用和保存账号信息与学习数据，以及如何导出数据、注销账号或联系我们。",
  },
  terms: {
    title: "服务条款",
    configKey: "legal.terms",
    description: "查阅 AI加词的服务范围、账号使用规则、学习资料使用要求和服务条款变更说明。",
  },
};

type Props = { params: Promise<{ key: string }> };

function legalPage(key: string) {
  if (!Object.hasOwn(PAGES, key)) notFound();
  return PAGES[key];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { key } = await params;
  const { title, description } = legalPage(key);
  const url = "/legal/" + key;
  return { title, description, alternates: { canonical: url }, ...shareMeta({ title: title + " · AI加词", description, url }) };
}

/** 隐私政策 / 服务条款：正文来自 system_config（Markdown），运营方直接改库（需求 4.3） */
export default async function LegalPage({ params }: Props) {
  const { key } = await params;
  const page = legalPage(key);
  const md = await getConfig(page.configKey);
  const html = md.trim() ? renderLegalMarkdown(md) : "<p>本页内容尚未发布，请稍后再来。</p>";
  return (
    <div className="legal-wrap">
      <div className="legal-top"><Link className="brand" href="/home"><span className="logo">Ai</span>AI加词</Link><BackLink href="/settings">返回</BackLink></div>
      <article className="doc"><h1>{page.title}</h1><div dangerouslySetInnerHTML={{ __html: html }} /></article>
    </div>
  );
}
