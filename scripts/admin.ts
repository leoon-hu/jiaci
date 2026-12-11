/**
 * 后台账号的运营脚本（需求 3.10 G1）：后台没有注册入口，账号在这里建立、重置、列出、解锁、删除。
 * 连的是 DATABASE_URL 指向的库；要改线上的账号，按部署文档开 SSH 隧道后把 DATABASE_URL 指过去再跑。
 *
 *   npm run admin -- create <用户名> [--out 文件] [--qr 图片.png]   建账号：随机初始密码 + 新的动态码密钥
 *   npm run admin -- reset  <用户名> [--out 文件] [--qr 图片.png]   重置密码与动态码密钥，清锁定、全部登录下线
 *   npm run admin -- list                                          列出账号
 *   npm run admin -- unlock <用户名>                               解除连续输错的锁定
 *   npm run admin -- remove <用户名>                               删除账号（连同它的登录）
 *
 * --out：凭据追加写进这个文件（新建时权限 600），终端里不打印密码；不给就打印到终端。
 * --qr：把验证器扫码用的二维码存成 PNG。
 */
import "dotenv/config";
import fs from "node:fs/promises";
import { PrismaClient } from "@prisma/client";
import QRCode from "qrcode";
import { hashPassword, randomPassword } from "../src/lib/admin/password";
import { newTotpSecret, otpauthUri } from "../src/lib/admin/totp";

const prisma = new PrismaClient();
const ISSUER = "AI加词后台";
const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,31}$/;

const argv = process.argv.slice(2);
const [cmd, rawName] = argv;
const opt = (name: string) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : undefined; };
const username = (rawName ?? "").trim().toLowerCase();

function needName() {
  if (!USERNAME_RE.test(username)) throw new Error("用户名要 3–32 位小写字母、数字、. _ -，以字母或数字开头");
}

async function deliver(kind: "建立" | "重置", password: string, secret: string) {
  const uri = otpauthUri(ISSUER, username, secret);
  const qr = opt("qr");
  if (qr) { await QRCode.toFile(qr, uri, { width: 360, margin: 2 }); await fs.chmod(qr, 0o600); }
  const text = [
    "",
    `## 后台账号 ${username}（${new Date().toISOString().slice(0, 10)} ${kind}）`,
    "",
    `- 用户名：${username}`,
    `- 初始密码：${password}（登录后到后台「账号」页改掉）`,
    `- 动态码密钥（验证器 App 里选「输入设置密钥」，类型选「基于时间」）：${secret.replace(/(.{4})/g, "$1 ").trim()}`,
    `- 扫码地址：${uri}`,
    ...(qr ? [`- 二维码图片：${qr}`] : []),
    "",
  ].join("\n");
  const out = opt("out");
  if (out) {
    await fs.appendFile(out, text, { mode: 0o600 });
    console.log(`已${kind}后台账号 ${username}，凭据写进了 ${out}${qr ? `，二维码在 ${qr}` : ""}`);
  } else {
    console.log(text);
  }
}

async function main() {
  if (cmd === "create") {
    needName();
    if (await prisma.adminAccount.findUnique({ where: { username } })) throw new Error(`已经有 ${username} 了；要重置用 reset`);
    const password = randomPassword(), totpSecret = newTotpSecret();
    await prisma.adminAccount.create({ data: { username, passwordHash: await hashPassword(password), totpSecret } });
    await deliver("建立", password, totpSecret);
  } else if (cmd === "reset") {
    needName();
    const password = randomPassword(), totpSecret = newTotpSecret();
    const passwordHash = await hashPassword(password);
    await prisma.$transaction(async (tx) => {
      const a = await tx.adminAccount.findUnique({ where: { username } });
      if (!a) throw new Error(`没有 ${username}`);
      await tx.adminAccount.update({ where: { id: a.id }, data: { passwordHash, totpSecret, lastTotpStep: null, failedCount: 0, lockedUntil: null, passwordChangedAt: new Date() } });
      await tx.adminSession.deleteMany({ where: { accountId: a.id } });
    });
    await deliver("重置", password, totpSecret);
  } else if (cmd === "list") {
    const rows = await prisma.adminAccount.findMany({ orderBy: { createdAt: "asc" }, include: { _count: { select: { sessions: true } } } });
    if (!rows.length) console.log("还没有后台账号");
    for (const a of rows) {
      const locked = a.lockedUntil && a.lockedUntil > new Date() ? `，锁定到 ${a.lockedUntil.toISOString()}` : "";
      console.log(`${a.username}\t建立 ${a.createdAt.toISOString()}\t最近登录 ${a.lastLoginAt?.toISOString() ?? "—"}\t会话 ${a._count.sessions}${locked}`);
    }
  } else if (cmd === "unlock") {
    needName();
    const r = await prisma.adminAccount.updateMany({ where: { username }, data: { failedCount: 0, lockedUntil: null } });
    console.log(r.count ? `已解锁 ${username}` : `没有 ${username}`);
  } else if (cmd === "remove") {
    needName();
    const r = await prisma.adminAccount.deleteMany({ where: { username } });
    console.log(r.count ? `已删除 ${username}` : `没有 ${username}`);
  } else {
    console.log("用法：npm run admin -- create|reset|list|unlock|remove <用户名> [--out 文件] [--qr 图片.png]");
    process.exitCode = 1;
  }
}

main()
  .catch((e) => { console.error((e as Error).message); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
