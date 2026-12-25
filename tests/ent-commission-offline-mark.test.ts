/**
 * 存量打标脚本（scripts/ent-commission-offline-mark.ts，E-564）：空跑不写；写前备份、整批一个事务、逐行日志、只动「提成已线下结清」那一列；
 * 已标过 / 已固定提成的跳过；名单里有库里没有的 id 整批不写；撤销只清日志里写过且值还是当时的；坏参数退出码 2。
 * 写入必须带 --mode 和空跑打印的指纹（id + 结局 + 是否已固定），对不上就停；线下结清只收交付结清 / 异常状态；日志在提交前落盘，回滚 / 没提交的批次撤销不认；
 * 已删 / 仅记录用 / 公海跳过；已交付结清的要 --allow-settled 才打待判定；操作日志的依据和组成如实。
 * 库是临时目录里只建脚本用到的两张表的 SQLite，不碰测试库；数据都是编的。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const 只读 = (p: string) => new (DatabaseSync as unknown as new (p: string, o: { readOnly: boolean }) => DatabaseSync)(p, { readOnly: true });
const ROOT = path.resolve(__dirname, "..");
let 目录 = "", 包 = "", 库 = "", 名单 = "", 日志 = "", 备份 = "", 钩 = "";

beforeAll(async () => {
  目录 = mkdtempSync(path.join(tmpdir(), "ent-offline-mark-"));
  // 路径写全（scripts/ci/related-tests.mjs 按路径引用选用例）：scripts/ent-commission-offline-mark.ts、scripts/ent-batch-audit-prefix.ts
  await build({
    entryPoints: [path.join(ROOT, "scripts/ent-commission-offline-mark.ts")], bundle: true, platform: "node", format: "cjs", target: "node22",
    outfile: path.join(目录, "mark.cjs"), logLevel: "silent",
  });
  包 = path.join(目录, "mark.cjs");
  // 模拟「提交那一刻」出事：用 --require 在脚本外面包住 COMMIT，脚本里不留测试开关
  钩 = path.join(目录, "commit-hook.cjs");
  writeFileSync(钩, `const { DatabaseSync } = require("node:sqlite");
const 原 = DatabaseSync.prototype.exec, 时 = process.env.提交时;
DatabaseSync.prototype.exec = function (s) {
  // 备份之后、加锁之前：另开一个连接把库改掉
  if (s === "BEGIN IMMEDIATE" && process.env.加锁前改库) { const d = new DatabaseSync(process.env.要改的库); 原.call(d, process.env.加锁前改库); d.close(); }
  if (s !== "COMMIT" || !时) return 原.call(this, s);
  if (时 === "提交前被杀") process.kill(process.pid, "SIGKILL");
  if (时 === "提交报错") throw new Error("假的提交失败");
  const r = 原.call(this, s);
  if (时 === "提交后被杀") process.kill(process.pid, "SIGKILL");
  if (时 === "提交后日志写不了") require("node:fs").chmodSync(process.env.日志目录, 0o500);
  return r;
};
`);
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
    CREATE TABLE Project (id TEXT PRIMARY KEY, name TEXT, amount REAL NOT NULL DEFAULT 0, updatedAt INTEGER NOT NULL, phase TEXT NOT NULL DEFAULT '订单', result TEXT, commissionOfflineSettledAt INTEGER, commissionOfflineSettledById TEXT, commissionOfflinePendingAt INTEGER, deletedAt INTEGER, pooledAt INTEGER, source TEXT);
    CREATE TABLE EntCommission (projectId TEXT PRIMARY KEY, basePrice REAL, fixedAt INTEGER);
    CREATE TABLE AuditLog (id TEXT PRIMARY KEY, at INTEGER, userId TEXT, userName TEXT, action TEXT, entity TEXT, entityId TEXT, summary TEXT, detail TEXT);
    INSERT INTO Project (id, name, amount, updatedAt) VALUES ('p1','甲',100,111),('p2','乙',200,222),('p3','丙',300,333),('p4','丁',400,444),('p5','戊',500,555);
    UPDATE Project SET commissionOfflineSettledAt = 999 WHERE id = 'p3';
    INSERT INTO EntCommission VALUES ('p4', 10, 888);
    UPDATE Project SET commissionOfflinePendingAt = 777 WHERE id = 'p5';
    INSERT INTO Project (id, name, amount, updatedAt, result) VALUES ('p6','己',600,666,'交付结清'),('p7','庚',700,777,'丢单'),('p8','辛',800,888,'成功交付'),('p9','壬',900,999,''),('s1','申',10,11,'交付结清'),('s2','酉',20,22,'异常状态'),('s3','戌',30,33,'成功交付');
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
const 指纹of = (r: { stdout: string }) => /指纹：(\S+)/.exec(r.stdout)?.[1];
const 空跑 = (ids: string[], 另: string[] = []) => { 写名单(ids); return 跑(["--ids", 名单, "--dry-run", "--log", `${日志}.dry`, ...另]); };
const 直接写 = (纹: string | undefined, 另: string[] = [], env: Record<string, string> = {}) =>
  跑(["--ids", 名单, "--write", "--log", 日志, "--backup-dir", 备份, ...(纹 ? ["--fingerprint", 纹] : []), ...另], { CONFIRM: "yes", ...env });
/** 照正式做法：先空跑拿指纹再写。预计 = 空跑该报的将标个数，不给 = 名单（去重）全部能写；没给 --mode 就按 offline */
const 写 = (ids: string[], 预计?: number, 另: string[] = [], env: Record<string, string> = {}) => {
  const 全参 = 另.includes("--mode") ? 另 : ["--mode", "offline", ...另];
  const 纹 = 指纹of(空跑(ids, 全参));
  if (纹) expect(Number(纹.split("-")[0])).toBe(预计 ?? new Set(ids).size);
  return 直接写(纹, 全参, env);
};
const 撤 = (哪份: string, 另: string[] = [], env: Record<string, string> = {}) => 跑(["--undo", 哪份, "--log", `${哪份}.undo`, "--backup-dir", 备份, ...另], { CONFIRM: "yes", ...env });
const 改库 = (sql: string) => { const d = new DatabaseSync(库); d.exec(sql); d.close(); };
const 审计 = (): ({ summary: string } & Record<string, unknown>)[] => { const d = 只读(库); const r = d.prepare("SELECT userId, userName, summary, detail FROM AuditLog ORDER BY rowid").all() as { userId: string; userName: string; summary: string; detail: string }[]; d.close(); return r.map((x) => ({ userId: x.userId, userName: x.userName, summary: x.summary, ...(JSON.parse(x.detail) as Record<string, string>) })); };

describe("命令行守门", () => {
  it("缺模式 / 缺名单 / 写不带 CONFIRM / 不认识的参数 / 同时给两个模式：退出码 2，库不变", () => {
    写名单(["p1"]);
    const 前 = 全();
    expect(跑([]).status).toBe(2);
    expect(跑(["--dry-run"]).status).toBe(2);
    expect(跑(["--ids", 名单, "--write"]).status).toBe(2);
    const 没确认 = 跑(["--ids", 名单, "--write", "--mode", "offline", "--fingerprint", `1-${"0".repeat(16)}`], { CONFIRM: "" });
    expect(没确认.status).toBe(2);
    expect(没确认.stderr).toContain("CONFIRM=yes");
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
    写名单(["s1", "s2", "p3", "p4"]);
    const 前 = 全();
    const r = 跑(["--ids", 名单, "--dry-run", "--log", 日志]);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("将标 2，已标过 1，已固定提成跳过 1，库里找不到 0");
    expect(全()).toEqual(前);
    expect(existsSync(备份)).toBe(false);
  });

  it("写：只标将标的（别的列一格不变）、已标过的时刻不动、已固定的不标；先备份；逐行日志；重复 id 只算一次", () => {
    const 前 = 全();
    const r = 写(["s1", "s2", "p3", "p4", "s1"], 2);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(标的()).toEqual(["p3", "s1", "s2"]);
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
    expect(行们.filter((x) => x.操作 === "mark").map((x) => x.id)).toEqual(["s1", "s2"]);
    expect(行们.filter((x) => x.操作 === "skip").map((x) => [x.id, x.原因])).toEqual(expect.arrayContaining([["p3", "已标过"], ["p4", "已固定"]]));
    expect(行们.find((x) => x.操作 === "summary")).toMatchObject({ 标了: 2, 已标总数: 3 });
    expect(审计()[0]).toMatchObject({ userId: "system", userName: "Becky（服务方）" });
    expect(审计()[0].summary).toMatch(/^\[批次 \S+ · 执行：Becky（服务商）· 依据 E-566 第 1 条、E-568 第 1 条\] 提成/);
  });

  it("名单里有库里没有的 id：整批不写、退出码 1", () => {
    const 前 = 全();
    // 空跑这一关就停、不给指纹；拿别的合格指纹硬写也一样停在这里
    const 纹 = 指纹of(空跑(["s1"]));
    const d = 空跑(["s1", "nope"]);
    expect(d.status).toBe(1);
    expect(指纹of(d)).toBeUndefined();
    const r = 直接写(纹, ["--mode", "offline"]);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("库里找不到");
    expect(全()).toEqual(前);
    expect(existsSync(备份)).toBe(false);
  });
});

describe("撤销", () => {
  it("往返：写再撤，库回到写前（备份对得上）；只清日志里写过的，别的已标的不动", () => {
    const 前 = 全();
    expect(写(["s1", "s2"]).status).toBe(0);
    expect(标的()).toEqual(["p3", "s1", "s2"]);
    const 撤日志 = path.join(目录, `undo-${Date.now()}.jsonl`);
    const r = 跑(["--undo", 日志, "--log", 撤日志, "--backup-dir", 备份], { CONFIRM: "yes" });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(全()).toEqual(前);
    expect(标的()).toEqual(["p3"]);
    expect(readFileSync(撤日志, "utf8")).toContain('"操作":"undo"');
  });

  it("现在的值不是当时写下的（被改过）：跳过不动、报出来；其余照撤", () => {
    expect(写(["s1", "s2"]).status).toBe(0);
    const d = new DatabaseSync(库);
    d.exec("UPDATE Project SET commissionOfflineSettledAt = 12345 WHERE id = 's2'");
    d.close();
    const r = 跑(["--undo", 日志, "--log", path.join(目录, `u2-${Date.now()}.jsonl`), "--backup-dir", 备份], { CONFIRM: "yes" });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("清掉 1 个，跳过 1 个");
    expect(标的()).toEqual(["p3", "s2"]);
    expect(全().find((x) => x.id === "s2")!.commissionOfflineSettledAt).toBe(12345);
  });

  it("日志里没有 mark（比如空跑日志）：不撤、退出码 1", () => {
    写名单(["s1"]);
    expect(跑(["--ids", 名单, "--dry-run", "--log", 日志]).status).toBe(0);
    const r = 跑(["--undo", 日志, "--backup-dir", 备份], { CONFIRM: "yes" });
    expect(r.status).toBe(1);
    expect(标的()).toEqual(["p3"]);
  });
});

describe("--mode pending（E-566 待判定）", () => {
  const 待的 = () => 全().filter((r) => r.commissionOfflinePendingAt != null).map((r) => r.id);
  const 写待 = (ids: string[], 预计?: number) => 写(ids, 预计, ["--mode", "pending"]);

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
    const r = 写待(["p1", "p2", "p3", "p4"], 2);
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
    expect(写(["p5"], 0).status).toBe(0);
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
    const w = 写待(["p1", "p6", "p7", "p8", "p9"], 2);
    expect(w.status, w.stdout + w.stderr).toBe(0);
    expect(待的()).toEqual(["p1", "p5", "p9"]);
    expect(日志行().filter((x) => x.操作 === "skip").map((x) => [x.id, x.原因])).toEqual(expect.arrayContaining([["p6", "已结清"], ["p8", "已结清"], ["p7", "已有结局"]]));
    // 线下结清模式：已交付结清的照收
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

describe("对账：空跑的指纹和写入时的库对不上就停", () => {
  it("不带指纹、指纹写法不对、指纹配空跑或撤销：退出码 2；--expect 已去掉，带了也是 2", () => {
    写名单(["s1"]);
    const 前 = 全();
    const 缺 = 直接写(undefined, ["--mode", "offline"]);
    expect(缺.status).toBe(2);
    expect(缺.stderr).toContain("--fingerprint");
    for (const v of ["x", "-1", "1.5", "1"]) expect(直接写(v, ["--mode", "offline"]).status).toBe(2);
    const 纹 = 指纹of(空跑(["s1"]))!;
    expect(空跑(["s1"], ["--fingerprint", 纹]).status).toBe(2);
    expect(撤(日志, ["--fingerprint", 纹]).status).toBe(2);
    expect(直接写(纹, ["--mode", "offline", "--expect", "1"]).status).toBe(2);
    expect(全()).toEqual(前);
  });

  it("拿别的名单 / 别的个数 / 别的模式的指纹来写：停、退出码 1、不写不备份", () => {
    const 前 = 全();
    const 三 = 指纹of(空跑(["s1", "s2", "s3"], ["--mode", "offline"]))!;
    const 待 = 指纹of(空跑(["s1", "s2", "p3"], ["--mode", "pending", "--allow-settled", "--basis", "E-9001"]))!;
    写名单(["s1", "s2", "p3"]);
    const r = 直接写(三, ["--mode", "offline"]);
    expect(r.status, r.stdout).toBe(1);
    expect(r.stdout).toContain("名单 3 个，能写 2 个，对不上");
    expect(直接写(待, ["--mode", "offline"]).status).toBe(1);
    expect(全()).toEqual(前);
    expect(审计()).toEqual([]);
    expect(existsSync(备份)).toBe(false);
  });

  it("空跑后同数换人（一个被固定、另一个解了固定）：个数一样也停；名单顺序不同不算变", () => {
    改库("INSERT INTO EntCommission VALUES ('s2', 10, 888)");
    const 纹 = 指纹of(空跑(["s1", "s2"], ["--mode", "offline"]));
    改库("UPDATE EntCommission SET projectId = 's1' WHERE projectId = 's2'");
    const 前 = 全();
    const r = 直接写(纹, ["--mode", "offline"]);
    expect(r.status, r.stdout + r.stderr).toBe(1);
    expect(全()).toEqual(前);
    expect(指纹of(空跑(["s2", "s1"]))).toBe(指纹of(空跑(["s1", "s2"])));
  });

  it("空跑后结局变了（交付结清 → 异常状态，两种都收）：也停", () => {
    const 纹 = 指纹of(空跑(["s1", "s2"], ["--mode", "offline"]));
    改库("UPDATE Project SET result = '异常状态' WHERE id = 's1'");
    expect(直接写(纹, ["--mode", "offline"]).status).toBe(1);
    expect(标的()).toEqual(["p3"]);
  });
});

describe("备份之后、加锁之前库被改", () => {
  it("同数换人（s1 被固定、s3 解了固定）：加锁后再核指纹，整批回滚、一行不写", () => {
    改库("INSERT INTO EntCommission VALUES ('s3', 5, 888)");
    const 前 = 全();
    const r = 写(["s1", "s2", "s3"], 2, [], {
      NODE_OPTIONS: `--require ${钩}`, 要改的库: 库,
      加锁前改库: "INSERT INTO EntCommission VALUES ('s1', 5, 999); UPDATE EntCommission SET fixedAt = NULL WHERE projectId = 's3'",
    });
    expect(r.status, r.stdout + r.stderr).toBe(1);
    expect(r.stdout).toContain("整批回滚，库没动：备份到加锁之间库变了");
    expect(readdirSync(备份)).toHaveLength(1);
    expect(全()).toEqual(前);
    expect(审计()).toEqual([]);
    const 操作 = 日志行().map((x) => x.操作);
    expect(操作).toContain("rolled-back");
    expect(操作).not.toContain("mark");
  });
});

describe("线下结清只收交付结清 / 异常状态", () => {
  it("名单里有在推、丢单：整批停、退出码 1、库不变，报出 id；空跑也停、不给指纹", () => {
    写名单(["p1", "p7", "s1"]);
    const 前 = 全();
    const r = 写(["p1", "p7"]);
    expect(r.status, r.stdout + r.stderr).not.toBe(0);
    expect(全()).toEqual(前);
    // 手上有一个合格的指纹也一样停在结局上
    const 纹 = 指纹of(空跑(["s1", "s2"], ["--mode", "offline"]));
    写名单(["p1", "p7"]);
    const w = 直接写(纹, ["--mode", "offline"]);
    expect(w.status, w.stdout + w.stderr).toBe(1);
    expect(w.stdout).toContain("p1、p7");
    expect(w.stdout).toContain("丢单、流失、在推的从名单删掉再空跑");
    const d = 空跑(["p1", "p7", "s1"]);
    expect(d.status).toBe(1);
    expect(指纹of(d)).toBeUndefined();
    expect(全()).toEqual(前);
    expect(existsSync(备份)).toBe(false);
  });

  it("写入不带 --mode：退出码 2、库不变", () => {
    const 前 = 全();
    const 纹 = 指纹of(空跑(["s1"]));
    const r = 直接写(纹);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("--mode");
    expect(全()).toEqual(前);
  });

  it("--exclude-ids 和名单有交集：停、报出 id；没交集照写；空跑带了、写时漏带：指纹对不上就停", () => {
    const 排 = `${名单}.exclude`;
    writeFileSync(排, "# 走系统算\ns2\n");
    const 前 = 全();
    const r = 空跑(["s1", "s2"], ["--mode", "offline", "--exclude-ids", 排]);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("排除名单里的：s2");
    const 纹 = 指纹of(空跑(["s1"], ["--mode", "offline", "--exclude-ids", 排]));
    expect(直接写(纹, ["--mode", "offline"]).status).toBe(1);
    writeFileSync(排, "没有这个id\n");
    expect(空跑(["s1"], ["--mode", "offline", "--exclude-ids", 排]).status).toBe(1);
    expect(全()).toEqual(前);
    writeFileSync(排, "s2\n");
    expect(直接写(纹, ["--mode", "offline", "--exclude-ids", 排]).status).toBe(0);
    expect(标的()).toEqual(["p3", "s1"]);
  });
});

describe("日志在提交前落盘", () => {
  const 操作们 = () => 日志行().map((x) => x.操作);

  it("写入时 --log 是个目录：回滚、退出码 1、一行不写", () => {
    const 前 = 全();
    const 纹 = 指纹of(空跑(["s1", "s2"], ["--mode", "offline"]));
    mkdirSync(日志);
    const r = 直接写(纹, ["--mode", "offline"]);
    expect(r.status, r.stdout + r.stderr).toBe(1);
    expect(全()).toEqual(前);
    expect(审计()).toEqual([]);
    expect(readdirSync(日志)).toEqual([]);
  });

  it("撤销时 --log 是个目录：回滚、退出码 1，标记还在，换个日志能再撤", () => {
    const 前 = 全();
    expect(写(["s1", "s2"]).status).toBe(0);
    const 写后 = 全();
    mkdirSync(`${日志}.undo`);
    expect(撤(日志).status).toBe(1);
    expect(全()).toEqual(写后);
    expect(审计()).toHaveLength(1);
    rmSync(`${日志}.undo`, { recursive: true });
    expect(撤(日志).status).toBe(0);
    expect(全()).toEqual(前);
  });

  it("提交报错：库回滚、日志标明已回滚，--undo 不认；同一份日志重写成功后只撤成功的那批", () => {
    const 前 = 全();
    const r = 写(["s1", "s2"], undefined, [], { NODE_OPTIONS: `--require ${钩}`, 提交时: "提交报错" });
    expect(r.status, r.stdout + r.stderr).toBe(1);
    expect(全()).toEqual(前);
    expect(操作们()).toEqual(expect.arrayContaining(["mark", "prepare", "rolled-back"]));
    const u = 撤(日志);
    expect(u.status).toBe(1);
    expect(u.stdout).toContain("已回滚");
    expect(写(["s1", "s2"]).status).toBe(0);
    const u2 = 撤(日志);
    expect(u2.status, u2.stdout + u2.stderr).toBe(0);
    expect(全()).toEqual(前);
  });

  it("提交前被杀：库没变，日志有 mark + prepare、没有 committed，--undo 查库里没这批、不认", () => {
    const 前 = 全();
    const r = 写(["s1", "s2"], undefined, [], { NODE_OPTIONS: `--require ${钩}`, 提交时: "提交前被杀" });
    expect(r.signal).toBe("SIGKILL");
    expect(操作们().slice(-3)).toEqual(["mark", "mark", "prepare"]);
    const u = 撤(日志);
    expect(u.status).toBe(1);
    expect(u.stdout).toContain("没提交");
    expect(全()).toEqual(前);
    expect(审计()).toEqual([]);
  });

  it("提交后被杀：库已改，日志同样停在 prepare，但库里有这批的操作日志，--undo 照撤", () => {
    const 前 = 全();
    const r = 写(["s1", "s2"], undefined, [], { NODE_OPTIONS: `--require ${钩}`, 提交时: "提交后被杀" });
    expect(r.signal).toBe("SIGKILL");
    expect(操作们().slice(-3)).toEqual(["mark", "mark", "prepare"]);
    expect(标的()).toEqual(["p3", "s1", "s2"]);
    expect(审计()).toHaveLength(1);
    const u = 撤(日志);
    expect(u.status, u.stdout + u.stderr).toBe(0);
    expect(全()).toEqual(前);
  });

  it("旧正文写的批次（没有统一前缀）照样撤得回：认的是操作日志的批次号（entityId），不看正文", () => {
    const 前 = 全();
    const r = 写(["s1", "s2"], undefined, [], { NODE_OPTIONS: `--require ${钩}`, 提交时: "提交后被杀" });
    expect(r.signal).toBe("SIGKILL");
    改库("UPDATE AuditLog SET userName = 'Becky（服务商）', summary = '提成「已线下结清」标记写入 2 个项目（批次 旧，Becky（服务商） 执行）'");
    const u = 撤(日志);
    expect(u.status, u.stdout + u.stderr).toBe(0);
    expect(全()).toEqual(前);
  });

  it("提交后补尾行写不进：退出码 0、说清库已写，日志照样能撤", () => {
    const 前 = 全();
    const 单 = path.join(目录, `ro-${path.basename(日志)}`);
    mkdirSync(单);
    日志 = path.join(单, "log.jsonl");
    // 空跑的日志也在这个目录里，要先写完再锁：锁只在 COMMIT 之后发生
    const r = 写(["s1"], undefined, [], { NODE_OPTIONS: `--require ${钩}`, 提交时: "提交后日志写不了", 日志目录: 单 });
    chmodSync(单, 0o700);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toContain("库已经写好");
    expect(撤(日志).status).toBe(0);
    expect(全()).toEqual(前);
  });
});

describe("撤销后报出要补固定的项目", () => {
  it("期间补了底价、没固定的订单报出 id；写之前就有底价的另列；异常状态 / 不在订单阶段 / 没底价的不进这两列", () => {
    改库(`INSERT INTO Project (id, name, updatedAt, phase, result) VALUES ('t1','子',1,'商机','交付结清'),('t2','丑',1,'订单','交付结清');
      INSERT INTO EntCommission VALUES ('s3', 5, NULL)`);
    expect(写(["s1", "s2", "s3", "t1", "t2"]).status).toBe(0);
    改库("INSERT INTO EntCommission VALUES ('s1', 5, NULL), ('s2', 5, NULL), ('t1', 5, NULL), ('t2', NULL, NULL)");
    const u = 撤(日志);
    expect(u.status, u.stdout + u.stderr).toBe(0);
    expect(u.stdout).toMatch(/标记期间补了底价、需要补固定的 1 个：s1$/m);
    expect(u.stdout).toMatch(/写标记之前就有底价、还没固定的 1 个：s3$/m);
  });

  it("在订单、没固定、没底价的另列一行（按结算金额口径可能要补）：有提成行没底价、没有提成行都算；异常状态 / 商机阶段 / 已固定 / 有底价的不进", () => {
    改库("INSERT INTO Project (id, name, updatedAt, phase, result) VALUES ('t1','子',1,'商机','交付结清'),('t2','丑',1,'订单','交付结清'),('t3','寅',1,'订单','交付结清')");
    expect(写(["s1", "s2", "s3", "t1", "t2", "t3"]).status).toBe(0);
    改库("INSERT INTO EntCommission VALUES ('s1', 5, NULL), ('t2', NULL, NULL), ('t3', NULL, 888)");
    const u = 撤(日志);
    expect(u.status, u.stdout + u.stderr).toBe(0);
    expect(u.stdout).toMatch(/需要补固定的 1 个：s1$/m);
    expect(u.stdout).toMatch(/没有底价、还没固定的 2 个（.*结算金额口径.*可能要补）：s3、t2$/m);
    expect(u.stdout).toContain("以上脚本不补固定");
    expect(u.stdout).toContain("头部没填底价标会自动回来；脚本不补发补底价提醒。");
    // 只报不补
    const d = 只读(库);
    expect(d.prepare("SELECT projectId, basePrice, fixedAt FROM EntCommission WHERE projectId IN ('s1','s3','t2') ORDER BY projectId").all().map((x) => ({ ...(x as Record<string, unknown>) })))
      .toEqual([{ projectId: "s1", basePrice: 5, fixedAt: null }, { projectId: "t2", basePrice: null, fixedAt: null }]);
    d.close();
  });

  it("旧日志没记当时有没有底价：写「无法判断」，不说成期间补的", () => {
    expect(写(["s1"]).status).toBe(0);
    改库("INSERT INTO EntCommission VALUES ('s1', 5, NULL)");
    writeFileSync(日志, 日志行().map(({ 写时有底价: _, ...x }) => JSON.stringify(x)).join("\n") + "\n");
    const u = 撤(日志);
    expect(u.status, u.stdout + u.stderr).toBe(0);
    expect(u.stdout).toMatch(/无法判断.*1 个：s1$/m);
    expect(u.stdout).not.toContain("期间补了底价、需要补固定");
  });
});

describe("同一份日志写、撤、再写", () => {
  it("撤销停下，报出批次、提示按批次拆；照提示拆出后一批就能撤", () => {
    const 前 = 全();
    expect(写(["s1"]).status).toBe(0);
    expect(撤(日志).status).toBe(0);
    expect(写(["s1"]).status).toBe(0);
    const 批们 = [...new Set(日志行().map((x) => String(x.批次)))];
    expect(批们).toHaveLength(2);
    const u = 撤(日志);
    expect(u.status).toBe(1);
    expect(u.stdout).toContain("按批次拆");
    for (const b of 批们) expect(u.stdout).toContain(b);
    expect(u.stdout).not.toContain("日志不对");
    expect(标的()).toEqual(["p3", "s1"]);
    const 拆 = `${日志}.拆`;
    writeFileSync(拆, 日志行().filter((x) => x.批次 === 批们[1]).map((x) => JSON.stringify(x)).join("\n") + "\n");
    expect(撤(拆).status).toBe(0);
    expect(全()).toEqual(前);
  });
});

describe("--allow-settled：已交付结清的打待判定（四态：只数 / 写入 / 重复写 / 撤回）", () => {
  const 依据 = "E-9001 第 2 条、E-9001 第 3 条";
  const 参 = ["--mode", "pending", "--allow-settled", "--basis", 依据];
  const 名 = ["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8", "d1", "o1", "n1", "n2"];
  const 待的 = () => 全().filter((r) => r.commissionOfflinePendingAt != null).map((r) => r.id);
  beforeEach(() => {
    const d = new DatabaseSync(库);
    // n1 = 仅记录用、已进订单并结清（阶段不在潜客培育了也认来源）；n2 = 仅记录用、在推；q1 = 已结清但不在名单里
    d.exec(`INSERT INTO Project (id, name, updatedAt, result, deletedAt, pooledAt, source) VALUES
      ('d1','癸',1,'交付结清',5,NULL,NULL),('o1','子',2,'交付结清',NULL,6,NULL),('n1','丑',3,'交付结清',NULL,NULL,'record-only'),('n2','寅',4,NULL,NULL,NULL,'record-only'),('q1','卯',5,'交付结清',NULL,NULL,NULL)`);
    d.close();
  });

  it("只数：每类单独计数，什么都不写", () => {
    写名单(名);
    const 前 = 全();
    const r = 跑(["--ids", 名单, "--dry-run", "--log", 日志, ...参]);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    for (const 句 of ["名单 12 个", "将标 4", "已标过 1", "已固定提成跳过 1", "已有另一种标记跳过 1", "已有其他结局跳过 1", "已删跳过 1", "在公海跳过 1", "仅记录用跳过 2", "在推 2 个、已交付结清 2 个", "指纹：4-"]) expect(r.stdout).toContain(句);
    expect(r.stdout).not.toContain("已交付结清跳过");
    expect(全()).toEqual(前);
    expect(审计()).toEqual([]);
  });

  it("写入 → 重复写 → 撤回：只动名单里能写的，重复写一格不变，撤回跳过被人改过的行", () => {
    const 前 = 全();
    const 首纹 = 指纹of(空跑(名, 参));
    const r = 写(名, 4, 参);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(待的()).toEqual(["p1", "p2", "p5", "p6", "p8"]);
    const 写后 = 全();
    const 原日志 = 日志;
    // 重复写：拿第一次的指纹对不上就停；重新空跑后按 0 个写也一格不动、不添操作日志
    日志 = `${原日志}.again`;
    写名单(名);
    const 再 = 直接写(首纹, 参);
    expect(再.status).toBe(1);
    expect(再.stdout).toContain("能写 0 个，对不上");
    expect(写(名, 0, 参).status).toBe(0);
    expect(全()).toEqual(写后);
    expect(审计()).toHaveLength(1);
    // 销售管理把 p6 判成线下已结清、p8 判成系统算之后再撤
    const d = new DatabaseSync(库);
    d.exec("UPDATE Project SET commissionOfflinePendingAt = NULL, commissionOfflineSettledAt = 4321 WHERE id = 'p6'; UPDATE Project SET commissionOfflinePendingAt = NULL WHERE id = 'p8'");
    d.close();
    const u = 跑(["--undo", 原日志, "--log", `${原日志}.undo`, "--backup-dir", 备份], { CONFIRM: "yes" });
    expect(u.status, u.stdout + u.stderr).toBe(0);
    expect(u.stdout).toContain("清掉 2 个，跳过 2 个");
    expect(全()).toEqual(前.map((x) => (x.id === "p6" ? { ...x, commissionOfflineSettledAt: 4321 } : x)));
    const 撤的 = 审计()[1];
    expect(撤的.summary).toContain("撤销 2 个项目");
    expect(撤的.依据指令).toContain(依据);
  });

  it("要显式带依据、只配 pending 用：缺 --basis / 配 offline / 配 --undo 退出码 2", () => {
    写名单(["p6"]);
    expect(跑(["--ids", 名单, "--dry-run", "--mode", "pending", "--allow-settled"]).status).toBe(2);
    expect(跑(["--ids", 名单, "--dry-run", "--allow-settled", "--basis", 依据]).status).toBe(2);
    expect(跑(["--undo", 日志, "--allow-settled"], { CONFIRM: "yes" }).status).toBe(2);
    expect(跑(["--ids", 名单, "--dry-run", "--basis", "随便写"]).status).toBe(2);
  });
});

describe("操作日志：依据和组成如实", () => {
  it("线下结清：写明交付结清 / 异常状态各几个，不再说成都是异常状态", () => {
    const d = new DatabaseSync(库);
    d.exec("UPDATE Project SET result = '异常状态' WHERE id = 'p2'");
    d.close();
    expect(写(["p2", "p6", "p8"]).status).toBe(0);
    const [a] = 审计();
    expect(a.依据指令).toBe("E-566 第 1 条、E-568 第 1 条：给 3 个项目打「提成已线下结清」标记（已交付结清 2 个、异常状态 1 个）");
    expect(a.summary).toContain("E-566 第 1 条、E-568 第 1 条");
    // 批准人照参数写，不替他安身份
    expect(a.批准人).toBe("测试批准人");
  });

  it("待判定：在推的写在推；含已结清的写两类各几个和传入的依据", () => {
    expect(写(["p1", "p9"], undefined, ["--mode", "pending"]).status).toBe(0);
    expect(审计()[0].依据指令).toBe("E-566 第 1 条：给 2 个项目打「提成待判定」标记（在推 2 个）");
    expect(写(["p2", "p6"], undefined, ["--mode", "pending", "--allow-settled", "--basis", "E-9001 第 2 条"]).status).toBe(0);
    expect(审计()[1].依据指令).toBe("E-9001 第 2 条：给 2 个项目打「提成待判定」标记（在推 1 个、已交付结清 1 个）");
  });

  it("线下结清遇到仅记录用 / 已删的也跳过；在公海的照标但报数", () => {
    const d = new DatabaseSync(库);
    d.exec("UPDATE Project SET source = 'record-only' WHERE id = 'p6'; UPDATE Project SET deletedAt = 9 WHERE id = 'p8'; UPDATE Project SET pooledAt = 9 WHERE id = 's2'");
    d.close();
    const r = 写(["s2", "p6", "p8"], 1);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toContain("仅记录用跳过 1");
    expect(r.stdout).toContain("已删跳过 1");
    expect(r.stdout).toContain("将标的里有 1 个在公海");
    expect(标的()).toEqual(["p3", "s2"]);
  });
});
