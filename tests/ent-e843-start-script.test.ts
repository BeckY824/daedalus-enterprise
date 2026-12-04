/**
 * E-843 上线切换脚本 scripts/ent-first-valid-start.ts：空跑只打印不写；写入 = 启用时刻 + 把在跑的自建 / 自领链起点重置到启用时刻；
 * 已停的链、约了回复时间的链、分配 / 转来的链、别的阶段的不动；已有启用时刻整个不动（幂等）；--force 才重来
 */
import { describe, expect, it } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { 首条起键 } from "@/lib/enterprise/tri-state-quota";

const 毫 = (s: string) => new Date(`${s}+08:00`).getTime();

describe("ent-first-valid-start.ts", () => {
  it("空跑不写；写入重置自建 / 自领的在跑链；幂等；--force 重来", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fvstart-"));
    const 库 = path.join(dir, "t.db");
    const d = new DatabaseSync(库);
    d.exec(`
      CREATE TABLE "Setting" ("key" TEXT NOT NULL PRIMARY KEY, "value" TEXT NOT NULL, "updatedAt" DATETIME NOT NULL);
      CREATE TABLE "Project" ("id" TEXT PRIMARY KEY, "ownerId" TEXT, "creatorId" TEXT, "phase" TEXT, "result" TEXT, "deletedAt" DATETIME, "replyStartAt" DATETIME, "replyEndAt" DATETIME, "createdAt" DATETIME, "importedAt" DATETIME);
      CREATE TABLE "EntMember" ("userId" TEXT PRIMARY KEY, "bizRole" TEXT);
      CREATE TABLE "ProjectNodeLog" ("id" TEXT PRIMARY KEY, "projectId" TEXT, "userId" TEXT, "kind" TEXT, "toOwnerId" TEXT, "at" DATETIME);
      CREATE TABLE "EntReplyOverdue" ("projectId" TEXT PRIMARY KEY, "anchorAt" DATETIME, "holderId" TEXT, "transfers" INTEGER NOT NULL DEFAULT 0, "since" DATETIME, "overdueAt" DATETIME, "overdue2At" DATETIME, "stoppedAt" DATETIME, "updatedAt" DATETIME);
    `);
    const 建 = (id: string, o: { owner?: string; creator?: string; phase?: string; reply?: boolean; created: number; anchor: number; stopped?: boolean; overdue?: number }) => {
      d.prepare('INSERT INTO "Project" (id, ownerId, creatorId, phase, replyEndAt, createdAt) VALUES (?,?,?,?,?,?)').run(id, o.owner ?? "u1", o.creator ?? "u1", o.phase ?? "线索", o.reply ? 毫("2026-12-04 15:00") : null, o.created);
      d.prepare('INSERT INTO "EntReplyOverdue" (projectId, anchorAt, holderId, since, overdueAt, stoppedAt, updatedAt) VALUES (?,?,?,?,?,?,?)').run(id, o.anchor, o.owner ?? "u1", o.anchor, o.overdue ?? null, o.stopped ? 1 : null, 1);
    };
    for (const [u, r] of [["u1", "sales"], ["m1", "sales"], ["boss", "sales"], ["mk", "marketing_mgr"], ["u2", "sales_mgr, sales"]]) d.prepare('INSERT INTO "EntMember" VALUES (?,?)').run(u, r);
    const t = 毫("2026-12-04 09:00");
    建("自建", { created: t, anchor: t, overdue: t + 4 * 3600_000 });
    建("自领", { creator: "m1", created: t - 1e7, anchor: t });
    d.prepare('INSERT INTO "ProjectNodeLog" (id, projectId, userId, kind, toOwnerId, at) VALUES (?,?,?,?,?,?)').run("l1", "自领", "u1", "pool-claim", "u1", t);
    建("分来的", { creator: "boss", created: t - 1e7, anchor: t });
    建("约了回复", { created: t, anchor: t, reply: true });
    建("已停", { created: t, anchor: t, stopped: true });
    建("导入件", { created: t, anchor: t });
    d.prepare('UPDATE "Project" SET importedAt = ? WHERE id = ?').run(t, "导入件");
    建("非销售", { owner: "mk", creator: "mk", created: t, anchor: t });
    建("多角色销售", { owner: "u2", creator: "u2", created: t, anchor: t });
    建("接手人", { created: t, anchor: t });
    d.prepare('UPDATE "EntReplyOverdue" SET since = ?, transfers = 1 WHERE projectId = ?').run(t + 3600_000, "接手人"); // 被自动转过：不动
    建("停表挪过起点", { created: t, anchor: t });
    d.prepare('UPDATE "EntReplyOverdue" SET since = ? WHERE projectId = ?').run(t + 7200_000, "停表挪过起点"); // since ≠ anchorAt、transfers = 0：仍是链首，要重置
    建("换走又换回", { created: t, anchor: t });
    d.prepare('INSERT INTO "ProjectNodeLog" (id, projectId, userId, kind, toOwnerId, at) VALUES (?,?,?,?,?,?)').run("l2", "换走又换回", "boss", "transfer", "u2", t + 1000);
    d.prepare('INSERT INTO "ProjectNodeLog" (id, projectId, userId, kind, toOwnerId, at) VALUES (?,?,?,?,?,?)').run("l3", "换走又换回", "boss", "transfer", "u1", t + 2000); // 手动换走又换回：transfers 仍 0，但不是链首
    建("自领换回", { creator: "m1", created: t - 1e7, anchor: t });
    d.prepare('INSERT INTO "ProjectNodeLog" (id, projectId, userId, kind, toOwnerId, at) VALUES (?,?,?,?,?,?)').run("l4", "自领换回", "u1", "pool-claim", "u1", t);
    d.prepare('INSERT INTO "ProjectNodeLog" (id, projectId, userId, kind, toOwnerId, at) VALUES (?,?,?,?,?,?)').run("l5", "自领换回", "boss", "transfer", "u1", t + 2000);
    建("别阶段", { created: t, anchor: t, phase: "商机" });
    d.close();

    const 跑 = (...参: string[]) => JSON.parse(execFileSync("npx", ["tsx", "scripts/ent-first-valid-start.ts", 库, ...参], { encoding: "utf8", cwd: path.join(__dirname, "..") }).trim().split("\n").pop()!);
    const 读 = () => {
      const x = new DatabaseSync(库);
      const 启 = x.prepare('SELECT value FROM "Setting" WHERE key = ?').get(首条起键) as { value: string } | undefined;
      const 链 = Object.fromEntries((x.prepare('SELECT projectId, since, overdueAt FROM "EntReplyOverdue"').all() as { projectId: string; since: number; overdueAt: number | null }[]).map((r) => [r.projectId, r]));
      x.close();
      return { 启: 启 ? (JSON.parse(启.value) as string) : null, 链 };
    };

    const 日志 = path.join(dir, "改前.log");
    const 空 = 跑("--dry-run", "--log", 日志);
    expect(fs.readFileSync(日志, "utf8")).toContain('"projectId":"自建"');
    expect(fs.readFileSync(日志, "utf8")).toContain('"overdueAt"');
    expect(空.会重置的链).toBe(4);
    expect(空.项目ids.sort()).toEqual(["停表挪过起点", "多角色销售", "自建", "自领"]);
    expect(读().启).toBeNull();
    expect(空.项目ids).not.toContain("换走又换回");
    expect(读().链["自建"].overdueAt).toBe(t + 4 * 3600_000); // 空跑没动

    const 前 = Date.now();
    expect(跑("--log", 日志).结果).toBe("已写入并重置链");
    const { 启, 链 } = 读();
    expect(new Date(启!).getTime()).toBeGreaterThanOrEqual(前 - 1000);
    const 起 = new Date(启!).getTime();
    expect(链["自建"]).toMatchObject({ since: 起, overdueAt: null });
    expect(链["自领"].since).toBe(起);
    expect(链["停表挪过起点"].since).toBe(起); // 停表挪过 since 的自建链仍被重置
    expect(链["接手人"].since).toBe(t + 3600_000); // transfers > 0 的不动
    for (const k of ["分来的", "约了回复", "已停", "别阶段", "导入件", "非销售", "换走又换回", "自领换回"]) expect(链[k].since, k).toBe(t);

    const 全 = fs.readFileSync(日志, "utf8");
    expect(全).toMatch(/已改 自建 旧since=\d+ 旧overdueAt=\d+ 旧overdue2At=null/);
    expect(全).not.toMatch(/已改 (换走又换回|自领换回|接手人)/);
    expect((全.match(/^已改 /gm) ?? []).length).toBe(4);
    expect(跑().结果).toBe("已存在，未覆盖、链未重置");
    // ③ 已有启用时刻、不加 --force 的空跑：清单前注明不会执行；日志里也有
    const 空二 = execFileSync("npx", ["tsx", "scripts/ent-first-valid-start.ts", 库, "--dry-run", "--log", 日志], { encoding: "utf8", cwd: path.join(__dirname, "..") });
    expect(空二.indexOf("不会执行")).toBeGreaterThanOrEqual(0);
    expect(空二.indexOf("不会执行")).toBeLessThan(空二.indexOf('"会重置的链"'));
    expect(读().启).toBe(启);
    expect(跑("--force").结果).toBe("已覆盖并重置链");
    expect(new Date(读().启!).getTime()).toBeGreaterThanOrEqual(起);
    fs.rmSync(dir, { recursive: true, force: true });
  }, 120_000);

  const 起库 = (时刻: unknown) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fvstart2-"));
    const 库 = path.join(dir, "t.db");
    const d = new DatabaseSync(库);
    d.exec(`
      CREATE TABLE "Setting" ("key" TEXT NOT NULL PRIMARY KEY, "value" TEXT NOT NULL, "updatedAt" DATETIME NOT NULL);
      CREATE TABLE "Project" ("id" TEXT PRIMARY KEY, "ownerId" TEXT, "creatorId" TEXT, "phase" TEXT, "result" TEXT, "deletedAt" DATETIME, "replyStartAt" DATETIME, "replyEndAt" DATETIME, "createdAt" DATETIME, "importedAt" DATETIME);
      CREATE TABLE "EntMember" ("userId" TEXT PRIMARY KEY, "bizRole" TEXT);
      CREATE TABLE "ProjectNodeLog" ("id" TEXT PRIMARY KEY, "projectId" TEXT, "userId" TEXT, "kind" TEXT, "toOwnerId" TEXT, "at" DATETIME);
      CREATE TABLE "EntReplyOverdue" ("projectId" TEXT PRIMARY KEY, "anchorAt" DATETIME, "holderId" TEXT, "transfers" INTEGER NOT NULL DEFAULT 0, "since" DATETIME, "overdueAt" DATETIME, "overdue2At" DATETIME, "stoppedAt" DATETIME, "updatedAt" DATETIME);
    `);
    d.prepare('INSERT INTO "EntMember" VALUES (?,?)').run("u1", "sales");
    d.prepare('INSERT INTO "Project" (id, ownerId, creatorId, phase, createdAt) VALUES (?,?,?,?,?)').run("坏时间", "u1", "u1", "线索", 1);
    d.prepare('INSERT INTO "EntReplyOverdue" (projectId, anchorAt, holderId, since, updatedAt) VALUES (?,?,?,?,?)').run("坏时间", 时刻, "u1", 1, 1);
    d.close();
    return { dir, 库 };
  };
  const 跑err = (库: string, ...参: string[]) => spawnSync("npx", ["tsx", "scripts/ent-first-valid-start.ts", 库, ...参], { encoding: "utf8", cwd: path.join(__dirname, "..") });

  it("--log 写不进：退出码 2、不进事务、库没动", () => {
    const { dir, 库 } = 起库(1);
    const r = 跑err(库, "--log", path.join(dir, "不存在的目录", "x.log"));
    expect(r.status).toBe(2);
    const x = new DatabaseSync(库);
    expect(x.prepare('SELECT COUNT(*) AS n FROM "Setting"').get()).toMatchObject({ n: 0 });
    x.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }, 120_000);

  it("起点时刻解析不出而被排除：单独打印并写进日志（空跑和写入都说）", () => {
    const { dir, 库 } = 起库("不是时间");
    const 日志 = path.join(dir, "x.log");
    const 空 = 跑err(库, "--dry-run", "--log", 日志);
    expect(空.stdout).toContain("at 解析不出而排除 1 条");
    expect(fs.readFileSync(日志, "utf8")).toContain("at 解析不出而排除 1 条");
    const 写 = 跑err(库, "--log", 日志);
    expect(写.status).toBe(0);
    expect(写.stdout).toContain("at 解析不出而排除 1 条");
    fs.rmSync(dir, { recursive: true, force: true });
  }, 120_000);
});
