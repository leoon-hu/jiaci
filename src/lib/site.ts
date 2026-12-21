import type { Metadata } from "next";

/**
 * 站点对外地址：分享卡片（og:image）、robots、sitemap 里的绝对地址都从这里拼。
 * 静态预渲染的页面（登录页、robots.txt、sitemap.xml）在**构建时**就把地址写死了，动态页在请求时才算，
 * 所以构建机与运行机都得能读到：SITE_URL 优先（完整地址，构建机上配），其次按 SITE_HOST 拼 https（运行机上本来就有），
 * 都没有就当本机开发。
 */
export function siteUrl(): string {
  const url = process.env.SITE_URL?.trim().replace(/\/+$/, "");
  if (url) return url;
  const host = process.env.SITE_HOST?.trim();
  return host ? `https://${host}` : `http://localhost:${process.env.PORT ?? 3000}`;
}

/**
 * 分享到微信 / Telegram / X 时的预览卡片（Open Graph + X）。图片都是 public/og.png（1200×630）。
 * 页面里写了 openGraph / twitter 会**整块替换**上一级的那份（Next 不逐项合并），漏写的项就没了，
 * 所以根布局与各页一律用这个函数给全。url 是相对地址，按根布局的 metadataBase 补全。
 */
export function shareMeta(o: { title: string; description: string; url?: string; type?: "website" | "article" }): Pick<Metadata, "openGraph" | "twitter"> {
  const { title, description, url, type = "website" } = o;
  return {
    openGraph: { type, siteName: "AI加词", locale: "zh_CN", title, description, ...(url ? { url } : {}), images: [{ url: "/og.png", width: 1200, height: 630, alt: "AI加词" }] },
    twitter: { card: "summary_large_image", title, description, images: ["/og.png"] },
  };
}
