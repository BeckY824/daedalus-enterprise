/**
 * scripts/ent-updown2-impact.cjs 里的「全部下级」是 org-core 全部下级 的镜像：随机造组织对拍，防两份算法跑偏。
 * 纯函数，不碰库；用固定种子的伪随机，不依赖时钟。
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { 全部下级, type 组织, type 组织成员 } from "@/lib/project-core/org-core";

const 脚本 = createRequire(import.meta.url)("../scripts/ent-updown2-impact.cjs") as {
  全部下级: (实边: Map<string, string[]>, 虚边: Map<string, string[]>, 我: string) => { 实线: Set<string>; 经虚线: Set<string> };
};

function 伪随机(种子: number) {
  let s = 种子;
  return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
}

describe("上下级第二步报影响脚本的全部下级 = org-core 全部下级", () => {
  it("40 个随机组织（含成环、停用上级缺位）对拍一致", () => {
    for (let 种子 = 1; 种子 <= 40; 种子++) {
      const 随 = 伪随机(种子);
      const n = 8 + Math.floor(随() * 8);
      const ids = Array.from({ length: n }, (_, i) => `u${i}`);
      const 成员 = new Map<string, 组织成员>();
      for (const id of ids) {
        const 取 = () => (随() < 0.4 ? null : ids[Math.floor(随() * n)]);
        成员.set(id, { userId: id, deptId: null, bizRole: "sales", 角色们: ["sales"], line: null, managerId: 取(), dottedManagerId: 随() < 0.6 ? null : ids[Math.floor(随() * n)], 不管设置: false } as 组织成员);
      }
      const org: 组织 = { 成员, 部门: new Map() };
      // 脚本的边：只认在职、不是自己（org-core 的 直属上级of / 虚线上级of 同口径）
      const 实边 = new Map<string, string[]>(), 虚边 = new Map<string, string[]>();
      for (const id of ids) {
        const m = 成员.get(id)!;
        if (m.managerId && m.managerId !== id) 实边.set(m.managerId, [...(实边.get(m.managerId) ?? []), id]);
        if (m.dottedManagerId && m.dottedManagerId !== id) 虚边.set(m.dottedManagerId, [...(虚边.get(m.dottedManagerId) ?? []), id]);
      }
      for (const 我 of ids) {
        const 业务 = 全部下级(org, 我), 镜像 = 脚本.全部下级(实边, 虚边, 我);
        expect([...镜像.实线].sort()).toEqual([...业务.实线].sort());
        expect([...镜像.经虚线].sort()).toEqual([...业务.经虚线].sort());
      }
    }
  });
});

// ---- 兼角色的市场管理：圈不属于市场视角，但市场全看 / 市场相关客户照放宽，报影响不能漏人（审 8 必改 1） ----

const 建库 = (db: DatabaseSync) => {
  db.exec(`CREATE TABLE User (id TEXT PRIMARY KEY, email TEXT, active INTEGER);
    CREATE TABLE EntMember (userId TEXT, bizRole TEXT, line TEXT, managerId TEXT, dottedManagerId TEXT);
    CREATE TABLE Setting (key TEXT, value TEXT);
    CREATE TABLE Project (id TEXT, creatorId TEXT, ownerId TEXT, deletedAt TEXT, pooledAt TEXT);
    CREATE TABLE Customer (id TEXT, salesOwnerId TEXT, deletedAt TEXT);
    CREATE TABLE CustomerCreator (customerId TEXT, userId TEXT);
    CREATE TABLE CustomerPool (customerId TEXT);`);
  const 人 = (id: string, 角色: string, 线: string | null, 上: string | null = null, 虚: string | null = null) => {
    db.prepare("INSERT INTO User VALUES (?,?,1)").run(id, `${id}@t`);
    db.prepare("INSERT INTO EntMember VALUES (?,?,?,?,?)").run(id, 角色, 线, 上, 虚);
  };
  // 兼销售管理的市场管理 jm（外贸）：直属 a（外贸）→ 隔级 b（外贸）、c（内贸）；另有只看某人的市场管理 wo 与纯市场管理 pm
  人("jm", "sales_mgr,marketing_mgr", "外贸"); 人("a", "sales", "外贸", "jm"); 人("b", "sales", "外贸", "a"); 人("c", "sales", "内贸", "a");
  人("wo", "marketing_mgr", null); 人("pm", "marketing_mgr", null); 人("x", "sales", "内贸");
  db.prepare("INSERT INTO Setting VALUES ('enterprise.watch_only', ?)").run(JSON.stringify({ wo: "jm" }));
  const 项 = (id: string, 建: string, 负: string) => db.prepare("INSERT INTO Project VALUES (?,?,?,NULL,NULL)").run(id, 建, 负);
  项("p1", "b", "x"); 项("p2", "c", "x"); 项("p3", "a", "x"); 项("p4", "b", "b");
};

describe("报影响脚本：兼销售管理的市场管理不能被漏掉", () => {
  const 脚本 = createRequire(import.meta.url)("../scripts/ent-updown2-impact.cjs") as { 算: (db: DatabaseSync) => Array<{ 登录名: string; 兼: boolean; 前全看: Set<string>; 后全看: Set<string> }> & { 跳过: Array<{ 登录名: string; 原因: string }> } };
  it("算()：兼角色的也在名单里，隔级下属进全看；设了只看某人的进跳过名单并写原因", () => {
    const db = new DatabaseSync(":memory:"); 建库(db);
    const r = 脚本.算(db);
    const jm = r.find((x) => x.登录名 === "jm@t")!;
    expect(jm, "兼销售管理的市场管理必须在名单里").toBeTruthy();
    expect(jm.兼).toBe(true);
    expect([...jm.前全看].sort()).toEqual(["a", "jm"]);
    expect(jm.后全看.has("b")).toBe(true); // 隔级、同线
    expect(jm.后全看.has("c")).toBe(false); // 隔级、跨线：实线按线滤，同 市场管理看的下级
    expect(r.跳过.map((x) => x.登录名)).toEqual(["wo@t"]);
    expect(r.跳过[0].原因).toMatch(/只看某人/);
    expect(r.find((x) => x.登录名 === "pm@t")!.兼).toBe(false);
  });
  it("整份输出：兼角色的行出现，写明跳过了谁；多看见的项目里负责人在别的业务线的有几个", () => {
    const 目录 = mkdtempSync(join(tmpdir(), "ud2imp-"));
    const 文件 = join(目录, "t.db");
    try {
      const db = new DatabaseSync(文件); 建库(db); db.close();
      const 出 = execFileSync("node", ["scripts/ent-updown2-impact.cjs", 文件], { encoding: "utf8" });
      expect(出).toMatch(/跳过 1 个：wo@t/);
      expect(出).toMatch(/兼销售管理[^\n]*jm@t/);
      expect(出).toMatch(/jm@t\t建的项目都看得到[^\n]*\t\d+\t\d+\t\+\d+/);
      // b 建的 p1（负责人 x 在内贸、他在外贸）+ p4（b 自己负责，原读范围里 = 不算多看）：多看 1 个、都在别的线
      expect(出).toMatch(/jm@t\t多看见的项目[^\n]*\t0\t1\t\+1/);
      expect(出).toMatch(/jm@t\t其中负责人在别的业务线的\t0\t1\t\+1/);
    } finally { rmSync(join(目录, "t.db")); rmdirSync(目录); }
  });
});
