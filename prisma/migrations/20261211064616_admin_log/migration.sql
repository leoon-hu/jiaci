-- 后台管理（需求 3.10 G10）：一张新表记后台的写操作；只新增，不动任何已有的表与数据。

-- CreateTable
CREATE TABLE "admin_log" (
    "id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "target" TEXT,
    "detail" JSONB,
    "ip" VARCHAR(64) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "admin_log_created_at_idx" ON "admin_log"("created_at");

COMMENT ON TABLE "admin_log" IS '后台写操作的记录（需求 3.10 G10）：下线、注销、恢复、封禁、解封、删反馈、删 AI 资料、改配置、清理各记一行；一年后由清理任务删除。不挂外键：账号删了记录还在，对象里记的是邮箱';
COMMENT ON COLUMN "admin_log"."id" IS '记录 ID';
COMMENT ON COLUMN "admin_log"."action" IS '操作（user.logout / user.delete / user.restore / ban.add / ban.remove / feedback.delete / ai.delete / config.set / maint.purge / maint.audio_failed）';
COMMENT ON COLUMN "admin_log"."target" IS '对象：邮箱、拼写、配置键、IP 等，便于人看';
COMMENT ON COLUMN "admin_log"."detail" IS '细节（JSON）：改配置的旧值与新值（各前 200 字）、清理删了多少行等';
COMMENT ON COLUMN "admin_log"."ip" IS '操作时的客户端 IP';
COMMENT ON COLUMN "admin_log"."created_at" IS '操作时间';
