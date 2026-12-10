/**
 * T-0221 迁移脚本（scripts/ent-t0221-contact-kinds.ts）：联系方式类型去掉 WhatsApp、Telegram 后的老号码迁移。
 *   - 命令行守门：不认识的参数 / 缺 --basis / 写不带 CONFIRM、不带 --expect 一律退出码 2、什么都不写
 *   - WhatsApp：同客户已有手机号相同的去重；同客户两条同号只留一条；其余转手机号；格式过不了的照转、只标
 *   - Telegram：转备注（联系人备注 / 客户备注）后删行；备注已有同一句不重复追加
 *   - 字典 WhatsApp、Telegram 两项停用；沟通记录里的 WhatsApp 方式、外贸档案不动
 *   - 空跑只读；--expect 不一致整批不写；写后再跑 = 0 行（可重复）；每改一行一条带前缀的 AuditLog
 * 库是临时目录里只建脚本用到的几张表的 SQLite（空库 / 夹具），不碰测试库、不带真实数据
 * 路径写全（scripts/ci/related-tests.mjs 按路径选用例）：scripts/ent-t0221-contact-kinds.ts、scripts/ent-batch-audit-prefix.ts
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { 认出备注里的号码 } from "../src/lib/enterprise/remark-numbers";

const ROOT = path.resolve(__dirname, "..");
let 目录 = "", 包 = "", 库 = "";
const 必带 = ["--basis", "E-999", "--操作人", "u-op"];
/** 夹具算出来的：去重 3、转手机 3、Telegram 2 */
const 期望 = ["--expect", "3/3/2"];

beforeAll(async () => {
  目录 = mkdtempSync(path.join(tmpdir(), "ent-t0221-"));
  await build({
    entryPoints: [path.join(ROOT, "scripts/ent-t0221-contact-kinds.ts")], bundle: true, platform: "node", format: "cjs", target: "node22",
    outfile: path.join(目录, "t0221.cjs"), alias: { "@": path.join(ROOT, "src") }, logLevel: "silent",
  });
  包 = path.join(目录, "t0221.cjs");
});
afterAll(() => { if (目录) rmSync(目录, { recursive: true, force: true }); });

/**
 * 客户 c1（电话 13800000001）：联系人 k1（电话 13800000002，备注 "老备注"）
 *   m1 whatsapp 138 0000 0001（同客户电话相同 → 去重）；m2 whatsapp 13800000002（同联系人电话相同 → 去重）
 *   m3 whatsapp +44 7911 123456（挂 k1，转手机）；m4 whatsapp +44 7911 123456（同客户同号第二条 → 去重）
 *   m5 phone 子表手机 13800000009；m6 telegram @demo_user（挂 k1 → 联系人备注）
 * 客户 c2（没有电话）：m7 whatsapp 447911000111（没带 +，国外号验不过 → 照转、标格式）；m8 whatsapp 13900000003（转手机）
 *   m9 telegram @acct_two（没挂联系人 → 客户备注，备注已有这一句：不重复追加）
 * 沟通 f1 方式 WHATSAPP、外贸档案 x1 whatsapp 格：都不动
 */
beforeEach(() => {
  库 = path.join(目录, `t-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
  const db = new DatabaseSync(库);
  db.exec(`
    CREATE TABLE User (id TEXT PRIMARY KEY, name TEXT);
    CREATE TABLE Customer (id TEXT PRIMARY KEY, customerNo INTEGER, phone TEXT, remark TEXT, updatedAt INTEGER, deletedAt INTEGER);
    CREATE TABLE Contact (id TEXT PRIMARY KEY, customerId TEXT, phone TEXT, remark TEXT, updatedAt INTEGER, deletedAt INTEGER);
    CREATE TABLE ContactMethod (id TEXT PRIMARY KEY, customerId TEXT NOT NULL, contactId TEXT, kind TEXT NOT NULL, value TEXT NOT NULL, numberKey TEXT NOT NULL,
      formatStatus TEXT NOT NULL DEFAULT 'ok', region TEXT, createdAt INTEGER NOT NULL);
    CREATE TABLE EntDictItem (id TEXT PRIMARY KEY, kind TEXT, name TEXT, sort INTEGER, active BOOLEAN NOT NULL DEFAULT 1);
    CREATE TABLE AuditLog (id TEXT PRIMARY KEY, at INTEGER, userId TEXT, userName TEXT, action TEXT, entity TEXT, entityId TEXT, summary TEXT, detail TEXT);
    CREATE TABLE FollowUp (id TEXT PRIMARY KEY, type TEXT);
    CREATE TABLE CustomerExtra (customerId TEXT PRIMARY KEY, whatsapp TEXT);
    INSERT INTO User VALUES ('u-op', '执行账号');
    INSERT INTO Customer VALUES ('c1', 101, '13800000001', NULL, 5, NULL), ('c2', 102, NULL, 'Telegram：@acct_two', 6, NULL);
    INSERT INTO Contact VALUES ('k1', 'c1', '13800000002', '老备注', 7, NULL);
    INSERT INTO ContactMethod VALUES
      ('m1', 'c1', NULL, 'whatsapp', '138 0000 0001', '13800000001', 'ok', NULL, 1),
      ('m2', 'c1', 'k1', 'whatsapp', '13800000002', '13800000002', 'ok', NULL, 2),
      ('m3', 'c1', 'k1', 'whatsapp', '+44 7911 123456', '447911123456', 'ok', NULL, 3),
      ('m4', 'c1', NULL, 'whatsapp', '+44 7911 123456', '447911123456', 'ok', NULL, 4),
      ('m5', 'c1', 'k1', 'phone', '13800000009', '13800000009', 'ok', NULL, 5),
      ('m6', 'c1', 'k1', 'telegram', '@demo_user', 'demo_user', 'ok', NULL, 6),
      ('m7', 'c2', NULL, 'whatsapp', '447911000111', '447911000111', 'ok', NULL, 7),
      ('m8', 'c2', NULL, 'whatsapp', '13900000003', '13900000003', 'ok', NULL, 8),
      ('m9', 'c2', NULL, 'telegram', '@acct_two', 'acct_two', 'ok', NULL, 9);
    INSERT INTO EntDictItem VALUES ('dict-contactKind-0', 'contactKind', '手机', 0, 1), ('dict-contactKind-4', 'contactKind', 'WhatsApp', 4, 1),
      ('dict-contactKind-7', 'contactKind', 'Telegram', 7, 1);
    INSERT INTO FollowUp VALUES ('f1', 'WHATSAPP');
    INSERT INTO CustomerExtra VALUES ('c2', '+1 555 0100');
  `);
  db.close();
});

const 跑 = (参: string[], 写 = false) => {
  const r = spawnSync(process.execPath, ["--no-warnings", 包, ...参], { encoding: "utf8", env: { ...process.env, CONFIRM: 写 ? "yes" : "" }, timeout: 60_000 });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
};
const 读 = <T,>(sql: string) => { const db = new DatabaseSync(库); try { return db.prepare(sql).all() as T[]; } finally { db.close(); } };
const 样子 = () => JSON.stringify(["ContactMethod", "Contact", "Customer", "EntDictItem", "AuditLog", "FollowUp", "CustomerExtra"].map((t) => 读(`SELECT * FROM "${t}" ORDER BY rowid`)));

describe("命令行守门：退出码 2、什么都不写", () => {
  it.each([
    ["拼错的模式", ["--dry-runn"]],
    ["不是空跑也不是写", []],
    ["缺 --expect 的写", ["--write"]],
    ["--expect 格式不对", ["--write", "--expect", "3/3"]],
  ])("%s", (_名, 参) => {
    const 前 = 样子();
    const r = 跑([库, ...参, ...必带], true);
    expect(r.code, r.out).toBe(2);
    expect(样子()).toBe(前);
  });
  it("缺 --basis / --操作人、写不带 CONFIRM", () => {
    expect(跑([库, "--dry-run", "--操作人", "u-op"]).code).toBe(2);
    expect(跑([库, "--dry-run", "--basis", "E-999"]).code).toBe(2);
    expect(跑([库, "--write", ...期望, ...必带]).code).toBe(2);
    expect(读("SELECT id FROM ContactMethod")).toHaveLength(9);
  });
});

describe("空跑 / 写 / 再跑", () => {
  it("空跑只读、报数（--dry 同义）", () => {
    const 前 = 样子();
    for (const 开关 of ["--dry-run", "--dry"]) {
      const r = 跑([库, 开关, ...必带]);
      expect(r.code, r.out).toBe(0);
      expect(r.out).toContain("汇总：WhatsApp 去重 3 条（其中同客户已有手机号 2），转手机号 3 条（其中格式未过 1），Telegram 转备注 2 条；涉及客户 2 家；字典项停用 2 个");
      expect(r.out).toContain("写入时带：--expect 3/3/2");
      expect(r.out).not.toContain("demo_user");
    }
    expect(样子()).toBe(前);
  });

  it("按原因出数：已有手机号（含仅变体）/ 同客户同号只留一条；撞别家只报不拦；软删联系人的号不算已有", () => {
    const db = new DatabaseSync(库);
    db.exec(`
      INSERT INTO Customer VALUES ('c3', 103, NULL, NULL, 8, NULL);
      INSERT INTO Contact VALUES ('k3', 'c3', '13700000001', NULL, 9, 1);
      INSERT INTO ContactMethod VALUES
        ('m10', 'c3', NULL, 'whatsapp', '13700000001', '13700000001', 'ok', NULL, 10),
        ('m11', 'c3', NULL, 'whatsapp', '13700000002', '13700000002', 'ok', NULL, 11),
        ('m15', 'c3', NULL, 'phone', '8613700000002', '8613700000002', 'ok', NULL, 15),
        ('m12', 'c3', 'k3', 'phone', '13700000003', '13700000003', 'ok', NULL, 12),
        ('m13', 'c3', NULL, 'whatsapp', '13700000003', '13700000003', 'ok', NULL, 13),
        ('m14', 'c3', NULL, 'whatsapp', '13800000001', '13800000001', 'ok', NULL, 14);
    `);
    db.close();
    const r = 跑([库, "--dry-run", ...必带]);
    expect(r.code, r.out).toBe(0);
    // 新增：m10（软删联系人 k3 的号 → 转手机）、m11（子表老行键带 86、WhatsApp 不带 → 仅变体去重）、m13（挂已删 k3 的子表手机不算 → 转手机）、m14（转手机且撞 c1 的电话）
    expect(r.out).toContain("汇总：WhatsApp 去重 4 条（其中同客户已有手机号 3），转手机号 6 条");
    expect(r.out).toContain("去重分原因：同客户已有手机号 3（其中仅靠带不带 86 的号键变体认成同号 1）；同客户另一条 WhatsApp 同号只留一条 1");
    expect(r.out).toContain("转成手机号后与别的客户手机号相同 1 条");
  });

  it("--expect 不一致：整批不写、退出码 1", () => {
    const 前 = 样子();
    const r = 跑([库, "--write", "--expect", "9/9/9", ...必带], true);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("已回滚，库不变");
    expect(样子()).toBe(前);
  });

  it("写：去重、转手机、转备注、字典停用；沟通方式 / 外贸档案 / updatedAt 不动；再跑 0 行", () => {
    const 写 = 跑([库, "--write", ...期望, ...必带], true);
    expect(写.code, 写.out).toBe(0);
    const 方式 = Object.fromEntries(读<{ id: string; kind: string; value: string; numberKey: string; formatStatus: string; region: string | null }>("SELECT * FROM ContactMethod").map((r) => [r.id, r]));
    expect(Object.keys(方式).sort()).toEqual(["m3", "m5", "m7", "m8"]);
    expect(方式.m3).toMatchObject({ kind: "phone", value: "+447911123456", numberKey: "447911123456", formatStatus: "ok" });
    expect(方式.m3.region).toBeTruthy();
    expect(方式.m7).toMatchObject({ kind: "phone", value: "447911000111", numberKey: "447911000111" });
    expect(方式.m7.formatStatus).not.toBe("ok");
    expect(方式.m8).toMatchObject({ kind: "phone", value: "13900000003", numberKey: "13900000003", formatStatus: "ok" });
    expect(读("SELECT remark, updatedAt FROM Contact")).toEqual([{ remark: "老备注；Telegram：@demo_user", updatedAt: 7 }]);
    expect(读("SELECT remark, updatedAt FROM Customer ORDER BY id")).toEqual([{ remark: null, updatedAt: 5 }, { remark: "Telegram：@acct_two", updatedAt: 6 }]);
    expect(读("SELECT id, active FROM EntDictItem ORDER BY id")).toEqual([{ id: "dict-contactKind-0", active: 1 }, { id: "dict-contactKind-4", active: 0 }, { id: "dict-contactKind-7", active: 0 }]);
    expect(读("SELECT type FROM FollowUp")).toEqual([{ type: "WHATSAPP" }]);
    expect(读("SELECT whatsapp FROM CustomerExtra")).toEqual([{ whatsapp: "+1 555 0100" }]);
    // 日志：3 去重 + 3 转手机 + 2 Telegram 删行 + 1 联系人备注 + 2 字典 = 11（c2 备注已有同一句，不写备注、不记）
    const 日志 = 读<{ summary: string; detail: string; userId: string }>("SELECT * FROM AuditLog");
    expect(日志).toHaveLength(11);
    for (const l of 日志) { expect(l.userId).toBe("u-op"); expect(l.summary.startsWith("[批次 t0221-")).toBe(true); expect(JSON.parse(l.detail).旧 ?? JSON.parse(l.detail).新).toBeTruthy(); }
    // 再跑：没有可迁的
    const 再 = 跑([库, "--dry-run", ...必带]);
    expect(再.out).toContain("WhatsApp 去重 0 条（其中同客户已有手机号 0），转手机号 0 条（其中格式未过 0），Telegram 转备注 0 条；涉及客户 0 家；字典项停用 0 个");
    const 再写 = 跑([库, "--write", "--expect", "0/0/0", ...必带], true);
    expect(再写.code, 再写.out).toBe(0);
    expect(读("SELECT id FROM AuditLog")).toHaveLength(11);
  });
});

describe("Telegram 写进备注后不会被当成号码", () => {
  it("纯数字账号带「Telegram：」前缀：备注里认号码的函数不认、原样留", () => {
    const 备注 = "老备注；Telegram：123456789";
    expect(认出备注里的号码(备注)).toEqual({ 号们: [], 剩: 备注 });
    expect(认出备注里的号码("Telegram：13800000001")).toEqual({ 号们: [], 剩: "Telegram：13800000001" });
  });
});
