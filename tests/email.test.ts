import { describe, expect, it } from "vitest";
import { isValidEmail } from "@/lib/email";

describe("isValidEmail", () => {
  it("收常见写法", () => {
    for (const e of ["a@b.co", "first.last+tag@mail.example.com", "o'brien@x.org", "a_b-c%d@sub-domain.example.co.uk", "user@xn--fiqs8s.xn--55qx5d", "A.B@EXAMPLE.COM"]) expect(isValidEmail(e), e).toBe(true);
  });
  it("不收会被当成标记或格式不对的", () => {
    for (const e of [`"><svg/onload=alert(1)>@x.co`, "<a@b.co>", 'a"b@c.co', "a b@c.co", "a@b", "a@b.c", "a@-b.co", "a@b-.co", "a@b..co", "@b.co", "a@", "a@b.c0", "a@b.co\n", "张三@b.co", "a@例子.中国"]) expect(isValidEmail(e), e).toBe(false);
  });
  it("长度上限", () => {
    expect(isValidEmail("a".repeat(64) + "@b.co")).toBe(true);
    expect(isValidEmail("a".repeat(65) + "@b.co")).toBe(false);
    expect(isValidEmail("a@" + "b".repeat(63) + "." + "c".repeat(63) + "." + "d".repeat(63) + "." + "e".repeat(61) + ".co")).toBe(false);
  });
});
