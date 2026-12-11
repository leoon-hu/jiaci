"use client";

import { useState, type PointerEvent } from "react";
import type { OverviewDay } from "@/lib/admin/stats";

const metrics = [
  { key: "registrations", label: "新增账号", unit: "个" },
  { key: "learners", label: "学习人数", unit: "人" },
  { key: "ratings", label: "学习打分", unit: "次" },
  { key: "feedback", label: "新增反馈", unit: "条" },
  { key: "requests", label: "AI 请求", unit: "次" },
  { key: "failed", label: "AI 生成失败", unit: "次" },
] as const;

const number = new Intl.NumberFormat("zh-CN");
const shortDate = (day: string) => day.slice(5).replace("-", "/");

export function OverviewTrends({ days }: { days: OverviewDay[] }) {
  const last = days.length - 1;
  const [index, setIndex] = useState(last);
  const selected = days[index];
  const x = index / last * 100;

  function inspect(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const offset = (event.clientX - bounds.left) / bounds.width;
    setIndex(Math.round(Math.min(1, Math.max(0, offset)) * last));
  }

  return <section className="adm-trends" aria-labelledby="trend-title">
    <header className="adm-trends-head">
      <div>
        <h2 id="trend-title">近 30 日运营趋势</h2>
        <p>{days[0].day} 至 {days[last].day}</p>
      </div>
      <div className="adm-trend-picker">
        <label htmlFor="trend-day">查看日期</label>
        <time dateTime={selected.day}>{selected.day}</time>
        <input id="trend-day" type="range" min={0} max={last} value={index} aria-valuetext={selected.day}
          onChange={event => setIndex(event.target.valueAsNumber)} />
      </div>
    </header>
    <div className="adm-trend-grid">
      {metrics.map(({ key, label, unit }) => {
        const values = days.map(day => day[key]);
        const top = Math.max(1, ...values);
        const points = values.map((value, i) => `${i},${100 - value / top * 100}`).join(" ");
        const value = selected[key];
        return <figure key={key} className="adm-trend" data-metric={key}>
          <figcaption>
            <span title={key === "learners" ? "当天有打分记录的去重账号数" : undefined}>{label}</span>
            <span><strong>{number.format(value)}</strong> <small>{unit}</small></span>
          </figcaption>
          <div className="adm-trend-chart" role="img" aria-label={`${label}，${selected.day} 为 ${value} ${unit}`}>
            <div className="adm-trend-scale" aria-hidden="true"><span>{number.format(top)}</span><span>0</span></div>
            <div className="adm-trend-plot" onPointerMove={event => { if (event.pointerType === "mouse") inspect(event); }} onPointerUp={inspect}>
              <svg viewBox={`0 0 ${last} 100`} preserveAspectRatio="none" aria-hidden="true">
                <polygon points={`0,100 ${points} ${last},100`} fill="currentColor" fillOpacity=".08" />
                <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
              </svg>
              <span className="adm-trend-cursor" style={{ left: `${x}%` }} />
              <span className="adm-trend-point" style={{ left: `${x}%`, top: `${100 - value / top * 100}%` }} />
            </div>
            <div className="adm-trend-dates" aria-hidden="true">
              {index > 5 && <span>{shortDate(days[0].day)}</span>}
              <b style={{ left: `clamp(16px, ${x}%, calc(100% - 16px))` }}>{shortDate(selected.day)}</b>
              {index < last - 5 && <span className="end">{shortDate(days[last].day)}</span>}
            </div>
          </div>
        </figure>;
      })}
    </div>
  </section>;
}
