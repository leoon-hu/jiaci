/**
 * 邮箱格式（需求 A1）：服务端、登录页与后台的封禁表单共用这一份。
 * 只收常见写法——本地部分字母、数字与 . _ % + ' -，域名是字母数字与连字符的标签、顶级域字母（或 xn-- 国际化域名）；
 * 不收 < > " 空格这类字符，邮箱以后出现在导出文件、邮件或非 React 渲染的地方时也不用担心被当成标记。
 * 2026-12-12 收紧前核对过：线上已有的账号全部符合。单测在 tests/email.test.ts。
 */
const EMAIL_RE = /^[A-Za-z0-9._%+'-]{1,64}@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+(?:[A-Za-z]{2,63}|xn--[A-Za-z0-9-]{1,59})$/;

export const EMAIL_MAX = 254;

export function isValidEmail(e: string): boolean {
  return e.length <= EMAIL_MAX && EMAIL_RE.test(e);
}
