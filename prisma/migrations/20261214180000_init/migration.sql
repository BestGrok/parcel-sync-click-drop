-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "SyncState" AS ENUM ('PENDING', 'HELD', 'SENDING', 'SENT', 'FAILED', 'FULFILLED', 'SKIPPED', 'CANCELLED');

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "isOnline" BOOLEAN NOT NULL DEFAULT false,
    "scope" TEXT,
    "expires" TIMESTAMP(3),
    "accessToken" TEXT NOT NULL,
    "userId" BIGINT,
    "firstName" TEXT,
    "lastName" TEXT,
    "email" TEXT,
    "accountOwner" BOOLEAN NOT NULL DEFAULT false,
    "locale" TEXT,
    "collaborator" BOOLEAN DEFAULT false,
    "emailVerified" BOOLEAN DEFAULT false,
    "refreshToken" TEXT,
    "refreshTokenExpires" TIMESTAMP(3),

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Shop" (
    "shop" TEXT NOT NULL,
    "clickDropKeyEnc" TEXT,
    "clickDropKeyLast4" TEXT,
    "accountType" TEXT,
    "settings" JSONB NOT NULL DEFAULT '{}',
    "autoSync" BOOLEAN NOT NULL DEFAULT true,
    "alertEmail" TEXT,
    "keyInvalidSince" TIMESTAMP(3),
    "lastSweepAt" TIMESTAMP(3),
    "lastPollAt" TIMESTAMP(3),
    "lastTickAt" TIMESTAMP(3),
    "lastTickError" TEXT,
    "backfillFrom" TIMESTAMP(3),
    "planName" TEXT,
    "monthOrderCount" INTEGER NOT NULL DEFAULT 0,
    "monthStartedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "alertState" JSONB NOT NULL DEFAULT '{}',
    "installedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "uninstalledAt" TIMESTAMP(3),

    CONSTRAINT "Shop_pkey" PRIMARY KEY ("shop")
);

-- CreateTable
CREATE TABLE "SyncedOrder" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "shopifyOrderId" TEXT NOT NULL,
    "shopifyOrderName" TEXT NOT NULL,
    "reference" TEXT,
    "clickDropId" INTEGER,
    "state" "SyncState" NOT NULL DEFAULT 'PENDING',
    "holdCode" TEXT,
    "holdReasons" TEXT[],
    "fixes" JSONB NOT NULL DEFAULT '[]',
    "warnings" TEXT[],
    "errorMessage" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3),
    "trackingNumbers" TEXT[],
    "shopifyFulfillmentId" TEXT,
    "cancelRequested" BOOLEAN NOT NULL DEFAULT false,
    "sourceUpdatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SyncedOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SyncEvent" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "orderId" TEXT,
    "type" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SyncEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobLock" (
    "key" TEXT NOT NULL,
    "lockedUntil" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JobLock_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "SyncedOrder_shop_state_idx" ON "SyncedOrder"("shop", "state");

-- CreateIndex
CREATE INDEX "SyncedOrder_shop_state_nextAttemptAt_idx" ON "SyncedOrder"("shop", "state", "nextAttemptAt");

-- CreateIndex
CREATE UNIQUE INDEX "SyncedOrder_shop_shopifyOrderId_key" ON "SyncedOrder"("shop", "shopifyOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "SyncedOrder_shop_reference_key" ON "SyncedOrder"("shop", "reference");

-- CreateIndex
CREATE INDEX "SyncEvent_shop_createdAt_idx" ON "SyncEvent"("shop", "createdAt");

-- AddForeignKey
ALTER TABLE "SyncedOrder" ADD CONSTRAINT "SyncedOrder_shop_fkey" FOREIGN KEY ("shop") REFERENCES "Shop"("shop") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SyncEvent" ADD CONSTRAINT "SyncEvent_shop_fkey" FOREIGN KEY ("shop") REFERENCES "Shop"("shop") ON DELETE CASCADE ON UPDATE CASCADE;

