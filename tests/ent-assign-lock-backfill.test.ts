/**
 * 1213A-B3 两支存量脚本（合成小库，不连真实数据；时钟注入固定毫秒数）：
 *   scripts/ent-assign-lock-backfill.cjs   锁定标记补写：空跑 / 快照 / 写 / 撤（E-1236 四，5,097 位口径）
 *   scripts/ent-audit-target-backfill.cjs  历史批量记录回填成按客户可查（E-1236 六.1）
 */
import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";

type 主 = (argv: string[], env: Record<string, string>, 现在?: () => number, 出?: (s: string) => void, 错?: (s: string) => void) => number;
const 锁脚本 = createRequire(import.meta.url)("../scripts/ent-assign-lock-backfill.cjs") as { 分类: (c: unknown[], 人工: Set<string>) => { 行: { id: string; 值: string }[]; 统计: Record<string, number> }; main: 主 };
const 对象脚本 = createRequire(import.meta.url)("../scripts/ent-audit-target-backfill.cjs") as { 捞ids: (d: string | null) => string[]; main: 主 };

const 钟 = () => 5_000_000;
const cuid = (n: number) => `c${String(n).padStart(24, "0")}`;
let 目录: string, 库: string, 出: string[], 错: string[];
const 跑 = (脚本: { main: 主 }, args: string[], env: Record<string, string> = {}) => { 出 = []; 错 = []; return 脚本.main([库, ...args], env, 钟, (s) => 出.push(s), (s) => 错.push(s)); };
const 改 = (sql: string, ...a: (string | number | null)[]) => { const d = new DatabaseSync(库); d.prepare(sql).run(...a); d.close(); };
const 查 = <T,>(sql: string, ...a: (string | number)[]) => { const d = new DatabaseSync(库, { readOnly: true }); const r = d.prepare(sql).all(...a) as T[]; d.close(); return r; };

beforeEach(() => {
  目录 = fs.mkdtempSync(path.join(os.tmpdir(), "assignlock-"));
  库 = path.join(目录, "t.db");
  const d = new DatabaseSync(库);
  d.exec(`create table User(id text primary key, name text, active integer);
    create table Customer(id text primary key, assignWay text, assignLock text, deletedAt integer, updatedAt integer);
    create table AuditLog(id text primary key, at integer, userId text, userName text, action text, entity text, entityId text, summary text, detail text);
    create table AuditLogTarget(auditLogId text not null, entity text not null, entityId text not null, primary key(auditLogId, entityId));
    create table EntReleaseCap(id text primary key, kind text, targetId text);
    create table Project(id text primary key, customerId text);
    insert into User values('op','操作员',1);`);
  d.close();
});

describe("锁定标记补写：分类", () => {
  it("公海捞取、个人自持按现值；人工改过的另算；标记已有的不动；脚本批量改过的（[批次 开头）不算人工", () => {
    const r = 锁脚本.分类([
      { id: "a", assignWay: "公海捞取", assignLock: null }, { id: "b", assignWay: "个人自持", assignLock: null },
      { id: "c", assignWay: "指定分配", assignLock: null }, { id: "d", assignWay: "指定分配", assignLock: null },
      { id: "e", assignWay: "个人自持", assignLock: "人工锁定" }, { id: "f", assignWay: "公海捞取", assignLock: null },
    ], new Set(["c", "f"]));
    expect(r.行).toEqual([{ id: "a", 值: "公海捞取" }, { id: "b", 值: "个人自持" }, { id: "c", 值: "人工锁定" }, { id: "f", 值: "公海捞取" }]);
    expect(r.统计).toEqual({ 客户数: 6, 公海捞取: 2, 个人自持: 1, 人工锁定: 1, 原来已有标记: 1 });
  });
});

describe("锁定标记补写：空跑 / 快照 / 写 / 撤", () => {
  const 造 = (含交接 = false) => {
    改("insert into Customer values('a','公海捞取',null,null,1)");
    改("insert into Customer values('b','个人自持',null,null,1)");
    改("insert into Customer values('c','指定分配',null,null,1)"); // 人工改过
    改("insert into Customer values('d','指定分配',null,null,1)"); // 脚本批量改过：不算
    改("insert into Customer values('e','自动分配',null,null,1)");
    改("insert into Customer values('x','公海捞取',null,100,1)"); // 已删：不算
    改("insert into AuditLog values('l1',1,'u','u','update','Customer','c','修改客户「甲」：分配方式',null)");
    改("insert into AuditLog values('l2',1,'u','u','update','Customer','d','[批次 X · 执行：Becky（服务商）· 依据 E-1] 分配方式 指定分配 → 自动分配',null)");
  };

  it("库里没有新列 / 新表：不跑", () => {
    const d = new DatabaseSync(库); d.exec("drop table AuditLogTarget"); d.close();
    expect(跑(锁脚本, [])).toBe(2);
  });

  it("空跑只读：出计数、存名单（600）和 sha256，库一行不变", () => {
    造();
    const 名单 = path.join(目录, "l.tsv");
    expect(跑(锁脚本, ["--list-out", 名单])).toBe(0);
    expect(出.join("\n")).toContain("公海捞取 1、个人自持 1、人工锁定 1，合计 3 位");
    expect(fs.readFileSync(名单, "utf8")).toBe("a\t公海捞取\nb\t个人自持\nc\t人工锁定\n");
    expect((fs.statSync(名单).mode & 0o777).toString(8)).toBe("600");
    expect(查("select count(*) n from Customer where assignLock is not null")[0]).toEqual({ n: 0 });
    expect(查("select count(*) n from AuditLog")[0]).toEqual({ n: 2 });
  });

  it("不带 CONFIRM、不认识的参数、没给 --snapshot、--expect 对不上：都不写", () => {
    造();
    const 快照 = path.join(目录, "s.json");
    expect(跑(锁脚本, ["--snapshot-out", 快照])).toBe(0);
    expect(跑(锁脚本, ["--apply", "--snapshot", 快照, "--expect", "3", "--operator", "op"])).toBe(2);
    expect(跑(锁脚本, ["--乱写"], { CONFIRM: "yes" })).toBe(2);
    expect(跑(锁脚本, ["--apply"], { CONFIRM: "yes" })).toBe(2);
    expect(跑(锁脚本, ["--apply", "--snapshot", 快照, "--expect", "4", "--operator", "op"], { CONFIRM: "yes" })).toBe(2);
    expect(查("select count(*) n from Customer where assignLock is not null")[0]).toEqual({ n: 0 });
  });

  it("写：每位标上对应值、一条批次日志 + 对象清单逐位记；updatedAt 不动；现值变了的跳过；撤回还原", () => {
    造();
    const 快照 = path.join(目录, "s.json");
    expect(跑(锁脚本, ["--snapshot-out", 快照])).toBe(0);
    改("update Customer set assignWay='自动分配' where id='b'"); // 快照后被别人改了
    expect(跑(锁脚本, ["--apply", "--snapshot", 快照, "--expect", "3", "--operator", "op"], { CONFIRM: "yes" })).toBe(0);
    expect(出.join("\n")).toContain("已写 2 位");
    expect(查("select id, assignLock from Customer where assignLock is not null order by id")).toEqual([{ id: "a", assignLock: "公海捞取" }, { id: "c", assignLock: "人工锁定" }]);
    expect(查("select count(*) n from Customer where updatedAt<>1")[0]).toEqual({ n: 0 });
    const 日志 = 查<{ id: string; entityId: string | null; summary: string }>("select id, entityId, summary from AuditLog where summary like '[批次 %' and summary not like '%l2%' and id not in ('l1','l2')");
    expect(日志).toHaveLength(1);
    expect(日志[0].entityId).toBeNull();
    expect(日志[0].summary).toContain("依据 E-1236");
    expect(查("select entityId from AuditLogTarget where auditLogId=? order by entityId", 日志[0].id).map((r) => (r as { entityId: string }).entityId)).toEqual(["a", "c"]);
    // 撤
    expect(跑(锁脚本, ["--undo", 快照, "--operator", "op"], { CONFIRM: "yes" })).toBe(0);
    expect(查("select count(*) n from Customer where assignLock is not null")[0]).toEqual({ n: 0 });
    expect(查("select count(*) n from AuditLogTarget where auditLogId=?", 日志[0].id)[0]).toEqual({ n: 0 });
  });

  it("撤回只撤本批对象清单里的：写时被人先标了的、写后分配方式又变过的、写后标记被改过的，都跳过单列", () => {
    造();
    改("insert into Customer values('f','个人自持',null,null,1)");
    改("insert into Customer values('g','公海捞取',null,null,1)");
    const 快照 = path.join(目录, "s.json");
    expect(跑(锁脚本, ["--snapshot-out", 快照])).toBe(0); // a b c f g 共 5 位
    改("update Customer set assignLock='人工锁定' where id='c'"); // 快照后、写之前被人先锁了（值和本批要写的一样）：写步跳过，不在清单里
    expect(跑(锁脚本, ["--apply", "--snapshot", 快照, "--expect", "5", "--operator", "op"], { CONFIRM: "yes" })).toBe(0);
    expect(出.join("\n")).toContain("已写 4 位");
    expect(fs.existsSync(快照 + ".batch")).toBe(true);
    expect(fs.existsSync(快照 + ".batch.tmp")).toBe(false);
    改("update Customer set assignWay='指定分配' where id='b'"); // 写后分配方式又变过
    改("update Customer set assignLock='人工锁定' where id='f'"); // 写后标记被人改了
    expect(跑(锁脚本, ["--undo", 快照, "--operator", "op"], { CONFIRM: "yes" })).toBe(0);
    expect(出.join("\n")).toContain("已撤回 2 位");
    expect(出.join("\n")).toContain("没动 2 位：b、f");
    expect(查("select id, assignLock from Customer where assignLock is not null order by id")).toEqual([
      { id: "b", assignLock: "个人自持" }, { id: "c", assignLock: "人工锁定" }, { id: "f", assignLock: "人工锁定" },
    ]);
  });

  it("再跑一遍空跑：已标的不再出现（可重复）", () => {
    造();
    const 快照 = path.join(目录, "s.json");
    跑(锁脚本, ["--snapshot-out", 快照]);
    跑(锁脚本, ["--apply", "--snapshot", 快照, "--expect", "3", "--operator", "op"], { CONFIRM: "yes" });
    跑(锁脚本, []);
    expect(出.join("\n")).toContain("公海捞取 0、个人自持 0、人工锁定 0，合计 0 位；原来已有标记 3 位不动");
  });
});

describe("历史批量记录回填成按客户可查", () => {
  it("捞 id：递归、去重、只要像 id 的字符串；坏 JSON / 空 = 没有", () => {
    expect(对象脚本.捞ids(JSON.stringify({ ids: [cuid(1), cuid(2), cuid(1)], 原负责人: [{ id: cuid(3), salesOwnerId: cuid(9) }], 给: "短" }))).toEqual([cuid(1), cuid(2), cuid(3), cuid(9)]);
    expect(对象脚本.捞ids("不是 json")).toEqual([]);
    expect(对象脚本.捞ids(null)).toEqual([]);
  });

  const 造 = (含交接 = false) => {
    for (const n of [1, 2, 3]) 改("insert into Customer values(?,?,null,null,1)", cuid(n), "指定分配");
    改("insert into Customer values(?,?,null,100,1)", cuid(4), "指定分配"); // 进了回收站的也认
    const 日志 = (id: string, action: string, entityId: string | null, detail: string | null, entity = "Customer") =>
      改("insert into AuditLog values(?,?,?,?,?,?,?,?,?)", id, 1, "u", "u", action, entity, entityId, "批量", detail);
    日志("g1", "pool", null, JSON.stringify({ ids: [cuid(1), cuid(2)] }));
    日志("g2", "delete", null, JSON.stringify({ 客户: [{ id: cuid(3) }, { id: cuid(4) }], 一起删掉的: { 联系人: [cuid(77)] } }));
    日志("g3", "assign", null, JSON.stringify({ salesOwnerId: cuid(88) })); // 只有用户 id：补不回
    日志("g4", "assign", null, null); // 没明细：补不回
    日志("g5", "update", cuid(1), JSON.stringify({ ids: [cuid(1)] })); // 对象栏有：不在范围
    日志("g6", "pool", null, JSON.stringify({ ids: ["p1"] }), "Project"); // 项目：不在范围
    改("insert into AuditLogTarget values('g7','Customer',?)", cuid(1));
    日志("g7", "pool", null, JSON.stringify({ ids: [cuid(1), cuid(2)] })); // 只有半份清单（缺 2）：补缺的
    改("insert into EntReleaseCap values(?,?,?)", cuid(101), "customer", cuid(1));
    改("insert into EntReleaseCap values(?,?,?)", cuid(102), "project", cuid(103));
    改("insert into Project values(?,?)", cuid(103), cuid(3));
    日志("r1", "release-cap-approve", null, JSON.stringify({ ids: [cuid(101), cuid(102)], 没成: [] })); // 明细是申请号：从申请表查客户
    if (含交接) {
      日志("t1", "assign", null, JSON.stringify({ ids: [cuid(1), cuid(2), cuid(3)], 交接中: true, 交接: [{ id: cuid(201), 原负责人: cuid(88), 客户: [cuid(2)] }] })); // 选了 3 位、真发起的只有 2
      日志("t2", "assign", null, JSON.stringify({ ids: [cuid(1)], 交接中: true, 交接: [] })); // 一位都没发起：不进
      日志("s1", "update", null, JSON.stringify({ 脚本: "ent-assign-lock-backfill.cjs", 批次: "x-undo", 没动的客户: [cuid(1), cuid(2)] })); // 我们自己脚本的批次日志：跳过
    }
    日志("r2", "release-cap-reject", null, JSON.stringify({ ids: [cuid(104)], 理由: "x" })); // 申请表里也没有：补不回
  };

  it("空跑只读：出条数（能补 / 补不回 / 涉及客户数 / 按动作分）", () => {
    造();
    const 名单 = path.join(目录, "p.tsv");
    expect(跑(对象脚本, ["--list-out", 名单])).toBe(0);
    expect(出.join("\n")).toContain("批量日志 7 条（含只有半份清单的）：能补 4 条（共 7 行、涉及 4 位客户），补不回 3 条；能补的按动作分：pool 2、delete 1、release-cap-approve 1");
    expect(fs.readFileSync(名单, "utf8").trim().split("\n")).toHaveLength(7);
    expect(查("select count(*) n from AuditLogTarget")[0]).toEqual({ n: 1 });
  });

  it("转让交接只取「交接[].客户」；脚本自己的批次日志（明细同时带脚本和批次 / 摘要 [批次 开头）不进清单也不算补不回", () => {
    造(true);
    改("insert into AuditLog values(?,?,?,?,?,?,?,?,?)", "s2", 1, "u", "u", "update", "Customer", null, "[批次 20261213-x · 执行：y] 回填", JSON.stringify({ ids: [cuid(1), cuid(2)] }));
    改("insert into AuditLog values(?,?,?,?,?,?,?,?,?)", "s3", 1, "u", "u", "pool-invalid", "Customer", null, "脚本改数据留的操作日志", JSON.stringify({ ids: [cuid(4)], 脚本: "x.cjs" })); // 只带脚本、没有批次：真动了客户，照回填
    const 名单 = path.join(目录, "t.tsv");
    expect(跑(对象脚本, ["--list-out", 名单])).toBe(0);
    const 行 = fs.readFileSync(名单, "utf8").trim().split("\n").map((l) => l.split("\t"));
    expect(行.filter(([a]) => a === "t1")).toEqual([["t1", cuid(2)]]);
    expect(行.some(([a]) => a === "t2" || a === "s1" || a === "s2")).toBe(false);
    expect(行.filter(([a]) => a === "s3")).toEqual([["s3", cuid(4)]]);
    expect(出.join("\n")).toContain("批量日志 10 条（含只有半份清单的）：能补 6 条（共 9 行、涉及 4 位客户），补不回 4 条");
  });

  it("写：--expect 对不上不写；写后每位客户按清单查得到；回滚文件提交后才落名；可撤、可重复", () => {
    造();
    const 回 = path.join(目录, "rb.json");
    expect(跑(对象脚本, ["--apply", "--expect", "8", "--rollback", 回, "--operator", "op"], { CONFIRM: "yes" })).toBe(2);
    expect(fs.existsSync(回)).toBe(false);
    expect(跑(对象脚本, ["--apply", "--expect", "7", "--rollback", 回, "--operator", "op"], { CONFIRM: "yes" })).toBe(0);
    expect(fs.existsSync(回 + ".tmp")).toBe(false);
    expect(查("select entityId from AuditLogTarget where auditLogId in ('g1','g2') order by entityId").map((r) => (r as { entityId: string }).entityId)).toEqual([1, 2, 3, 4].map(cuid));
    expect(查("select entityId from AuditLogTarget where auditLogId='g7' order by entityId").map((r) => (r as { entityId: string }).entityId)).toEqual([1, 2].map(cuid)); // 半份补齐
    expect(查("select entityId from AuditLogTarget where auditLogId='r1' order by entityId").map((r) => (r as { entityId: string }).entityId)).toEqual([1, 3].map(cuid)); // 申请号换成客户
    expect(JSON.parse(fs.readFileSync(回, "utf8")).pairs).toHaveLength(7);
    expect(跑(对象脚本, ["--apply", "--expect", "0", "--rollback", path.join(目录, "rb2.json"), "--operator", "op"], { CONFIRM: "yes" })).toBe(0); // 再跑：没有可补的
    expect(跑(对象脚本, ["--undo", 回, "--operator", "op"], { CONFIRM: "yes" })).toBe(0);
    expect(查("select count(*) n from AuditLogTarget where auditLogId in ('g1','g2')")[0]).toEqual({ n: 0 });
    expect(查("select count(*) n from AuditLogTarget where auditLogId='g7'")[0]).toEqual({ n: 1 }); // 原来那一行不是本批写的，不动；本批补的 2 被撤
  });
});
