import PublicHeader from "./PublicHeader";
import SiteFooter from "./SiteFooter";
import "@/app/landing.css";
import "@/app/(public)/dict.css";

/** 公开词典与 404 页面共用站点导航和页脚。 */
export default function PublicShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="land pub">
      <PublicHeader />
      <main className="pub-main">{children}</main>
      <SiteFooter />
    </div>
  );
}
