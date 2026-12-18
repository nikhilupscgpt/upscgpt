-- Analytics v2 Phases B-D: Order drop-off fields, ConsentLog, AlertCooldown, ScrapeCounter, User map usage, and funnel rollups

ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "dailyMapSeconds" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "lastMapAccessDate" TIMESTAMP(3);

ALTER TABLE "Order"
  ADD COLUMN IF NOT EXISTS "lastTouchTrigger" TEXT,
  ADD COLUMN IF NOT EXISTS "uaInAppBrowser" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "dismissedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "dismissTimeMs" INTEGER,
  ADD COLUMN IF NOT EXISTS "failureCode" TEXT,
  ADD COLUMN IF NOT EXISTS "failureReason" TEXT,
  ADD COLUMN IF NOT EXISTS "wasRetryAfterFail" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "ConsentLog" (
  "id" TEXT NOT NULL,
  "anonId" TEXT NOT NULL,
  "userId" TEXT,
  "bannerVersion" TEXT NOT NULL DEFAULT 'v1',
  "analyticsGranted" BOOLEAN NOT NULL,
  "ip24" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ConsentLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ConsentLog_anonId_createdAt_idx" ON "ConsentLog" ("anonId", "createdAt");
CREATE INDEX IF NOT EXISTS "ConsentLog_userId_createdAt_idx" ON "ConsentLog" ("userId", "createdAt");

CREATE TABLE IF NOT EXISTS "AlertCooldown" (
  "alertKey" TEXT NOT NULL,
  "lastSentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "payloadHash" TEXT,
  CONSTRAINT "AlertCooldown_pkey" PRIMARY KEY ("alertKey")
);

CREATE TABLE IF NOT EXISTS "ScrapeCounter" (
  "actorKey" TEXT NOT NULL,
  "itemCount" INTEGER NOT NULL DEFAULT 0,
  "windowEnd" TIMESTAMP(3) NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ScrapeCounter_pkey" PRIMARY KEY ("actorKey")
);

CREATE TABLE IF NOT EXISTS funnel_daily (
  date                  DATE NOT NULL,
  source                TEXT NOT NULL,
  landing_actors        INTEGER NOT NULL DEFAULT 0,
  auth_gate_actors      INTEGER NOT NULL DEFAULT 0,
  signup_actors         INTEGER NOT NULL DEFAULT 0,
  activated_actors      INTEGER NOT NULL DEFAULT 0,
  paywall_actors        INTEGER NOT NULL DEFAULT 0,
  pricing_actors        INTEGER NOT NULL DEFAULT 0,
  plan_select_actors    INTEGER NOT NULL DEFAULT 0,
  checkout_start_actors INTEGER NOT NULL DEFAULT 0,
  paid_actors           INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (date, source)
);

CREATE TABLE IF NOT EXISTS checkout_dropoff_daily (
  date               DATE NOT NULL,
  plan_id            TEXT NOT NULL,
  in_app_browser     BOOLEAN NOT NULL DEFAULT false,
  started            INTEGER NOT NULL DEFAULT 0,
  modal_opened       INTEGER NOT NULL DEFAULT 0,
  dismissed_fast_15s INTEGER NOT NULL DEFAULT 0,
  dismissed_slow     INTEGER NOT NULL DEFAULT 0,
  payment_failed     INTEGER NOT NULL DEFAULT 0,
  paid               INTEGER NOT NULL DEFAULT 0,
  retry_recovered    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (date, plan_id, in_app_browser)
);
