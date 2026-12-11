import { marked } from "marked";
import sanitizeHtml from "sanitize-html";

/** JSON-LD 位于 HTML 的 script 元素中；编码标记起始字符，同时保留原始 JSON 内容。 */
export function jsonLdScript(value: object): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

export function renderLegalMarkdown(markdown: string): string {
  const escaped = markdown.replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return sanitizeHtml(marked.parse(escaped, { async: false }), {
    allowedTags: ["p", "br", "hr", "h1", "h2", "h3", "h4", "h5", "h6", "strong", "em", "del", "blockquote",
      "ul", "ol", "li", "pre", "code", "a", "img", "table", "thead", "tbody", "tr", "td", "th"],
    allowedAttributes: { a: ["href", "title"], img: ["src", "alt", "title"], ol: ["start"], td: ["align"], th: ["align"] },
    allowedSchemes: ["http", "https"],
    allowedSchemesByTag: { a: ["http", "https", "mailto"] },
    allowProtocolRelative: false,
  });
}
