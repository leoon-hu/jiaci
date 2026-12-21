import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { REPO_URL } from "@/lib/sites";
import { IconArrowRight, IconBooks } from "@/components/Icons";
import PublicHeader from "@/components/public/PublicHeader";
import SiteFooter from "@/components/public/SiteFooter";
import WordSample from "@/components/public/WordSample";
import "./landing.css";

export const metadata: Metadata = { alternates: { canonical: "/" } };

// 与 README 共用实机截图，由 npm run readme:shots 更新。
const previews = [
  { id: "wordbook", title: "选一本词库", text: "挑一份考试大纲、教材词表或海外生活词库，也可以导入自己的 txt 文件。遮住英文或释义，随时自测。" },
  { id: "study", title: "跟着记忆复习", text: "想一想，再点开答案，选「认识」或「模糊」。FSRS 根据你的回答安排复习，难记的词会更早出现。" },
  { id: "word", title: "放进句子里学", text: "看搭配、例句和词族。例句里再遇到生词，点一下就能查。登录后还可以看助记、词源、易混词和常见错误。" },
  { id: "run", title: "戴上耳机去跑步", text: "跑步模式把今天的单词、中文释义和例句串起来。出门前下载好，熄屏也能循环听。英美口音、语速和重复次数都能调。" },
];

export default async function Index() {
  const user = await getCurrentUser();
  if (user) redirect("/home");
  return (
    <div className="land">
      <PublicHeader />
      <main>
        <section className="land-hero">
          <div className="hero-copy">
            <h1>背单词，<br />按自己的<span>节奏<svg viewBox="0 0 160 16" preserveAspectRatio="none" aria-hidden="true">
              <path fill="currentColor" d="M2 11Q65 -3 149 4L159 7Q90 5 7 15Z" />
              <path d="M27 14Q86 7 139 9" stroke="currentColor" strokeWidth="2" fill="none" />
            </svg></span>。</h1>
            <p className="land-lead">从 25 本词库里挑一本，每天学几个新词。<br />根据记忆安排复习，走路、跑步时也能听。</p>
            <div className="hero-actions">
              <Link className="btn btn-primary btn-lg" href="/login">开始学习 <IconArrowRight /></Link>
              <Link className="btn btn-secondary btn-lg" href="/dict"><IconBooks /> 浏览词典</Link>
            </div>
            <p className="land-note">免费开源 <span>·</span> 无广告 <span>·</span> 邮箱验证码登录</p>
          </div>
          <Image className="reading-art" src="/shots/reading.webp" alt="" width={1536} height={1024} unoptimized priority />
        </section>

        <WordSample />

        <section className="land-guide">
          <h2>怎么用 AI加词？</h2>
          <div className="land-shots">
            {previews.map(({ id, title, text }) => (
              <figure key={id}>
                <figcaption><h3>{title}</h3><p>{text}</p></figcaption>
                <Image src={`/shots/${id}.png?v=2`} alt={`${title}的手机界面`} width={780} height={1688} unoptimized />
              </figure>
            ))}
          </div>
        </section>

        <section className="land-why">
          <h2>为什么做 AI加词？</h2>
          <div>
            <p>我想在工作之余学英语，试过不少背单词应用，总有些地方不顺手，就自己做了一个。在电脑前可以用快捷键翻卡，出门前把它加到手机主屏幕，晚上读书还能开深色模式。</p>
            <p>这里收录了约 2.8 万个单词和短语。词典数据来自 ECDICT，词表参考公开大纲与 NGSL、NAWL、AWL。AI 补充的例句、辨析等资料提前生成，大家共用。只有主动点击「生成 AI 资料」时，才会把这个词和词典释义发给模型。</p>
            <p>登录只需要邮箱，不用打卡。应用代码、数据库结构、词条字段定义、词表和离线脚本都放在 <a href={REPO_URL} target="_blank" rel="noopener">GitHub ↗</a> 上。</p>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
