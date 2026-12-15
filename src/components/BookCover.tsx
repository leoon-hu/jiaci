import { coverText } from "@/lib/client/format";

/** 同一本词库在目录、今天和列表里使用相同的书脊和封面。 */
const inks = ["#355f56", "#a74630", "#405778", "#866033", "#6b505a", "#52613f"];

export default function BookCover({ name }: { name: string }) {
  let index = 0;
  for (const c of name) index = (index * 31 + c.charCodeAt(0)) % inks.length;
  return (
    <span className="book-cover" style={{ backgroundColor: inks[index] }} aria-hidden="true">
      <span>{coverText(name)}</span>
    </span>
  );
}
