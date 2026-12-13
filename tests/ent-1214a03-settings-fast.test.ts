// 1214A-03 设置页提速第一步：索引迁移幂等 + 取数顺序（权限判断在取数之前，互不依赖的并行）
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");

const 根 = join(__dirname, "..");
const 迁移 = readFileSync(join(根, "migrations/20261214000000-ent-auditlog-action-at.sql"), "utf8");
const 体 = readFileSync(join(根, "src/app/(app)/settings/SettingsBody.tsx"), "utf8");

describe("1214A-03 操作日志（动作, 时间）索引", () => {
  it("迁移只加索引、IF NOT EXISTS，重复跑不抛，库里真有这条索引", () => {
    const db = new DatabaseSync(":memory:");
    db.exec('CREATE TABLE "AuditLog" ("id" TEXT PRIMARY KEY, "at" DATETIME, "action" TEXT)');
    db.exec(迁移);
    db.exec(迁移);
    const 名 = db.prepare("select name from sqlite_master where type='index' and tbl_name='AuditLog'").all() as { name: string }[];
    expect(名.map((x) => x.name)).toContain("AuditLog_action_at_idx");
    expect(迁移.replace(/--.*$/gm, "")).not.toMatch(/\b(DROP|DELETE|UPDATE|INSERT)\b/i);
    // 导出记录那句真走这条索引
    const 计划 = db.prepare("EXPLAIN QUERY PLAN SELECT * FROM AuditLog WHERE action='export' ORDER BY at DESC LIMIT 200").all() as { detail: string }[];
    expect(计划.map((x) => x.detail).join(" ")).toContain("AuditLog_action_at_idx");
    db.close();
  });
  it("schema.prisma 同步写了 @@index([action, at])", () => {
    const s = readFileSync(join(根, "prisma/schema.prisma"), "utf8");
    const m = s.match(/model AuditLog \{[\s\S]*?\n\}/);
    expect(m?.[0]).toContain("@@index([action, at])");
  });
});

describe("1214A-03 SettingsBody 取数顺序", () => {
  const 位 = (s: string) => { const i = 体.indexOf(s); expect(i, s).toBeGreaterThan(-1); return i; };
  it("要先过权限判断的取数，都排在 范围 / 可进 / 日志范围 算出来之后", () => {
    const 判 = 位("const 日志范围 = ");
    expect(位("const 范围 = 设置范围of")).toBeLessThan(判);
    for (const k of ["const logs读 = 读操作日志(", "const 拦截记录读 = ", "const 导出日志读 = 可进 ?", "const 企业选项读 = !只个人 ?", "const 项目设置底读 = business.projectMode && !只个人"]) {
      expect(位(k), k).toBeGreaterThan(判);
    }
    expect(位("const 导出日志读")).toBeGreaterThan(位("const 可进 = "));
  });
  it("第一批、第二批各是一个 Promise.all，不再逐句 await 老的串行写法", () => {
    expect(体).toContain("const [[llm, business, aiUsage, 机器], users, 无效数们,");
    expect(体).toContain("const [logs, 拦截记录, 项目设置底, 导出日志, 企业选项, 飞书开着] = await Promise.all([");
    expect(体).not.toMatch(/const logs = await 读操作日志/);
    expect(体).not.toMatch(/const 导出日志 = 可进 \? await/);
  });
});
