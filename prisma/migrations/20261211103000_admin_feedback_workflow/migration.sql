ALTER TABLE "word_feedback" ADD COLUMN "handled_at" TIMESTAMP(3), ADD COLUMN "handled_by" TEXT;
CREATE INDEX "word_feedback_handled_at_created_at_idx" ON "word_feedback"("handled_at", "created_at");
ALTER TABLE "admin_log" ADD COLUMN "actor_email" TEXT;
