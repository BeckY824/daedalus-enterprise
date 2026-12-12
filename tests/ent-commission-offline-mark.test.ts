/**
 * 存量打标脚本（scripts/ent-commission-offline-mark.ts，E-564）：空跑不写；写前备份、整批一个事务、逐行日志、只动「提成已线下结清」那一列；
 * 已标过 / 已固定提成的跳过；名单里有库里没有的 id 整批不写；撤销只清日志里写过且值还是当时的；坏参数退出码 2。
 * 库是临时目录里只建脚本用到的两张表的 SQLite，不碰测试库；数据都是编的。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const 只读 = (p: string) => new (DatabaseSync as unknown as new (p: string, o: { readOnly: boolean }) => DatabaseSync)(p, { readOnly: true });
const ROOT = path.resolve(__dirname, "..");
let 目录 = "", 包 = "", 库 = "", 名单 = "", 日志 = "", 备份 = "";

beforeAll(async () => {
  目录 = mkdtempSync(path.join(tmpdir(), "ent-offline-mark-"));
  // 路径写全（scripts/ci/related-tests.mjs 按路径引用选用例）：scripts/ent-commission-offline-mark.ts、scripts/ent-batch-audit-prefix.ts
  await build({
    entryPoints: [path.join(ROOT, "scripts/ent-commission-offline-mark.ts")], bundle: true, platform: "node", format: "cjs", target: "node22",
    outfile: path.join(目录, "mark.cjs"), logLevel: "silent",
  });
  包 = path.join(目录, "mark.cjs");
});
afterAll(() => { if (目录) rmSync(目录, { recursive: true, force: true }); });

beforeEach(() => {
  const 序 = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  库 = path.join(目录, `t-${序}.db`);
  名单 = path.join(目录, `ids-${序}.txt`);
  日志 = path.join(目录, `log-${序}.jsonl`);
  备份 = path.join(目录, `bak-${序}`);
  const db = new DatabaseSync(库);
  db.exec(`
    CREATE TABLE Project (id TEXT PRIMARY KEY, name TEXT, amount REAL NOT NULL DEFAULT 0, updatedAt INTEGER NOT NULL, result TEXT, commissionOfflineSettledAt INTEGER, commissionOfflineSettledById TEXT, commissionOfflinePendingAt INTEGER);
    CREATE TABLE EntCommission (projectId TEXT PRIMARY KEY, basePrice REAL, fixedAt INTEGER);
    CREATE TABLE AuditLog (id TEXT PRIMARY KEY, at INTEGER, userId TEXT, userName TEXT, action TEXT, entity TEXT, entityId TEXT, summary TEXT, detail TEXT);
    INSERT INTO Project (id, name, amount, updatedAt) VALUES ('p1','甲',100,111),('p2','乙',200,222),('p3','丙',300,333),('p4','丁',400,444),('p5','戊',500,555);
    UPDATE Project SET commissionOfflineSettledAt = 999 WHERE id = 'p3';
    INSERT INTO EntCommission VALUES ('p4', 10, 888);
    UPDATE Project SET commissionOfflinePendingAt = 777 WHERE id = 'p5';
    INSERT INTO Project (id, name, amount, updatedAt, result) VALUES ('p6','己',600,666,'交付结清'),('p7','庚',700,777,'丢单'),('p8','辛',800,888,'成功交付'),('p9','壬',900,999,'');
  `);
  db.close();
});

// 批准人姓名改成运行参数（名字不进仓库）：用例默认带一个编造的；传 --approver 时按传的来
const 跑 = (args: string[], env: Record<string, string> = {}) =>
  spawnSync(process.execPath, [包, 库, ...args, ...(args.includes("--approver") ? [] : ["--approver", "测试批准人"])], { encoding: "utf8", env: { ...process.env, ...env } });
const 全 = () => { const d = 只读(库); const r = d.prepare("SELECT * FROM Project ORDER BY id").all() as Record<string, unknown>[]; d.close(); return r; };
const 标的 = () => 全().filter((r) => r.commissionOfflineSettledAt != null).map((r) => r.id);
const 写名单 = (ids: string[]) => writeFileSync(名单, `# 注释\n${ids.join("\n")}\n\n`);
const 日志行 = () => readFileSync(日志, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);
const 写 = (ids: string[]) => { 写名单(ids); return 跑(["--ids", 名单, "--write", "--log", 日志, "--backup-dir", 备份], { CONFIRM: "yes" }); };

describe("命令行守门", () => {
  it("缺模式 / 缺名单 / 写不带 CONFIRM / 不认识的参数 / 同时给两个模式：退出码 2，库不变", () => {
    写名单(["p1"]);
    const 前 = 全();
    expect(跑([]).status).toBe(2);
    expect(跑(["--dry-run"]).status).toBe(2);
    expect(跑(["--ids", 名单, "--write"]).status).toBe(2);
    expect(跑(["--ids", 名单, "--dry-run", "--oops"]).status).toBe(2);
    expect(跑(["--ids", 名单, "--dry-run", "--write"], { CONFIRM: "yes" }).status).toBe(2);
    expect(跑(["--undo", 日志]).status).toBe(2);
    // 写库 / 撤销不带 --approver：退出码 2（名字不进仓库，必须运行时传）
    const 缺 = spawnSync(process.execPath, [包, 库, "--ids", 名单, "--write"], { encoding: "utf8", env: { ...process.env, CONFIRM: "yes" } });
    expect(缺.status).toBe(2);
    expect(缺.stderr).toContain("--approver");
    expect(全()).toEqual(前);
  });
});

describe("空跑和写", () => {
  it("空跑：报数、什么都不写、不备份", () => {
    写名单(["p1", "p2", "p3", "p4"]);
    const 前 = 全();
    const r = 跑(["--ids", 名单, "--dry-run", "--log", 日志]);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("将标 2，已标过 1，已固定提成跳过 1，库里找不到 0");
    expect(全()).toEqual(前);
    expect(existsSync(备份)).toBe(false);
  });

  it("写：只标将标的（别的列一格不变）、已标过的时刻不动、已固定的不标；先备份；逐行日志；重复 id 只算一次", () => {
    const 前 = 全();
    const r = 写(["p1", "p2", "p3", "p4", "p1"]);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(标的()).toEqual(["p1", "p2", "p3"]);
    const 后 = 全();
    for (const [i, 行] of 后.entries()) {
      const { commissionOfflineSettledAt: _a, ...余 } = 行;
      const { commissionOfflineSettledAt: _b, ...余前 } = 前[i];
      expect(余).toEqual(余前);
    }
    expect(后.find((x) => x.id === "p3")!.commissionOfflineSettledAt).toBe(999);
    expect(后.find((x) => x.id === "p5")!.commissionOfflineSettledAt).toBeNull();
    const 备份件 = readdirSync(备份);
    expect(备份件).toHaveLength(1);
    const b = 只读(path.join(备份, 备份件[0]));
    expect((b.prepare("SELECT count(*) n FROM Project WHERE commissionOfflineSettledAt IS NOT NULL").get() as { n: number }).n).toBe(1);
    b.close();
    const 行们 = 日志行();
    expect(行们.filter((x) => x.操作 === "mark").map((x) => x.id)).toEqual(["p1", "p2"]);
    expect(行们.filter((x) => x.操作 === "skip").map((x) => [x.id, x.原因])).toEqual(expect.arrayContaining([["p3", "已标过"], ["p4", "已固定"]]));
    expect(行们.find((x) => x.操作 === "summary")).toMatchObject({ 标了: 2, 已标总数: 3 });
  });

  it("名单里有库里没有的 id：整批不写、退出码 1", () => {
    const 前 = 全();
    const r = 写(["p1", "nope"]);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("库里找不到");
    expect(全()).toEqual(前);
    expect(existsSync(备份)).toBe(false);
  });
});

describe("撤销", () => {
  it("往返：写再撤，库回到写前（备份对得上）；只清日志里写过的，别的已标的不动", () => {
    const 前 = 全();
    expect(写(["p1", "p2"]).status).toBe(0);
    expect(标的()).toEqual(["p1", "p2", "p3"]);
    const 撤日志 = path.join(目录, `undo-${Date.now()}.jsonl`);
    const r = 跑(["--undo", 日志, "--log", 撤日志, "--backup-dir", 备份], { CONFIRM: "yes" });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(全()).toEqual(前);
    expect(标的()).toEqual(["p3"]);
    expect(readFileSync(撤日志, "utf8")).toContain('"操作":"undo"');
  });

  it("现在的值不是当时写下的（被改过）：跳过不动、报出来；其余照撤", () => {
    expect(写(["p1", "p2"]).status).toBe(0);
    const d = new DatabaseSync(库);
    d.exec("UPDATE Project SET commissionOfflineSettledAt = 12345 WHERE id = 'p2'");
    d.close();
    const r = 跑(["--undo", 日志, "--log", path.join(目录, `u2-${Date.now()}.jsonl`), "--backup-dir", 备份], { CONFIRM: "yes" });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("清掉 1 个，跳过 1 个");
    expect(标的()).toEqual(["p2", "p3"]);
    expect(全().find((x) => x.id === "p2")!.commissionOfflineSettledAt).toBe(12345);
  });

  it("日志里没有 mark（比如空跑日志）：不撤、退出码 1", () => {
    写名单(["p1"]);
    expect(跑(["--ids", 名单, "--dry-run", "--log", 日志]).status).toBe(0);
    const r = 跑(["--undo", 日志, "--backup-dir", 备份], { CONFIRM: "yes" });
    expect(r.status).toBe(1);
    expect(标的()).toEqual(["p3"]);
  });
});

describe("--mode pending（E-566 待判定）", () => {
  const 待的 = () => 全().filter((r) => r.commissionOfflinePendingAt != null).map((r) => r.id);
  const 写待 = (ids: string[]) => { 写名单(ids); return 跑(["--ids", 名单, "--write", "--mode", "pending", "--log", 日志, "--backup-dir", 备份], { CONFIRM: "yes" }); };

  it("不认识的模式 / 撤销带模式：退出码 2", () => {
    写名单(["p1"]);
    expect(跑(["--ids", 名单, "--dry-run", "--mode", "x"]).status).toBe(2);
    expect(跑(["--undo", 日志, "--mode", "pending"], { CONFIRM: "yes" }).status).toBe(2);
  });

  it("空跑：报数、不写；已线下结清的 / 已固定的 / 已待判定的跳过", () => {
    写名单(["p1", "p2", "p3", "p4", "p5"]);
    const 前 = 全();
    const r = 跑(["--ids", 名单, "--dry-run", "--mode", "pending", "--log", 日志]);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("将标 2，已标过 1，已固定提成跳过 1，库里找不到 0，已有另一种标记跳过 1");
    expect(全()).toEqual(前);
  });

  it("写：只写待判定那一列，线下结清那列不动；日志记列；撤销只清待判定", () => {
    const r = 写待(["p1", "p2", "p3", "p4"]);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(待的()).toEqual(["p1", "p2", "p5"]);
    expect(标的()).toEqual(["p3"]);
    expect(日志行().filter((x) => x.操作 === "mark").map((x) => [x.id, x.列])).toEqual([["p1", "commissionOfflinePendingAt"], ["p2", "commissionOfflinePendingAt"]]);
    const u = 跑(["--undo", 日志, "--log", path.join(目录, `up-${Date.now()}.jsonl`), "--backup-dir", 备份], { CONFIRM: "yes" });
    expect(u.status, u.stdout + u.stderr).toBe(0);
    expect(待的()).toEqual(["p5"]);
    expect(标的()).toEqual(["p3"]);
  });

  it("线下结清模式遇到已待判定的：跳过", () => {
    expect(写(["p5"]).status).toBe(0);
    expect(标的()).toEqual(["p3"]);
    expect(日志行().find((x) => x.操作 === "skip")).toMatchObject({ id: "p5", 原因: "已有另一种标记" });
  });
  it("待判定不看结局会打到结清 / 丢单上：已交付结清（含旧名成功交付）单列「已结清」、其他结局单列「已有结局」，都不打、报出 id；线下结清模式不受影响", () => {
    写名单(["p1", "p6", "p7", "p8", "p9", "p3"]);
    const 前 = 全();
    const r = 跑(["--ids", 名单, "--dry-run", "--mode", "pending", "--log", 日志]);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toContain("将标 2");
    expect(r.stdout).toContain("已交付结清跳过 2");
    expect(r.stdout).toContain("已有其他结局跳过 1");
    expect(r.stdout).toContain("已有另一种标记（不标）：p3");
    expect(r.stdout).toMatch(/已交付结清（不打待判定）：p6、p8/);
    expect(r.stdout).toMatch(/已有其他结局（丢单 \/ 流失等，不打待判定）：p7/);
    expect(全()).toEqual(前);
    const w = 写待(["p1", "p6", "p7", "p8", "p9"]);
    expect(w.status, w.stdout + w.stderr).toBe(0);
    expect(待的()).toEqual(["p1", "p5", "p9"]);
    expect(日志行().filter((x) => x.操作 === "skip").map((x) => [x.id, x.原因])).toEqual(expect.arrayContaining([["p6", "已结清"], ["p8", "已结清"], ["p7", "已有结局"]]));
    // 线下结清模式：结局不拦
    expect(写(["p6"]).status).toBe(0);
    expect(标的()).toContain("p6");
  });

  it("旧日志（mark 行没有「列」字段）--undo：按线下结清那一列清，兼容", () => {
    const 旧 = path.join(目录, `old-${Date.now()}.jsonl`);
    writeFileSync(旧, JSON.stringify({ 批次: "offline-mark-old", 操作: "mark", id: "p1", 旧: null, 新: 4242 }) + "\n");
    const d = new DatabaseSync(库);
    d.exec("UPDATE Project SET commissionOfflineSettledAt = 4242 WHERE id = 'p1'");
    d.close();
    expect(标的()).toEqual(["p1", "p3"]);
    const r = 跑(["--undo", 旧, "--log", path.join(目录, `uo-${Date.now()}.jsonl`), "--backup-dir", 备份], { CONFIRM: "yes" });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(标的()).toEqual(["p3"]);
  });

});
