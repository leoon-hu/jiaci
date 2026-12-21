"use client";
import { useState } from "react";
import { usePathname } from "next/navigation";

const hosts: Record<string, string> = {
  "google.com": "google", "google.com.hk": "google", "bing.com": "bing", "cn.bing.com": "bing", "baidu.com": "baidu",
  "chatgpt.com": "chatgpt", "chat.openai.com": "chatgpt", "perplexity.ai": "perplexity",
  "gemini.google.com": "gemini", "copilot.microsoft.com": "copilot", "chat.deepseek.com": "deepseek",
  "x.com": "x", "t.co": "x", "weibo.com": "weibo", "mp.weixin.qq.com": "wechat", "reddit.com": "reddit",
};

function referral() {
  if (!document.referrer) return "unknown";
  const url = URL.parse(document.referrer);
  if (!url || !["https:", "http:"].includes(url.protocol)) return "unknown";
  if (url.hostname === location.hostname) return "internal";
  return hosts[url.hostname.replace(/^www\./, "")] ?? "referral";
}

// 只有明确点击同意才读取来源。浏览器不发送完整网址、任意查询参数或字典词条。
function visit(allowed: string[]) {
  const entry = performance.getEntriesByType("navigation")[0];
  const url = entry && URL.parse(entry.name);
  if (!url || url.origin !== location.origin || !allowed.includes(url.pathname)) return null;
  const tags = [...url.searchParams].filter(([k]) => /^utm_/i.test(k));
  const values = ["utm_campaign", "utm_source", "utm_medium"].map(k => url.searchParams.get(k) || "");
  const [id, channel, medium] = values;
  const exact = tags.length === 3 && values.every(v => /^[\p{L}\p{N}._-]{1,64}$/u.test(v));
  return { consent: true, path: url.pathname, origin: tags.length && !exact ? "conflict" : referral(),
    ...(exact ? { campaign: { id, channel, medium } } : {}) };
}

export default function ActivationConsent({ allowed }: { allowed: string[] }) {
  const path = usePathname();
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const canAccept = allowed.includes(path);
  if (!canAccept && path !== "/dict") return null;
  async function choose(consent: boolean) {
    setBusy(true);
    try {
      const data = consent ? visit(allowed) : { consent: false };
      if (!data) { setStatus("本次入口不在统计范围内。"); return; }
      const res = await fetch("/api/activation", { method: "POST", headers: { "Content-Type": "application/json" },
        referrerPolicy: "origin", body: JSON.stringify(data) });
      if (!res.ok) throw Error();
      setStatus(consent ? "已同意本次统计，24 小时内可在词典首页撤回。" : "已关闭本次统计，当前浏览器对应的统计关联已清除。");
    } catch { setStatus("未能保存选择，请稍后重试。"); }
    finally { setBusy(false); }
  }
  return (
    <details>
      <summary>学习效果统计与撤回</summary>
      <p>帮助我们了解哪些入口带来新学员。启用后，我们会用 24 小时的专用 Cookie 关联入口页、来源类别和推广活动，以及注册和首次学习打分的时间、结果。统计导出使用去标识编号，不含邮箱、单词或释义。不参与不影响使用。</p>
      <p>同意后 24 小时内可在同一浏览器的词典首页撤回并清除本次关联，已导出的统计不会随之撤回。</p>
      <div className="land-foot-row">
        {canAccept && <button type="button" className="link-btn" disabled={busy} onClick={() => choose(true)}>同意本次统计</button>}
        <button type="button" className="link-btn" disabled={busy} onClick={() => choose(false)}>不参与或撤回</button>
      </div>
      <p role="status">{status}</p>
    </details>
  );
}
