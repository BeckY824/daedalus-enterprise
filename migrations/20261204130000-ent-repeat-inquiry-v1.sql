-- E-850 重复咨询 v1（2026-12-04）：说明见 prisma/schema.prisma 的 EntRepeatTodo、EntRepeatCreateGate、EntDupeHit.repeatChoice / repeatReason，lib/enterprise/repeat-inquiry-v1.ts。
-- 规矩同 174：只加表、IF NOT EXISTS、每次启动整个重跑；加列单独一个文件（20261204130001）。
CREATE TABLE IF NOT EXISTS "EntRepeatTodo" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "customerId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "triggerUserId" TEXT NOT NULL,
    "followUpId" TEXT,
    "status" TEXT NOT NULL DEFAULT '待选',
    "memberUserId" TEXT,
    "remindCount" INTEGER NOT NULL DEFAULT 0,
    "nextRemindAt" DATETIME,
    "dueAt" DATETIME NOT NULL,
    "decidedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "EntRepeatTodo_status_dueAt_idx" ON "EntRepeatTodo"("status", "dueAt");
CREATE INDEX IF NOT EXISTS "EntRepeatTodo_ownerId_status_idx" ON "EntRepeatTodo"("ownerId", "status");
CREATE INDEX IF NOT EXISTS "EntRepeatTodo_projectId_idx" ON "EntRepeatTodo"("projectId");
CREATE TABLE IF NOT EXISTS "EntRepeatCreateGate" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "numberValue" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "payload" TEXT NOT NULL DEFAULT '{}',
    "prevAt" DATETIME NOT NULL,
    "approverId" TEXT,
    "status" TEXT NOT NULL DEFAULT '待审批',
    "escalatedAt" DATETIME,
    "decidedById" TEXT,
    "decidedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "EntRepeatCreateGate_numberValue_userId_status_idx" ON "EntRepeatCreateGate"("numberValue", "userId", "status");
CREATE INDEX IF NOT EXISTS "EntRepeatCreateGate_approverId_status_idx" ON "EntRepeatCreateGate"("approverId", "status");
CREATE INDEX IF NOT EXISTS "EntRepeatCreateGate_status_createdAt_idx" ON "EntRepeatCreateGate"("status", "createdAt");
