import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ToastProvider } from "@/components/Toast";
import NavTracker from "@/components/NavTracker";
import Analytics from "@/components/Analytics";
import { siteUrl } from "@/lib/site";
import { analyticsConfig } from "@/lib/analytics";
import { installScript, swScript, themeScript } from "@/lib/inline-scripts";

const DESCRIPTION = "功能完整、免费开源的背单词网站：FSRS 间隔重复、25 本内置词库（含新概念英语 1–4 册）、AI 填充的词条资料、真人级发音，跑步模式熄屏也能循环听今天的词。数据完善、操作易用、无广告、不卖数据；仅中文界面，面向海外英语学习者。";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: "AI加词", template: "%s · AI加词" },
  description: DESCRIPTION,
  // 分享到微信 / Telegram / X 时的预览卡片；图片是 public/og.png（1200×630），登录后的页面沿用同一张
  openGraph: { type: "website", siteName: "AI加词", title: "AI加词", description: DESCRIPTION, locale: "zh_CN", images: [{ url: "/og.png", width: 1200, height: 630, alt: "AI加词" }] },
  twitter: { card: "summary_large_image", title: "AI加词", description: DESCRIPTION, images: ["/og.png"] },
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "AI加词", statusBarStyle: "default" },
  // 图标：src/app/icon.svg 与 favicon.ico 由 Next 自动加上；这里补 iOS 主屏图标
  icons: { apple: "/apple-touch-icon.png?v=2" },
};
export const viewport: Viewport = {
  width: "device-width", initialScale: 1, viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#faf8f3" },
    { media: "(prefers-color-scheme: dark)", color: "#1a1917" },
  ],
};

/** 访问统计（需求 4.1）：NEXT_PUBLIC_* 要按字面量引用才会在构建时内联；两项都配了才有配置，没配就不渲染 */
const analytics = analyticsConfig({ script: process.env.NEXT_PUBLIC_UMAMI_SCRIPT, websiteId: process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID, siteUrl: siteUrl() });

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <script dangerouslySetInnerHTML={{ __html: swScript }} />
        <script dangerouslySetInnerHTML={{ __html: installScript }} />
      </head>
      <body>
        <NavTracker />
        <Analytics config={analytics} />
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
