import Link from "next/link";
import Logo from "../Logo";
import WordSearch from "../WordSearch";
import { REPO_URL } from "@/lib/sites";

export default function PublicHeader() {
  return (
    <header className="land-top">
      <Link className="brand" href="/"><Logo size={36} />AI加词</Link>
      <nav className="land-nav" aria-label="网站导航">
        <WordSearch mode="public" />
        <Link href="/dict">词典</Link>
        <a href={REPO_URL} target="_blank" rel="noopener">
          GitHub
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <path d="M3 13 13 3M4 3h9v9" />
          </svg>
        </a>
        <Link className="btn btn-sm" href="/login">登录</Link>
      </nav>
    </header>
  );
}
