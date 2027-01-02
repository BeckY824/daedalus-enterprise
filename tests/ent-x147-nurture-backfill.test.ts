/**
 * T-0864 不在公海客户补建培育项目脚本（scripts/ent-x147-nurture-backfill.ts）：
 * 名单对不上一行不写；建的是普通培育项目、创建人取客户创建人、回收起点 = 写入时刻；旧的仅记录用项目不认也不动；重跑不重复；撤回还原、有人动过整批停。
 * 照服务器上的跑法：esbuild 打成一个 cjs 用 node 跑。库是临时目录里只建用到的几张表；时钟用 --时刻 注入
 */
import { describe, it, expect, beforeAll, afterAll, afterEach, beforeEach, vi } from "vitest";
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, linkSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { 超时起点 } from "@/lib/project-core/timeout";
import { 是仅记录用, 是补建 } from "@/lib/project-core/system-created";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 领取公海项目 } from "@/lib/flows/claim-pool-project";
import { 原负责人不能领回提示 } from "@/lib/project-core/pool-rules";

const ROOT = path.resolve(__dirname, "..");
const 天 = 86400e3;
const T0 = 1_700_000_000_000;
const NOW = T0 + 900 * 天;
let 目录 = "", 包 = "", 库 = "", 名单 = "", 序 = 0;

beforeAll(async () => {
  目录 = mkdtempSync(path.join(tmpdir(), "ent-x147-n-"));
  包 = path.join(目录, "n.cjs");
  await build({
    entryPoints: [path.join(ROOT, "scripts/ent-x147-nurture-backfill.ts")], bundle: true, platform: "node", format: "cjs", target: "node22",
    outfile: 包, alias: { "@": path.join(ROOT, "src") }, logLevel: "silent",
  });
});
afterAll(() => { if (目录) rmSync(目录, { recursive: true, force: true }); });

const 写名单 = (行: string[]) => writeFileSync(名单, "\uFEFF客户编号,要挂的沟通条数,补建后项目名,补建后阶段\r\n" + 行.join("\r\n") + "\r\n");
const 执 = (sql: string) => { const db = new DatabaseSync(库); try { db.exec(sql); } finally { db.close(); } };
const 读 = <T,>(sql: string) => { const db = new DatabaseSync(库); try { return db.prepare(sql).all() as T[]; } finally { db.close(); } };

/** c1（101）：有客户创建人、名下有订单和旧仅记录用项目，f1 f2 没挂；c2（102）：创建人账号不在，f3 没挂；c3 在公海，f4 不归这批 */
beforeEach(() => {
  库 = path.join(目录, `t${++序}.db`);
  名单 = path.join(目录, `l${序}.csv`);
  执(`
    CREATE TABLE User (id TEXT PRIMARY KEY, name TEXT, email TEXT, active BOOLEAN NOT NULL DEFAULT true);
    CREATE TABLE Customer (id TEXT PRIMARY KEY, customerNo INTEGER, name TEXT, shortName TEXT, salesOwnerId TEXT NOT NULL, channelId TEXT, bizLine TEXT,
      custStatus TEXT, lastFollowAt INTEGER, updatedAt INTEGER NOT NULL, deletedAt INTEGER);
    CREATE TABLE CustomerPool (customerId TEXT PRIMARY KEY, reason TEXT, at INTEGER);
    CREATE TABLE CustomerCreator (customerId TEXT PRIMARY KEY, userId TEXT NOT NULL, at INTEGER);
    CREATE TABLE Contact (id TEXT PRIMARY KEY, customerId TEXT, isPrimary BOOLEAN);
    CREATE TABLE FollowUp (id TEXT PRIMARY KEY, customerId TEXT NOT NULL, type TEXT NOT NULL, occurredAt INTEGER NOT NULL, deletedAt INTEGER);
    CREATE TABLE Project (id TEXT PRIMARY KEY, name TEXT NOT NULL, customerId TEXT NOT NULL, contactId TEXT, ownerId TEXT NOT NULL, creatorId TEXT NOT NULL,
      phase TEXT NOT NULL, node TEXT NOT NULL, result TEXT, pooledAt INTEGER, amount REAL NOT NULL DEFAULT 0, currency TEXT NOT NULL DEFAULT 'CNY',
      contractStatus TEXT, channelId TEXT, bizLine TEXT, source TEXT, importBatch TEXT, createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL, deletedAt INTEGER);
    CREATE TABLE ProjectNodeLog (id TEXT PRIMARY KEY, projectId TEXT NOT NULL REFERENCES Project(id), userId TEXT NOT NULL, at INTEGER NOT NULL,
      toPhase TEXT NOT NULL, toNode TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'node', fromPhase TEXT, fromNode TEXT, reason TEXT, fromOwnerId TEXT, toOwnerId TEXT);
    CREATE TABLE FollowUpProject (followUpId TEXT PRIMARY KEY REFERENCES FollowUp(id), projectId TEXT NOT NULL REFERENCES Project(id), node TEXT NOT NULL, withProjectCreate BOOLEAN NOT NULL DEFAULT false);
    CREATE TABLE EntFollowUpMeta (followUpId TEXT PRIMARY KEY, projectId TEXT);
    CREATE TABLE EntFollowUpMark (followUpId TEXT PRIMARY KEY, projectId TEXT);
    CREATE TABLE AuditLog (id TEXT PRIMARY KEY, at INTEGER, userId TEXT, userName TEXT, action TEXT, entity TEXT, entityId TEXT, summary TEXT, detail TEXT);
    INSERT INTO User VALUES ('u-adm', '管理员', 'admin', 1), ('u-s', '销售', 's', 1), ('u-c', '建档人', 'c', 0);
    INSERT INTO Customer VALUES ('c1', 101, '甲公司', NULL, 'u-s', 'ch1', '内贸', '成交', ${T0}, 1, NULL), ('c2', 102, '乙公司', '乙', 'u-s', NULL, '内贸', '潜在', NULL, 2, NULL), ('c3', 103, '丙', NULL, 'u-s', NULL, NULL, NULL, NULL, 3, NULL);
    INSERT INTO CustomerPool VALUES ('c3', '手动', 1);
    INSERT INTO CustomerCreator VALUES ('c1', 'u-c', 1), ('c2', 'u-gone', 1);
    INSERT INTO FollowUp VALUES ('f1', 'c1', 'PHONE', ${T0 + 天}, NULL), ('f2', 'c1', 'WECHAT', ${T0}, NULL), ('f3', 'c2', 'PHONE', ${T0 + 5}, NULL), ('f4', 'c3', 'PHONE', ${T0}, NULL),
      ('f5', 'c1', 'TASK', ${T0}, NULL), ('f6', 'c1', 'PHONE', ${T0}, 9), ('f7', 'c1', 'PHONE', ${T0 - 天}, NULL);
    INSERT INTO Project (id, name, customerId, ownerId, creatorId, phase, node, source, importBatch, createdAt, updatedAt) VALUES
      ('p-ord', '老单', 'c1', 'u-s', 'u-s', '订单', '尾款结算', NULL, NULL, 1, 1), ('p-ro', '甲公司', 'c1', 'u-s', 'u-adm', '线索', '潜客培育', 'record-only', 'x147-old', 1, 1);
    INSERT INTO FollowUpProject VALUES ('f7', 'p-ro', '潜客培育', 0);
    ALTER TABLE Customer ADD COLUMN poolPrevOwnerId TEXT;
    ALTER TABLE Project ADD COLUMN poolPrevOwnerId TEXT;
  `);
  写名单(["NO.00101,2,甲公司,线索 · 后售培育", "NO.00102,1,乙,线索 · 潜客培育"]);
});

const 跑 = (参: string[], 写 = false, 时刻 = NOW, 备份早 = 1000) => {
  if (写 && !参.includes("--备份")) { copyFileSync(库, `${库}.bak`); 参 = [...参, "--备份", `${库}.bak`]; }
  const 备 = 参[参.indexOf("--备份") + 1];
  if (参.includes("--备份") && existsSync(备)) utimesSync(备, (时刻 - 备份早) / 1000, (时刻 - 备份早) / 1000); // 备份做好的时刻跟着注入的「现在」
  const r = spawnSync(process.execPath, ["--no-warnings", 包, 库, ...参, "--basis", "E-999", "--操作人", "u-adm", "--时刻", String(时刻), ...(写 ? ["--apply"] : [])],
    { encoding: "utf8", env: { ...process.env, CONFIRM: 写 ? "yes" : "" }, timeout: 30_000 });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
};
const 样子 = () => JSON.stringify(["Project", "ProjectNodeLog", "FollowUpProject", "Customer", "CustomerPool", "FollowUp"].map((t) => 读(`SELECT * FROM "${t}" ORDER BY 1`)));
const 写一批 = () => {
  const r = 跑(["--名单", 名单], true);
  expect(r.code, r.out).toBe(0);
  return r.out.match(/--undo (x147-\d{14}-[0-9a-f]{6})/)![1];
};
type 项目 = { id: string; customerId: string; name: string; ownerId: string; creatorId: string; phase: string; node: string; source: string | null; importBatch: string; createdAt: number; pooledAt: number | null };
const 新项目 = (批: string) => 读<项目>(`SELECT * FROM Project WHERE importBatch = '${批}' ORDER BY customerId`);

describe("空跑和写", () => {
  it("空跑只报数，一行不写", () => {
    const 前 = 样子();
    const r = 跑(["--名单", 名单]);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("将建项目 2 个、挂沟通 3 条");
    expect(样子()).toBe(前);
    expect(读("SELECT * FROM AuditLog")).toHaveLength(0);
  });

  it("每家 1 个普通培育项目；创建人取客户创建人、账号不在的记管理员；建立时间 = 最早沟通", () => {
    const 们 = 新项目(写一批());
    expect(们).toMatchObject([
      { customerId: "c1", name: "甲公司", ownerId: "u-s", creatorId: "u-c", phase: "线索", node: "潜客培育", source: null, createdAt: T0 },
      { customerId: "c2", name: "乙", ownerId: "u-s", creatorId: "u-adm", phase: "线索", node: "潜客培育", source: null, createdAt: T0 + 5 },
    ]);
    expect(们.some(是仅记录用)).toBe(false);
    expect(们.every(是补建)).toBe(true); // 不算新建
    expect(读(`SELECT followUpId f FROM FollowUpProject WHERE projectId = '${们[0].id}' ORDER BY 1`)).toEqual([{ f: "f1" }, { f: "f2" }]);
  });

  it("回收起点 = 写入时刻，不是沟通日期", () => {
    const p = 新项目(写一批())[0];
    const [l] = 读<{ at: number }>(`SELECT max(at) at FROM ProjectNodeLog WHERE projectId = '${p.id}'`);
    expect(超时起点(new Date(p.createdAt), new Date(l.at), new Date(T0)).getTime()).toBe(NOW);
  });

  it("客户、旧仅记录用项目和它挂着的沟通不变", () => {
    const 看 = () => JSON.stringify([读("SELECT * FROM Customer"), 读("SELECT * FROM Project WHERE id LIKE 'p-%'"), 读("SELECT * FROM FollowUpProject WHERE projectId = 'p-ro'")]);
    const 前 = 看();
    写一批();
    expect(看()).toBe(前);
  });

  it("再写一次不重复建", () => {
    写一批();
    const 前 = 样子();
    const r = 跑(["--名单", 名单], true, NOW + 天);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("都已建过");
    expect(样子()).toBe(前);
  });

  it("写要 CONFIRM=yes", () => {
    const 前 = 样子();
    const r = 跑(["--名单", 名单, "--apply"]);
    expect(r.code).toBe(2);
    expect(样子()).toBe(前);
  });

  it("写要带得开、完好、不是库本身的备份", () => {
    const 前 = 样子();
    const 坏 = path.join(目录, "坏.db"), 空 = path.join(目录, "空.db");
    writeFileSync(坏, "不是数据库");
    writeFileSync(空, "");
    for (const 备 of [库, 坏, 空, path.join(目录, "没有.db")]) {
      const r = 跑(["--名单", 名单, "--备份", 备], true);
      expect(r.code, r.out).toBe(2);
      expect(r.out).toContain("--备份");
    }
    expect(样子()).toBe(前);
  });
});

describe("--备份 要是同一套库刚做的", () => {
  const 改备份 = (sql: string) => { copyFileSync(库, `${库}.b2`); const db = new DatabaseSync(`${库}.b2`); try { db.exec(sql); } finally { db.close(); } return `${库}.b2`; };
  const 日志 = (id: string, at: number) => `INSERT INTO AuditLog (id, at) VALUES ('${id}', ${at});`;
  beforeEach(() => 执(日志("a0", NOW - 3 * 天) + 日志("a1", NOW - 3600e3)));

  it.each<[string, string, string]>([
    ["没有操作人", "DELETE FROM User WHERE id = 'u-adm'", "没有 --操作人"],
    ["用户少一行", "DELETE FROM User WHERE id = 'u-c'", "User 行数"],
    ["客户少一行", "DELETE FROM Customer WHERE id = 'c3'", "Customer 行数"],
    ["项目少一行", "DELETE FROM Project WHERE id = 'p-ord'", "Project 行数"],
    ["节点变更多一行", "INSERT INTO ProjectNodeLog (id, projectId, userId, at, toPhase, toNode) VALUES ('l9', 'p-ord', 'u-s', 1, '订单', 'x')", "ProjectNodeLog 行数"],
    ["沟通少一行", "DELETE FROM FollowUp WHERE id = 'f4'", "FollowUp 行数"],
    ["挂接少一行", "DELETE FROM FollowUpProject", "FollowUpProject 行数"],
    ["最新操作日志差 24 小时以上", "DELETE FROM AuditLog WHERE id = 'a1'", "24 小时"],
    ["一条操作日志都没有", "DELETE FROM AuditLog", "24 小时"],
    ["操作日志比库还新", 日志("a2", NOW - 60e3), "24 小时"],
  ])("%s，写和撤回都不跑", (_名, sql, 话) => {
    const 备 = 改备份(sql);
    const 前 = 样子();
    for (const 参 of [["--名单", 名单], ["--undo", "x147-20010101000000-abcdef"]]) {
      const r = 跑([...参, "--备份", 备], true);
      expect(r.code, r.out).toBe(2);
      expect(r.out).toContain(话);
    }
    expect(样子()).toBe(前);
  });

  it.each([["硬链接", linkSync], ["软链接", symlinkSync]] as const)("是库的%s，写和撤回都不跑", (_名, 链) => {
    const 备 = `${库}.链`;
    链(库, 备);
    const 前 = 样子();
    for (const 参 of [["--名单", 名单], ["--undo", "x147-20010101000000-abcdef"]]) {
      const r = 跑([...参, "--备份", 备], true);
      expect(r.code, r.out).toBe(2);
      expect(r.out).toContain("就是库本身");
    }
    expect(样子()).toBe(前);
  });

  it("要在运行前 30 分钟内做好：早了、晚于现在都不跑，正好 30 分钟放行", () => {
    const 前 = 样子();
    for (const 早 of [30 * 60e3 + 1000, -1000]) {
      const r = 跑(["--名单", 名单], true, NOW, 早);
      expect(r.code, r.out).toBe(2);
      expect(r.out).toContain("30 分钟");
    }
    expect(样子()).toBe(前);
    const r = 跑(["--名单", 名单], true, NOW, 30 * 60e3);
    expect(r.code, r.out).toBe(0);
  });

  it("差不到 24 小时的放行；晚于注入的「现在」的日志不算", () => {
    执(日志("a3", NOW - 3600e3 - 23 * 3600e3));
    const 备 = 改备份(`DELETE FROM AuditLog WHERE id = 'a1'; ${日志("a4", NOW + 5 * 天)}`);
    const r = 跑(["--名单", 名单, "--备份", 备], true);
    expect(r.code, r.out).toBe(0);
  });
});

describe("和名单对不上就停，什么都不写", () => {
  it.each<[string, () => void, string]>([
    ["条数多了", () => 执(`INSERT INTO FollowUp VALUES ('f9', 'c2', 'PHONE', ${T0}, NULL)`), "NO.00102 没挂项目的沟通 2 条，名单 1 条"],
    ["客户进了公海", () => 执("INSERT INTO CustomerPool VALUES ('c2', '手动', 1)"), "NO.00102 现在在客户公海"],
    ["负责人停用", () => 执("UPDATE User SET active = 0 WHERE id = 'u-s'"), "负责人账号不在或已停用"],
    ["名字改了", () => 执("UPDATE Customer SET shortName = '改' WHERE id = 'c2'"), "「补建后项目名」和名单不一样"],
    ["名单外还有客户", () => 写名单(["NO.00101,2,甲公司,线索 · 后售培育"]), "名单外还有 1/1"],
    ["名单里的客户不在", () => 写名单(["101,2,甲公司,线索 · 后售培育", "102,1,乙,线索 · 潜客培育", "999,1,丁,"]), "NO.00999 在库里有 0 位"],
  ])("%s", (_名, 改, 话) => {
    改();
    const 前 = 样子();
    const r = 跑(["--名单", 名单], true);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain(话);
    expect(样子()).toBe(前);
  });

  it("--名单外 报准数才放行", () => {
    写名单(["NO.00101,2,甲公司,线索 · 后售培育"]);
    expect(跑(["--名单", 名单, "--名单外", "1/2"], true).code).toBe(1);
    expect(跑(["--名单", 名单, "--名单外", "1/1"], true).code).toBe(0);
  });
});

describe("撤回", () => {
  it("撤完和写前一样，再撤不动", () => {
    const 前 = 样子();
    const 批 = 写一批();
    const r = 跑(["--undo", 批], true, NOW + 天);
    expect(r.code, r.out).toBe(0);
    expect(样子()).toBe(前);
    expect(跑(["--undo", 批], true, NOW + 2 * 天).out).toContain("已撤回过");
  });

  it.each<[string, (p: string) => string]>([
    ["新沟通", (p) => `INSERT INTO FollowUp VALUES ('f9', 'c2', 'PHONE', 1, NULL); INSERT INTO FollowUpProject VALUES ('f9', '${p}', '潜客培育', 0)`],
    ["改阶段", (p) => `UPDATE Project SET node = '线索验证' WHERE id = '${p}'`],
    ["转让", (p) => `UPDATE Project SET ownerId = 'u-c' WHERE id = '${p}'`],
    ["沟通改挂", () => "UPDATE FollowUpProject SET projectId = 'p-ord' WHERE followUpId = 'f3'"],
    ["别人的操作日志", (p) => `INSERT INTO AuditLog (id, at, entity, entityId) VALUES ('a', 1, 'Project', '${p}')`],
  ])("有人动过（%s）整批停下，列出编号", (_名, 改) => {
    const 批 = 写一批();
    执(改(新项目(批)[1].id));
    const 前 = 样子();
    const r = 跑(["--undo", 批], true, NOW + 天);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("整批不撤：NO.00102");
    expect(样子()).toBe(前);
  });
});

describe("--公海（T-0668）", () => {
  const 进海 = NOW - 10 * 天;
  /** 再加 c4（104）：进公海早于最早沟通、没有原负责人；c3 的原负责人是 u-s，停用也照建 */
  beforeEach(() => {
    执(`UPDATE CustomerPool SET at = ${进海};
      UPDATE User SET active = 0 WHERE id = 'u-s';
      INSERT INTO Customer VALUES ('c4', 104, '丁', NULL, 'u-s', NULL, '外贸', '成交', NULL, 4, NULL, NULL);
      UPDATE Customer SET poolPrevOwnerId = 'u-s' WHERE id = 'c3';
      INSERT INTO CustomerPool VALUES ('c4', '手动', 1);
      INSERT INTO FollowUp VALUES ('f8', 'c4', 'PHONE', ${T0}, NULL);`);
    writeFileSync(名单, "客户编号,要挂的沟通条数,补建后阶段,补建后放哪,客户资料里的状态\nNO.00103,1,线索 · 潜客培育,\"线索公海，不设负责人\",（空）\nNO.00104,1,线索 · 潜客培育,\"线索公海，不设负责人\",成交\n");
  });
  const 写公海 = () => {
    const r = 跑(["--名单", 名单, "--公海"], true);
    expect(r.code, r.out).toBe(0);
    return r.out.match(/--undo (x147-\d{14}-[0-9a-f]{6})/)![1];
  };

  it("项目进线索公海、不设负责人、普通来源；客户仍在公海", () => {
    const 旁 = () => JSON.stringify([读("SELECT * FROM Customer"), 读("SELECT * FROM CustomerPool"), 读("SELECT * FROM FollowUp")]);
    const 前 = 旁();
    const 们 = 新项目(写公海());
    expect(们).toMatchObject([
      { customerId: "c3", ownerId: "", source: null, node: "潜客培育", createdAt: T0, pooledAt: 进海 },
      { customerId: "c4", ownerId: "", source: null, node: "潜客培育", createdAt: T0, pooledAt: NOW },
    ]);
    expect(读(`SELECT kind, at, reason, fromOwnerId o FROM ProjectNodeLog WHERE projectId = '${们[0].id}' ORDER BY at`)).toEqual([
      { kind: "pool-release", at: 进海, reason: "手动", o: "u-s" }, { kind: "node", at: NOW, reason: null, o: null },
    ]);
    expect(旁()).toBe(前);
  });

  it("客户记着原负责人的，项目列和放回留痕都写成那位；没有的两处都空", () => {
    写公海();
    expect(读(`SELECT p.customerId c, p.poolPrevOwnerId 列, l.fromOwnerId 痕 FROM Project p JOIN ProjectNodeLog l ON l.projectId = p.id AND l.kind = 'pool-release' ORDER BY 1`))
      .toEqual([{ c: "c3", 列: "u-s", 痕: "u-s" }, { c: "c4", 列: null, 痕: null }]);
  });

  it("写后项目的原负责人变了，整批不撤", () => {
    const 批 = 写公海();
    执("UPDATE Project SET poolPrevOwnerId = NULL WHERE customerId = 'c3'");
    const r = 跑(["--undo", 批], true, NOW + 天);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("poolPrevOwnerId");
    expect(r.out).toContain("整批不撤：NO.00103");
  });

  describe("写出来的项目拿去单独领（现有的 领取公海项目）", () => {
    afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });
    it("原负责人领不回自己那个，领得了没有原负责人的；别人领得走", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(NOW);
      vi.stubEnv("CRM_ENTERPRISE", "1");
      await resetDb();
      for (const id of ["u-adm", "u-s", "u-z"]) {
        await prisma.user.create({ data: { id, email: `${id}@x`, name: id, title: "", role: "SALES", password: "x" } });
        await prisma.entMember.create({ data: { userId: id, bizRole: "sales", line: "内贸" } });
      }
      await setSetting("business", { projectMode: true });
      invalidateSettingsCache();
      const 们 = 新项目(写公海()) as (项目 & { poolPrevOwnerId: string | null })[];
      for (const p of 们) {
        await prisma.customer.create({ data: { id: p.customerId, name: p.customerId, phone: "", salesOwnerId: "u-adm" } });
        await prisma.project.create({ data: { id: p.id, name: p.name, customerId: p.customerId, ownerId: p.ownerId, creatorId: "u-adm", phase: p.phase, node: p.node, pooledAt: new Date(p.pooledAt!), poolPrevOwnerId: p.poolPrevOwnerId } });
      }
      const 领 = (人: string, id: string) => { 忘掉企业版范围(); return 以谁的身份(人, () => 领取公海项目({ id: 人, name: 人, role: "SALES" } as never, id)); };
      expect(await 领("u-s", 们[0].id)).toEqual({ ok: false, error: 原负责人不能领回提示 });
      expect(await 领("u-s", 们[1].id)).toMatchObject({ ok: true });
      expect(await 领("u-z", 们[0].id)).toMatchObject({ ok: true });
    });
  });

  it("再写不重复；撤回还原", () => {
    const 前 = 样子();
    const 批 = 写公海();
    const 后 = 样子();
    expect(跑(["--名单", 名单, "--公海"], true, NOW + 天).out).toContain("都已建过");
    expect(样子()).toBe(后);
    const r = 跑(["--undo", 批], true, NOW + 天);
    expect(r.code, r.out).toBe(0);
    expect(样子()).toBe(前);
  });

  it("写后被人领走，整批不撤", () => {
    const 批 = 写公海();
    执("UPDATE Project SET ownerId = 'u-c', pooledAt = NULL WHERE customerId = 'c3' AND importBatch LIKE 'x147-%'");
    const r = 跑(["--undo", 批], true, NOW + 天);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("整批不撤：NO.00103");
  });

  it.each<[string, string, string]>([
    ["客户被领走了", "DELETE FROM CustomerPool WHERE customerId = 'c3'", "NO.00103 现在不在客户公海"],
    ["名下有了项目", "INSERT INTO Project (id, name, customerId, ownerId, creatorId, phase, node, createdAt, updatedAt) VALUES ('p-x', 'x', 'c3', '', 'u-c', '线索', '潜客培育', 1, 1)", "NO.00103 名下已经有项目"],
    ["资料状态变了", "UPDATE Customer SET custStatus = '潜在' WHERE id = 'c4'", "「客户资料里的状态」和名单不一样"],
  ])("%s，一行不写", (_名, sql, 话) => {
    执(sql);
    const 前 = 样子();
    const r = 跑(["--名单", 名单, "--公海"], true);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain(话);
    expect(样子()).toBe(前);
  });
});
