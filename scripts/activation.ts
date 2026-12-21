import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { dirname, isAbsolute } from "node:path";
import { realpathSync, writeFileSync } from "node:fs";
import { publishDaily, matureDay } from "../src/lib/activation-daily";
import { parseArgs } from "node:util";
import { activationConfig } from "../src/lib/activation";
import { exportActivation } from "../src/lib/activation-export";

async function main() {
  if (process.argv.length === 3 && process.argv[2] === "--check") {
    try {
      if (!activationConfig()) throw Error();
      console.log("已核对第一方统计计划、私有目录和密钥格式。");
    } catch {
      console.error("第一方统计配置无效。请核对 HTTPS 站点、0700 私有目录、plan.json 和 64 位十六进制密钥。");
      process.exitCode = 1;
    }
    return;
  }
  if (process.argv[2] === "--daily") {
    if (process.argv.length !== 4 || process.argv[3] !== "--complete") throw Error();
    const cfg = activationConfig();
    if (!cfg) throw Error();
    const db = new PrismaClient();
    try {
      const data = await exportActivation(cfg, db, { ...matureDay(Date.now()), complete: true });
      publishDaily(cfg, data);
      console.log("已生成完整访问日的签名文件，观察窗口为 24 小时。");
    } finally { await db.$disconnect(); }
    return;
  }
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: "string" }, complete: { type: "boolean" } } });
  if (positionals.length !== 2 || !values.out || !isAbsolute(values.out) || /\/(?:public|static|\.next)(?:\/|$)/.test(values.out) ||
    positionals.some(t => !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(t) || new Date(t).toISOString().replace(".000Z", "Z") !== t))
    throw Error();
  const cfg = activationConfig();
  if (!cfg || realpathSync(dirname(values.out)) !== dirname(values.out)) throw Error();
  const db = new PrismaClient();
  try {
    const data = await exportActivation(cfg, db, { start: Date.parse(positionals[0]), end: Date.parse(positionals[1]), complete: values.complete === true });
    writeFileSync(values.out, JSON.stringify(data) + "\n", { mode: 0o600, flag: "wx", flush: true });
    console.log("已导出 %d 个事件。完整性声明 %s", data.payload.events.length, data.payload.complete ? "已确认" : "待核对");
  } finally { await db.$disconnect(); }
}

main().catch(() => {
  console.error("未导出。请检查统计开关、私有目录、数据库、UTC 窗口、授权记录及输出文件是否已存在。");
  process.exitCode = 1;
});
