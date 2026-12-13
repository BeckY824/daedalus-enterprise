/**
 * 1212A-193：客户「分配方式」跟项目走的存量补写脚本（scripts/ent-assign-mode-backfill.cjs，E-1236 算法 2）。
 * 合成小库，不连真实数据；时钟注入（固定毫秒数），不依赖真实今天。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const 脚本 = createRequire(import.meta.url)("../scripts/ent-assign-mode-backfill.cjs") as {
  算: (c: unknown[], p: unknown[], 人工: Set<string>) => { 甲: { id: string; 旧: string | null; 新: string; 导入: boolean }[]; 乙: { id: string; 导入: boolean }[]; 统计: Record<string, number> };
  main: (argv: string[], env: Record<string, string>, 现在?: () => number) => number;
};

const 钟 = () => 5_000_000;
const P = (id: string, customerId: string, assignMode: string | null, createdAt: number, importBatch: string | null = null) => ({ id, customerId, assignMode, createdAt, importBatch });

describe("算法 2：只看有值的项目取最早", () => {
  it("最早有值 = 自动分配才进两笔；并列 id 小者；全空保持原值；锁定与人工不动", () => {
    const 客户 = [
      { id: "甲1", assignWay: "指定分配" }, { id: "乙1", assignWay: null }, { id: "乙2", assignWay: "" },
      { id: "不是自动", assignWay: null }, { id: "全空", assignWay: "指定分配" }, { id: "公海", assignWay: "公海捞取" },
      { id: "个人", assignWay: "个人自持" }, { id: "人工", assignWay: null }, { id: "已是", assignWay: "自动分配" },
      { id: "并列", assignWay: null }, { id: "暂不", assignWay: "暂不分配" },
    ];
    const 项目 = [
      P("p1", "甲1", "自动分配", 10), P("p1b", "甲1", "指定分配", 20),
      P("p2", "乙1", null, 5), P("p2b", "乙1", "自动分配", 30, "批A"), // 更早的全空项目被跳过
      P("p3", "乙2", "自动分配", 7),
      P("p4", "不是自动", "指定分配", 1), P("p4b", "不是自动", "自动分配", 2),
      P("p5", "全空", null, 1), P("p5b", "全空", "  ", 2),
      P("p6", "公海", "自动分配", 1), P("p7", "个人", "自动分配", 1), P("p8", "人工", "自动分配", 1), P("p9", "已是", "自动分配", 1),
      P("pb", "并列", "指定分配", 9), P("pa", "并列", "自动分配", 9), // 并列取 id 小的 pa = 自动
      P("p10", "暂不", "自动分配", 1),
    ];
    const r = 脚本.算(客户, 项目, new Set(["人工"]));
    expect(r.甲.map((x) => x.id)).toEqual(["甲1"]);
    expect(r.乙.map((x) => x.id)).toEqual(["并列", "乙1", "乙2"].sort());
    expect(r.乙.find((x) => x.id === "乙1")!.导入).toBe(true);
    expect(r.乙.find((x) => x.id === "乙2")!.导入).toBe(false);
    expect(r.统计).toMatchObject({ 项目全空: 1, 已是目标值: 1, 人工锁定跳过: 1, 现值锁定且算出自动: 2 });
  });
});

describe("脚本读写（合成库）", () => {
  let 目录: string, 库: string, 日志: string[], 回: string;
  const 跑 = (args: string[], env: Record<string, string> = {}) => 脚本.main([库, ...args], env, 钟);
  const 查 = <T>(sql: string, ...a: (string | number)[]) => { const d = new DatabaseSync(库, { readOnly: true }); const r = d.prepare(sql).all(...a) as T[]; d.close(); return r; };
  const 改 = (sql: string, ...a: (string | number | null)[]) => { const d = new DatabaseSync(库); d.prepare(sql).run(...a); d.close(); };
  const 全部日志 = () => 日志.join("\n");
  const 出名单 = () => { const f = path.join(目录, "list.tsv"); 日志 = []; expect(跑(["--list-out", f])).toBe(0); return f; };
  const 写 = (名单: string, n: number, 额外: string[] = [], env: Record<string, string> = { CONFIRM: "yes" }) => 跑(["--apply", "--list", 名单, "--expect", String(n), "--rollback", 回, "--operator", "op", ...额外], env);
  const 加客户 = (id: string, no: number, way: string | null) => { 改("insert into Customer(id,name,customerNo,assignWay,updatedAt) values(?,?,?,?,1)", id, "客" + id, no, way); 改("insert into Project values(?,?,?,?,NULL,NULL)", "p" + id, id, "自动分配", 1); };
  const 客现值 = () => 查<{ assignWay: string | null }>("select assignWay from Customer order by customerNo").map((r) => r.assignWay);
  const 无写 = () => { expect(fs.existsSync(回)).toBe(false); expect(fs.existsSync(回 + ".tmp")).toBe(false); expect(查("select count(*) n from AuditLog")[0]).toEqual({ n: 1 }); };
  beforeEach(() => {
    目录 = fs.mkdtempSync(path.join(os.tmpdir(), "assignmode-"));
    库 = path.join(目录, "t.db");
    回 = path.join(目录, "rb.json");
    const d = new DatabaseSync(库);
    d.exec(`create table User(id text primary key, name text, active integer);
      create table Customer(id text primary key, name text, shortName text, customerNo integer, assignWay text, updatedAt integer, deletedAt integer, salesOwnerId text);
      create table CustomerPool(customerId text primary key);
      create table Project(id text primary key, customerId text, assignMode text, createdAt integer, importBatch text, deletedAt integer);
      create table AuditLog(id text primary key, at integer, userId text, userName text, action text, entity text, entityId text, summary text, detail text);`);
    d.prepare("insert into User values('op','操作员',1)").run();
    d.prepare("insert into User values('off','离职',0)").run();
    const 客 = d.prepare("insert into Customer values(?,?,?,?,?,?,NULL,?)");
    客.run("c甲", "客甲", null, 1, "指定分配", 111, "op"); 客.run("c乙", "客乙", null, 2, null, 222, "off"); 客.run("c人工", "客人工", null, 3, null, 333, "op"); 客.run("c公海", "客公海", null, 4, "公海捞取", 444, "op");
    const 项 = d.prepare("insert into Project values(?,?,?,?,?,NULL)");
    项.run("p甲", "c甲", "自动分配", 1, null); 项.run("p乙", "c乙", "自动分配", 1, "批"); 项.run("p人工", "c人工", "自动分配", 1, null); 项.run("p公海", "c公海", "自动分配", 1, null);
    项.run("p甲空", "c甲", null, 5, null); 项.run("p乙空", "c乙", "  ", 6, null);
    d.prepare("insert into CustomerPool values('c乙')").run();
    d.prepare("insert into AuditLog values('a1',1,'op','操作员','update','Customer','c人工','修改客户「客人工」：分配方式','[]')").run();
    d.close();
    日志 = [];
    vi.spyOn(console, "log").mockImplementation((s: string) => { 日志.push(String(s)); });
    vi.spyOn(console, "error").mockImplementation((s: string) => { 日志.push(String(s)); });
  });
  afterEach(() => { vi.restoreAllMocks(); fs.rmSync(目录, { recursive: true, force: true }); });

  it("空跑：只出计数，不写库；完整名单 600 权限、含 id / 组别 / 原值 / 新值，并打印文件 sha256", () => {
    const 清单 = path.join(目录, "ids.txt");
    expect(跑(["--list-out", 清单])).toBe(0);
    expect(日志.join("\n")).toMatch(/甲.*1 位/);
    expect(日志.join("\n")).toMatch(/乙.*1 位：导入 1、早建 0/);
    expect(日志.join("\n")).toMatch(/人工锁定而跳过 1 位/);
    expect((fs.statSync(清单).mode & 0o777).toString(8)).toBe("600");
    const 文本 = fs.readFileSync(清单, "utf8");
    expect(文本).toBe("c甲\t甲\t指定分配\t自动分配\nc乙\t乙\t\t自动分配\n");
    expect(日志.join("\n")).toContain(createHash("sha256").update(文本).digest("hex"));
    expect(查("select count(*) n from AuditLog")[0]).toEqual({ n: 1 });
  });

  it("写：缺 CONFIRM / expect 不等 / 操作人不在职 / 没给名单 / expect 不等于名单行数 / 名单哈希不对 都整体不写、不留回滚文件", () => {
    const 名单 = 出名单();
    expect(写(名单, 2, [], {})).toBe(2);
    expect(写(名单, 3)).toBe(2);
    expect(跑(["--apply", "--expect", "2", "--rollback", 回, "--operator", "op"], { CONFIRM: "yes" })).toBe(2);
    expect(跑(["--apply", "--list", 名单, "--expect", "2", "--rollback", 回, "--operator", "off"], { CONFIRM: "yes" })).toBe(1);
    expect(写(名单, 2, ["--list-sha256", "0".repeat(64)])).toBe(2);
    无写();
    expect(客现值()).toEqual(["指定分配", null, null, "公海捞取"]);
  });

  it("写后只动这一格：留痕一人一条（对象写法、带执行 / 对应行同名键）、不顶 updatedAt；再空跑为 0；撤回还原", () => {
    const 名单 = 出名单();
    const sha = createHash("sha256").update(fs.readFileSync(名单)).digest("hex");
    日志 = [];
    expect(写(名单, 2, ["--list-sha256", sha])).toBe(0);
    expect((fs.statSync(回).mode & 0o777).toString(8)).toBe("600");
    expect(fs.existsSync(回 + ".tmp")).toBe(false);
    expect(全部日志()).toMatch(/已写 2 位/);
    const 客 = 查<{ assignWay: string | null; updatedAt: number }>("select assignWay, updatedAt from Customer order by customerNo");
    expect(客.map((r) => r.assignWay)).toEqual(["自动分配", "自动分配", null, "公海捞取"]);
    expect(客.map((r) => r.updatedAt)).toEqual([111, 222, 333, 444]);
    const 志 = 查<{ summary: string; detail: string; entityId: string; at: number }>("select summary, detail, entityId, at from AuditLog where summary like '[批次 %'");
    expect(志).toHaveLength(2);
    expect(志[0].summary).toMatch(/^\[批次 assignmode-\d+-[0-9a-f]{6} · 执行：.*依据 E-1236\] 修改客户「.+」：分配方式 (指定分配|（空）) → 自动分配$/);
    expect(志.every((x) => x.at === 钟())).toBe(true);
    const 明 = (id: string) => JSON.parse(志.find((x) => x.entityId === id)!.detail) as Record<string, unknown>;
    expect(明("c甲")).toMatchObject({ 脚本: "ent-assign-mode-backfill.cjs", 表: "Customer", 键列: "id", 操作: "update", 执行: "Becky（服务商）", 依据: "E-1236", 对应行: { Customer: "c甲" }, 字段: "分配方式", 原值: "指定分配", 新值: "自动分配" });
    expect(明("c甲").批次).toMatch(/^assignmode-\d+-[0-9a-f]{6}$/);
    expect(明("c乙")).toMatchObject({ 原值: "（空）", 对应行: { Customer: "c乙" } });
    // 共用核对口径：摘要前缀、执行、依据、批次四项一致
    const 批 = String(明("c甲").批次);
    for (const x of 志) { const d = JSON.parse(x.detail) as Record<string, unknown>; expect(x.summary.startsWith(`[批次 ${批} · 执行：Becky（服务商）· 依据 E-1236]`)).toBe(true); expect([d.执行, d.依据, d.批次]).toEqual(["Becky（服务商）", "E-1236", 批]); }
    // 再空跑 = 0；本批的留痕以「[批次」开头，不算人工
    日志 = [];
    expect(跑([])).toBe(0);
    expect(日志.join("\n")).toMatch(/合计 0 位/);
    // 撤回
    expect(跑(["--undo", 回, "--operator", "op"], { CONFIRM: "yes" })).toBe(0);
    expect(查<{ assignWay: string | null; updatedAt: number }>("select assignWay, updatedAt from Customer order by customerNo").map((r) => [r.assignWay, r.updatedAt])).toEqual([["指定分配", 111], [null, 222], [null, 333], ["公海捞取", 444]]);
    const 撤志 = 查<{ summary: string; detail: string }>("select summary, detail from AuditLog where summary like '%撤回%'");
    expect(撤志).toHaveLength(2);
    expect(JSON.parse(撤志[0].detail)).toMatchObject({ 执行: "Becky（服务商）", 依据: "E-1236", 批次: `${批}-undo` });
    expect(撤志[0].summary.startsWith(`[批次 ${批}-undo · 执行：Becky（服务商）· 依据 E-1236]`)).toBe(true);
  });

  const 新增清单 = () => 回 + ".extra.tsv";
  it("一进一出（总数仍对）：名单外多出一位 → 跳过并单列，名单内照写（被删那位另算跳过）", () => {
    const 名单 = 出名单();
    改("update Customer set deletedAt=5 where id='c乙'"); // 出
    加客户("c丙", 9, null); // 进：总数仍是 2
    日志 = [];
    expect(写(名单, 2)).toBe(0);
    expect(全部日志()).toMatch(/名单外新增 1 位，已跳过/);
    expect(全部日志()).toMatch(/已写 1 位/);
    expect(客现值()).toEqual(["自动分配", null, null, "公海捞取", null]);
    expect(fs.readFileSync(新增清单(), "utf8")).toBe("c丙\t乙\t\t自动分配\n");
  });

  it("多一位：名单外新增一位 → 名单内两位照写，新增跳过、单列、清单 600 权限、不写库、不进回滚文件", () => {
    const 名单 = 出名单();
    加客户("c丙", 9, "指定分配");
    日志 = [];
    expect(写(名单, 2)).toBe(0);
    expect(全部日志()).toMatch(/已写 2 位/);
    expect(全部日志()).toMatch(/名单外新增 1 位，已跳过/);
    expect(客现值()).toEqual(["自动分配", "自动分配", null, "公海捞取", "指定分配"]);
    expect((fs.statSync(新增清单()).mode & 0o777).toString(8)).toBe("600");
    expect(fs.readFileSync(新增清单(), "utf8")).toBe("c丙\t甲\t指定分配\t自动分配\n");
    expect(JSON.parse(fs.readFileSync(回, "utf8")).rows.map((x: { id: string }) => x.id)).toEqual(["c甲", "c乙"]);
    expect(查("select count(*) n from AuditLog where entityId='c丙'")[0]).toEqual({ n: 0 });
  });

  it("没有名单外新增：不写新增清单、日志不提", () => {
    const 名单 = 出名单();
    日志 = [];
    expect(写(名单, 2)).toBe(0);
    expect(fs.existsSync(新增清单())).toBe(false);
    expect(全部日志()).not.toMatch(/名单外新增/);
  });

  it("--max-new：新增数超上限整笔不写（默认 50，51 位被拒、50 位照写）；上限须是数字", () => {
    const 名单 = 出名单();
    for (let i = 0; i < 51; i++) 加客户("x" + i, 100 + i, null);
    日志 = [];
    expect(写(名单, 2)).toBe(1);
    expect(全部日志()).toMatch(/名单外新增 51 位.*超过上限 50.*整笔不写/);
    无写();
    expect(fs.existsSync(新增清单())).toBe(false);
    expect(写(名单, 2, ["--max-new", "50"])).toBe(1);
    expect(写(名单, 2, ["--max-new", "abc"])).toBe(2);
    expect(写(名单, 2, ["--max-new", "-1"])).toBe(2);
    无写();
    改("update Customer set deletedAt=5 where id='x0'");
    日志 = [];
    expect(写(名单, 2)).toBe(0);
    expect(全部日志()).toMatch(/名单外新增 50 位，已跳过/);
    expect(客现值().filter((v) => v == null).length).toBe(1 + 51);
  });

  it("--max-new 0：任何新增都整笔不写", () => {
    const 名单 = 出名单();
    加客户("c丙", 9, null);
    expect(写(名单, 2, ["--max-new", "0"])).toBe(1);
    无写();
  });

  it("少一位：被删 / 被合并的跳过并列 id 和原因，其余照写", () => {
    const 名单 = 出名单();
    改("update Customer set deletedAt=5 where id='c乙'");
    日志 = [];
    expect(写(名单, 2)).toBe(0);
    expect(全部日志()).toMatch(/已写 1 位/);
    expect(全部日志()).toMatch(/跳过 1 位/);
    expect(全部日志()).toMatch(/c乙.*(已删除|合并)/);
    expect(客现值()).toEqual(["自动分配", null, null, "公海捞取"]);
    expect(JSON.parse(fs.readFileSync(回, "utf8")).rows.map((x: { id: string }) => x.id)).toEqual(["c甲"]);
    expect(查("select count(*) n from AuditLog where summary like '[批次 %'")[0]).toEqual({ n: 1 });
  });

  it("原值被改：名单里的人原值和名单不同 → 跳过并列原因；被改后条件不再满足的同样跳过", () => {
    const 名单 = 出名单();
    改("update Customer set assignWay='暂不分配' where id='c甲'"); // 现算里已不在两笔里
    改("update Customer set assignWay='指定分配' where id='c乙'"); // 现算里变成甲、原值和名单（空）不同
    日志 = [];
    expect(写(名单, 2)).toBe(0);
    expect(全部日志()).toMatch(/已写 0 位/);
    expect(全部日志()).toMatch(/c甲.*原值被改/);
    expect(全部日志()).toMatch(/c乙.*(原值|组别)/);
    expect(客现值()).toEqual(["暂不分配", "指定分配", null, "公海捞取"]);
    expect(查("select count(*) n from AuditLog")[0]).toEqual({ n: 1 });
  });

  it("提交失败：删 .tmp、不留正式回滚文件、不印「已写」、同一文件名可重试", () => {
    const 名单 = 出名单();
    // 提交时才报错：延迟外键，写日志的触发器往里塞一条找不到父行的记录
    改("create table Par(id integer primary key)");
    改("create table Chi(p integer references Par(id) deferrable initially deferred)");
    改("create trigger bad after insert on AuditLog begin insert into Chi values(1); end");
    日志 = [];
    expect(写(名单, 2)).toBe(1);
    expect(全部日志()).not.toMatch(/已写/);
    expect(全部日志()).toMatch(/没写/);
    无写();
    expect(客现值()).toEqual(["指定分配", null, null, "公海捞取"]);
    改("drop trigger bad");
    日志 = [];
    expect(写(名单, 2)).toBe(0); // 重试用同一个回滚文件名
    expect(fs.existsSync(回)).toBe(true);
    expect(fs.existsSync(回 + ".tmp")).toBe(false);
  });

  it("回滚文件已存在 / 上次留下 .tmp 都不写", () => {
    const 名单 = 出名单();
    fs.writeFileSync(回 + ".tmp", "x");
    expect(写(名单, 2)).toBe(2);
    expect(客现值()).toEqual(["指定分配", null, null, "公海捞取"]);
    fs.rmSync(回 + ".tmp");
    fs.writeFileSync(回, "x");
    expect(写(名单, 2)).toBe(2);
    expect(客现值()).toEqual(["指定分配", null, null, "公海捞取"]);
  });

  it("名单分类：只报计数（在公海、负责人已停用、名下另有分配方式为空的项目 / 客户数）", () => {
    const 名单 = 出名单();
    日志 = [];
    expect(跑(["--classify", "--list", 名单])).toBe(0);
    const 文 = 全部日志();
    expect(文).toMatch(/名单 2 位/);
    expect(文).toMatch(/现在在公海 1 位/);
    expect(文).toMatch(/负责人已停用 1 位/);
    expect(文).toMatch(/另有分配方式为空的项目 2 个（涉及 2 位客户）/);
    expect(文).not.toMatch(/客甲|客乙|c甲|c乙/);
    expect(查("select count(*) n from AuditLog")[0]).toEqual({ n: 1 });
  });

  it("撤回只撤没人再动过的：现值变了、或之后有人改过分配方式的都跳过", () => {
    const 名单 = 出名单();
    写(名单, 2);
    改("update Customer set assignWay='暂不分配' where id='c甲'"); // 现值变了
    改("insert into AuditLog values('a2',?,'op','操作员','update','Customer','c乙','修改客户「客乙」：分配方式','[]')", 钟() + 1); // 之后有人改过留痕
    日志 = [];
    expect(跑(["--undo", 回, "--operator", "op"], { CONFIRM: "yes" })).toBe(0);
    expect(日志.join("\n")).toMatch(/已撤回 0 位；现值已不是本批写的 1 位、之后有人改过分配方式的 1 位/);
    expect(客现值().slice(0, 2)).toEqual(["暂不分配", "自动分配"]);
  });

  it("不认识的参数、多给路径一律不跑", () => {
    expect(跑(["--bogus"])).toBe(2);
    expect(跑(["多余"])).toBe(2);
  });
});

describe("1214A-W 范围：补分配（目标取四种之一，E-1279）", () => {
  const 补 = (c: unknown[], p: unknown[], 人工 = new Set<string>()) => (脚本.算 as unknown as (c: unknown[], p: unknown[], 人: Set<string>, 范围: string) => { 甲: { id: string; 旧: string | null; 新: string }[]; 乙: { id: string; 新: string }[]; 统计: Record<string, number> })(c, p, 人工, "补分配");
  it("算：空现值补成目标值（四种）；指定分配只在目标是自动时改；别的现值、已锁的、目标不在四种之内、项目全空都不动并计数；默认范围行为不变", () => {
    const 客户 = [
      { id: "空暂", assignWay: null }, { id: "空指", assignWay: "" }, { id: "空持", assignWay: null }, { id: "空自", assignWay: null },
      { id: "指改自", assignWay: "指定分配" }, { id: "指目暂", assignWay: "指定分配" }, { id: "指目指", assignWay: "指定分配" },
      { id: "暂现", assignWay: "暂不分配" }, { id: "锁持", assignWay: "个人自持" }, { id: "锁海", assignWay: "公海捞取" },
      { id: "目标海", assignWay: null }, { id: "全空", assignWay: null }, { id: "人工", assignWay: null },
    ];
    const 项目 = [
      P("a1", "空暂", "暂不分配", 1), P("a2", "空指", "指定分配", 1), P("a3", "空持", "个人自持", 1), P("a4", "空自", "自动分配", 1),
      P("b1", "指改自", "自动分配", 1), P("b2", "指目暂", "暂不分配", 1), P("b3", "指目指", "指定分配", 1),
      P("c1", "暂现", "自动分配", 1), P("c2", "锁持", "暂不分配", 1), P("c3", "锁海", "自动分配", 1),
      P("d1", "目标海", "公海捞取", 1), P("d2", "全空", null, 1), P("d3", "人工", "暂不分配", 1),
      P("e0", "空暂", "自动分配", 9), // 更晚的不看
    ];
    const r = 补(客户, 项目, new Set(["人工"]));
    expect(r.甲.map((x) => [x.id, x.旧, x.新])).toEqual([["指改自", "指定分配", "自动分配"]]);
    expect(r.乙.map((x) => [x.id, x.新]).sort()).toEqual([["空指", "指定分配"], ["空暂", "暂不分配"], ["空持", "个人自持"], ["空自", "自动分配"]].sort());
    expect(r.统计).toMatchObject({ 项目全空: 1, 已是目标值: 1, 人工锁定跳过: 1, 现值锁定且算出自动: 2, 目标不在范围: 1, 别的现值不动: 1, 指定现值目标非自动不动: 1 });
    // 默认范围：只认自动分配，行为不变
    const 旧 = 脚本.算(客户, 项目, new Set(["人工"]));
    expect(旧.甲.map((x) => x.id)).toEqual(["指改自"]);
    expect(旧.乙.map((x) => x.id)).toEqual(["空自"]);
    expect(旧.统计.目标不在范围).toBe(0);
  });

  describe("脚本读写（合成库）", () => {
    let 目录: string, 库: string, 日志: string[], 回: string;
    const 跑 = (args: string[], env: Record<string, string> = {}) => 脚本.main([库, ...args], env, 钟);
    const 查 = <T>(sql: string) => { const d = new DatabaseSync(库, { readOnly: true }); const r = d.prepare(sql).all() as T[]; d.close(); return r; };
    const 改 = (sql: string) => { const d = new DatabaseSync(库); d.exec(sql); d.close(); };
    const 现值 = () => 查<{ id: string; assignWay: string | null }>("select id, assignWay from Customer order by customerNo").map((r) => `${r.id}=${r.assignWay ?? ""}`);
    const 初始 = ["c1=", "c2=", "c3=", "c4=指定分配", "c5=", "c6=个人自持", "c7=暂不分配"];
    beforeEach(() => {
      目录 = fs.mkdtempSync(path.join(os.tmpdir(), "assignmode-b-"));
      库 = path.join(目录, "t.db");
      回 = path.join(目录, "rb.json");
      const d = new DatabaseSync(库);
      d.exec(`create table User(id text primary key, name text, active integer);
        create table Customer(id text primary key, name text, shortName text, customerNo integer, assignWay text, updatedAt integer, deletedAt integer, salesOwnerId text);
        create table CustomerPool(customerId text primary key);
        create table Project(id text primary key, customerId text, assignMode text, createdAt integer, importBatch text, deletedAt integer);
        create table AuditLog(id text primary key, at integer, userId text, userName text, action text, entity text, entityId text, summary text, detail text);
        insert into User values('op','操作员',1);
        insert into Customer values('c1','客1',NULL,1,NULL,11,NULL,'op'),('c2','客2',NULL,2,NULL,12,NULL,'op'),('c3','客3',NULL,3,NULL,13,NULL,'op'),('c4','客4',NULL,4,'指定分配',14,NULL,'op'),('c5','客5',NULL,5,NULL,15,NULL,'op'),('c6','客6',NULL,6,'个人自持',16,NULL,'op'),('c7','客7',NULL,7,'暂不分配',17,NULL,'op');
        insert into Project values('p1','c1','暂不分配',1,NULL,NULL),('p2','c2','指定分配',1,NULL,NULL),('p3','c3','个人自持',1,NULL,NULL),('p4','c4','自动分配',1,NULL,NULL),('p5','c5',NULL,1,NULL,NULL),('p6','c6','暂不分配',1,NULL,NULL),('p7','c7','自动分配',1,NULL,NULL);`);
      d.close();
      日志 = [];
      vi.spyOn(console, "log").mockImplementation((s: string) => { 日志.push(String(s)); });
      vi.spyOn(console, "error").mockImplementation((s: string) => { 日志.push(String(s)); });
    });
    afterEach(() => { vi.restoreAllMocks(); fs.rmSync(目录, { recursive: true, force: true }); });
    const 出单 = () => { const f = path.join(目录, "l.tsv"); 日志 = []; expect(跑(["--scope", "补分配", "--list-out", f])).toBe(0); return f; };
    const 写 = (名单: string, n: number, 额外: string[] = ["--scope", "补分配"]) => 跑(["--apply", "--list", 名单, "--expect", String(n), "--rollback", 回, "--operator", "op", "--basis", "E-1279", ...额外], { CONFIRM: "yes" });

    it("空跑按构成出计数（按新值），名单第四列各写各的目标值；没给范围时一位不出（旧行为）", () => {
      const f = 出单();
      const 文 = 日志.join("\n");
      expect(文).toMatch(/甲按新值：自动分配 1、暂不分配 0、指定分配 0、个人自持 0/);
      expect(文).toMatch(/乙按新值：自动分配 0、暂不分配 1、指定分配 1、个人自持 1/);
      expect(文).toMatch(/合计 4 位/);
      expect(fs.readFileSync(f, "utf8")).toBe("c4\t甲\t指定分配\t自动分配\nc1\t乙\t\t暂不分配\nc2\t乙\t\t指定分配\nc3\t乙\t\t个人自持\n");
      日志 = [];
      expect(跑([])).toBe(0);
      expect(日志.join("\n")).toMatch(/合计 1 位/); // 旧范围只有 c4 → 自动
      expect(查("select count(*) n from AuditLog")[0]).toEqual({ n: 0 });
    });

    it("范围不认识 / 名单新值不在本范围（用默认范围写补分配名单）都不写", () => {
      const f = 出单();
      expect(跑(["--scope", "全部"])).toBe(2);
      expect(写(f, 4, [])).toBe(2); // 没带范围 = 自动，名单里有暂不分配
      expect(现值()).toEqual(初始);
      expect(fs.existsSync(回)).toBe(false);
    });

    it("写：每位只改这一格、留痕写清从什么到什么、回读一致；重复写不多写；撤回逐位还原且不动写后被人改过的", () => {
      const f = 出单();
      日志 = [];
      expect(写(f, 4)).toBe(0);
      expect(现值()).toEqual(["c1=暂不分配", "c2=指定分配", "c3=个人自持", "c4=自动分配", "c5=", "c6=个人自持", "c7=暂不分配"]);
      expect(查<{ updatedAt: number }>("select updatedAt from Customer order by customerNo").map((r) => r.updatedAt)).toEqual([11, 12, 13, 14, 15, 16, 17]);
      const 志 = 查<{ summary: string; detail: string }>("select summary, detail from AuditLog");
      expect(志).toHaveLength(4);
      expect(志.map((x) => x.summary.replace(/^.*：分配方式 /, "")).sort()).toEqual(["指定分配 → 自动分配", "（空） → 个人自持", "（空） → 指定分配", "（空） → 暂不分配"].sort());
      expect(志.every((x) => x.summary.includes("依据 E-1279"))).toBe(true);
      // 重复写：换一个回滚文件名再写同一份名单 → 一位不多写
      const 回2 = path.join(目录, "rb2.json");
      日志 = [];
      expect(跑(["--apply", "--list", f, "--expect", "4", "--rollback", 回2, "--operator", "op", "--scope", "补分配"], { CONFIRM: "yes" })).toBe(0);
      expect(日志.join("\n")).toMatch(/已写 0 位.*名单里跳过 4 位/);
      expect(查("select count(*) n from AuditLog")[0]).toEqual({ n: 4 });
      // 撤回：c2 写后被人改过 → 不动
      改("update Customer set assignWay='暂不分配' where id='c2'");
      日志 = [];
      expect(跑(["--undo", 回, "--operator", "op"], { CONFIRM: "yes" })).toBe(0);
      expect(日志.join("\n")).toMatch(/已撤回 3 位；现值已不是本批写的 1 位/);
      expect(现值()).toEqual(["c1=", "c2=暂不分配", "c3=", "c4=指定分配", "c5=", "c6=个人自持", "c7=暂不分配"]);
    });

    it("写的过程中有人改过的那位跳过并计数；名单外新增只单列不写", () => {
      const f = 出单();
      改("update Customer set assignWay='暂不分配' where id='c1'"); // 被人改过
      改("insert into Customer values('c8','客8',NULL,8,NULL,18,NULL,'op'); insert into Project values('p8','c8','指定分配',1,NULL,NULL)"); // 名单外新增
      日志 = [];
      expect(写(f, 4)).toBe(0);
      const 文 = 日志.join("\n");
      expect(文).toMatch(/已写 3 位/);
      expect(文).toMatch(/名单里跳过 1 位/);
      expect(文).toMatch(/c1\t/);
      expect(文).toMatch(/名单外新增 1 位，已跳过/);
      expect(现值()).toEqual(["c1=暂不分配", "c2=指定分配", "c3=个人自持", "c4=自动分配", "c5=", "c6=个人自持", "c7=暂不分配", "c8="]);
      expect(fs.readFileSync(回 + ".extra.tsv", "utf8")).toBe("c8\t乙\t\t指定分配\n");
    });
  });
});
