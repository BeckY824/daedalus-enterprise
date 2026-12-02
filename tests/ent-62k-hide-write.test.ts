/**
 * 六万历史导入项目写入脚本（scripts/ent-62k-hide-write.ts）：临时 SQLite 里只建脚本用到的表，造小数据，esbuild 打成 cjs 用 node 跑。
 * 覆盖：dry 行数、expect 不符整批不写、分段 = 一次、撤回只动未改的行、重复撤回被拒、historyHideAt 是整数、不动的那类不进名单。客户名全是编造的。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const ROOT = path.resolve(__dirname, "..");
const 批 = "20261118T181620-b9a6f4";
const 点 = "历史导入・非在跟";
let 目录 = "", cjs = "", 基库 = "", 名单 = "", 序 = 0;

beforeAll(async () => {
  目录 = mkdtempSync(path.join(tmpdir(), "ent-62k-"));
  cjs = path.join(目录, "w.cjs");
  await build({ entryPoints: [path.join(ROOT, "scripts/ent-62k-hide-write.ts")], bundle: true, platform: "node", format: "cjs", target: "node22", outfile: cjs, logLevel: "silent" });
  基库 = path.join(目录, "base.db");
  const db = new DatabaseSync(基库);
  db.exec(`
    CREATE TABLE Customer (id TEXT PRIMARY KEY, customerNo INTEGER, name TEXT, phone TEXT, lastFollowAt INTEGER, deletedAt INTEGER);
    CREATE TABLE CustomerPool (customerId TEXT PRIMARY KEY);
    CREATE TABLE ContactMethod (id TEXT, customerId TEXT, value TEXT);
    CREATE TABLE Contact (id TEXT, customerId TEXT, phone TEXT, wechat TEXT, deletedAt INTEGER);
    CREATE TABLE CustomerExtra (customerId TEXT PRIMARY KEY, wechat TEXT, whatsapp TEXT, email TEXT);
    CREATE TABLE Project (id TEXT PRIMARY KEY, customerId TEXT, ownerId TEXT, phase TEXT, node TEXT, result TEXT, closedAt INTEGER, pooledAt INTEGER, historyHideAt INTEGER,
      source TEXT, importBatch TEXT, deletedAt INTEGER, exceptionCategoryId TEXT, exceptionReason TEXT, nextStepAt INTEGER, nextStepText TEXT);
    CREATE TABLE ProjectNodeLog (id TEXT PRIMARY KEY, projectId TEXT, userId TEXT, at INTEGER, fromPhase TEXT, fromNode TEXT, fromResult TEXT, toPhase TEXT, toNode TEXT, toResult TEXT,
      reason TEXT, categoryId TEXT, kind TEXT DEFAULT 'node', fromOwnerId TEXT, toOwnerId TEXT, prevCustStatus TEXT);
    CREATE TABLE AuditLog (id TEXT PRIMARY KEY, at INTEGER, userId TEXT, userName TEXT, action TEXT, entity TEXT, entityId TEXT, summary TEXT, detail TEXT);
    CREATE TABLE EntDictItem (id TEXT PRIMARY KEY, kind TEXT, name TEXT, sort INTEGER, active INTEGER, createdAt INTEGER, UNIQUE(kind, name));
  `);
  const 旧 = Date.UTC(2026, 10, 14, 14, 0, 0);
  // [编号, 名字, 手机, 阶段, 结局, closedAt, 其它]
  type 造 = { no: number; name: string; phone: string | null; phase?: string; result?: string | null; closed?: number | null; 批?: string; 池?: boolean; 删?: boolean; owner?: string };
  const 们: 造[] = [
    { no: 1, name: "甲公司", phone: "13800000001" },
    { no: 2, name: "乙公司", phone: "13800000002", phase: "商机", result: null },
    { no: 3, name: "丙公司", phone: "13800000003", result: "线索流失", closed: 旧 - 1e6 },
    { no: 4, name: "丁公司", phone: "13800000004", phase: "商机", result: "丢单", closed: 旧 - 2e6 },
    { no: 5, name: "李", phone: "13800000005" }, // 单字名，进本批
    { no: 6, name: "戊公司", phone: "13800000006" },
    { no: 7, name: "己公司", phone: null }, // 无联系方式：不动
    { no: 8, name: "test", phone: "13800000008" }, // 占位名：不动
    { no: 9, name: "12345678", phone: "13800000009" }, // 数字名：不动
    { no: 10, name: "庚公司", phone: "13800000010" }, // 名单文件里：不动
    { no: 11, name: "辛公司", phone: "13800000011", owner: "u-1" }, // 已领走
    { no: 12, name: "壬公司", phone: "13800000012", 池: false }, // 客户不在公海
    { no: 13, name: "癸公司", phone: "13800000013", 删: true },
    { no: 14, name: "子公司", phone: "13800000014", 批: "other" },
  ];
  for (const c of 们) {
    db.prepare("INSERT INTO Customer VALUES (?, ?, ?, ?, ?, ?)").run(`c${c.no}`, c.no, c.name, c.phone, 旧 - 5e6, c.删 ? 1 : null);
    if (c.池 !== false) db.prepare("INSERT INTO CustomerPool VALUES (?)").run(`c${c.no}`);
    db.prepare("INSERT INTO Project (id, customerId, ownerId, phase, node, result, closedAt, pooledAt, source, importBatch) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'history-analysis', ?)")
      .run(`p${c.no}`, `c${c.no}`, c.owner ?? "", c.phase ?? "线索", c.phase === "商机" ? "方案敲定" : "潜客培育", c.result ?? null, c.closed ?? null, 旧, c.批 ?? 批);
  }
  db.prepare("INSERT INTO ContactMethod VALUES ('m1', 'c7', '  ')").run(); // 空白号码不算联系方式
  db.prepare("INSERT INTO ProjectNodeLog (id, projectId, userId, at, toPhase, toNode, kind) VALUES ('old1', 'p1', 'history-analysis', ?, '线索', '潜客培育', 'pool-release')").run(旧);
  db.close();
  名单 = path.join(目录, "不动.csv");
  writeFileSync(名单, "﻿# 取数时刻：测试\n客户编号,客户名,类别\n10,x,y\n");
});
afterAll(() => { if (目录) rmSync(目录, { recursive: true, force: true }); });

let 库 = "", 备份 = "", 日志 = "";
beforeEach(() => {
  序 += 1;
  库 = path.join(目录, `t${序}.db`);
  copyFileSync(基库, 库);
  备份 = path.join(目录, `bak${序}.db`);
  日志 = path.join(目录, `log${序}.jsonl`);
});

const 跑 = (...args: string[]) => spawnSync(process.execPath, ["--no-warnings", cjs, ...args], { encoding: "utf8", env: { ...process.env, CONFIRM: "yes" } });
const 写 = (...extra: string[]) => 跑(库, "--expect", "6", "--不动名单", 名单, "--备份", 备份, "--log", 日志, ...(extra.includes("--基准") ? [] : ["--基准", String(Date.now())]), ...extra);
const 查 = <T = Record<string, unknown>>(sql: string, db路径 = 库) => { const d = new (DatabaseSync as unknown as new (p: string, o: { readOnly: boolean }) => DatabaseSync)(db路径, { readOnly: true }); try { return d.prepare(sql).all() as T[]; } finally { d.close(); } };
// 进本批：1 线索进行中、2 商机进行中、3 线索已结、4 商机已结、5 单字名、6 线索进行中 = 6 个
const 状态 = (db路径 = 库) => {
  const H = Number(查<{ h: number }>("SELECT max(historyHideAt) h FROM Project", db路径)[0].h);
  return 查<{ id: string; result: string | null; closedAt: number | null; historyHideAt: number | null }>("SELECT id, result, closedAt, historyHideAt FROM Project ORDER BY id", db路径)
    .map((r) => ({ ...r, closedAt: r.closedAt === H ? "H" : r.closedAt, historyHideAt: r.historyHideAt === H ? "H" : r.historyHideAt }));
};

describe("ent-62k-hide-write", () => {
  it("--dry：只算行数和编号，不写", () => {
    const 表 = path.join(目录, `list${序}.csv`);
    const r = 跑(库, "--dry", "--不动名单", 名单, "--expect", "6", "--列表", 表);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("待写 6 个");
    expect(r.stdout).toContain("线索进行中→线索流失 3、商机进行中→丢单 1、线索已结只加隐藏 1、商机已结只加隐藏 1");
    expect(readFileSync(表, "utf8").trim().split("\n").length).toBe(7);
    expect(查("SELECT 1 FROM Project WHERE historyHideAt IS NOT NULL").length).toBe(0);
    expect(查("SELECT 1 FROM AuditLog").length).toBe(0);
  });

  it("不动的那类（无联系方式、占位名、名单里的、已领走、不在公海、已删、别的批次）不进名单", () => {
    const 表 = path.join(目录, `list${序}.csv`);
    expect(跑(库, "--dry", "--不动名单", 名单, "--列表", 表).status).toBe(0);
    const 编号 = readFileSync(表, "utf8").trim().split("\n").slice(1).map((l) => Number(l.split(",")[0]));
    expect(编号).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("--expect 不符：整批不写，连备份都不做", () => {
    const r = 跑(库, "--expect", "7", "--不动名单", 名单, "--基准", String(Date.now()), "--备份", 备份, "--log", 日志);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("--expect 7，不等，整批不写");
    expect(查("SELECT 1 FROM Project WHERE historyHideAt IS NOT NULL").length).toBe(0);
    expect(查("SELECT 1 FROM Project WHERE result IS NOT NULL AND id IN ('p1','p2')").length).toBe(0);
    expect(existsSync(备份)).toBe(false);
  });

  it("写入内容：结束 + 节点记录 + 字典（停用）+ 汇总；整数毫秒；逐行日志", () => {
    const r = 写();
    expect(r.status).toBe(0);
    const 行 = 查<{ id: string; result: string | null; closedAt: number | null; historyHideAt: number | null; t: string }>("SELECT id, result, closedAt, historyHideAt, typeof(historyHideAt) t FROM Project WHERE historyHideAt IS NOT NULL ORDER BY id");
    expect(行.map((x) => x.id)).toEqual(["p1", "p2", "p3", "p4", "p5", "p6"]);
    expect(行.every((x) => x.t === "integer" && Number.isInteger(x.historyHideAt))).toBe(true);
    const H = Number(行[0].historyHideAt);
    expect(new Set(行.map((x) => x.historyHideAt)).size).toBe(1);
    const 按 = Object.fromEntries(行.map((x) => [x.id, x]));
    expect([按.p1.result, 按.p2.result, 按.p5.result, 按.p6.result]).toEqual(["线索流失", "丢单", "线索流失", "线索流失"]);
    expect([按.p1.closedAt, 按.p2.closedAt, 按.p5.closedAt, 按.p6.closedAt]).toEqual([H, H, H, H]);
    expect(按.p3.closedAt).not.toBe(H); // 早已结束的不改
    expect(按.p3.result).toBe("线索流失");
    expect(查("SELECT 1 FROM Project WHERE result IS NOT NULL AND closedAt IS NULL").length).toBe(0);
    expect(查("SELECT 1 FROM Project WHERE id IN ('p7','p8','p10','p11','p14') AND (historyHideAt IS NOT NULL OR result IS NOT NULL)").length).toBe(0);
    const 节点 = 查<{ projectId: string; toResult: string; reason: string; userId: string; at: number; kind: string }>("SELECT * FROM ProjectNodeLog WHERE userId = 'system' ORDER BY projectId");
    expect(节点.map((n) => n.projectId)).toEqual(["p1", "p2", "p5", "p6"]);
    expect(节点.every((n) => n.kind === "node" && n.at === H && n.reason === `无效原因：${点}`)).toBe(true);
    expect(查("SELECT 1 FROM ProjectNodeLog WHERE id = 'old1'").length).toBe(1);
    expect(查<{ active: number }>(`SELECT active FROM EntDictItem WHERE kind = 'invalid' AND name = '${点}'`)[0].active).toBe(0);
    const 汇总 = 查<{ userId: string; userName: string; summary: string }>("SELECT userId, userName, summary FROM AuditLog");
    expect(汇总.length).toBe(1);
    expect(汇总[0].userId).toBe("system");
    expect(汇总[0].userName).toBe("Becky（服务方）");
    expect(汇总[0].summary).toContain("服务方账号本身没有正式库管理员权限");
    expect(查<{ e: string | null }>("SELECT entityId e FROM AuditLog")[0].e).toBeNull();
    expect(r.stdout).toContain("非整数 0（应 0）");
    const 行们 = readFileSync(日志, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    expect(行们.filter((o) => o.类 === "行").length).toBe(6);
    expect(行们.find((o) => o.类 === "行" && o.项目id === "p1")).toMatchObject({ 改前: { result: null, closedAt: null, historyHideAt: null }, 改后: { result: "线索流失", closedAt: H, historyHideAt: H } });
    expect(existsSync(备份)).toBe(true);
    expect(查("SELECT 1 FROM Project WHERE historyHideAt IS NOT NULL", 备份).length).toBe(0);
    // 再空跑应为 0
    const 再 = 跑(库, "--dry", "--不动名单", 名单);
    expect(再.stdout).toContain("待写 0 个");
  });

  it("--分段 2 的结果和一次写一致", () => {
    expect(写().status).toBe(0);
    const 一次 = 状态();
    const 库2 = path.join(目录, `seg${序}.db`);
    copyFileSync(基库, 库2);
    const r = 跑(库2, "--expect", "6", "--不动名单", 名单, "--基准", String(Date.now()), "--备份", path.join(目录, `bs${序}.db`), "--log", path.join(目录, `ls${序}.jsonl`), "--分段", "2");
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("第 3/3 段已提交");
    expect(状态(库2)).toEqual(一次);
    const 节点 = (p: string) => 查<{ projectId: string; toResult: string }>("SELECT projectId, toResult FROM ProjectNodeLog WHERE userId = 'system' ORDER BY projectId", p);
    expect(节点(库2)).toEqual(节点(库));
    const H = new Set(查<{ h: number }>("SELECT historyHideAt h FROM Project WHERE historyHideAt IS NOT NULL", 库2).map((x) => x.h));
    expect(H.size).toBe(1);
  });

  it("--撤回：只动未改的行，被领走 / 补跟进的跳过并列清单；重复撤回被拒", () => {
    expect(写().status).toBe(0);
    const 批次 = /"批次":"(e62k-\d{14}-[0-9a-f]{6})"/.exec(readFileSync(日志, "utf8"))![1];
    const d = new DatabaseSync(库);
    d.exec("UPDATE Project SET ownerId = 'u-9', pooledAt = NULL WHERE id = 'p2'"); // 写后被领走
    d.exec("UPDATE Customer SET lastFollowAt = lastFollowAt + 9999999999999 WHERE id = 'c6'"); // 写后补了跟进
    d.close();
    const 撤 = (...x: string[]) => 跑(库, "--撤回", 批次, "--读日志", 日志, "--备份", path.join(目录, `bu${序}-${x.length}.db`), "--log", path.join(目录, `undo${序}-${x.length}.jsonl`), ...x);
    const dry = 跑(库, "--撤回", 批次, "--读日志", 日志, "--dry");
    expect(dry.status).toBe(0);
    expect(dry.stdout).toContain("可撤 4、跳过 2");
    const r = 撤();
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("已撤 4 个，跳过 2 个");
    expect(r.stdout).toContain("写后已被领走");
    expect(r.stdout).toContain("写后客户补过跟进");
    const 按 = Object.fromEntries(查<{ id: string; result: string | null; closedAt: number | null; historyHideAt: number | null }>("SELECT id, result, closedAt, historyHideAt FROM Project").map((x) => [x.id, x]));
    for (const id of ["p1", "p3", "p4", "p5"]) expect(按[id].historyHideAt).toBeNull();
    expect([按.p1.result, 按.p1.closedAt, 按.p5.result, 按.p5.closedAt]).toEqual([null, null, null, null]);
    expect(按.p3.result).toBe("线索流失"); // 早已结束的结局不动
    expect(按.p3.closedAt).not.toBeNull();
    expect(按.p2.result).toBe("丢单"); // 被领走的不动
    expect(按.p2.historyHideAt).not.toBeNull();
    expect(按.p6.result).toBe("线索流失");
    expect(查("SELECT projectId FROM ProjectNodeLog WHERE userId = 'system' ORDER BY projectId").map((x) => x.projectId)).toEqual(["p2", "p6"]);
    expect(查("SELECT 1 FROM ProjectNodeLog WHERE id = 'old1'").length).toBe(1);
    expect(查<{ active: number }>(`SELECT active FROM EntDictItem WHERE name = '${点}'`)[0].active).toBe(0);
    // 重复撤回被拒
    const 再 = 撤("--分段", "1");
    expect(再.status).toBe(1);
    expect(再.stdout).toContain("已经撤回过");
    expect(查("SELECT 1 FROM AuditLog").length).toBe(2);
    expect(查<{ e: string | null }>("SELECT entityId e FROM AuditLog").every((x) => x.e === null)).toBe(true);
  });

  it("撤回中途某段出错：汇总「完成」为 false，可再跑撤回补完；补完后再撤被拒", () => {
    expect(写().status).toBe(0);
    const 批次 = /"批次":"(e62k-\d{14}-[0-9a-f]{6})"/.exec(readFileSync(日志, "utf8"))![1];
    const d = new DatabaseSync(库);
    d.exec("CREATE TRIGGER 拦 BEFORE DELETE ON ProjectNodeLog WHEN OLD.projectId = 'p5' BEGIN SELECT RAISE(ABORT, '模拟第3段出错'); END");
    d.close();
    const 撤 = (n: string) => 跑(库, "--撤回", 批次, "--读日志", 日志, "--备份", path.join(目录, `bu${序}-${n}.db`), "--log", path.join(目录, `undo${序}-${n}.jsonl`), "--分段", "2");
    const r1 = 撤("a");
    expect(r1.status).toBe(1);
    expect(r1.stdout).toContain("可再跑同一条撤回补完");
    const 汇 = () => 查<{ detail: string }>("SELECT detail FROM AuditLog WHERE detail LIKE '%\"类\":\"撤回\"%'").map((x) => JSON.parse(x.detail));
    expect(汇().map((x) => x.完成)).toEqual([false]);
    expect(查("SELECT 1 FROM Project WHERE id IN ('p1','p2') AND historyHideAt IS NOT NULL").length).toBe(0); // 前两段已提交
    expect(查("SELECT 1 FROM Project WHERE id IN ('p5','p6') AND historyHideAt IS NOT NULL").length).toBe(2);
    const d2 = new DatabaseSync(库);
    d2.exec("DROP TRIGGER 拦");
    d2.close();
    const r2 = 撤("b");
    expect(r2.status).toBe(0);
    expect(r2.stdout).toContain("未完成的撤回记录");
    expect(查("SELECT 1 FROM Project WHERE historyHideAt IS NOT NULL").length).toBe(0);
    expect(查("SELECT 1 FROM ProjectNodeLog WHERE userId = 'system'").length).toBe(0);
    expect(汇().map((x) => x.完成).sort()).toEqual([false, true]);
    const r3 = 撤("c");
    expect(r3.status).toBe(1);
    expect(r3.stdout).toContain("已经撤回过");
  });

  it("分段写时段间有项目被改了 phase：该项目被跳过（超过 --允许跳过 则停）", () => {
    const d = new DatabaseSync(库);
    // 写 p1 时顺手把还没写到的 p6 改成商机阶段（模拟段间被人动过）
    d.exec("CREATE TRIGGER 动 AFTER UPDATE OF historyHideAt ON Project WHEN NEW.id = 'p1' BEGIN UPDATE Project SET phase = '商机' WHERE id = 'p6'; END");
    d.close();
    const 停r = 写("--分段", "1");
    expect(停r.status).toBe(1);
    expect(停r.stdout).toContain("超过 --允许跳过 0");
    expect(查("SELECT 1 FROM Project WHERE id = 'p6' AND historyHideAt IS NOT NULL").length).toBe(0);
    // 换个库、允许跳 1：p6 被跳过，其余照写
    const 库2 = path.join(目录, `ph${序}.db`);
    copyFileSync(基库, 库2);
    const d2 = new DatabaseSync(库2);
    d2.exec("CREATE TRIGGER 动 AFTER UPDATE OF historyHideAt ON Project WHEN NEW.id = 'p1' BEGIN UPDATE Project SET phase = '商机' WHERE id = 'p6'; END");
    d2.close();
    const r = 跑(库2, "--expect", "6", "--不动名单", 名单, "--基准", String(Date.now()), "--备份", path.join(目录, `bph${序}.db`), "--log", path.join(目录, `lph${序}.jsonl`), "--分段", "1", "--允许跳过", "1");
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("跳过 1 个）");
    expect(查("SELECT id FROM Project WHERE historyHideAt IS NOT NULL ORDER BY id", 库2).map((x) => x.id)).toEqual(["p1", "p2", "p3", "p4", "p5"]);
  });

  it("--限 按客户截断：同一位客户的项目全部进本批；写完再算一遍显示剩余总数", () => {
    const d = new DatabaseSync(库);
    for (const id of ["p1b", "p1c"]) d.prepare("INSERT INTO Project (id, customerId, ownerId, phase, node, pooledAt, source, importBatch) VALUES (?, 'c1', '', '线索', '潜客培育', 1, 'history-analysis', ?)").run(id, 批);
    d.prepare("INSERT INTO Project (id, customerId, ownerId, phase, node, pooledAt, source, importBatch) VALUES ('p2b', 'c2', '', '线索', '潜客培育', 1, 'history-analysis', ?)").run(批); // c1 三个、c2 两个，共 5 个
    d.close();
    const dry = 跑(库, "--dry", "--不动名单", 名单, "--限", "2");
    expect(dry.status).toBe(0);
    expect(dry.stdout).toContain("待写 3 个（--限 2，同一位客户的项目一并带上后的实数；限前 9）");
    const r = 跑(库, "--expect", "3", "--不动名单", 名单, "--基准", String(Date.now()), "--备份", 备份, "--log", 日志, "--限", "2");
    expect(r.status).toBe(0);
    expect(查("SELECT id FROM Project WHERE historyHideAt IS NOT NULL ORDER BY id").map((x) => x.id)).toEqual(["p1", "p1b", "p1c"]);
    expect(r.stdout).toContain("再算一遍待写：6（剩余总数");
  });

  it("库里缺列：退出码 1，备份之前就退", () => {
    const d = new DatabaseSync(库);
    d.exec("ALTER TABLE Project DROP COLUMN historyHideAt");
    d.close();
    const r = 写();
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("Project.historyHideAt");
    expect(existsSync(备份)).toBe(false);
  });

  it("空跑后有人补跟进 / 客户被领走 / 项目被分配：真写逐行复核跳过并记入跳过清单", () => {
    const 表 = path.join(目录, `plan${序}.csv`);
    const dry = 跑(库, "--dry", "--不动名单", 名单, "--列表", 表);
    expect(dry.status).toBe(0);
    const 基准 = /基准时刻=(\d+)/.exec(dry.stdout)![1];
    const d = new DatabaseSync(库);
    // 1. p1 的客户 c1 在空跑之后补了跟进（lastFollowAt 晚于空跑基准时刻）
    d.prepare("UPDATE Customer SET lastFollowAt = ? WHERE id = 'c1'").run(Number(基准) + 5000);
    // 2. p2 的客户 c2 被领走（移出 CustomerPool）
    d.exec("DELETE FROM CustomerPool WHERE customerId = 'c2'");
    // 3. p3 被分配了负责人（Project.ownerId 非空）
    d.exec("UPDATE Project SET ownerId = 'u-9' WHERE id = 'p3'");
    d.close();

    const r = 跑(库, "--expect", "6", "--不动名单", 名单, "--待写名单", 表, "--基准", 基准, "--允许跳过", "3", "--备份", 备份, "--log", 日志);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("跳过 3 个");
    expect(r.stdout).toContain("lastFollowAt 晚于基准时刻");
    expect(r.stdout).toContain("CustomerPool 无行");
    expect(r.stdout).toContain("项目已有负责人");
    // 只有 p4, p5, p6 被写入，p1/p2/p3 未动
    expect(查<{ id: string }>("SELECT id FROM Project WHERE historyHideAt IS NOT NULL ORDER BY id").map((x) => x.id)).toEqual(["p4", "p5", "p6"]);
    expect(查("SELECT 1 FROM Project WHERE id IN ('p1','p2','p3') AND (historyHideAt IS NOT NULL OR result IS NOT NULL)").length).toBe(1); // 仅 p3 原已结
    expect(查<{ result: string | null }>("SELECT result FROM Project WHERE id = 'p1'")[0].result).toBeNull();
    // 逐行日志里含 3 条跳过记录与汇总跳过清单
    const 行们 = readFileSync(日志, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    const 跳过行 = 行们.filter((o) => o.类 === "跳过");
    expect(跳过行.map((o) => o.项目id)).toEqual(["p1", "p2", "p3"]);
    const 完成 = 行们.find((o) => o.类 === "完成");
    expect(完成.写了).toBe(3);
    expect(完成.跳过清单).toHaveLength(3);
  });

  it("跳过与停下分开：--允许跳过 0 时客户三条件正常跳过写完其余行；项目状态被动过则停批并退回当段", () => {
    // ① --允许跳过 0 + 客户三条件（补跟进/离池/有负责人）→ 正常写完其余行并记跳过清单
    const 表 = path.join(目录, `split-${序}.csv`);
    const dry = 跑(库, "--dry", "--不动名单", 名单, "--列表", 表);
    expect(dry.status).toBe(0);
    const 基准 = /基准时刻=(\d+)/.exec(dry.stdout)![1];
    const d1 = new DatabaseSync(库);
    d1.prepare("UPDATE Customer SET lastFollowAt = ? WHERE id = 'c1'").run(Number(基准) + 5000);
    d1.exec("DELETE FROM CustomerPool WHERE customerId = 'c2'");
    d1.exec("UPDATE Project SET ownerId = 'u-9' WHERE id = 'p3'");
    d1.close();

    const r1 = 跑(库, "--expect", "6", "--不动名单", 名单, "--待写名单", 表, "--基准", 基准, "--允许跳过", "0", "--备份", 备份, "--log", 日志);
    expect(r1.status).toBe(0);
    expect(r1.stdout).toContain("跳过 3 个");
    expect(查<{ id: string }>("SELECT id FROM Project WHERE historyHideAt IS NOT NULL ORDER BY id").map((x) => x.id)).toEqual(["p4", "p5", "p6"]);
    const 完成1 = readFileSync(日志, "utf8").trim().split("\n").map((l) => JSON.parse(l)).find((o) => o.类 === "完成");
    expect(完成1.写了).toBe(3);
    expect(完成1.跳过清单).toHaveLength(3);
    expect(完成1.跳过清单.every((x: { 预期: boolean }) => x.预期 === true)).toBe(true);

    // ② 项目状态被动过 + --允许跳过 0 + --分段 2：第 1 段（p1,p2）提交，第 2 段（p3 已写后 p4 被触发器改了 phase）整段回滚
    const 库2 = path.join(目录, `seg-rb-${序}.db`);
    copyFileSync(基库, 库2);
    const d2 = new DatabaseSync(库2);
    d2.exec("CREATE TRIGGER 改p4 AFTER UPDATE OF historyHideAt ON Project WHEN NEW.id = 'p3' BEGIN UPDATE Project SET phase = '线索', result = NULL WHERE id = 'p4'; END");
    d2.close();
    const r2 = 跑(库2, "--expect", "6", "--不动名单", 名单, "--基准", String(Date.now()), "--分段", "2", "--允许跳过", "0", "--备份", path.join(目录, `bsr-${序}.db`), "--log", path.join(目录, `lsr-${序}.jsonl`));
    expect(r2.status).toBe(1);
    expect(r2.stdout).toContain("本段已回滚");
    expect(r2.stdout).toContain("超过 --允许跳过 0");
    // 第 1 段（p1, p2）已提交，第 2 段（p3, p4）全部退回
    expect(查<{ id: string }>("SELECT id FROM Project WHERE historyHideAt IS NOT NULL ORDER BY id", 库2).map((x) => x.id)).toEqual(["p1", "p2"]);
    expect(查<{ result: string | null }>("SELECT result FROM Project WHERE id = 'p3'", 库2)[0].result).toBe("线索流失");
    expect(查("SELECT projectId FROM ProjectNodeLog WHERE userId = 'system' ORDER BY projectId", 库2).map((x) => x.projectId)).toEqual(["p1", "p2"]);
  });

  it("--待写名单 混进不动名单客户 / 别批次 / 非 history-analysis 项目：整批停下不写", () => {
    // 1. 混进不动名单客户（p10 -> 客户 NO.10 在不动名单里）
    const csv不动 = path.join(目录, `bad-nodone-${序}.csv`);
    writeFileSync(csv不动, "客户编号,项目编号,类\n1,p1,线索进行中\n10,p10,线索进行中\n");
    const r1 = 跑(库, "--expect", "1", "--不动名单", 名单, "--待写名单", csv不动, "--基准", String(Date.now()), "--备份", 备份, "--log", 日志);
    expect(r1.status).toBe(1);
    expect(r1.stdout).toContain("不动名单客户");
    expect(existsSync(备份)).toBe(false);
    expect(查("SELECT 1 FROM Project WHERE historyHideAt IS NOT NULL").length).toBe(0);

    // 2. 混进别批次项目（p14 importBatch = 'other'）
    const csv别批 = path.join(目录, `bad-batch-${序}.csv`);
    writeFileSync(csv别批, "客户编号,项目编号,类\n1,p1,线索进行中\n14,p14,线索进行中\n");
    const r2 = 跑(库, "--expect", "1", "--不动名单", 名单, "--待写名单", csv别批, "--基准", String(Date.now()), "--备份", path.join(目录, `b2-${序}.db`), "--log", path.join(目录, `l2-${序}.jsonl`));
    expect(r2.status).toBe(1);
    expect(r2.stdout).toContain("不符合批次/来源/状态要求");
    expect(查("SELECT 1 FROM Project WHERE historyHideAt IS NOT NULL").length).toBe(0);

    // 3. 混进非 history-analysis 项目
    const d = new DatabaseSync(库);
    d.prepare("INSERT INTO Project (id, customerId, ownerId, phase, node, pooledAt, source, importBatch) VALUES ('p-manual', 'c1', '', '线索', '潜客培育', 1, 'manual', ?)").run(批);
    d.close();
    const csv非历史 = path.join(目录, `bad-src-${序}.csv`);
    writeFileSync(csv非历史, "客户编号,项目编号,类\n1,p1,线索进行中\n1,p-manual,线索进行中\n");
    const r3 = 跑(库, "--expect", "1", "--不动名单", 名单, "--待写名单", csv非历史, "--基准", String(Date.now()), "--备份", path.join(目录, `b3-${序}.db`), "--log", path.join(目录, `l3-${序}.jsonl`));
    expect(r3.status).toBe(1);
    expect(r3.stdout).toContain("不符合批次/来源/状态要求");
    expect(查("SELECT 1 FROM Project WHERE historyHideAt IS NOT NULL").length).toBe(0);
  });

  it("--待写名单 里项目的来源或批次为 NULL：整批停下不写（NULL 安全比较）", () => {
    const d = new DatabaseSync(库);
    d.exec("UPDATE Project SET importBatch = NULL WHERE id = 'p1'; UPDATE Project SET source = NULL WHERE id = 'p2'");
    d.close();
    for (const 项 of ["p1", "p2"]) {
      const csv = path.join(目录, `null-${项}-${序}.csv`);
      writeFileSync(csv, `客户编号,项目编号,类\n${项.slice(1)},${项},线索进行中\n`);
      const r = 跑(库, "--expect", "1", "--不动名单", 名单, "--待写名单", csv, "--基准", String(Date.now()), "--备份", path.join(目录, `bn-${项}-${序}.db`), "--log", path.join(目录, `ln-${项}-${序}.jsonl`));
      expect(r.status).toBe(1);
      expect(r.stdout).toContain("不符合批次/来源/状态要求");
    }
    expect(查("SELECT 1 FROM Project WHERE historyHideAt IS NOT NULL").length).toBe(0);
  });

  it("空跑后项目被改成线索流失：真写时类别和名单「类」列对不上，记成意外跳过并按 --允许跳过 停批", () => {
    const 表 = path.join(目录, `cls-${序}.csv`);
    const dry = 跑(库, "--dry", "--不动名单", 名单, "--列表", 表);
    expect(dry.status).toBe(0);
    expect(readFileSync(表, "utf8")).toContain("p1,线索进行中");
    const 基准 = /基准时刻=(\d+)/.exec(dry.stdout)![1];
    const d = new DatabaseSync(库);
    d.prepare("UPDATE Project SET result = '线索流失', closedAt = ? WHERE id = 'p1'").run(Number(基准) - 1000);
    d.close();
    const r = 跑(库, "--expect", "6", "--不动名单", 名单, "--待写名单", 表, "--基准", 基准, "--允许跳过", "0", "--备份", 备份, "--log", 日志);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("项目类别与待写名单不符");
    expect(r.stdout).toContain("超过 --允许跳过 0");
    expect(查("SELECT 1 FROM Project WHERE historyHideAt IS NOT NULL").length).toBe(0);
    // 允许跳过 1：只这一行被跳过，其余照写
    const 库b = path.join(目录, `cls-b-${序}.db`);
    copyFileSync(基库, 库b);
    const d2 = new DatabaseSync(库b);
    d2.prepare("UPDATE Project SET result = '线索流失', closedAt = ? WHERE id = 'p1'").run(Number(基准) - 1000);
    d2.close();
    const r2 = 跑(库b, "--expect", "6", "--不动名单", 名单, "--待写名单", 表, "--基准", 基准, "--允许跳过", "1", "--备份", path.join(目录, `cls-bak-${序}.db`), "--log", path.join(目录, `cls-${序}.jsonl`));
    expect(r2.status).toBe(0);
    expect(查<{ id: string }>("SELECT id FROM Project WHERE historyHideAt IS NOT NULL ORDER BY id", 库b).map((x) => x.id)).toEqual(["p2", "p3", "p4", "p5", "p6"]);
  });

  it("--log 文件已存在：退出码 2，什么都不写", () => {
    writeFileSync(日志, "旧\n");
    const r = 写();
    expect(r.status).toBe(2);
    expect(existsSync(备份)).toBe(false);
    expect(readFileSync(日志, "utf8")).toBe("旧\n");
  });

  it("真写缺 --基准：退出码 2；不带 --待写名单 时按 --基准 过滤", () => {
    // 1. 缺 --基准 返回 exit 2
    const noBase = 跑(库, "--expect", "6", "--不动名单", 名单, "--备份", 备份, "--log", 日志);
    expect(noBase.status).toBe(2);
    expect(noBase.stderr).toContain("--基准");
    expect(existsSync(备份)).toBe(false);

    // 2. 不带 --待写名单 时，选() 按 --基准 过滤（基准后补过跟进的客户被排除）
    const dry = 跑(库, "--dry", "--不动名单", 名单);
    expect(dry.status).toBe(0);
    const 基准 = Number(/基准时刻=(\d+)/.exec(dry.stdout)![1]);
    const d = new DatabaseSync(库);
    d.prepare("UPDATE Customer SET lastFollowAt = ? WHERE id = 'c1'").run(基准 + 5000);
    d.close();

    const r = 跑(库, "--expect", "5", "--不动名单", 名单, "--基准", String(基准), "--备份", 备份, "--log", 日志);
    expect(r.status).toBe(0);
    expect(查<{ id: string }>("SELECT id FROM Project WHERE historyHideAt IS NOT NULL ORDER BY id").map((x) => x.id)).toEqual(["p2", "p3", "p4", "p5", "p6"]);
    expect(查<{ historyHideAt: number | null }>("SELECT historyHideAt FROM Project WHERE id = 'p1'")[0].historyHideAt).toBeNull();
  });

  it("参数不认识 / 写库缺必填：退出码 2，不打开库", () => {
    expect(跑(库, "--wat").status).toBe(2);
    expect(跑(库, "--expect", "6").status).toBe(2);
    expect(跑(库, "--撤回", "bad", "--读日志", "x").status).toBe(2);
    expect(spawnSync(process.execPath, ["--no-warnings", cjs, 库, "--expect", "6", "--不动名单", 名单, "--基准", String(Date.now()), "--备份", 备份, "--log", 日志], { encoding: "utf8", env: { ...process.env, CONFIRM: "" } }).status).toBe(2);
  });
});
