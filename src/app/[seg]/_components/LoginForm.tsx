"use client";
/** 后台登录页的表单。单独一个文件：只有登录页引它，登录页的样式不会挂到后台其它页与全站 404 上 */
import { useState, useSyncExternalStore } from "react";
import Logo from "@/components/Logo";
import "@/app/login/login.css";

const subscribe = () => () => {};
const useInteractive = () => useSyncExternalStore(subscribe, () => true, () => false);

/** 后台登录（需求 3.10 G1）：用户名 + 密码 + 验证器 App 的 6 位动态码，一次提交 */
export function AdminLoginForm({ base, destination }: { base: string; destination: string }) {
  const interactive = useInteractive();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = Object.fromEntries(new FormData(form)) as Record<string, string>;
    setBusy(true); setError("");
    try {
      // 不走 adminFetch：登录失败回 401，那边会整页刷新
      const res = await fetch(`${base}/api/session`, {
        method: "POST", cache: "no-store", headers: { "content-type": "application/json" },
        body: JSON.stringify({ username: data.username ?? "", password: data.password ?? "", code: (data.code ?? "").replace(/\s/g, "") }),
      });
      if (res.ok) { window.location.replace(destination); return; }
      const body = await res.json().catch(() => null);
      setError(body?.error?.message ?? `登录失败（${res.status}）`);
      (form.elements.namedItem("code") as HTMLInputElement | null)?.select();
    } catch {
      setError("连不上服务器，请稍后再试");
    }
    setBusy(false);
  }
  const off = !interactive || busy;
  return (
    <div className="login-wrap admin-login">
      <div className="login-card">
        <div className="login-logo"><Logo size={56} /><span>AI加词</span></div>
        <h1 className="login-title">后台登录</h1>
        <p className="login-sub">填写后台账号、密码和验证器 App 里的 6 位动态码</p>
        <form onSubmit={submit} onChange={() => setError("")}>
          <div className="field"><label htmlFor="adm-user">用户名</label>
            <input className="input" id="adm-user" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required maxLength={64} disabled={off} /></div>
          <div className="field"><label htmlFor="adm-pass">密码</label>
            <input className="input" id="adm-pass" name="password" type="password" autoComplete="current-password" required maxLength={200} disabled={off} /></div>
          <div className="field"><label htmlFor="adm-code">动态码</label>
            <input className="input" id="adm-code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" placeholder="6 位数字" required maxLength={7} disabled={off} /></div>
          {error && <div role="alert" className="err-msg">{error}</div>}
          <button className="btn btn-primary btn-lg btn-block mt-16" type="submit" disabled={off}>{busy ? "登录中…" : "登录"}</button>
        </form>
      </div>
    </div>
  );
}
