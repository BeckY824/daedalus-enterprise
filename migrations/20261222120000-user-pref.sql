-- T-0289（P-界面-81）：每个人自己的界面偏好（列显示、哪些筛选摆外面；以后放常用筛选）跟账号走，换设备登录也一样。
-- 一人一键一行，value 是 JSON 文本（"null" = 恢复默认）；键白名单和上限在 src/lib/user-pref.ts。不存业务数据。
-- 不与 User 建外键（同 AiConversation）。只加表、可重复跑；旧代码不认这张表，回滚不受影响。
CREATE TABLE IF NOT EXISTS "UserPref" (
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL,
    PRIMARY KEY ("userId", "key")
);
