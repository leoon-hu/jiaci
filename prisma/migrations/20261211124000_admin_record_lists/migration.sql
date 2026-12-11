CREATE INDEX "study_log_studied_at_id_idx" ON "study_log" ("studied_at" DESC, "id");
CREATE INDEX "word_ai_request_created_at_id_idx" ON "word_ai_request" ("created_at" DESC, "id");
CREATE INDEX "audio_clip_updated_at_text_hash_voice_idx" ON "audio_clip" ("updated_at" DESC, "text_hash", "voice");
