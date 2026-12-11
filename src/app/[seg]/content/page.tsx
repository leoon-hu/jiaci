import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireAdmin, type AdminParams, type AdminSearch } from "@/lib/admin/server";
import { audioList, BOOK_TYPES, bookList, bookMembers, categories, categoryMembers, firstBookType } from "@/lib/admin/records";
import { fmtBytes, pick, qp } from "@/lib/admin/rules";
import { RECORDS_PAGE } from "@/lib/admin/stats";
import { ActionButton, AudioPreview, RecordEditor } from "../_components/client";
import { EditPanel, BOOK_TYPE, HiddenParams, Pager, RecordDetail, RecordFilter, RecordTable, T, recordHref } from "../_components/ui";

export const dynamic = "force-dynamic";
const sections = { books: "词库", categories: "同类词分类", audio: "发音音频" };
const kinds = { word: "单词", sentence: "例句", definition: "中文释义或译文" };
type Tab = keyof typeof sections;

export default async function ContentPage({ params, searchParams }: AdminParams & AdminSearch) {
  const base = await requireAdmin(params);
  const sp = await searchParams;
  const path = base + "/content";
  const tab = pick<Tab>(qp(sp.tab), ["books", "categories", "audio"]);
  const q = qp(sp.q).trim().slice(0, 100);
  const status = pick(qp(sp.status), ["all", "failed", "ok"] as const);
  const word = tab === "books" ? qp(sp.word).slice(0, 100) : "";
  const id = qp(sp.record);
  const requestedType = qp(sp.type);
  const type = tab === "books" && !id && (word || q) && (!requestedType || requestedType === "all")
    ? await firstBookType(q, word) : pick(requestedType, BOOK_TYPES);
  const filters = { tab, q, word, type: tab === "books" ? type : "", status: tab === "audio" ? status : "" };
  const context = { ...filters, page: qp(sp.page) };
  const voice = qp(sp.voice);
  const wordLink = (spelling: string) => <a key="word" href={recordHref(base + "/words", { w: spelling })}>{spelling}</a>;
  if (id && tab === "audio") {
    const back = recordHref(path, context);
    const clip = await prisma.audioClip.findUnique({ where: { textHash_voice: { textHash: id, voice } }, include: { text: true } });
    if (!clip) notFound();
    return <RecordDetail title="音频详情" back={back} backLabel="返回音频列表" fields={[
      ["原文", clip.text.text], ["类型", kinds[clip.text.kind]], ["音色", clip.voice], ["引擎", clip.provider],
      ["状态", clip.status === "ok" ? "已生成" : "失败"], ["失败原因", clip.error],
      ["文件大小", fmtBytes(clip.bytes)], ["建立时间", <T key="createdAt" d={clip.createdAt} />], ["更新时间", <T key="updatedAt" d={clip.updatedAt} />],
      ...(clip.text.kind === "word" ? [["关联词条", wordLink(clip.text.text)] as [string, React.ReactNode]] : []),
    ]}>{clip.status === "ok" && <AudioPreview src={recordHref(base + "/api/audio/preview", { hash: id, voice })} />}
      {clip.status === "failed" && <div className="adm-actions mt-12">
      <ActionButton method="DELETE" url={base + "/api/audio/failed"} body={{ textHash: id, voice, updatedAt: clip.updatedAt.toISOString() }}
        label="清除此条失败记录" variant="danger-soft" confirm={`清除「${clip.text.text.slice(0, 80)}」的 ${voice} 失败记录？下次请求时系统会重新检查音频。`} redirect={back} />
    </div>}</RecordDetail>;
  }
  if (id && (tab === "books" || tab === "categories")) {
    const book = tab === "books" ? await prisma.wordbook.findUnique({ where: { id }, include: { owner: { select: { id: true, email: true } } } }) : null;
    const category = tab === "categories" ? await prisma.wordCategory.findUnique({ where: { id } }) : null;
    if (!book && !category) notFound();
    const member = qp(sp.member).trim().slice(0, 100);
    const members = book ? await bookMembers(id, member, qp(sp.mp)) : await categoryMembers(id, member, qp(sp.mp));
    const listContext = book ? { ...context, type: book.type } : context;
    const detail = { ...listContext, record: id };
    const listLabel = book ? BOOK_TYPE[book.type] + "词库" : sections.categories;
    return <RecordDetail title={book?.name ?? category!.name} back={recordHref(path, listContext)} backLabel={"返回" + listLabel + "列表"} fields={book ? [
      ["类型", BOOK_TYPE[book.type]], ["所属账号", book.owner ? <a key="user" href={base + "/users/" + book.owner.id}>{book.owner.email}</a> : "站点内置"],
      ["词数", book.wordCount], ["创建时间", <T key="createdAt" d={book.createdAt} />],
    ] : [["类别 ID", id], ["类别名称", category!.name]]}>
      {book && book.type !== "builtin" && <EditPanel className="adm-box mt-12" label="编辑词库名称">
        <RecordEditor key={book.name} url={base + "/api/books/" + id} extra={{ previous: book.name }} label="保存名称"
          fields={[{ name: "name", label: "词库名称", value: book.name, max: 30, required: true }]} /></EditPanel>}
      {book?.type === "custom" && <EditPanel className="adm-box mt-12" label="向词库添加词条">
        <RecordEditor url={base + "/api/books/" + id + "/members"} label="添加词条" clearOnSuccess
          fields={[{ name: "spelling", label: "已有词条的完整拼写", value: "", max: 100, required: true }]} /></EditPanel>}
      <h2>成员词条</h2>
      <RecordFilter action={path} name="member" q={member} placeholder="搜索成员拼写" total={members.total} clearHref={member ? recordHref(path, detail) : undefined}><HiddenParams values={detail} /></RecordFilter>
      <RecordTable columns={["词条", "顺序", "释义", ...(book?.type === "custom" ? ["操作"] : [])]} rows={members.rows.map(r => ({
        id: r.wordId, cells: [wordLink(r.word.spelling), r.sortOrder + 1, ("gloss" in r && r.gloss) || r.word.translation || "—",
          ...(book?.type === "custom" ? [<ActionButton key="remove" url={base + "/api/books/" + id + "/members"} method="DELETE" body={{ wordId: r.wordId }}
            label="移出" variant="danger-soft" confirm={`从「${book.name}」移出 ${r.word.spelling}？此词在本词库的独立进度将清除；若只存在于这本词库，还会清除该用户对此词的学习记录和备注。`} />] : [])],
      }))} />
      <Pager {...members} params={{ ...detail, member }} size={RECORDS_PAGE} pageKey="mp" />
    </RecordDetail>;
  }

  const sectionParams = { tab, type: filters.type };
  const filtered = q || word || (tab === "audio" && status !== "all");
  const filterForm = (total: number, placeholder: string, controls?: React.ReactNode) =>
    <RecordFilter action={path} q={q} placeholder={placeholder} total={total} clearHref={filtered ? recordHref(path, sectionParams) : undefined}><HiddenParams values={{ ...sectionParams, word }} />{controls}</RecordFilter>;
  let body;
  if (tab === "books") {
    const list = await bookList(q, type, context.page, word);
    const showOwner = type !== "builtin";
    body = <>
      {word && <p className="adm-note">包含词条 <b>{word}</b> 的词库</p>}
      {filterForm(list.total, showOwner ? "搜索词库或所属邮箱" : "搜索内置词库名称")}
      <RecordTable columns={["词库名称", ...(showOwner ? ["所属账号"] : []), "词数", "建立时间"]} rows={list.rows.map(r => ({ id: r.id, cells: [
        <a key="detail" href={recordHref(path, { ...filters, page: String(list.page), record: r.id })}>{r.name}</a>,
        ...(showOwner ? [r.owner ? <a key="user" href={base + "/users/" + r.owner.id}>{r.owner.email}</a> : "—"] : []),
        r.wordCount, <T key="createdAt" d={r.createdAt} />,
      ] }))} /><Pager {...list} params={filters} size={RECORDS_PAGE} />
    </>;
  } else if (tab === "categories") {
    const list = await categories(q, context.page);
    body = <>{filterForm(list.total, "搜索分类名称")}<RecordTable columns={["分类名称", "成员数"]} rows={list.rows.map(r => ({
      id: r.id, cells: [<a key="detail" href={recordHref(path, { ...filters, page: String(list.page), record: r.id })}>{r.name}</a>, r._count.members],
    }))} /><Pager {...list} params={filters} size={RECORDS_PAGE} /></>;
  } else {
    const list = await audioList(q, status, context.page);
    body = <>{filterForm(list.total, "搜索音频原文、音色或错误", <select name="status" aria-label="音频状态" defaultValue={status}><option value="all">全部状态</option><option value="failed">失败</option><option value="ok">已生成</option></select>)}
      <RecordTable columns={["原文", "音色", "状态", "更新时间"]} rows={list.rows.map(r => ({
        id: r.textHash + ":" + r.voice, cells: [<a key="detail" href={recordHref(path, { ...filters, page: String(list.page), record: r.textHash, voice: r.voice })}>{r.text.text}</a>,
          r.voice, <span key="status" className={r.status === "failed" ? "adm-badge bad" : "adm-badge ok"}>{r.status === "ok" ? "已生成" : "失败"}</span>, <T key="updatedAt" d={r.updatedAt} />],
      }))} /><Pager {...list} params={filters} size={RECORDS_PAGE} /></>;
  }
  return <><h1>内容管理</h1><nav aria-label="内容类型" className="adm-data-tabs">
    {BOOK_TYPES.map(key => <a key={key} aria-current={tab === "books" && type === key ? "page" : undefined}
      href={recordHref(path, { tab: "books", type: key, word, q: tab === "books" ? q : "" })}>{BOOK_TYPE[key]}词库</a>)}
    {(["categories", "audio"] as const).map(key => <a key={key} aria-current={tab === key ? "page" : undefined} href={recordHref(path, { tab: key })}>{sections[key]}</a>)}
  </nav>{body}</>;
}
