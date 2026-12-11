-- 后台登录改为独立的后台账号（需求 3.10 G1）：用户名 + 密码 + 动态码。只新增两张表，admin_log 的操作人列改名。

ALTER TABLE "admin_log" RENAME COLUMN "actor_email" TO "actor";
COMMENT ON COLUMN "admin_log"."actor" IS '操作人：后台账号的用户名；邮箱登录时期的记录是当时的管理员邮箱，更早的留空';

-- CreateTable
CREATE TABLE "admin_account" (
    "id" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "totp_secret" TEXT NOT NULL,
    "last_totp_step" INTEGER,
    "failed_count" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "password_changed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_login_at" TIMESTAMP(3),

    CONSTRAINT "admin_account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_session" (
    "id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "ip" VARCHAR(64) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "admin_session_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "admin_account_username_key" ON "admin_account"("username");
CREATE INDEX "admin_session_account_id_idx" ON "admin_session"("account_id");
CREATE INDEX "admin_session_expires_at_idx" ON "admin_session"("expires_at");

-- AddForeignKey
ALTER TABLE "admin_session" ADD CONSTRAINT "admin_session_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "admin_account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMENT ON TABLE "admin_account" IS '后台账号（需求 3.10 G1）：用户名 + 密码 + 验证器 App 的动态码登录，与 user_profile 无关；没有注册入口，由运营脚本建立';
COMMENT ON COLUMN "admin_account"."id" IS '账号 ID';
COMMENT ON COLUMN "admin_account"."username" IS '用户名（登录用，小写）';
COMMENT ON COLUMN "admin_account"."password_hash" IS '密码的 scrypt 哈希：scrypt$N$r$p$盐$哈希';
COMMENT ON COLUMN "admin_account"."totp_secret" IS '动态码密钥（base32，RFC 6238）';
COMMENT ON COLUMN "admin_account"."last_totp_step" IS '上一次用过的动态码档序号：同一档及更早的不再接受（防重放）';
COMMENT ON COLUMN "admin_account"."failed_count" IS '连续登录失败次数，成功后清零';
COMMENT ON COLUMN "admin_account"."locked_until" IS '锁定到这个时刻（连续失败太多次）';
COMMENT ON COLUMN "admin_account"."created_at" IS '建立时间';
COMMENT ON COLUMN "admin_account"."password_changed_at" IS '密码最近一次修改时间';
COMMENT ON COLUMN "admin_account"."last_login_at" IS '最近一次登录成功时间';
COMMENT ON TABLE "admin_session" IS '后台会话（需求 3.10 G1）：主键是 Cookie 值的 SHA-256，12 小时到期、不续期';
COMMENT ON COLUMN "admin_session"."id" IS 'Cookie 值的 SHA-256';
COMMENT ON COLUMN "admin_session"."account_id" IS '后台账号';
COMMENT ON COLUMN "admin_session"."ip" IS '登录时的客户端 IP';
COMMENT ON COLUMN "admin_session"."created_at" IS '登录时间';
COMMENT ON COLUMN "admin_session"."last_seen" IS '最近使用时间';
COMMENT ON COLUMN "admin_session"."expires_at" IS '到期时间';
