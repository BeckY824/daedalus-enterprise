/**
 * T-0304 迁移脚本（scripts/ent-t0304-customer-assignway.ts）：客户「分配方式」旧值统一成五值。
 *   - 映射：自持→个人自持；出公海归您→公海捞取；非自持→跟未删项目唯一的 assignMode，项目空 / 无项目 / 多种→指定分配
 *   - 空值、已是五值、意外值不动（意外值单列报数）；软删项目不算
 *   - 命令行守门：缺 --basis / --操作人 / --expect、写不带 CONFIRM 退出码 2；--expect 不符整批不写
 *   - 每行一条带前缀 AuditLog（detail 记旧）；重跑 0 条；分段写（>500 行）
 * 库是临时目录里只建脚本用到的几张表的 SQLite 夹具，不碰真实数据
 * 路径写全（scripts/ci/related-tests.mjs 按路径选用例）：scripts/ent-t0304-customer-assignway.ts、scripts/ent-batch-audit-prefix.ts
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const ROOT = path.resolve(__dirname, "..");
let 目录 = "", 包 = "", 库 = "";
const 必带 = ["--basis", "E-1111", "--操作人", "u-op"];

beforeAll(async () => {
  目录 = mkdtempSync(path.join(tmpdir(), "ent-t0304-"));
  await build({
    entryPoints: [path.join(ROOT, "scripts/ent-t0304-customer-assignway.ts")], bundle: true, platform: "node", format: "cjs", target: "node22",
    outfile: path.join(目录, "t0304.cjs"), logLevel: "silent",
  });
  包 = path.join(目录, "t0304.cjs");
});
afterAll(() => { if (目录) rmSync(目录, { recursive: true, force: true }); });

/**
 * c1 自持；c2 出公海归您；c3 非自持 + 一个项目 自动分配（跟项目）；c4 非自持 + 两个项目同一种（跟）；c5 非自持 + 项目多种（兜底）；
 * c6 非自持 + 无项目（兜底）；c7 非自持 + 项目 assignMode 空（兜底）；c8 非自持 + 一个未删「暂不分配」+ 一个软删「自动分配」（软删不算 → 跟暂不分配）
 * c9 空串；c10 NULL；c11 已是个人自持；c12 老叫法「公海领取」→ 公海捞取；c13 意外值「乱写」
 */
const 夹具 = `
  CREATE TABLE User (id TEXT PRIMARY KEY, name TEXT);
  CREATE TABLE Customer (id TEXT PRIMARY KEY, assignWay TEXT, updatedAt INTEGER);
  CREATE TABLE Project (id TEXT PRIMARY KEY, customerId TEXT, assignMode TEXT, deletedAt INTEGER);
  CREATE TABLE AuditLog (id TEXT PRIMARY KEY, at INTEGER, userId TEXT, userName TEXT, action TEXT, entity TEXT, entityId TEXT, summary TEXT, detail TEXT);
  INSERT INTO User VALUES ('u-op', '执行账号');
  INSERT INTO Customer VALUES ('c1','自持',1),('c2','出公海归您（含他人分配）',2),('c3','非自持',3),('c4','非自持',4),('c5','非自持',5),('c6','非自持',6),
    ('c7','非自持',7),('c8','非自持',8),('c9','',9),('c10',NULL,10),('c11','个人自持',11),('c12','公海领取',12),('c13','乱写',13);
  INSERT INTO Project VALUES ('p1','c3','自动分配',NULL),('p2','c4','指定分配',NULL),('p3','c4','指定分配',NULL),('p4','c5','自动分配',NULL),('p5','c5','暂不分配',NULL),
    ('p7','c7',NULL,NULL),('p7b','c7','',NULL),('p8','c8','暂不分配',NULL),('p8b','c8','自动分配',123);
`;
beforeEach(() => {
  库 = path.join(目录, `t-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
  const db = new DatabaseSync(库);
  db.exec(夹具);
  db.close();
});

let 序 = 0;
const 跑 = (参: string[], 写 = false) => {
  if (参.includes("--dry-run") && !参.includes("--ids-out")) 参 = [...参, "--ids-out", path.join(目录, `ids-${序++}.json`)];
  const r = spawnSync(process.execPath, ["--no-warnings", 包, ...参], { encoding: "utf8", env: { ...process.env, CONFIRM: 写 ? "yes" : "" }, timeout: 60_000 });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
};
/** 先空跑落一份清单，返回真写要带的参数（T-0581） */
const 带清单 = () => { const f = path.join(目录, `ids-${序++}.json`); const r = 跑([库, "--dry-run", ...必带, "--ids-out", f]); expect(r.code, r.out).toBe(0); return ["--ids-from", f]; };
const 读 = <T,>(sql: string) => { const db = new DatabaseSync(库); try { return db.prepare(sql).all() as T[]; } finally { db.close(); } };
const 样子 = () => JSON.stringify(["Customer", "Project", "AuditLog"].map((t) => 读(`SELECT * FROM "${t}" ORDER BY rowid`)));
const 值们 = () => Object.fromEntries(读<{ id: string; assignWay: string | null }>("SELECT id, assignWay FROM Customer").map((r) => [r.id, r.assignWay]));

describe("命令行守门：退出码 2、什么都不写", () => {
  it.each([
    ["拼错的模式", ["--dry-runn"]],
    ["不是空跑也不是写", []],
    ["缺 --expect 的写", ["--write"]],
    ["--expect 格式不对", ["--write", "--expect", "8/8"]],
  ])("%s", (_名, 参) => {
    const 前 = 样子();
    const r = 跑([库, ...参, ...必带], true);
    expect(r.code, r.out).toBe(2);
    expect(样子()).toBe(前);
  });
  it("缺 --basis / --操作人、写不带 CONFIRM", () => {
    expect(跑([库, "--dry-run", "--操作人", "u-op"]).code).toBe(2);
    expect(跑([库, "--dry-run", "--basis", "E-1111"]).code).toBe(2);
    expect(跑([库, "--write", "--expect", "9", ...必带]).code).toBe(2);
  });
});

describe("T-0581：空跑落 ID 清单、真写差分", () => {
  it("空跑不带 --ids-out、写不带 --ids-from → 退出码 2、库不变", () => {
    const 前 = 样子();
    expect(跑([库, "--dry-run", ...必带]).code).toBe(0); // 辅助函数自动补 --ids-out
    const 无 = spawnSync(process.execPath, ["--no-warnings", 包, 库, "--dry-run", ...必带], { encoding: "utf8" });
    expect(无.status, `${无.stdout}${无.stderr}`).toBe(2);
    expect(`${无.stderr}`).toContain("--ids-out");
    const 写无 = 跑([库, "--write", "--expect", "9", ...必带], true);
    expect(写无.code, 写无.out).toBe(2);
    expect(写无.out).toContain("--ids-from");
    expect(样子()).toBe(前);
  });
  it("空跑清单 = 将改的 9 个客户 ID（排序）", () => {
    const f = path.join(目录, "清单-9.json");
    expect(跑([库, "--dry-run", ...必带, "--ids-out", f]).code).toBe(0);
    const j = JSON.parse(readFileSync(f, "utf8"));
    expect(j.条数, JSON.stringify(j.ids)).toBe(9);
    expect(j.ids).toEqual(["c1", "c12", "c2", "c3", "c4", "c5", "c6", "c7", "c8"]);
  });
  it("空跑后又多一个自持客户（条数 9→10 且 --expect 对上新数也不行）：清单少一个 → 整批回滚并报差异 ID", () => {
    const 参 = 带清单();
    const db = new DatabaseSync(库); db.exec("INSERT INTO Customer VALUES ('c-new','自持',99)"); db.close();
    const 前 = 样子();
    const r = 跑([库, "--write", "--expect", "10", ...必带, ...参], true);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("整单回滚");
    expect(r.out).toContain("真写多出 1 条：c-new");
    expect(样子()).toBe(前);
  });
  it("一进一出（条数不变、ID 变了）：--expect 拦不住，清单拦得住", () => {
    const 参 = 带清单();
    const db = new DatabaseSync(库); db.exec("UPDATE Customer SET assignWay = '个人自持' WHERE id = 'c1'; INSERT INTO Customer VALUES ('c-new','自持',99)"); db.close();
    const 前 = 样子();
    const r = 跑([库, "--write", "--expect", "9", ...必带, ...参], true);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("真写多出 1 条：c-new");
    expect(r.out).toContain("真写少了 1 条：c1");
    expect(样子()).toBe(前);
  });
});

describe("空跑 / 写 / 再跑", () => {
  it("空跑只读：计数表按旧值 × 新值，意外值单列", () => {
    const 前 = 样子();
    const r = 跑([库, "--dry-run", ...必带]);
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("自持\t→\t个人自持\t自持\t1");
    expect(r.out).toContain("出公海归您（含他人分配）\t→\t公海捞取\t出公海归您\t1");
    expect(r.out).toContain("非自持\t→\t自动分配\t非自持·跟项目\t1");
    expect(r.out).toContain("非自持\t→\t指定分配\t非自持·跟项目\t1");
    expect(r.out).toContain("非自持\t→\t暂不分配\t非自持·跟项目\t1");
    expect(r.out).toContain("非自持\t→\t指定分配\t非自持·兜底（项目多种）\t1");
    expect(r.out).toContain("非自持\t→\t指定分配\t非自持·兜底（无项目或项目都空）\t2");
    expect(r.out).toContain("公海领取\t→\t公海捞取\t公海领取\t1");
    expect(r.out).not.toContain("意外值（不动）\t公海领取");
    expect(r.out).toContain("意外值（不动）\t乱写\t1");
    expect(r.out).toContain("汇总：改 9 条；空值不动 2；已是五值不动 1；意外值不动 1（1 种）");
    expect(r.out).toContain("写入时带：--expect 9");
    expect(样子()).toBe(前);
  });

  it("--expect 不一致：整批不写、退出码 1", () => {
    const 前 = 样子();
    const r = 跑([库, "--write", "--expect", "10", ...必带, ...带清单()], true);
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain("已回滚，库不变");
    expect(样子()).toBe(前);
  });

  it("写：每行映射；空 / 五值 / 意外值不动；updatedAt 不动；每行一条日志记旧；重跑 0 条", () => {
    const 写 = 跑([库, "--write", "--expect", "9", ...必带, ...带清单()], true);
    expect(写.code, 写.out).toBe(0);
    expect(值们()).toEqual({
      c1: "个人自持", c2: "公海捞取", c3: "自动分配", c4: "指定分配", c5: "指定分配", c6: "指定分配", c7: "指定分配", c8: "暂不分配",
      c9: "", c10: null, c11: "个人自持", c12: "公海捞取", c13: "乱写",
    });
    expect(读("SELECT updatedAt FROM Customer ORDER BY rowid").map((r) => (r as { updatedAt: number }).updatedAt)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    const 日志 = 读<{ summary: string; detail: string; userId: string; entityId: string }>("SELECT * FROM AuditLog");
    expect(日志).toHaveLength(9);
    for (const l of 日志) { expect(l.userId).toBe("u-op"); expect(l.summary.startsWith("[批次 t0304-")).toBe(true); expect(JSON.parse(l.detail).旧.assignWay).toBeTruthy(); }
    expect(JSON.parse(日志.find((l) => l.entityId === "c3")!.detail).旧).toEqual({ assignWay: "非自持" });
    const 再 = 跑([库, "--dry-run", ...必带]);
    expect(再.out).toContain("汇总：改 0 条；空值不动 2；已是五值不动 10；意外值不动 1（1 种）");
    expect(跑([库, "--write", "--expect", "0", ...必带, ...带清单()], true).code).toBe(0);
    expect(读("SELECT id FROM AuditLog")).toHaveLength(9);
  });

  it("分段写：1200 个自持客户（>500 行）全部写完、日志同数", () => {
    const db = new DatabaseSync(库);
    db.exec("BEGIN");
    const s = db.prepare("INSERT INTO Customer VALUES (?, '自持', 0)");
    for (let i = 0; i < 1200; i++) s.run(`bulk${i}`);
    db.exec("COMMIT");
    db.close();
    const r = 跑([库, "--write", "--expect", "1209", ...必带, ...带清单()], true);
    expect(r.code, r.out).toBe(0);
    expect(读("SELECT id FROM Customer WHERE assignWay = '自持'")).toHaveLength(0);
    expect(读("SELECT id FROM AuditLog")).toHaveLength(1209);
  });
});
