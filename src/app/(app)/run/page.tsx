"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import CollectModal, { type CollectTarget } from "@/components/CollectModal";
import { IconHeadphones, IconPlay, IconRepeat, IconX } from "@/components/Icons";
import RunControls, { type RunAct } from "@/components/RunControls";
import RunStopConfirm from "@/components/RunStopConfirm";
import { useToast } from "@/components/Toast";
import WordPeek from "@/components/WordPeek";
import WordTokens, { PickCtx } from "@/components/WordTokens";
import { api, localToday } from "@/lib/client/api";
import { flushPendingRates, isRetriableRateError, stashPendingRate } from "@/lib/client/pending-rates";
import { useMe } from "@/lib/client/useMe";
import { voiceKeyOf } from "@/lib/client/speech";
import { applyOptions, dropWord, jumpTo, next, pause, play, prepare, prev, replayCurrent, useRunPlayer, type RunOptions, type RunWord } from "@/lib/client/run-player";
import { useScreenWakeLock, useWakeLockSupported } from "@/lib/client/wake-lock";
import type { UserSettings } from "@/lib/settings";
import "./run.css";

type RunResp = { words: RunWord[]; total: number; hasBook: boolean; bookId: string | null };
const KIND_TAG: Record<RunWord["kind"], [string, string]> = { review: ["tag-review", "复习"], new: ["tag-new", "新词"], done: ["tag-result-know", "今日已学"] };
const SPEEDS = [0.8, 0.9, 1, 1.1, 1.2];
const WORD_COUNTS = [30, 50, 100, 150] as const;
const optionsOf = (s: UserSettings): RunOptions => ({ repeat: s.runRepeat, def: s.runDef, sentence: s.runSentence, examples: s.runExamples, gap: s.runGap, speed: s.runSpeed });
const minutes = (sec: number) => Math.max(1, Math.round(sec / 60));
const fetchRun = (limit: number) => api<RunResp>(`/api/study/run?date=${localToday()}&limit=${limit}`);
/** 要下载多大（MB）：单词 + 释义约 20 KB，每条例句英文约 25 KB、译文约 20 KB */
const sizeMb = (n: number, s: UserSettings) => Math.max(1, Math.round(n * (0.02 + (s.runSentence === "off" ? 0 : s.runExamples * (s.runSentence === "both" ? 0.045 : 0.025)))));

function Seg<T extends string | number>({ value, options, onChange }: { value: T; options: Array<[T, string]>; onChange: (v: T) => void }) {
  return <div className="seg">{options.map(([v, label]) => <button key={String(v)} type="button" className={value === v ? "active" : ""} onClick={() => onChange(v)}>{label}</button>)}</div>;
}
function Switch({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return <label className="switch"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /><span /></label>;
}
/** 单词大字：越长字越小，长词与短语在手机上也放得下一行或两行 */
const wordSize = (s: string) => (s.length > 14 ? " longer" : s.length > 10 ? " long" : "");

/**
 * 跑步模式（需求 3.2.6）：熄屏后台循环朗读今天的学习内容。播放器是模块级单例（lib/client/run-player），
 * 这个页面只负责取今天的内容、把设置交给它、画它的状态；离开页面不停，主框架的小条可以回来。
 */
export default function RunPage() {
  const { me, settings, update } = useMe();
  const userId = me?.id;
  const st = useRunPlayer();
  const { toast } = useToast();
  const [data, setData] = useState<RunResp | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [embedded, setEmbedded] = useState(false);
  const [starting, setStarting] = useState(false);
  const [stopAsk, setStopAsk] = useState(false);
  // 例句里点词（需求 3.2.6 / 3.2.5）：与详情页同一个点词小框；小框不自动发音（会盖住正在播的音频），换词时收起
  const [peek, setPeek] = useState<string | null>(null);
  const [collectFor, setCollectFor] = useState<CollectTarget | null>(null);
  const onPick = useCallback((base: string) => setPeek(base), []);
  const closePeek = useCallback(() => setPeek(null), []);
  const collectPeek = useCallback((spelling: string) => { setPeek(null); setCollectFor({ spelling }); }, []);
  const wakeLockOk = useWakeLockSupported();

  const load = () => fetchRun(settings.runWords).then(setData).catch((e) => setLoadErr((e as Error).message));
  // 按设置里的词数取今天的内容：设置还没从账号读回来时是默认值，读回来后（或在下面改了词数）再取一次
  useEffect(() => { fetchRun(settings.runWords).then(setData).catch((e) => setLoadErr((e as Error).message)); }, [settings.runWords]);
  // iOS 上的微信 / 内嵌浏览器不保证后台播放，提示用 Safari 打开
  useEffect(() => { const ua = navigator.userAgent; setEmbedded(/iPhone|iPad/.test(ua) && /MicroMessenger|FBAN|FBAV|Instagram|Line\/|Weibo|QQ\//i.test(ua)); }, []);
  // 上次跑步中没网时暂存的加进度 / 已掌握：回到这页就补交（学习页进页面也会补）
  useEffect(() => { if (userId) flushPendingRates(userId); }, [userId]);

  // 播放器里的词是不是今天这批：按集合比、不看顺序——接口每次返回的顺序不稳定（混合 / 随机顺序会洗牌，
  // 同日到期的复习词先后也不固定），开发环境 StrictMode 还会把挂载请求跑两遍，按顺序比会把同一批词当成「有更新」
  const sameWords = !!data && st.words.length === data.words.length && (() => { const ids = new Set(st.words.map((w) => w.wordId)); return data.words.every((w) => ids.has(w.wordId)); })();

  // 进入页面不自动下载：先告诉用户今天有多少词、要下载什么，点「准备音频」才开始。
  // 点的时候重新取一次今天的内容（停止后再点、或在页面上停了很久，内容可能已经变了）
  const startPrepare = async () => {
    if (starting) return;
    setStarting(true); setLoadErr("");
    try {
      const r = await fetchRun(settings.runWords);
      setData(r);
      if (r.words.length) prepare(r.words, optionsOf(settings), voiceKeyOf(settings.accent, settings.voice), r.bookId);
    } catch (e) { setLoadErr((e as Error).message); }
    finally { setStarting(false); }
  };

  async function save(patch: Partial<UserSettings>) {
    const merged = { ...settings, ...patch };
    applyOptions(optionsOf(merged));
    try { await update(patch); } catch (e) { toast(`没有保存成功：${(e as Error).message}`); }
  }

  const words = st.words.length ? st.words : data?.words ?? [];
  const cur = st.index >= 0 ? words[st.index] : null;
  const playing = st.status === "playing";
  const active = playing || st.status === "paused";
  // 计数只算这次还在播的词：加进度 / 已掌握去掉的、没有音频跳过的都不算（与锁屏控件同一口径）
  const position = st.index >= 0 ? `${st.pos} / ${st.playable}` : words.length ? `${words.length} 词` : "";
  useEffect(() => setPeek(null), [st.index]);
  /** 改设置后在补下载片段（播放不停） */
  const toppingUp = active && st.progress.done < st.progress.total;
  // 播放时保持亮屏：只在本页播放中持有唤醒锁（离开本页、暂停、停止都放掉；小条在别处照播但不需要亮屏）
  const keepAwake = wakeLockOk && settings.runKeepAwake;
  useScreenWakeLock(playing && keepAwake);

  /**
   * 加进度 / 已掌握（菜单里对当前词的操作）：先在本地生效——把这个词从这次的播放里去掉、接着播下一个，再提交打分。
   * 与单词列表的「加进度」同一条规则：来源记为 list，不计入「今日已完成」、不占新词配额；没网时暂存，与学习卡同一份
   */
  const rateCurrent = async (result: "know" | "master") => {
    const w = cur;
    if (!w || st.index < 0) return;
    const name = w.display ?? w.spelling;
    const tail = dropWord(st.index) ? "，本次不再播放" : "；这是最后一个还在播的词，先留着";
    const body = { wordId: w.wordId, result, date: localToday(), clientTs: `${w.wordId}-${Date.now()}`, source: "list" as const, wordbookId: st.bookId ?? undefined };
    try {
      const res = await api<{ nextInterval: number; duplicate: boolean; skipped?: string | null }>("/api/study/rate", { method: "POST", json: body });
      toast(res.skipped === "removed" ? `${name} 已移出学习，打分未记录${tail}`
        : res.skipped === "mastered" ? `${name} 已是已掌握${tail}`
        : res.skipped === "stale" ? `这条打分比其它设备上的记录旧，已记入历史${tail}`
        : result === "master" ? `已标记为已掌握，以后不再学习${tail}`
        : res.duplicate ? `${name} 今天已经学过${tail}`
        : res.nextInterval === -1 ? `间隔已达上限，自动转为已掌握${tail}`
        : res.nextInterval > 0 ? `已加进度，下次复习 ${res.nextInterval} 天后${tail}` : `已加进度${tail}`);
    } catch (e) {
      if (isRetriableRateError(e)) { if (userId) stashPendingRate(userId, body); toast(`网络不可用，打分已暂存、恢复后自动同步${tail}`); }
      else toast(`没有保存成功：${(e as Error).message}`);
    }
  };
  const onAct = (a: RunAct) => {
    if (a === "prev") prev();
    else if (a === "next") next();
    else if (a === "toggle") { if (playing) pause(); else play(); }
    else if (a === "stop") setStopAsk(true);
    else if (a === "progress") rateCurrent("know");
    else if (a === "master") rateCurrent("master");
    else if (a === "replay") { const r = replayCurrent(); if (r) toast(r === "already" ? "已经安排好了：这遍读完后再读两遍" : "这遍读完后再读两遍"); }
  };

  let hero: React.ReactNode;
  if (loadErr && !words.length) hero = <div className="run-hero"><p>今天的内容没能加载出来</p><p className="err-msg">{loadErr}</p><button className="btn btn-primary" onClick={() => { setLoadErr(""); load(); }}>重新加载</button></div>;
  else if (!data && st.status === "idle") hero = <div className="run-hero"><p className="muted">正在读取今天的内容…</p></div>;
  else if (data && !data.hasBook) hero = <div className="run-hero"><p>还没有选择词库</p><Link className="btn btn-primary" href="/wordbooks">去选择词库</Link></div>;
  else if (data && !data.words.length && !st.words.length) hero = <div className="run-hero"><p>今天没有可播放的内容</p><p className="small muted">学习首页有待学或已完成的词时，这里就能听</p><Link className="btn btn-primary" href="/home">返回首页</Link></div>;
  else if (st.status === "preparing") hero = (
    <div className="run-hero">
      <div className="run-icon"><IconHeadphones /></div>
      <p>正在准备音频 {st.progress.done} / {st.progress.total || "…"}</p>
      <div className="progress run-progress"><i style={{ width: `${st.progress.total ? (st.progress.done / st.progress.total) * 100 : 0}%` }} /></div>
      <p className="small muted">第一次准备会把今天要用的音频全部下载好，跑步中不再需要网络；没有现成音频的例句要现合成，可能要等一两分钟</p>
    </div>
  );
  else if (st.status === "ready" && (sameWords || !data)) hero = (
    <div className="run-hero">
      <div className="run-icon"><IconHeadphones /></div>
      <p className="run-summary">今天 {words.length - st.skipped} 个词 · 一轮约 {minutes(st.duration / settings.runSpeed)} 分钟，循环播放</p>
      {st.skipped > 0 && <p className="small muted">{st.skipped} 个词还没有音频，这轮先跳过</p>}
      {data && data.total > data.words.length && <p className="small muted">今天共 {data.total} 个词，取前 {data.words.length} 个</p>}
      <button className="btn btn-primary btn-lg btn-block run-start" onClick={play}><IconPlay /> 开始播放</button>
      <p className="small muted">戴上耳机，点开始后就可以熄屏放进口袋；锁屏和耳机上可以暂停、切词</p>
    </div>
  );
  else if (st.status === "error") hero = <div className="run-hero"><p>{st.error}</p>{loadErr && <p className="err-msg">{loadErr}</p>}<button className="btn btn-primary btn-lg" onClick={startPrepare} disabled={starting}>重新准备</button></div>;
  else if (st.status === "idle" || st.status === "ready") hero = (
    // 还没准备（刚进来、停止之后），或准备好的是旧的一批词：说明要做什么，点了才下载
    <div className="run-hero">
      <div className="run-icon"><IconHeadphones /></div>
      <p className="run-summary">今天 {data?.words.length ?? 0} 个词</p>
      {st.status === "ready" && <p className="small muted">今天的内容有更新，重新准备后才是最新的</p>}
      {data && data.total > data.words.length && <p className="small muted">今天共 {data.total} 个词，取前 {data.words.length} 个</p>}
      <p className="small muted">先下载音频（约 {sizeMb(data?.words.length ?? 0, settings)} MB），之后播放不用网络</p>
      {loadErr && <p className="err-msg">{loadErr}</p>}
      <button className="btn btn-primary btn-lg btn-block run-prepare" onClick={startPrepare} disabled={starting}>{st.status === "ready" ? "重新准备" : "准备音频"}</button>
      <p className="small muted">准备好再点开始，可以熄屏放进口袋</p>
    </div>
  );
  else hero = (
    // 播放中：单词（标签在同一行）、释义、例句撑满首屏，正文垂直居中、字大；操作按钮是悬浮的圆形按钮（RunControls，portal 在 body 上），
    // 正文按它在下方还是上方留出位置。跑步 / 骑行时看一眼就能看清、伸手就能按到
    <div className={`run-hero now ctl-${settings.runControls}`}>
      {cur && (
        <div className="run-now">
          <div className="run-word-line">
            <span className={`tag ${KIND_TAG[cur.kind][0]}`}>{KIND_TAG[cur.kind][1]}</span>
            <div className={"run-word" + wordSize(cur.display ?? cur.spelling)}>{cur.display ?? cur.spelling}</div>
            {st.echo && st.echo.word === st.index && <span className="run-echo" title="这遍读完后再读两遍"><IconRepeat />×{st.echo.copies - 1}</span>}
          </div>
          {settings.runDef && cur.def && <div className="run-def">{cur.pos && <i className="pos">{cur.pos}</i>}{cur.def}</div>}
          {settings.runSentence !== "off" && cur.examples.length > 0 && (
            // 例句里每个词可点（WordTokens 的 .w），本词及其变形 .hw 高亮
            <PickCtx.Provider value={onPick}>
              <div className="run-examples">
                {cur.examples.slice(0, settings.runExamples).map((e, i) => (
                  <div key={i} className="run-example">
                    <div className="en"><WordTokens text={e.en} headword={cur.spelling} /></div>
                    <div className="zh">{e.zh}</div>
                  </div>
                ))}
              </div>
            </PickCtx.Provider>
          )}
        </div>
      )}
      <div className="run-bottom">
        {st.error && <p className="err-msg center">{st.error}</p>}
        <p className="small muted run-hint">{toppingUp ? `正在补充音频 ${st.progress.done} / ${st.progress.total}，播放不受影响` : playing ? (keepAwake ? "屏幕会保持常亮，锁屏后也继续播放；锁屏和耳机上可暂停、切词" : "熄屏也会继续播放；锁屏和耳机上可暂停、切词") : "已暂停"}</p>
      </div>
    </div>
  );

  return (
    <main className={"run-page" + (active ? ` ctl-${settings.runControls}` : "")}>
      <div className="run-top">
        <Link className="btn btn-icon sm btn-ghost" href="/home" aria-label="返回首页" title="返回首页（播放不会停）"><IconX /></Link>
        <div className="run-title">跑步模式</div>
        <div className="run-count">{position}</div>
      </div>
      {embedded && <p className="run-notice">当前浏览器熄屏后可能停止播放，建议用 Safari 打开本页</p>}
      {data && (st.status === "preparing" || st.status === "playing" || st.status === "paused") && !sameWords && <p className="run-notice">今天的内容有更新，停止后重新准备即可听到</p>}
      {hero}
      {/* 停止会丢掉准备好的音频，菜单里的「停止」点了先确认（RunStopConfirm） */}
      {active && <RunControls pos={settings.runControls} playing={playing} onAct={onAct} />}
      {/* 点词小框画在圆形按钮上方；点小框进详情是盖在本页上的浮层，播放不停 */}
      <WordPeek word={peek} book={st.bookId} accent={settings.accent} voice={settings.voice} onClose={closePeek} onCollect={collectPeek} autoSpeak={false} bottom={settings.runControls === "bottom" ? "calc(96px + env(safe-area-inset-bottom))" : 12} />
      <CollectModal target={collectFor} onClose={() => setCollectFor(null)} />
      {words.length > 0 && (
        <>
          <div className="section-title">播放设置</div>
          <div className="list">
            <div className="row setting"><div className="main"><div className="title">每轮取多少个词</div></div><div className="ctl"><Seg value={settings.runWords} options={WORD_COUNTS.map((n) => [n, String(n)])} onChange={(v) => save({ runWords: v })} /></div></div>
            <div className="row setting"><div className="main"><div className="title">每个单词读几遍</div></div><div className="ctl"><Seg value={settings.runRepeat} options={[[1, "1"], [2, "2"], [3, "3"]]} onChange={(v) => save({ runRepeat: v })} /></div></div>
            <div className="row setting"><div className="main"><div className="title">读中文释义</div></div><div className="ctl"><Switch checked={settings.runDef} onChange={(v) => save({ runDef: v })} /></div></div>
            <div className="row setting"><div className="main"><div className="title">读例句</div></div><div className="ctl"><Seg value={settings.runSentence} options={[["off", "不读"], ["en", "只读英文"], ["both", "英文 + 中文"]]} onChange={(v) => save({ runSentence: v })} /></div></div>
            <div className="row setting"><div className="main"><div className="title">每个词几条例句</div></div><div className="ctl"><Seg value={settings.runExamples} options={[[1, "1"], [2, "2"], [3, "3"]]} onChange={(v) => save({ runExamples: v })} /></div></div>
            <div className="row setting"><div className="main"><div className="title">词与词之间停几秒</div></div><div className="ctl"><Seg value={settings.runGap} options={[[1, "1"], [2, "2"], [3, "3"], [4, "4"], [5, "5"]]} onChange={(v) => save({ runGap: v })} /></div></div>
            <div className="row setting"><div className="main"><div className="title">语速</div></div><div className="ctl"><Seg value={settings.runSpeed} options={SPEEDS.map((v) => [v, v === 1 ? "1.0" : String(v)])} onChange={(v) => save({ runSpeed: v })} /></div></div>
            {wakeLockOk && <div className="row setting"><div className="main"><div className="title">播放时保持亮屏</div></div><div className="ctl"><Switch checked={settings.runKeepAwake} onChange={(v) => save({ runKeepAwake: v })} /></div></div>}
            <div className="row setting"><div className="main"><div className="title">操作按钮位置</div></div><div className="ctl"><Seg value={settings.runControls} options={[["bottom", "下方"], ["top", "上方"]]} onChange={(v) => save({ runControls: v })} /></div></div>
          </div>
          <div className="section-title">今天的词 <span className="muted" style={{ fontWeight: 400 }}>{words.length}</span></div>
          <div className="list run-list">
            {words.map((w, i) => {
              // 加进度 / 已掌握去掉的词：变灰、标「本次不播」，点了不跳（没有 cue）
              const gone = st.dropped.includes(i);
              return (
                <div key={w.wordId} className={"row link" + (i === st.index ? " current" : "") + (gone ? " dropped" : "")} onClick={() => { if (!gone && (active || st.status === "ready")) jumpTo(i); }}>
                  <div className="main"><div className="title">{w.display ?? w.spelling}</div><div className="sub">{w.pos && <i className="pos">{w.pos}</i>}{w.def ?? "—"}</div></div>
                  <span className={gone ? "tag tag-none" : `tag ${KIND_TAG[w.kind][0]}`}>{gone ? "本次不播" : KIND_TAG[w.kind][1]}</span>
                </div>
              );
            })}
          </div>
        </>
      )}
      <RunStopConfirm open={stopAsk} onClose={() => setStopAsk(false)} />
    </main>
  );
}
