"use client";
/** 后台的客户端组件：导航、操作按钮、手工封禁表单、配置编辑行。接口都在「/<入口>/api/…」下，地址由页面传进来 */
import { useId, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useToast } from "@/components/Toast";

import { IconBooks, IconFlag, IconSearch, IconSettings, IconSparkle, IconStudy, IconTimer, IconTrendUp } from "@/components/Icons";

// 这些按钮依赖客户端事件。首次 HTML 里的按钮在接管前不可点击，防止看似已点却没有执行。
const subscribe = () => () => {};
const ready = () => true;
const waiting = () => false;
const useInteractive = () => useSyncExternalStore(subscribe, ready, waiting);

function PeopleIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="10" cy="8" r="3.5" /><path d="M3 20v-2a7 7 0 0 1 14 0v2M17 5a3.5 3.5 0 0 1 0 6m2 3a6 6 0 0 1 2 5" /></svg>;
}

const NAV = [
  { group: "日常运营", links: [["", "概览", IconTrendUp], ["/feedback", "反馈", IconFlag], ["/users", "用户", PeopleIcon]] },
  { group: "学习与内容", links: [["/study", "学习记录", IconStudy], ["/content", "内容", IconBooks], ["/words", "词条", IconSearch], ["/ai", "AI 生成", IconSparkle]] },
  { group: "站点管理", links: [["/config", "配置", IconSettings], ["/system", "系统", IconTimer], ["/account", "账号", PeopleIcon]] },
] as const;

export function AdminNav({ base }: { base: string }) {
  const rest = usePathname().slice(base.length).replace(/\/+$/, "");
  return (
    <nav className="adm-nav" aria-label="后台管理菜单">
      {NAV.map(({ group, links }) => <div className="adm-nav-group" key={group}>
        <div className="adm-nav-label">{group}</div>
        {links.map(([href, label, Icon]) => {
          const on = href ? rest === href || rest.startsWith(href + "/") : rest === "";
          return <a key={href} href={base + href} className={on ? "on" : undefined} aria-current={on ? "page" : undefined}><span className="adm-nav-icon" aria-hidden="true"><Icon /></span>{label}</a>;
        })}
      </div>)}
    </nav>
  );
}

async function adminFetch(url: string, method: string, body?: unknown): Promise<{ message?: string } & Record<string, unknown>> {
  const res = await fetch(url, {
    method,
    cache: "no-store",
    headers: body !== undefined ? { "content-type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (res.status === 401 || res.status === 403) window.location.reload();
  if (!res.ok) throw new Error(data?.error?.message ?? `出错了（${res.status}）`);
  return data ?? {};
}

export function AdminLogout({ base, username }: { base: string; username: string }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  async function logout() {
    setBusy(true);
    try {
      await adminFetch(`${base}/api/session`, "DELETE");
      window.location.replace(`${base}/login`);
    } catch (err) {
      toast((err as Error).message, 4000);
      setBusy(false);
    }
  }
  return <div className="adm-logout"><div className="adm-identity" title={username}>当前账号<strong>{username}</strong></div><button type="button" disabled={busy} onClick={logout}>{busy ? "正在退出…" : "退出登录"}</button></div>;
}

type Variant = "danger" | "danger-soft" | "secondary" | "soft" | "primary";

/** 使用原生 dialog 限定键盘焦点，Esc 或取消均保留原数据。 */
function ConfirmButton({ label, message, variant, disabled, onConfirm }: {
  label: string; message: string; variant: Variant; disabled: boolean; onConfirm: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  return <>
    <button type="button" className={`btn btn-sm btn-${variant}`} disabled={disabled} onClick={() => dialog.current?.showModal()}>{label}</button>
    <dialog ref={dialog} className="adm-dialog" aria-labelledby={id} aria-describedby={id + "-message"}>
      <h2 id={id}>{label}</h2>
      <p id={id + "-message"}>{message}</p>
      <form method="dialog">
        <button className="btn btn-sm btn-secondary" autoFocus>取消</button>
        <button className={`btn btn-sm btn-${variant.startsWith("danger") ? "danger" : "primary"}`} onClick={() => { dialog.current?.close(); onConfirm(); }} type="button">确认{label.split("（")[0]}</button>
      </form>
    </dialog>
  </>;
}

export function ActionButton({ url, method = "POST", body, label, confirm, variant = "secondary", redirect }: {
  url: string; method?: "POST" | "PUT" | "PATCH" | "DELETE"; body?: unknown; label: string; confirm?: string; variant?: Variant; redirect?: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const run = async () => {
    setBusy(true);
    try {
      const r = await adminFetch(url, method, body);
      toast(r.message ?? "已完成", 3500);
      startTransition(() => { if (redirect) router.push(redirect); else router.refresh(); });
    } catch (e) {
      toast((e as Error).message, 4000);
    } finally {
      setBusy(false);
    }
  };
  const interactive = useInteractive();
  const disabled = !interactive || busy || refreshing;
  const text = busy || refreshing ? "处理中…" : label;
  if (confirm) return <ConfirmButton label={text} message={confirm} variant={variant} disabled={disabled} onConfirm={run} />;
  return <button type="button" className={`btn btn-sm btn-${variant}`} disabled={disabled} onClick={run}>{text}</button>;
}

/** 手工封禁 AI 生成：邮箱或 IP + 小时数 + 原因 */
export function BanForm({ api, target = "" }: { api: string; target?: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [who, setWho] = useState(target);
  const [hours, setHours] = useState("24");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const r = await adminFetch(`${api}/bans`, "POST", { target: who, hours: Number(hours), reason });
      toast(r.message ?? "已封禁", 3500);
      setReason("");
      if (!target) setWho("");
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="adm-form adm-ban-form" onSubmit={submit}>
      {!target && <label>封禁对象<input type="text" placeholder="邮箱或 IP" value={who} onChange={(e) => setWho(e.target.value)} required maxLength={200} /></label>}
      <label>封禁时长<select value={hours} onChange={(e) => setHours(e.target.value)}>
        {[1, 6, 24, 72, 168, 720, 8760].map((h) => <option key={h} value={h}>{h < 24 ? `${h} 小时` : h === 8760 ? "1 年" : `${h / 24} 天`}</option>)}
      </select></label>
      <label>封禁原因<input type="text" placeholder="填写原因" value={reason} onChange={(e) => setReason(e.target.value)} required maxLength={200} /></label>
      <button type="submit" className="btn btn-sm btn-danger-soft" disabled={busy || !who.trim() || !reason.trim()}>{busy ? "处理中…" : "封禁 AI 生成"}</button>
      {error && <p className="adm-error" role="alert">{error}</p>}
    </form>
  );
}

/** 配置的一行：改值保存 / 恢复默认；legal.* 这种长文用大输入框 */
export function ConfigEditor({ api, k, value, def }: { api: string; k: string; value: string | null; def: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const cur = value ?? def;
  const [v, setV] = useState(cur);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [refreshing, startTransition] = useTransition();
  const long = k.startsWith("legal.") && k !== "legal.version";
  const save = async (next: string) => {
    setBusy(true);
    setError("");
    try {
      const r = await adminFetch(`${api}/config`, "PUT", { key: k, value: next });
      toast(r.message ?? "已保存", 3000);
      setV(typeof r.value === "string" ? r.value : next);
      startTransition(() => router.refresh());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const interactive = useInteractive();
  const locked = !interactive || busy || refreshing;
  const field = { value: v, disabled: locked, "aria-label": k, "aria-invalid": !!error,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { setV(e.target.value); setError(""); } };
  return (
    <div className="ed">
      <form onSubmit={(e) => { e.preventDefault(); if (!locked && v !== cur) save(v); }}>
        {long ? <textarea {...field} rows={5} /> : <input className="adm-input" {...field} />}
        <button type="submit" className="btn btn-sm btn-primary" disabled={locked || v === cur}>{locked ? "保存中…" : "保存"}</button>
      </form>
      {cur !== def && <ConfirmButton label="恢复默认" message={`将 ${k} 恢复为默认值？`} variant="secondary" disabled={locked} onConfirm={() => save(def)} />}
      {error && <p className="adm-error" role="alert">{error}</p>}
    </div>
  );
}

export function FeedbackActions({ url, handled, word, afterDelete }: { url: string; handled: boolean; word: string; afterDelete?: string }) {
  return <div className="adm-actions">
    <ActionButton url={url} method="PATCH" body={{ state: handled ? "open" : "done" }} label={handled ? "重新打开" : "标为已处理"} variant={handled ? "secondary" : "soft"} />
    <ActionButton url={url} method="DELETE" redirect={afterDelete} label="删除" variant="danger-soft" confirm={`永久删除「${word}」的这条反馈？删除后无法恢复。`} />
  </div>;
}

/** 同一详情页上分别保存元数据或加入词库成员，失败时保留管理员输入。 */
export function RecordEditor({ url, fields, extra, label, clearOnSuccess = false }: {
  url: string; fields: { name: string; label: string; value: string; max: number; multiline?: boolean; required?: boolean }[];
  extra?: Record<string, string | null>; label: string; clearOnSuccess?: boolean;
}) {
  const interactive = useInteractive();
  const router = useRouter();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  const id = useId();
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const body = { ...Object.fromEntries(new FormData(form)), ...extra };
    setBusy(true); setError("");
    try {
      const data = await adminFetch(url, "PATCH", body);
      toast(data.message ?? "已保存");
      if (clearOnSuccess) form.reset();
      setDirty(false);
      startTransition(() => router.refresh());
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }
  return <form className="adm-edit-fields" onSubmit={submit} onChange={() => { setDirty(true); setError(""); }}>
    {fields.map(f => <div key={f.name}><label htmlFor={id + f.name}>{f.label}</label>{f.multiline
      ? <textarea id={id + f.name} className="adm-input" disabled={!interactive || busy || refreshing} name={f.name} defaultValue={f.value} maxLength={f.max} required={f.required} />
      : <input id={id + f.name} className="adm-input" disabled={!interactive || busy || refreshing} name={f.name} defaultValue={f.value} maxLength={f.max} required={f.required} />}</div>)}
    {error && <p role="alert" className="adm-error">{error}</p>}
    <button type="submit" className="btn btn-sm btn-primary" disabled={!interactive || !dirty || busy || refreshing}>{busy || refreshing ? "保存中…" : label}</button>
  </form>;
}

export function AudioPreview({ src }: { src: string }) {
  const [error, setError] = useState(false);
  return <div className="adm-box mt-12">
    <audio controls preload="none" aria-label="试听音频" src={src} onError={() => setError(true)} />
    {error && <p className="adm-error" role="alert">无法播放此文件，请核对音频存储。</p>}
  </div>;
}

/** 改自己的密码：当前密码 + 动态码 + 新密码两遍 */
export function PasswordForm({ api }: { api: string }) {
  const interactive = useInteractive();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const id = useId();
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const d = Object.fromEntries(new FormData(form)) as Record<string, string>;
    if (d.next !== d.confirm) { setError("两次输入的新密码不一样"); return; }
    setBusy(true); setError("");
    try {
      const r = await adminFetch(`${api}/account/password`, "PUT", { current: d.current, code: (d.code ?? "").replace(/\s/g, ""), next: d.next });
      toast(r.message ?? "密码已修改", 4000);
      form.reset();
    } catch (err) { setError((err as Error).message); }
    setBusy(false);
  }
  const off = !interactive || busy;
  const field = (name: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement>) =>
    <div key={name}><label htmlFor={id + name}>{label}</label><input id={id + name} name={name} className="adm-input" required disabled={off} {...props} /></div>;
  return <form className="adm-edit-fields" onSubmit={submit} onChange={() => setError("")}>
    {field("current", "当前密码", { type: "password", autoComplete: "current-password", maxLength: 200 })}
    {field("code", "动态码", { inputMode: "numeric", autoComplete: "one-time-code", maxLength: 7, placeholder: "6 位数字" })}
    {field("next", "新密码（至少 12 位）", { type: "password", autoComplete: "new-password", minLength: 12, maxLength: 200 })}
    {field("confirm", "再输一遍新密码", { type: "password", autoComplete: "new-password", minLength: 12, maxLength: 200 })}
    {error && <p role="alert" className="adm-error">{error}</p>}
    <button type="submit" className="btn btn-sm btn-primary" disabled={off}>{busy ? "保存中…" : "修改密码"}</button>
  </form>;
}

