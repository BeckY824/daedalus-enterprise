-- T-0727 项目进程（E-1519）：没有对接联系人的内部会议 / 准备 / 调查 / 下一步，单立一张表。
-- 只加表、可重复跑；不改任何旧行：原有沟通（含没联系人的老沟通）仍在 FollowUp，仍是沟通、照旧计时，不批量归类。
-- 单立表的意思：算跟进、回收、三态、首跟时限的查询都只读 FollowUp，记进程天然碰不到它们。回退到旧代码时这张表闲置。
CREATE TABLE IF NOT EXISTS "EntProjectNote" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "node" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "occurredAt" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "editedAt" DATETIME,
    CONSTRAINT "EntProjectNote_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "EntProjectNote_projectId_idx" ON "EntProjectNote"("projectId");
