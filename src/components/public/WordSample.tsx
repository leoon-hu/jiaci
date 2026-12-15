"use client";
import { useState } from "react";
import Link from "next/link";
import { IconArrowRight, IconRepeat } from "../Icons";
import { dictUrl } from "@/lib/dict-url";
import SpeakButton from "./SpeakButton";

// 独立于个人学习队列的示例，首屏无需查库或加载音频。
const samples = [
  { word: "rhythm", ipa: "ˈrɪðəm", pos: "n.", meaning: "节奏，韵律", en: "Find your own rhythm.", zh: "找到你自己的节奏。" },
  { word: "curious", ipa: "ˈkjʊriəs", pos: "adj.", meaning: "好奇的", en: "Stay curious about the world.", zh: "对世界保持好奇。" },
  { word: "habit", ipa: "ˈhæbɪt", pos: "n.", meaning: "习惯", en: "Reading on the train became a habit.", zh: "在火车上读书成了一种习惯。" },
  { word: "wander", ipa: "ˈwɑːndər", pos: "v.", meaning: "漫步，闲逛", en: "We often wander along the river.", zh: "我们常常沿河漫步。" },
  { word: "pause", ipa: "pɔːz", pos: "v.", meaning: "暂停，停顿", en: "Sometimes we need to pause and listen.", zh: "有时我们需要停下来听一听。" },
];

export default function WordSample() {
  const [index, setIndex] = useState(0);
  const { word, ipa, pos, meaning, en, zh } = samples[index];
  const [before, after] = en.split(word);
  return (
    <section className="word-sample" aria-label="单词卡片">
      <div className="sample-top">
        <h2>随手学一词</h2>
        <button type="button" onClick={() => setIndex((i) => (i + 1) % samples.length)}><IconRepeat />换一个</button>
      </div>
      <div className="sample-body" aria-live="polite" aria-atomic="true">
        <div>
          <div className="sample-word">
            <Link href={dictUrl(word)} lang="en" prefetch={false}>{word}</Link>
            <span lang="en" className="ipa">{ipa}</span>
            <SpeakButton text={word} />
          </div>
          <div className="sample-meaning"><i>{pos}</i> {meaning}</div>
        </div>
        <div className="sample-use">
          <p lang="en">{before}<strong>{word}</strong>{after}</p>
          {zh}
        </div>
        <Link className="sample-more" href={dictUrl(word)} prefetch={false}>查看词条<IconArrowRight /></Link>
      </div>
    </section>
  );
}
