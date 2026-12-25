/**
 * 老订单签约日期回填脚本（T-0504）：scripts/ent-sign-date-backfill.ts、scripts/ent-sign-date-parse.ts、scripts/ent-batch-audit-prefix.ts。
 * 只补空、可撤、重跑不重写；只写批准名单里的；拿不准的归「要人看」；不动 updatedAt；日志没有名字和备注。
 * 库是临时目录里现建的 SQLite，数据都是编的；时钟固定（子进程用 --require 换掉 Date），日期都从这个时钟往前推，不写死日历日期。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { 认备注, type 界限 } from "../scripts/ent-sign-date-parse";
import { 北京日 } from "./helpers/beijing-date";

const 天 = 864e5;
const 钟 = 20_000 * 天 + 4 * 3600e3; // 北京正午
/** 时钟往前 n 天的北京日 */
const 日 = (n: number) => 北京日(new Date(钟 - n * 天));
const 零点 = (n: number) => 钟 - n * 天 - 12 * 3600e3;

describe("认备注", () => {
  const 界: 界限 = { 现在: new Date(钟), 建单: new Date(钟 - 100 * 天), 结清: [new Date(钟 - 90 * 天), null], 业务起始: new Date(钟 - 3000 * 天) };
  const 认 = (t: string | null, 另: Partial<界限> = {}) => { const r = 认备注(t, { ...界, ...另 }); return r.类 === "可补" ? r.日 : r.类; };
  const [y, m, d] = 日(120).split("-");
  it("标签后面的完整日期，几种写法都认；存成北京那天 0 点", () => {
    for (const t of [`签订日期：${日(120)}`, `签订日期:${y}/${+m}/${+d}`, `合同一\n签订日期：${y}年${+m}月${+d}日\n说明`, `签约日期 ${y}.${m}.${d}`, `签订日期：${日(120)} 10:30`, `签订日期：${日(120)}；签订日期：${日(120)}`, `签订日期：${日(120)}\n5台设备`]) expect(认(t), t).toBe(日(120));
    const r = 认备注(`签订日期：${日(120)}`, 界);
    expect(r.类 === "可补" && r.值.getTime()).toBe(零点(120));
  });
  it("拿不准的一律不写，各归各类", () => {
    const 表: [string | null, string][] = [
      [null, "备注空"], [" \n", "备注空"], ["编的说明", "没写签订日期"], [`交货 ${日(120)}`, "没写是签订日期"],
      [`签订日期：${+m}月${+d}日`, "缺年份"], [`签订日期：${y.slice(2)}-${m}-${d}`, "缺年份"], [`签订日期：${y}-${m}`, "写不全"], ["签订日期：待定", "写不全"],
      [`签订日期：${日(120)} 交货日期：${日(110)}`, "多个日期"], [`签订日期：${日(120)}\n签订日期：待定`, "多个日期"], [`签订日期：${日(120)}至${日(119)}`, "多个日期"],
      [`签订日期：${y}-02-30`, "日期不存在"], [`签订日期：${y}-13-01`, "日期不存在"], [`签订日期：${日(120)}-001`, "写不全"], [`签订日期：${日(120)}8`, "写不全"],
      // 标签和日期只认同一行；年月日写法要带「日」；标签前紧贴别的字的不直接补
      [`签订日期：\n${日(120)} 已付款`, "写不全"], [`签订日期\r\n：${日(120)}`, "写不全"], [`签订日期：${y}-\n${m}-${d}`, "写不全"],
      [`签订日期：${y}年${+m}月 5台设备`, "写不全"], [`签订日期：${y}年${+m}月${+d}`, "写不全"],
      [`签订日期：${日(120)} 交货${y}年${+m}月 5号`, "多个日期"],
      [`预计签订日期：${日(120)}`, "标签前有别的字"], [`补充协议签订日期：${日(120)}`, "标签前有别的字"], [`签订日期：${日(120)}，重签订日期：${日(120)}`, "标签前有别的字"],
    ];
    for (const [t, 类] of 表) expect(认(t), String(t)).toBe(类);
  });
  it("界限两侧：今天 / 结清日 / 业务起始日当天可以，差一天就要人看；晚于建单可以补，记下晚几天", () => {
    const 宽 = { 建单: new Date(钟 + 10 * 天), 结清: [] };
    expect(认(`签订日期：${日(0)}`, 宽)).toBe(日(0));
    expect(认(`签订日期：${日(-1)}`, 宽)).toBe("晚于今天");
    expect(认(`签订日期：${日(100)}`)).toBe(日(100));
    const 晚 = (n: number) => { const r = 认备注(`签订日期：${日(n)}`, 界); return r.类 === "可补" ? [r.日, r.晚建单天] : r.类; };
    expect([晚(101), 晚(100), 晚(99), 晚(90), 晚(89)]).toEqual([[日(101), 0], [日(100), 0], [日(99), 1], [日(90), 10], "晚于结清"]);
    expect(认(`签订日期：${日(90)}`, { 建单: new Date(钟) })).toBe(日(90));
    expect(认(`签订日期：${日(89)}`, { 建单: new Date(钟) })).toBe("晚于结清");
    expect(认(`签订日期：${日(3000)}`)).toBe(日(3000));
    expect(认(`签订日期：${日(3001)}`)).toBe("早于业务起始");
  });
});

describe("回填脚本", () => {
  let 目录 = "", 包 = "", 钩 = "", 库 = "", 名单 = "", 日志 = "", 备份 = "";
  beforeAll(async () => {
    目录 = mkdtempSync(path.join(tmpdir(), "ent-sign-date-"));
    包 = path.join(目录, "s.cjs");
    await build({ entryPoints: [path.resolve(__dirname, "../scripts/ent-sign-date-backfill.ts")], bundle: true, platform: "node", format: "cjs", target: "node22", outfile: 包, logLevel: "silent" });
    钩 = path.join(目录, "hook.cjs");
    writeFileSync(钩, `const 原 = Date, 钟 = Number(process.env.测试钟);
globalThis.Date = class extends 原 { constructor(...a) { if (a.length) super(...a); else super(钟); } static now() { return 钟; } };
const { DatabaseSync } = require("node:sqlite"); const e = DatabaseSync.prototype.exec;
DatabaseSync.prototype.exec = function (s) {
  if (s === "BEGIN IMMEDIATE" && process.env.加锁前改库) { const d = new DatabaseSync(process.env.要改的库); e.call(d, process.env.加锁前改库); d.close(); }
  if (s === "COMMIT" && process.env.提交前抄日志) { const fs = require("node:fs"), 日 = process.env.提交前抄日志; if (fs.existsSync(日)) fs.copyFileSync(日, 日 + ".提交前"); }
  if (s === "COMMIT" && process.env.提交报错) throw new Error("假的提交失败");
  return e.call(this, s);
};`);
  });
  afterAll(() => { if (目录) rmSync(目录, { recursive: true, force: true }); });

  beforeEach(() => {
    const 台 = mkdtempSync(path.join(目录, "t-"));
    库 = path.join(台, "crm.db"); 名单 = path.join(台, "ids.txt"); 日志 = path.join(台, "w.jsonl"); 备份 = path.join(台, "bak");
    const db = new DatabaseSync(库);
    db.exec(`
      CREATE TABLE Project (id TEXT PRIMARY KEY, customerId TEXT DEFAULT 'c', name TEXT, remark TEXT, phase TEXT, signDate INTEGER, createdAt INTEGER, updatedAt INTEGER, closedAt INTEGER, balanceSettledAt INTEGER, deletedAt INTEGER, pooledAt INTEGER, source TEXT, historyHideAt INTEGER);
      CREATE TABLE Customer (id TEXT PRIMARY KEY, createdAt INTEGER, customerNo TEXT);
      CREATE TABLE ProjectNodeLog (id TEXT, projectId TEXT, kind TEXT, fromPhase TEXT, toPhase TEXT, at INTEGER);
      CREATE TABLE AuditLog (id TEXT PRIMARY KEY, at INTEGER, userId TEXT, userName TEXT, action TEXT, entity TEXT, entityId TEXT, summary TEXT, detail TEXT);`);
    db.prepare("INSERT INTO Customer VALUES ('c', ?, '10086')").run(钟 - 3000 * 天);
    const 插 = db.prepare("INSERT INTO Project (id, name, remark, phase, signDate, createdAt, updatedAt, deletedAt) VALUES (?,'编造客户甲',?,?,?,?,?,?)");
    const 放 = (id: string, 备注: string | null, 阶段 = "订单", 签: number | null = null, 删: number | null = null) => 插.run(id, 备注, 阶段, 签, 钟 - 100 * 天, 777, 删);
    放("p1", `签订日期：${日(120)}`); 放("p2", `编造备注乙 签订日期：${日(130)}`);
    放("p3", `签订日期：${日(140)}`, "订单", 零点(150)); // 已有值
    放("p4", `预计签订日期：${日(120)}`); // 标签前有别的字
    放("p5", null); 放("p6", `签订日期：${日(120)}`, "商机"); 放("p7", `签订日期：${日(120)}`, "订单", null, 5);
    db.close();
  });

  const 跑 = (args: string[], env: Record<string, string> = {}) =>
    spawnSync(process.execPath, ["--require", 钩, 包, 库, ...args], { encoding: "utf8", env: { ...process.env, 测试钟: String(钟), 要改的库: 库, ...env } });
  const 批 = ["--approver", "测试批准人", "--basis", "E-1303"];
  const 查 = (sql: string) => { const d = new DatabaseSync(库); const r = d.prepare(sql).all() as Record<string, unknown>[]; d.close(); return r; };
  const 改库 = (sql: string) => { const d = new DatabaseSync(库); d.exec(sql); d.close(); };
  const 值 = () => Object.fromEntries(查("SELECT id, signDate FROM Project ORDER BY id").map((r) => [r.id, r.signDate]));
  const 指纹 = () => { const r = 跑(["--dry-run", "--ids", 名单]); expect(r.status, r.stdout + r.stderr).toBe(0); return /指纹：(\S+)/.exec(r.stdout)![1]; };
  const 写 = (纹: string, env: Record<string, string> = {}) => 跑(["--write", "--ids", 名单, "--fingerprint", 纹, "--log", 日志, "--backup-dir", 备份, ...批], { CONFIRM: "yes", ...env });
  const 撤 = (哪份 = 日志) => 跑(["--undo", 哪份, "--log", `${哪份}.undo`, "--backup-dir", 备份, ...批], { CONFIRM: "yes" });
  const 出名单 = () => { const r = 跑(["--dry-run", "--list-out", 名单]); expect(r.status, r.stdout + r.stderr).toBe(0); return r; };
  const 原样 = { p1: null, p2: null, p3: 零点(150), p4: null, p5: null, p6: null, p7: null };
  const 写后 = { ...原样, p1: 零点(120), p2: 零点(130) };

  it("空跑只数不写，名单里只有可补的，要人看的注释掉", () => {
    const r = 出名单();
    expect(r.stdout).toContain("订单阶段 5 个：可补 2，要人看 1，备注没登记 1（备注空 1、没写 0），已有值不动 1");
    expect(readFileSync(名单, "utf8")).toBe(`p1\t${日(120)}\t# 客户编号 10086\np2\t${日(130)}\t# 客户编号 10086\n# 要人看\tp4\t客户编号 10086\t标签前有别的字\n`);
    expect(值()).toEqual(原样);
  });

  it("晚于建单的能补，名单里标晚几天，带着标注的名单直接能写", () => {
    改库(`UPDATE Project SET remark = '签订日期：${日(95)}' WHERE id = 'p2'`);
    出名单();
    expect(readFileSync(名单, "utf8")).toContain(`p2\t${日(95)}\t# 客户编号 10086\t晚于建单 5 天\n`);
    expect(写(指纹()).status).toBe(0);
    expect(值()).toEqual({ ...写后, p2: 零点(95) });
  });

  it("没有签订日期的另出一份，写明现在按哪天算；编号不像编号的不带出来", () => {
    改库(`INSERT INTO Project (id, remark, phase, createdAt) VALUES ('p8', '编造备注丙', '订单', ${钟}), ('p9', NULL, '订单', ${钟});
      INSERT INTO ProjectNodeLog VALUES ('l1', 'p8', 'node', '商机', '订单', ${钟 - 20 * 天}), ('l2', 'p8', 'node', '商机', '订单', ${钟 - 30 * 天});
      INSERT INTO Customer VALUES ('c2', ${钟}, '编造客户乙'); UPDATE Project SET customerId = 'c2' WHERE id = 'p9'`);
    const 缺 = `${名单}.missing`;
    const r = 跑(["--dry-run", "--missing-out", 缺]);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toContain("要负责人补 3：现在按进订单那天算 1，两样都没有 2");
    expect(readFileSync(缺, "utf8")).toBe(`# 项目id\t客户编号\t现在按哪天算\np5\t10086\t两样都没有\np8\t10086\t进订单那天 ${日(30)}\np9\t无编号\t两样都没有\n`);
    expect(跑(["--dry-run", "--missing-out", 缺]).status).toBe(2);
  });

  it("不进统计的（历史分析、带历史隐藏标记）不进名单；「仅记录用」推到订单的照常进统计，要进", () => {
    改库(["'record-only', NULL", "'history-analysis', NULL", "NULL, 5"].map((v, i) => `INSERT INTO Project (id, remark, phase, createdAt, source, historyHideAt) VALUES ('x${i}', '签订日期：${日(120)}', '订单', ${钟 - 100 * 天}, ${v});`).join("\n"));
    expect(出名单().stdout).toContain("不写 · 不进统计：2");
    expect(readFileSync(名单, "utf8")).toMatch(/^x0\t(?![\s\S]*x[12])/m);
  });

  it("逐行日志在提交之前就已落盘", () => {
    出名单();
    expect(写(指纹(), { 提交前抄日志: 日志 }).status).toBe(0);
    const 抄 = readFileSync(`${日志}.提交前`, "utf8");
    expect(抄.match(/"操作":"fill"/g)).toHaveLength(2);
    expect(抄).not.toContain('"committed"');
  });

  it("操作日志里有每个项目的 id 和写入日期，每 500 个一条；日志文件丢了，按脚本头上的查法凑出来照样能撤", () => {
    const 插 = Array.from({ length: 499 }, (_, i) => `('q${i}', '签订日期：${日(110)}', '订单', ${钟 - 100 * 天}, 777)`);
    改库(`INSERT INTO Project (id, remark, phase, createdAt, updatedAt) VALUES ${插.join(",")}`);
    出名单();
    expect(写(指纹()).status).toBe(0);
    const 写入 = 查("SELECT detail FROM AuditLog ORDER BY rowid").map((r) => JSON.parse(String(r.detail)).写入 as unknown[]);
    expect(写入.map((x) => x.length)).toEqual([500, 1]);
    expect(写入.flat()).toContainEqual(["p1", 日(120), 零点(120)]);
    const 头 = readFileSync(path.resolve(__dirname, "../scripts/ent-sign-date-backfill.ts"), "utf8");
    const 句 = /SELECT json_object\('批次'[\s\S]*?'<批次>'/.exec(头)![0].replace(/\n \*/g, "\n");
    const 批次 = String(查("SELECT DISTINCT entityId e FROM AuditLog")[0].e);
    rmSync(日志);
    writeFileSync(日志, 查(句.replace("<批次>", 批次)).map((r) => r.行).join("\n"));
    expect(撤().stdout).toContain("清空 501 个，跳过 0 个");
    expect(查("SELECT count(*) n FROM Project WHERE signDate IS NOT NULL")).toEqual([{ n: 1 }]);
  });

  it("写：只补空的，不动 updatedAt，有备份、一条操作日志；输出和日志没有名字、备注", () => {
    出名单();
    const r = 写(指纹());
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(值()).toEqual(写后);
    expect(查("SELECT DISTINCT updatedAt u FROM Project")).toEqual([{ u: 777 }]);
    expect(readdirSync(备份)).toHaveLength(1);
    const 审 = 查("SELECT userId, userName, summary, detail FROM AuditLog");
    expect(审).toHaveLength(1);
    expect(审[0]).toMatchObject({ userId: "system", userName: "Becky（服务方）" });
    expect(审[0].summary).toContain("执行：Becky（服务商）");
    expect(审[0].summary).toContain("依据 E-1303");
    expect(r.stdout + readFileSync(日志, "utf8") + JSON.stringify(审)).not.toMatch(/编造客户|编造备注/);
  });

  it("幂等：旧指纹再写会停，重新空跑可补是 0、再写也不动库；人填过的不覆盖", () => {
    出名单();
    const 纹 = 指纹();
    expect(写(纹).status).toBe(0);
    改库(`UPDATE Project SET signDate = ${零点(125)} WHERE id = 'p2'`);
    expect(写(纹).status).toBe(1);
    const 新纹 = 指纹();
    expect(新纹).toMatch(/^0-/);
    expect(写(新纹).status).toBe(0);
    expect(值()).toEqual({ ...写后, p2: 零点(125) });
    expect(查("SELECT id FROM AuditLog")).toHaveLength(1);
  });

  it("撤：清回空，再撤一次不动；没写过的 p3 不碰", () => {
    出名单(); 写(指纹());
    expect(撤().status).toBe(0);
    expect(值()).toEqual(原样);
    expect(查("SELECT DISTINCT updatedAt u FROM Project")).toEqual([{ u: 777 }]);
    expect(撤().stdout).toContain("清空 0 个，跳过 2 个");
  });

  it("撤：人改过的不清，改走又改回同一天的也不清", () => {
    出名单(); 写(指纹());
    改库(`UPDATE Project SET signDate = ${零点(125)} WHERE id = 'p1'; INSERT INTO AuditLog VALUES ('a', ${钟 + 1}, 'u', 'u', 'update', 'Project', 'p2', '项目「编」签约日期：改过又改回', NULL)`);
    expect(撤().stdout).toContain("清空 0 个，跳过 2 个");
    expect(值()).toEqual({ ...写后, p1: 零点(125) });
  });

  it("只写名单里的；备注认出来的日期和批准的不一样就不写", () => {
    writeFileSync(名单, `p1 ${日(121)}\np2 ${日(130)}\n`);
    expect(写(指纹()).status).toBe(0);
    expect(值()).toEqual({ ...原样, p2: 零点(130) });
  });

  it("加锁前库变了、提交失败：整批回滚；回滚的批次撤不了", () => {
    出名单();
    const 纹 = 指纹();
    const 甲 = 写(纹, { 加锁前改库: `UPDATE Project SET signDate = ${零点(125)} WHERE id = 'p2'` });
    expect(甲.status).toBe(1);
    expect(值()).toEqual({ ...原样, p2: 零点(125) });
    改库("UPDATE Project SET signDate = NULL WHERE id = 'p2'");
    // 期间只是备注里的日期改了，也不能按旧日期写
    expect(写(纹, { 加锁前改库: `UPDATE Project SET remark = '签订日期：${日(131)}' WHERE id = 'p2'` }).status).toBe(1);
    expect(值()).toEqual(原样);
    改库(`UPDATE Project SET remark = '签订日期：${日(130)}' WHERE id = 'p2'`);
    rmSync(日志);
    expect(写(纹, { 提交报错: "1" }).status).toBe(1);
    expect(值()).toEqual(原样);
    expect(查("SELECT id FROM AuditLog")).toHaveLength(0);
    expect(撤().status).toBe(1);
  });

  it("缺 CONFIRM / 指纹 / 批准人 / 名单：退出码 2；表上有触发器就停。都不写", () => {
    出名单();
    const 纹 = 指纹(), 全 = ["--write", "--ids", 名单, "--fingerprint", 纹, ...批];
    expect(跑(全).status).toBe(2);
    for (const 缺 of ["--ids", "--fingerprint", "--approver", "--basis"]) expect(跑(全.filter((_, i) => 全[i] !== 缺 && 全[i - 1] !== 缺), { CONFIRM: "yes" }).status, 缺).toBe(2);
    改库("CREATE TRIGGER t AFTER UPDATE ON Project BEGIN UPDATE Project SET updatedAt = 1 WHERE id = NEW.id; END");
    expect(写(纹).status).toBe(1);
    expect(existsSync(备份)).toBe(false);
    expect(值()).toEqual(原样);
  });
});
