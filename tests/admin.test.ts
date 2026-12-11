import { describe, it, expect } from "vitest";
import { adminPathFrom, keyMatches, bjDate, bjDayStart, ranges, fmtTime, lastDays, fillDays, checkConfigValue, clip, parseBanTarget, fmtBytes, fmtDuration, fmtLatency, pct, clampPage, pick } from "../src/lib/admin/rules";

const SECRET = "a".repeat(24) + "B9_-" + "c".repeat(20);

describe("后台入口路径", () => {
  it("32–128 位字母数字 - _ 才算配好，其余等于关掉", () => {
    expect(adminPathFrom(SECRET)).toBe(SECRET);
    expect(adminPathFrom(`  ${SECRET}\n`)).toBe(SECRET);
    for (const bad of [undefined, null, "", "short", "a".repeat(31), "a".repeat(129), "a".repeat(32) + "/x", "a".repeat(32) + "%2F", "中文".repeat(20)]) {
      expect(adminPathFrom(bad), String(bad)).toBeNull();
    }
    expect(adminPathFrom("a".repeat(32))).toBe("a".repeat(32));
  });
  it("比对：完全一样才算，没配入口一律不算", () => {
    expect(keyMatches(SECRET, SECRET)).toBe(true);
    expect(keyMatches(SECRET.slice(0, -1), SECRET)).toBe(false);
    expect(keyMatches(SECRET + "x", SECRET)).toBe(false);
    expect(keyMatches(SECRET.toUpperCase(), SECRET)).toBe(false);
    expect(keyMatches("", SECRET)).toBe(false);
    expect(keyMatches(undefined, SECRET)).toBe(false);
    expect(keyMatches(SECRET, null)).toBe(false);
    expect(keyMatches("", null)).toBe(false);
  });
});

describe("按北京时间分天", () => {
  it("UTC 16:00 之后已经是北京的第二天", () => {
    expect(bjDate(new Date("2026-12-10T15:59:00Z"))).toBe("2026-12-10");
    expect(bjDate(new Date("2026-12-10T16:00:00Z"))).toBe("2026-12-11");
    expect(bjDayStart("2026-12-11").toISOString()).toBe("2026-12-10T16:00:00.000Z");
    expect(fmtTime(new Date("2026-12-10T16:05:00Z"))).toBe("2026-12-11 00:05");
    expect(fmtTime(null)).toBe("—");
  });
  it("最近 n 天跨月、补齐空日子", () => {
    expect(lastDays(3, "2026-03-01")).toEqual(["2026-02-27", "2026-02-28", "2026-03-01"]);
    expect(fillDays([{ day: "2026-02-28", n: 5 }, { day: "2026-01-01", n: 9 }], lastDays(3, "2026-03-01"))).toEqual([
      { day: "2026-02-27", n: 0 }, { day: "2026-02-28", n: 5 }, { day: "2026-03-01", n: 0 },
    ]);
  });
  it.each([
    ["2026-12-31T15:59:59.999Z", "2026-12-31", "2026-12-30", "2026-12-25", "2026-12-02"],
    ["2026-12-31T16:00:00.000Z", "2027-01-01", "2026-12-31", "2026-12-26", "2026-12-03"],
    ["2024-03-01T12:00:00.000Z", "2024-03-01", "2024-02-29", "2024-02-24", "2024-02-01"],
  ])("运营周期在北京零点切换，含今日计算近 7 / 30 日（%s）", (now, today, yesterday, week, month) => {
    expect(ranges(new Date(now))).toEqual({
      t0: bjDayStart(today), yesterday: bjDayStart(yesterday), d7: bjDayStart(week), d30: bjDayStart(month),
    });
  });
});

describe("改配置的校验", () => {
  const defaults = { "otp.daily_limit": "10", "study.retention": "0.9", "legal.terms": "" };
  it("整数键只收整数，别的键随便写，代码里没有的键不让改", () => {
    expect(checkConfigValue("otp.daily_limit", "20", defaults)).toBeNull();
    expect(checkConfigValue("otp.daily_limit", " 0 ", defaults)).toBeNull();
    expect(checkConfigValue("otp.daily_limit", "2.5", defaults)).toMatch(/整数/);
    expect(checkConfigValue("otp.daily_limit", "", defaults)).toMatch(/整数/);
    expect(checkConfigValue("study.retention", "0.85", defaults)).toBeNull();
    expect(checkConfigValue("legal.terms", "# 条款\n正文", defaults)).toBeNull();
    expect(checkConfigValue("constructor", "1", defaults)).toMatch(/没有/);
    expect(checkConfigValue("old.key", "1", defaults)).toMatch(/没有/);
    expect(checkConfigValue("legal.terms", "x".repeat(200_001), defaults)).toMatch(/太长/);
  });
  it("操作记录里的值截到 200 字", () => {
    expect(clip("abc")).toBe("abc");
    expect(clip("x".repeat(250))).toBe("x".repeat(200) + "…");
  });
});

describe("手工封禁的对象", () => {
  it("邮箱按小写、IP 原样，别的不认", () => {
    expect(parseBanTarget(" Foo@Example.com ")).toEqual({ kind: "email", value: "foo@example.com" });
    expect(parseBanTarget("1.2.3.4")).toEqual({ kind: "ip", value: "1.2.3.4" });
    expect(parseBanTarget("2001:DB8::1")).toEqual({ kind: "ip", value: "2001:db8::1" });
    for (const bad of ["", "foo@", "256.1.1.1", "1.2.3", "hello", "abc:def:xyz", ":::", "2001:db8::1::2"]) expect(parseBanTarget(bad), bad).toBeNull();
  });
});

describe("显示格式", () => {
  it("字节、时长、百分比、页码、白名单", () => {
    expect(fmtBytes(512)).toBe("512 B");
    expect(fmtBytes(1536)).toBe("1.5 KB");
    expect(fmtBytes(5 * 1024 ** 3)).toBe("5.0 GB");
    expect(fmtBytes(BigInt(300 * 1024 * 1024))).toBe("300 MB");
    expect(fmtDuration(59)).toBe("0 分");
    expect(fmtDuration(3 * 3600 + 120)).toBe("3 小时 2 分");
    expect(fmtDuration(2 * 86400 + 3600)).toBe("2 天 1 小时");
    expect(pct(1, 3)).toBe("33%");
    expect(pct(1, 200)).toBe("0.5%");
    expect(pct(0, 0)).toBe("—");
    expect(pct(28499, 28507)).toBe("99.9%");
    expect(pct(5, 5)).toBe("100%");
    expect(clampPage("3", 120, 50)).toBe(3);
    expect(clampPage("9", 120, 50)).toBe(3);
    expect(clampPage("abc", 120, 50)).toBe(1);
    expect(clampPage("2oops", 120, 50)).toBe(1);
    expect(clampPage("9".repeat(320), 120, 50)).toBe(3);
    expect(clampPage(undefined, 0, 50)).toBe(1);
    expect(pick("ratings", ["created", "ratings"] as const)).toBe("ratings");
    expect(pick("drop table", ["created", "ratings"] as const)).toBe("created");
  });
});

it("生成耗时保留短请求的精度，尚未完成时留空", () => {
  expect(fmtLatency(250)).toBe("250 毫秒");
  expect(fmtLatency(1234)).toBe("1.2 秒");
  expect(fmtLatency(null)).toBe("—");
});
