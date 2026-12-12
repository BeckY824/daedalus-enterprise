/**
 * scripts/ent-subordinate-read-diff.ts（1212A-12 审后修第 5 条）：「卡点前」按 我的下属们_改 的原口径算（不从改后倒推），公海项目的卡点不数。
 * 合成小库：A（销售管理，内贸）-> G（内贸）、B（外贸）；B ~> C（外贸，混合链）；A ~> D（外贸，直接虚线下属）。
 * 原口径：实线、虚线都按业务线滤 = 只有 G；现口径：实线按线滤、经虚线的全部算 = G + C + D。
 */
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

describe("ent-subordinate-read-diff.ts：有虚线下属时能报出卡点涨幅", () => {
  it("改前只数原口径、改后数全部经虚线的；公海项目的卡点两边都不数；只出登录名", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "subdiff-"));
    const 库 = path.join(dir, "t.db");
    const csv = path.join(dir, "out.csv");
    const d = new DatabaseSync(库);
    d.exec(`
      CREATE TABLE "User" ("id" TEXT PRIMARY KEY, "email" TEXT, "role" TEXT, "active" INTEGER, "title" TEXT);
      CREATE TABLE "EntMember" ("userId" TEXT PRIMARY KEY, "deptId" TEXT, "bizRole" TEXT, "line" TEXT, "managerId" TEXT, "dottedManagerId" TEXT, "noSettings" INTEGER DEFAULT 0);
      CREATE TABLE "EntDept" ("id" TEXT PRIMARY KEY, "name" TEXT, "parentId" TEXT, "sort" INTEGER);
      CREATE TABLE "Setting" ("key" TEXT PRIMARY KEY, "value" TEXT);
      CREATE TABLE "Customer" ("id" TEXT PRIMARY KEY, "salesOwnerId" TEXT, "deletedAt" DATETIME);
      CREATE TABLE "CustomerPool" ("customerId" TEXT PRIMARY KEY);
      CREATE TABLE "Project" ("id" TEXT PRIMARY KEY, "ownerId" TEXT, "deletedAt" DATETIME, "pooledAt" DATETIME);
      CREATE TABLE "EntBlocker" ("id" TEXT PRIMARY KEY, "projectId" TEXT);
    `);
    for (const [id, 角色, 线, 实, 虚] of [["A", "sales_mgr", "内贸", null, null], ["G", "sales", "内贸", "A", null], ["B", "sales", "外贸", "A", null], ["C", "sales", "外贸", null, "B"], ["D", "sales", "外贸", null, "A"]] as const) {
      d.prepare('INSERT INTO "User" VALUES (?,?,?,?,?)').run(id, `${id.toLowerCase()}@login`, "SALES", 1, "");
      d.prepare('INSERT INTO "EntMember" (userId, bizRole, line, managerId, dottedManagerId) VALUES (?,?,?,?,?)').run(id, 角色, 线, 实, 虚);
    }
    let 序 = 0;
    const 项目 = (owner: string, 卡点n: number, 公海 = false) => {
      const pid = `p${++序}`;
      d.prepare('INSERT INTO "Project" (id, ownerId, pooledAt) VALUES (?,?,?)').run(pid, owner, 公海 ? 1 : null);
      for (let i = 0; i < 卡点n; i++) d.prepare('INSERT INTO "EntBlocker" VALUES (?,?)').run(`${pid}-${i}`, pid);
    };
    项目("G", 1); 项目("D", 2); 项目("C", 3); 项目("D", 5, true);
    d.close();
    const r = spawnSync("npx", ["tsx", "scripts/ent-subordinate-read-diff.ts", 库, csv], { encoding: "utf8", cwd: path.join(__dirname, "..") });
    expect(r.status, r.stderr).toBe(0);
    const 行 = fs.readFileSync(csv, "utf8").split("\n").filter((x) => x.startsWith("a@login,卡点"));
    expect(行).toEqual(["a@login,卡点（按负责人认的一路）,1,6"]);
    expect(r.stdout).toContain("a@login\t卡点（按负责人认的一路）\t1\t6\t+5");
    expect(r.stdout + fs.readFileSync(csv, "utf8")).not.toMatch(/客户名|真名/);
    fs.rmSync(dir, { recursive: true, force: true });
  }, 120_000);
});
