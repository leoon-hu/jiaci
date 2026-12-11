import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireAdmin, type AdminParams, type AdminSearch } from "@/lib/admin/server";
import { pick, qp } from "@/lib/admin/rules";
import { studyRecords } from "@/lib/admin/records";
import { RECORDS_PAGE } from "@/lib/admin/stats";
import { Pager, RecordDetail, RecordFilter, RecordTable, recordHref, T, RESULT_LABEL, SOURCE_LABEL } from "../_components/ui";

export const dynamic = "force-dynamic";
const interval = (days: number) => days < 0 ? "不再出现" : days === 0 ? "当天再出现" : days + " 天";

export default async function StudyPage({ params, searchParams }: AdminParams & AdminSearch) {
  const base = await requireAdmin(params);
  const sp = await searchParams;
  const q = qp(sp.q).trim().slice(0, 100);
  const result = pick(qp(sp.result), ["all", "know", "fuzzy", "master", "reset", "remove"] as const);
  const source = pick(qp(sp.source), ["all", "study", "list"] as const);
  const days = pick(qp(sp.days), ["all", "1", "7", "30"] as const);
  const filters = { q, result, source, days };
  const path = base + "/study";
  const id = qp(sp.record);
  if (id) {
    const row = await prisma.studyLog.findUnique({ where: { id }, include: { user: { select: { id: true, email: true } }, word: { select: { spelling: true } } } });
    if (!row) notFound();
    const book = row.scope ? await prisma.wordbook.findUnique({ where: { id: row.scope }, select: { id: true, name: true } }) : null;
    return <RecordDetail title="学习记录详情" back={recordHref(path, { ...filters, page: qp(sp.page) })} backLabel="返回学习记录" fields={[
      ["账号", <a key="user" href={base + "/users/" + row.user.id}>{row.user.email}</a>],
      ["词条", <a key="word" href={recordHref(base + "/words", { w: row.word.spelling })}>{row.word.spelling}</a>],
      ["打分时间", <T key="studiedAt" d={row.studiedAt} />], ["用户当地学习日", row.studyDate.toISOString().slice(0, 10)],
      ["结果", RESULT_LABEL[row.result]], ["来源", SOURCE_LABEL[row.source]], ["下次安排", interval(row.nextInterval)],
      ["进度范围", book ? <a href={recordHref(base + "/content", { tab: "books", record: book.id })}>{book.name}</a> : row.scope || "全局进度"], ["记录 ID", row.id],
    ]} />;
  }
  const list = await studyRecords(q, result, source, days, qp(sp.page));
  return <>
    <h1>学习记录</h1>
    <RecordFilter action={path} q={q} total={list.total} placeholder="搜索账号邮箱或词条" clearHref={q || result !== "all" || source !== "all" || days !== "all" ? path : undefined}>
      <select name="result" aria-label="打分结果" defaultValue={result}><option value="all">全部结果</option>{Object.entries(RESULT_LABEL).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select>
      <select name="source" aria-label="学习来源" defaultValue={source}><option value="all">全部来源</option>{Object.entries(SOURCE_LABEL).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select>
      <select name="days" aria-label="打分时间" defaultValue={days}><option value="all">全部时间</option><option value="1">今天</option><option value="7">近 7 天</option><option value="30">近 30 天</option></select>
    </RecordFilter>
    <RecordTable columns={["打分时间", "账号", "词条", "打分结果", "来源"]} rows={list.rows.map(r => ({ id: r.id, cells: [
      <a key="detail" href={recordHref(path, { ...filters, page: String(list.page), record: r.id })}><T key="studiedAt" d={r.studiedAt} /></a>,
      <a key="user" href={base + "/users/" + r.userId}>{r.user.email}</a>, <a key="word" href={recordHref(base + "/words", { w: r.word.spelling })}>{r.word.spelling}</a>,
      RESULT_LABEL[r.result], SOURCE_LABEL[r.source],
    ] }))} />
    <Pager {...list} size={RECORDS_PAGE} params={filters} />
  </>;
}
