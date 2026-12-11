import { PrismaClient } from "@prisma/client";

// Prisma 单例：开发模式下避免热重载重复创建连接
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

/**
 * 可能处理大批数据的交互式事务用这组参数：Prisma 默认 5 秒超时、等连接 2 秒，超时整笔回滚并报错。
 * 删一本 5000 词的导入词库、后台手动跑清理任务（连带删注销账号的全部学习记录）都可能超过 5 秒。
 */
export const LONG_TX = { maxWait: 10_000, timeout: 120_000 } as const;
