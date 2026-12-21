import Link from "next/link";
import { dictUrl } from "@/lib/dict-url";
import { tokenize } from "@/lib/lemma";
import { normalizeWord } from "@/lib/words";

/**
 * 公开词条页里的英文：本词及其变形加粗，有释义的目标词变成链接（links 表由 loadPublicWord 算好），
 * 其余原样。登录版用的是点词弹框（WordTokens + WordPeek），公开页不需要弹框，链接对爬虫也更有用。
 */
export default function PubTokens({ text, headword, links }: { text: string; headword?: string; links: Record<string, string> }) {
  // 整条就是一个词条（词族里的 give up、搭配里的短语）：整体一个链接
  const whole = normalizeWord(text);
  if (whole.includes(" ") && links[whole]) return <Link className="w" href={dictUrl(links[whole])} lang="en" prefetch={false}>{text}</Link>;
  const hwParts = headword ? headword.split(" ") : [];
  return (
    <>
      {tokenize(text).map((t, i) => {
        if (!t.word) return <span key={i}>{t.text}</span>;
        const base = t.text.toLowerCase();
        if (hwParts.includes(base)) return <b className="w hw" key={i}>{t.text}</b>;
        // 独立词条优先于前缀猜测，例如 lead 页上的 leader，不能把它当成 lead 的变形。
        const to = Object.hasOwn(links, base) ? links[base] : undefined;
        if (to && to !== headword) return <Link className="w" href={dictUrl(to)} key={i} prefetch={false}>{t.text}</Link>;
        if (hwParts.length === 1 && base.startsWith(hwParts[0]) && base.length - hwParts[0].length <= 3)
          return <b className="w hw" key={i}>{t.text}</b>;
        return <span key={i}>{t.text}</span>;
      })}
    </>
  );
}
