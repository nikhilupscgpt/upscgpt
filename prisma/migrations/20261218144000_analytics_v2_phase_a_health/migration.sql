-- Analytics v2 Phase A: PipelineHealthLog & event_raw timeline indexes

CREATE TABLE IF NOT EXISTS "PipelineHealthLog" (
  "id" TEXT NOT NULL,
  "component" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "details" JSONB NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PipelineHealthLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "PipelineHealthLog_component_createdAt_idx"
  ON "PipelineHealthLog" ("component", "createdAt");

-- Ensure timeline lookup indexes exist on partitioned event_raw
CREATE INDEX IF NOT EXISTS event_raw_user_created_at_idx
  ON event_raw (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS event_raw_anon_created_at_idx
  ON event_raw (anon_id, created_at DESC);
