/**
 * 1213A-assignstock：客户分配方式按项目全量重算的存量脚本 scripts/ent-assign-derive-backfill.cjs（合成小库，不连真实数据；时钟注入固定毫秒数）。
 * 两部分：
 *   一、规则守卫：脚本里的「算」是 src/lib/enterprise/assign-derive.ts 的 cjs 版，逐种组合和 TS 版比对（含设置里改名后的名字表），改一边另一边红。
 *   二、脚本流程：前置拒跑 / 空跑只读 / 快照 / 写（只写现值还等于旧值、没锁定、项目没变的）/ 分段重试 / 写后核 / 撤。
 */
import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { 推导客户分配, 推导们, 锁定项id, 锁定名表认法, type 锁定名表 } from "@/lib/enterprise/assign-derive";
import { 批量批次, 批量说明 } from "@/lib/enterprise/history-batch";

type 钩子类型 = { 段前?: (段号: number, 次: number) => void; 段内?: (段号: number, 次: number, 已写: number) => void };
type 主 = (argv: string[], env: Record<string, string>, 现在?: () => number, 出?: (s: string) => void, 错?: (s: string) => void, 钩子?: 钩子类型) => number;
type 脚本类型 = {
  推导客户分配: (c: unknown, p: unknown[], 名?: 锁定名表) => unknown;
  推导们: (c: unknown[], p: unknown[], 名?: 锁定名表) => { 变: { id: string; 旧: string | null; 新: string }[]; 统计: Record<string, number> };
  锁定名表认法: (行们: { id: string; name: string }[]) => 锁定名表;
  main: 主;
};
const 脚本 = createRequire(import.meta.url)("../scripts/ent-assign-derive-backfill.cjs") as 脚本类型;

const 钟 = () => 5_000_000;
const 起 = 1_000_000_000_000;

describe("规则守卫：脚本的算 = assign-derive.ts 的算", () => {
  const 现值们 = [null, "", " ", "指定分配", "自动分配", "暂不分配", "公海捞取", "个人自持", " 个人自持 ", "展会项目", "自拓"];
  const 模式们 = [null, "", "指定分配", "自动分配", "暂不分配", "展会项目"];
  const 名表们: (锁定名表 | undefined)[] = [undefined, { 公海捞取: ["公海捞取", "展会项目"], 个人自持: ["个人自持", "自拓"] }];
  it("现值 × 标记 × 名字表 × 最多三个项目（值、先后、并列、时间类型）：判定逐个相同", () => {
    let 比了 = 0;
    for (const 名 of 名表们) for (const 现 of 现值们) for (const 锁 of [null, "", "人工锁定", "公海捞取", "个人自持"]) for (const a of 模式们) for (const b of 模式们) for (const c of [null, "自动分配"]) for (const 并列 of [false, true]) {
      const 项目们 = [
        { id: "p1", customerId: "c", assignMode: a, createdAt: 起 + 1 },
        { id: "p2", customerId: "c", assignMode: b, createdAt: new Date(起 + (并列 ? 1 : 2)) },
        { id: "p3", customerId: "c", assignMode: c, createdAt: new Date(起 + 3).toISOString() },
      ];
      const 客户 = { id: "c", assignWay: 现, assignLock: 锁 };
      expect(脚本.推导客户分配(客户, 项目们, 名), JSON.stringify({ 现, 锁, a, b, c, 并列, 名 })).toEqual(推导客户分配(客户, 项目们, 名));
      比了++;
    }
    expect(比了).toBe(2 * 11 * 5 * 6 * 6 * 2 * 2);
  });

  it("一批：推导们 的 变 / 统计 相同（脚本多带一个「原」= 库里原值，其余同形）", () => {
    const 客户们 = [
      { id: "c3", assignWay: "指定分配" }, { id: "c1", assignWay: null }, { id: "c2", assignWay: "公海捞取" }, { id: "c4", assignWay: "展会项目" },
      { id: "c5", assignWay: "个人自持" }, { id: "c6", assignWay: "指定分配", assignLock: "人工锁定" }, { id: "c7", assignWay: "指定分配" }, { id: "c8", assignWay: "" },
    ];
    const 项目们 = ["c1", "c2", "c3", "c4", "c5", "c6", "c8"].map((c, i) => ({ id: `p${i}`, customerId: c, assignMode: "自动分配", createdAt: 起 + i })).concat([{ id: "p9", customerId: "c7", assignMode: null as never, createdAt: 起 }]);
    const 名: 锁定名表 = { 公海捞取: ["公海捞取", "展会项目"], 个人自持: ["个人自持"] };
    for (const n of [undefined, 名]) {
      const a = 脚本.推导们(客户们, 项目们, n);
      const b = 推导们(客户们, 项目们, n);
      expect(a.统计).toEqual(b.统计);
      expect(a.变.map(({ id, 旧, 新 }) => ({ id, 旧, 新 }))).toEqual(b.变);
    }
  });

  it("名字表怎么认：脚本的认法 = TS 版（没改名 / 改名 / 原名被别的项占了 / 那项不在 / 名字带空格），逐组相同", () => {
    const 行 = (id: string, name: string) => ({ id, name });
    const 们 = [
      [], [行("dict-assign-2", "公海捞取"), 行("dict-assign-4", "个人自持")], [行("dict-assign-2", "展会项目")], [行("dict-assign-2", "展会项目"), 行("x", "公海捞取")],
      [行("dict-assign-4", "自拓"), 行("y", " 个人自持 ")], [行("dict-assign-2", " "), 行("x", "公海捞取")], [行("x", "公海捞取"), 行("z", "展会项目")],
    ];
    for (const 一 of 们) expect(脚本.锁定名表认法(一), JSON.stringify(一)).toEqual(锁定名表认法(一));
    expect(脚本.锁定名表认法([行("dict-assign-2", "展会项目"), 行("x", "公海捞取")])).toEqual({ 公海捞取: ["展会项目"], 个人自持: ["个人自持"] });
  });

  it("字典里两项的固定 id 和 TS 版一致（脚本里写死的那份）", () => {
    const 源 = fs.readFileSync(path.join(__dirname, "../scripts/ent-assign-derive-backfill.cjs"), "utf8");
    expect(源).toContain(`公海捞取: "${锁定项id.公海捞取}"`);
    expect(源).toContain(`个人自持: "${锁定项id.个人自持}"`);
  });
});

/* ───────── 脚本流程 ───────── */

let 目录: string, 库: string, 出: string[], 错: string[];
const 跑 = (args: string[], env: Record<string, string> = {}, 钩子?: Parameters<主>[5]) => { 出 = []; 错 = []; return 脚本.main([库, ...args], env, 钟, (s) => 出.push(s), (s) => 错.push(s), 钩子); };
const 改 = (sql: string, ...a: (string | number | null)[]) => { const d = new DatabaseSync(库); d.prepare(sql).run(...a); d.close(); };
const 查 = <T,>(sql: string, ...a: (string | number)[]) => { const d = new DatabaseSync(库, { readOnly: true }); const r = d.prepare(sql).all(...a) as T[]; d.close(); return r; };
const 客 = (id: string, 方式: string | null, 锁: string | null = null, 删: number | null = null) => 改("insert into Customer(id,assignWay,assignLock,deletedAt,updatedAt,customerNo) values(?,?,?,?,1,?)", id, 方式, 锁, 删, id.charCodeAt(0));
const 项 = (id: string, c: string, 方式: string | null, 第几: number, 删: number | null = null) => 改("insert into Project values(?,?,?,?,?)", id, c, 方式, 起 + 第几 * 1000, 删);
const 快照路径 = () => path.join(目录, "s.json");
const 现 = (id: string) => (查<{ assignWay: string | null }>("select assignWay from Customer where id=?", id)[0]).assignWay;

beforeEach(() => {
  目录 = fs.mkdtempSync(path.join(os.tmpdir(), "assignderive-"));
  库 = path.join(目录, "t.db");
  const d = new DatabaseSync(库);
  d.exec(`create table User(id text primary key, name text, active integer);
    create table Customer(id text primary key, assignWay text, assignLock text, deletedAt integer, updatedAt integer, customerNo integer);
    create table Project(id text primary key, customerId text, assignMode text, createdAt integer, deletedAt integer);
    create table AuditLog(id text primary key, at integer, userId text, userName text, action text, entity text, entityId text, summary text, detail text);
    create table EntDictItem(id text primary key, kind text, name text);
    insert into User values('op','操作员',1);`);
  d.close();
});

/** 一份覆盖各类的小库：a 空→自动；b 指定→自动；c 已是；d 公海捞取（锁）；e 个人自持（锁）；f 人工锁定标记；g 项目全空；h 没项目；x 已删 */
const 造 = () => {
  客("a", null); 项("pa", "a", "自动分配", 1);
  客("b", "指定分配"); 项("pb", "b", "自动分配", 1); 项("pb2", "b", "暂不分配", 2);
  客("c", "自动分配"); 项("pc", "c", "自动分配", 1);
  客("d", "公海捞取"); 项("pd", "d", "自动分配", 1);
  客("e", "个人自持"); 项("pe", "e", "自动分配", 1);
  客("f", "指定分配", "人工锁定"); 项("pf", "f", "自动分配", 1);
  客("g", "指定分配"); 项("pg", "g", null, 1);
  客("h", "暂不分配");
  客("x", null, null, 100); 项("px", "x", "自动分配", 1);
  客("i", "暂不分配"); 项("pi0", "i", null, 1); 项("pi1", "i", "指定分配", 2); 项("pi2", "i", "自动分配", 3, 100); // 删了的项目不算
};

describe("前置：没写锁定标记就拒跑", () => {
  it("页面上人工改过分配方式、却没标记、现值也不是锁定名：空跑 / 快照 / 写都拒（退出码 3），提示先写锁定标记，库一行不变", () => {
    造();
    改("insert into AuditLog values('l1',1,'u','u','update','Customer','b','修改客户「甲」：分配方式',null)");
    expect(跑([])).toBe(3);
    expect(错.join("\n")).toContain("先写锁定标记");
    expect(跑(["--snap", 快照路径()])).toBe(3);
    expect(fs.existsSync(快照路径())).toBe(false);
    expect(跑(["--write", 快照路径(), "--expect", "0", "--operator", "op", "--snapshot-sha256", "0".repeat(64)], { CONFIRM: "yes" })).toBe(3); // 前置先拦，不会去读快照、不会写
    expect(查("select count(*) n from AuditLog")[0]).toEqual({ n: 1 });
    expect(现("b")).toBe("指定分配");
  });

  it("标记写过（人工锁定）或现值本来就是锁定名：放行；脚本批量改过的留痕（[批次 开头）不算人工", () => {
    造();
    改("insert into AuditLog values('l1',1,'u','u','update','Customer','f','修改客户「甲」：分配方式',null)"); // f 已有人工锁定标记
    改("insert into AuditLog values('l2',1,'u','u','update','Customer','d','修改客户「乙」：分配方式',null)"); // d 现值公海捞取，本来就锁
    改("insert into AuditLog values('l3',1,'u','u','update','Customer','b','[批次 X · 执行：Becky（服务商）· 依据 E-1] 分配方式 指定分配 → 自动分配',null)");
    expect(跑([])).toBe(0);
  });

  it("库里没有字典表：不跑", () => {
    const d = new DatabaseSync(库); d.exec("drop table EntDictItem"); d.close();
    expect(跑([])).toBe(2);
  });
});

describe("空跑 / 快照", () => {
  it("空跑只读：只出计数和旧→新分布，不出客户 id；库不变", () => {
    造();
    expect(跑([])).toBe(0);
    const 文 = 出.join("\n");
    expect(文).toContain("没删客户 9 位：要改 3（空→值 1、值A→值B 2）、已是 1、锁定不动 3（人工锁定 1、公海捞取 1、个人自持 1）、项目全空不动 2");
    expect(文).toContain("（空） → 自动分配：1 位");
    expect(文).toContain("指定分配 → 自动分配：1 位");
    expect(文).toContain("暂不分配 → 指定分配：1 位");
    expect(文).not.toMatch(/\b[abcdefghi]\b：|pa\b/);
    expect(查("select count(*) n from AuditLog")[0]).toEqual({ n: 0 });
    expect(查("select count(*) n from Customer where assignWay='自动分配'")[0]).toEqual({ n: 1 });
  });

  it("设置里改名后：现名客户算锁定不动（字典里查，不写死）", () => {
    造();
    改("insert into EntDictItem values('dict-assign-2','assign','展会项目')");
    客("j", "展会项目"); 项("pj", "j", "自动分配", 1);
    expect(跑([])).toBe(0);
    expect(出.join("\n")).toContain("没删客户 10 位：要改 3");
    expect(出.join("\n")).toContain("公海捞取 2");
  });

  it("快照：存要改的每位（id、旧、新）、权限 600、打印 sha256；只认不带 CONFIRM 的只读", () => {
    造();
    expect(跑(["--snap", 快照路径()])).toBe(0);
    const j = JSON.parse(fs.readFileSync(快照路径(), "utf8"));
    expect(j.rows.map((x: { id: string; 旧: string | null; 新: string }) => [x.id, x.旧, x.新])).toEqual([["a", null, "自动分配"], ["b", "指定分配", "自动分配"], ["i", "暂不分配", "指定分配"]]);
    expect((fs.statSync(快照路径()).mode & 0o777).toString(8)).toBe("600");
    expect(出.join("\n")).toMatch(/sha256 [0-9a-f]{64}/);
  });

  it("不认识的参数 / 参数重复 / 没给库 / 同时给两种模式：不跑", () => {
    造();
    expect(跑(["--乱写"])).toBe(2);
    expect(跑(["--snap", 快照路径(), "--snap", 快照路径()])).toBe(2);
    expect(跑(["--snap", 快照路径(), "--check", 快照路径()])).toBe(2);
    expect(跑(["--expect", "3"])).toBe(2);
  });
});

describe("写 / 写后核 / 撤", () => {
  const 校验和 = () => createHash("sha256").update(fs.readFileSync(快照路径(), "utf8")).digest("hex");
  const 写命令 = (n: number, 额外: string[] = []) => ["--write", 快照路径(), "--expect", String(n), "--operator", "op", ...(额外.includes("--snapshot-sha256") ? [] : ["--snapshot-sha256", 校验和()]), ...额外];
  const 取快照 = () => { 造(); expect(跑(["--snap", 快照路径()])).toBe(0); };
  const 批次 = () => fs.readFileSync(快照路径() + ".batch", "utf8").trim();
  const 本批日志 = () => 查<{ id: string; entityId: string; summary: string; detail: string }>("select id, entityId, summary, detail from AuditLog where json_extract(detail,'$.批次')=? order by entityId", 批次());

  it("不带 CONFIRM、--expect 对不上、sha256 对不上、不带 --snapshot-sha256：都不写", () => {
    取快照();
    expect(跑(写命令(3))).toBe(2);
    expect(跑(写命令(4), { CONFIRM: "yes" })).toBe(2);
    expect(跑(写命令(3, ["--snapshot-sha256", "0".repeat(64)]), { CONFIRM: "yes" })).toBe(2);
    expect(跑(["--write", 快照路径(), "--expect", "3", "--operator", "op"], { CONFIRM: "yes" })).toBe(2);
    expect(错.join("\n")).toContain("必须带 --snapshot-sha256");
    expect(现("a")).toBeNull();
    expect(查("select count(*) n from AuditLog")[0]).toEqual({ n: 0 });
    expect(fs.existsSync(快照路径() + ".batch")).toBe(false);
  });

  it("写：只写要改的；每位客户一条日志（说明只有「分配方式：旧 → 新…」、不带全公司总数）；updatedAt 不动；锁定的不碰；批次号落文件；--check 全对", () => {
    取快照();
    expect(跑(写命令(3), { CONFIRM: "yes" })).toBe(0);
    expect(出.join("\n")).toContain("已写 3 位");
    expect([现("a"), 现("b"), 现("i"), 现("c"), 现("d"), 现("e"), 现("f"), 现("g"), 现("h")]).toEqual(["自动分配", "自动分配", "指定分配", "自动分配", "公海捞取", "个人自持", "指定分配", "指定分配", "暂不分配"]);
    expect(查("select count(*) n from Customer where updatedAt<>1")[0]).toEqual({ n: 0 });
    const 日志 = 本批日志();
    expect(日志.map((l) => l.entityId)).toEqual(["a", "b", "i"]); // 每位恰好一条
    expect(查("select count(*) n from AuditLog")[0]).toEqual({ n: 3 });
    expect(日志.map((l) => 批量说明(l.summary))).toEqual(["分配方式：（空） → 自动分配（按名下最早有值的项目）", "分配方式：指定分配 → 自动分配（按名下最早有值的项目）", "分配方式：暂不分配 → 指定分配（按名下最早有值的项目）"]);
    for (const l of 日志) {
      expect(l.summary).toContain("依据 E-1236");
      expect(l.summary).not.toMatch(/\d+ 位|全公司|共 \d+/); // 不带总数
      expect(JSON.parse(l.detail)).toMatchObject({ 脚本: "ent-assign-derive-backfill.cjs", 批次: 批次(), 字段: "分配方式", 对应行: { Customer: l.entityId } });
    }
    expect(批次()).toMatch(/-assign-derive$/);
    expect(查("select count(*) n from sqlite_master where name='AuditLogTarget'")[0]).toEqual({ n: 0 }); // 不再用对象清单表
    expect(跑(["--check", 快照路径()])).toBe(0);
    expect(出.join("\n")).toContain("现值 = 新值 3、已撤回 0、写后有人正常改过 0（单列、不算错）、对不上 0");
    expect(出.join("\n")).toContain("要改 0");
  });

  it("客户「历史变更」：日志认得出是系统批量修正、同一批折成一组，看到的句子看得懂且不露批次号 / 依据号", () => {
    取快照();
    expect(跑(写命令(3), { CONFIRM: "yes" })).toBe(0);
    for (const l of 本批日志()) {
      expect(批量批次({ userId: "op", userName: "操作员", summary: l.summary, detail: l.detail })).toBe(批次()); // 同一批同一天折一行
      const 看到 = 批量说明(l.summary);
      expect(看到).toMatch(/^分配方式：.+ → .+（按名下最早有值的项目）$/);
      expect(看到).not.toContain(批次());
      expect(看到).not.toMatch(/E-\d+|批次|Becky/);
    }
    // 撤回那条同样不露批次号 / 依据号
    expect(跑(["--undo", 快照路径(), "--operator", "op"], { CONFIRM: "yes" })).toBe(0);
    for (const l of 查<{ summary: string; detail: string }>("select summary, detail from AuditLog where json_extract(detail,'$.批次')=?", `${批次()}-undo`)) {
      expect(批量批次({ userId: "op", userName: "操作员", summary: l.summary, detail: l.detail })).toBe(`${批次()}-undo`);
      expect(批量说明(l.summary)).toMatch(/^撤回：分配方式：.+ → .+$/);
      expect(批量说明(l.summary)).not.toMatch(/E-\d+|批次|Becky/);
    }
  });

  it("写之前有变化的跳过并分原因：现值被改了、被人工锁定了、项目又变了、客户删了；其余照写", () => {
    取快照();
    改("update Customer set assignWay='自动分配' where id='a'"); // 快照后被人改成目标值：现值不等于旧值
    改("update Customer set assignLock='人工锁定' where id='b'"); // 被人工锁
    改("update Project set assignMode='暂不分配' where id='pi1'"); // 项目变了：现算 ≠ 快照新值
    expect(跑(写命令(3), { CONFIRM: "yes" })).toBe(0);
    expect(出.join("\n")).toContain("已写 0 位");
    expect(出.join("\n")).toContain("跳过：现值变了 1、被锁定 1、项目变了 1、客户没了 0");
    expect(现("b")).toBe("指定分配");
    expect(现("i")).toBe("暂不分配");
    // 删客户
    改("update Customer set deletedAt=5 where id='a'");
    expect(跑(写命令(3), { CONFIRM: "yes" })).toBe(0);
    expect(出.join("\n")).toContain("客户没了 1");
  });

  it("分段（每 500 位一段）+ 每段重试：第一段失败一次自动重试成功；某段连失败 3 次放弃，其余段照写，再跑同一条命令接着写、不重复", () => {
    for (let i = 0; i < 1100; i++) { 客(`k${String(i).padStart(4, "0")}`, null); 项(`pk${i}`, `k${String(i).padStart(4, "0")}`, "自动分配", 1); }
    expect(跑(["--snap", 快照路径()])).toBe(0);
    let 次数 = 0;
    expect(跑(写命令(1100), { CONFIRM: "yes" }, { 段前: (段, 次) => { if (段 === 0 && 次 === 1) { 次数++; throw new Error("假的忙"); } } })).toBe(0);
    expect(次数).toBe(1);
    expect(出.join("\n")).toContain("已写 1100 位");
    expect(查("select count(*) n from Customer where assignWay='自动分配'")[0]).toEqual({ n: 1100 });
    // 第二批：第二段（501–1000）连败 3 次
    改("update Customer set assignWay=null");
    改("delete from AuditLog");
    fs.unlinkSync(快照路径() + ".batch"); fs.unlinkSync(快照路径());
    expect(跑(["--snap", 快照路径()])).toBe(0);
    expect(跑(写命令(1100), { CONFIRM: "yes" }, { 段前: (段) => { if (段 === 1) throw new Error("假的忙"); } })).toBe(1);
    expect(错.join("\n")).toContain("重试 3 次仍失败，放弃（500 位没写）");
    expect(查("select count(*) n from Customer where assignWay='自动分配'")[0]).toEqual({ n: 600 });
    // 接着写：已写的 600 不重复，补写剩下 500
    expect(跑(写命令(1100), { CONFIRM: "yes" })).toBe(0);
    expect(出.join("\n")).toContain("已写 500 位（本批共 1100 位");
    expect(查("select count(*) n from Customer where assignWay='自动分配'")[0]).toEqual({ n: 1100 });
    expect(查("select count(*) n, count(distinct entityId) m from AuditLog")[0]).toEqual({ n: 1100, m: 1100 }); // 每位恰好一条
    expect(跑(["--check", 快照路径()])).toBe(0);
  });

  it("事务中途（写日志写到一半）抛错再重试：整段回滚、重试后每位恰好一条日志、批次号能整批找到、退出码 0（旧写法：日志 id 回滚后还留着，重试写成无日志、撤不回、退出码还 0）", () => {
    取快照();
    let 抛过 = 0, 断时已写 = -1;
    expect(跑(写命令(3), { CONFIRM: "yes" }, { 段内: (_段, 次, 已写) => { if (次 === 1) { 抛过++; 断时已写 = 已写; throw new Error("写到一半假的断"); } } })).toBe(0);
    expect(抛过).toBe(1);
    expect(断时已写).toBe(3); // 断的时候 3 位的值和日志都已经写进事务里了，回滚后一条不剩再重来
    expect(错.join("\n")).toContain("第 1 段第 1 次没写成（该段整体回滚）");
    expect(本批日志().map((l) => l.entityId)).toEqual(["a", "b", "i"]);
    expect(查("select count(*) n from AuditLog")[0]).toEqual({ n: 3 });
    expect([现("a"), 现("b"), 现("i")]).toEqual(["自动分配", "自动分配", "指定分配"]);
    expect(跑(["--check", 快照路径()])).toBe(0);
    // 撤得回
    expect(跑(["--undo", 快照路径(), "--operator", "op"], { CONFIRM: "yes" })).toBe(0);
    expect(出.join("\n")).toContain("已撤回 3 位");
    expect([现("a"), 现("b"), 现("i")]).toEqual([null, "指定分配", "暂不分配"]);
    expect(跑(["--check", 快照路径()])).toBe(0); // 全撤回后再核：已撤回 3，不算对不上
    expect(出.join("\n")).toContain("已撤回 3、写后有人正常改过 0（单列、不算错）、对不上 0");
  });

  it("事务中途每次都抛错：三次都整段回滚，库里没有半截日志、值没动、退出码 1；再跑同一条命令正常写完", () => {
    取快照();
    expect(跑(写命令(3), { CONFIRM: "yes" }, { 段内: () => { throw new Error("一直断"); } })).toBe(1);
    expect(错.join("\n")).toContain("重试 3 次仍失败，放弃（3 位没写）");
    expect(查("select count(*) n from AuditLog")[0]).toEqual({ n: 0 });
    expect([现("a"), 现("b"), 现("i")]).toEqual([null, "指定分配", "暂不分配"]);
    expect(跑(写命令(3), { CONFIRM: "yes" })).toBe(0);
    expect(本批日志()).toHaveLength(3);
    expect(跑(["--check", 快照路径()])).toBe(0);
  });

  it("撤：现值还是本批写的才还成旧值；写后又被改过 / 被人工锁定的跳过单列；不删原批次留痕；每位记一条撤回日志；撤回过的批次不再续写", () => {
    取快照();
    expect(跑(写命令(3), { CONFIRM: "yes" })).toBe(0);
    expect(现("i")).toBe("指定分配");
    改("update Customer set assignWay='暂不分配' where id='b'"); // 写后又变过
    改("update Customer set assignLock='人工锁定' where id='a'"); // 写后被人工锁
    expect(跑(["--undo", 快照路径(), "--operator", "op"], { CONFIRM: "yes" })).toBe(0);
    expect(出.join("\n")).toContain("已撤回 1 位");
    expect(出.join("\n")).toContain("没动 2 位");
    expect(现("i")).toBe("暂不分配");
    expect(现("a")).toBe("自动分配");
    expect(现("b")).toBe("暂不分配");
    expect(本批日志().map((l) => l.entityId)).toEqual(["a", "b", "i"]); // 原留痕一条没删
    expect(查<{ entityId: string }>("select entityId from AuditLog where json_extract(detail,'$.批次')=?", `${批次()}-undo`).map((r) => r.entityId)).toEqual(["i"]);
    // 再撤一次：i 已撤回过，不重复记；a b 仍没动
    expect(跑(["--undo", 快照路径(), "--operator", "op"], { CONFIRM: "yes" })).toBe(0);
    expect(出.join("\n")).toContain("已撤回 0 位；之前已撤回过 1 位");
    expect(查("select count(*) n from AuditLog where json_extract(detail,'$.批次')=?", `${批次()}-undo`)[0]).toEqual({ n: 1 });
    // 撤回后再核：撤回过且现值已是写前的值的算「已撤回」，不算对不上
    expect(跑(["--check", 快照路径()])).toBe(1); // a（被锁）、b（又变过）没撤、也没痕迹以外的改动：a 有锁 = 正常改，b 写后改过却没任何留痕 = 对不上
    expect(出.join("\n")).toContain("已撤回 1");
    // 撤回过的批次不再续写
    expect(跑(写命令(3), { CONFIRM: "yes" })).toBe(2);
    expect(错.join("\n")).toContain("已经撤回过，不再续写");
    expect(现("i")).toBe("暂不分配");
  });

  it("撤：本批留痕里有人在快照里找不到 → 报错、整体不撤、退出码非 0（不混进「没动」）", () => {
    取快照();
    expect(跑(写命令(3), { CONFIRM: "yes" })).toBe(0);
    const j = JSON.parse(fs.readFileSync(快照路径(), "utf8"));
    j.rows = j.rows.filter((x: { id: string }) => x.id !== "b");
    fs.writeFileSync(快照路径(), JSON.stringify(j));
    expect(跑(["--undo", 快照路径(), "--operator", "op"], { CONFIRM: "yes" })).toBe(1);
    expect(错.join("\n")).toContain("在快照里找不到");
    expect(出.join("\n")).not.toContain("没动");
    expect([现("a"), 现("b"), 现("i")]).toEqual(["自动分配", "自动分配", "指定分配"]); // 一位都没撤
    expect(查("select count(*) n from AuditLog where json_extract(detail,'$.批次')=?", `${批次()}-undo`)[0]).toEqual({ n: 0 });
  });

  it("撤：原值是空串的还成空串（不把空串变成 null）", () => {
    客("z", ""); 项("pz", "z", "自动分配", 1);
    expect(跑(["--snap", 快照路径()])).toBe(0);
    expect(跑(写命令(1), { CONFIRM: "yes" })).toBe(0);
    expect(跑(["--undo", 快照路径(), "--operator", "op"], { CONFIRM: "yes" })).toBe(0);
    expect(查<{ v: string | null }>("select assignWay v from Customer where id='z'")[0].v).toBe("");
  });

  it("--snap：快照文件或 .batch 已经存在就拒绝（不覆盖、不改文件）", () => {
    取快照();
    const 原文 = fs.readFileSync(快照路径(), "utf8");
    expect(跑(["--snap", 快照路径()])).toBe(2);
    expect(错.join("\n")).toContain("已存在");
    expect(fs.readFileSync(快照路径(), "utf8")).toBe(原文);
    expect(跑(写命令(3), { CONFIRM: "yes" })).toBe(0);
    expect(跑(["--snap", 快照路径()])).toBe(2); // 写过了，.batch 也在
    fs.unlinkSync(快照路径()); // 只剩 .batch
    expect(跑(["--snap", 快照路径()])).toBe(2);
    expect(fs.existsSync(快照路径())).toBe(false);
  });

  it("--check：写后有人正常改过的（人工锁定 / 之后又改过分配方式 / 客户后来被改）单列、不算错（退出码 0）；真对不上（现值不是新值又没有任何痕迹）才退出码 1", () => {
    取快照();
    expect(跑(写命令(3), { CONFIRM: "yes" })).toBe(0);
    改("update Customer set assignLock='人工锁定', assignWay='暂不分配' where id='a'"); // 页面上人工改（锁定）
    改("update Customer set assignWay='暂不分配', updatedAt=6000000 where id='b'"); // 客户之后被改过
    改("update Project set assignMode='暂不分配' where id='pb'"); // 只有 updatedAt 一个痕迹时：现值 = 按项目现算的才算正常
    expect(跑(["--check", 快照路径()])).toBe(0);
    expect(出.join("\n")).toContain("现值 = 新值 1、已撤回 0、写后有人正常改过 2（单列、不算错）、对不上 0");
    改("insert into AuditLog values('later',6000000,'u','u','update','Customer','i','修改客户「甲」：分配方式',null)");
    改("update Customer set assignWay='暂不分配' where id='i'"); // 之后有分配方式的改动留痕
    expect(跑(["--check", 快照路径()])).toBe(0);
    expect(出.join("\n")).toContain("写后有人正常改过 3");
    // 真对不上：现值被悄悄改了、没留任何痕迹
    改("update Customer set assignWay='自动分配' where id='b'"); // 先改回，再悄悄改另一位
    改("update Customer set assignWay='展会X', updatedAt=1 where id='b'");
    expect(跑(["--check", 快照路径()])).toBe(1);
    expect(出.join("\n")).toContain("对不上 1");
  });

  it("--check：还没写过（没有批次文件）退出码 1；留痕里有快照外的人退出码 1", () => {
    取快照();
    expect(跑(["--check", 快照路径()])).toBe(1);
    expect(错.join("\n")).toContain("还没写过");
    expect(跑(写命令(3), { CONFIRM: "yes" })).toBe(0);
    const j = JSON.parse(fs.readFileSync(快照路径(), "utf8"));
    j.rows = j.rows.filter((x: { id: string }) => x.id !== "b");
    fs.writeFileSync(快照路径(), JSON.stringify(j));
    expect(跑(["--check", 快照路径()])).toBe(1);
    expect(出.join("\n")).toContain("留痕里有快照外的 1");
  });

  it("--operator 不是在职用户：整体不写", () => {
    取快照();
    expect(跑(["--write", 快照路径(), "--expect", "3", "--operator", "nobody", "--snapshot-sha256", 校验和()], { CONFIRM: "yes" })).toBe(1);
    expect(现("a")).toBeNull();
  });
});

describe("1213A 第二轮小修：M1 漏写 / S1 待看 / S2 撤前核 / S3 批次文件 / S4 分段", () => {
  const 校验和 = () => createHash("sha256").update(fs.readFileSync(快照路径(), "utf8")).digest("hex");
  const 写命令 = (n: number) => ["--write", 快照路径(), "--expect", String(n), "--operator", "op", "--snapshot-sha256", 校验和()];
  const 取快照 = () => { 造(); expect(跑(["--snap", 快照路径()])).toBe(0); };
  const 零批次 = "0".repeat(14) + "-assign-derive";

  it("M1 建好 .batch 后第一段提交前被杀（一位都没写）：--check 单列漏写、退出码 1；因项目变了 / 被锁而跳过的不算", () => {
    取快照();
    fs.writeFileSync(快照路径() + ".batch", 零批次);
    expect(跑(["--check", 快照路径()])).toBe(1);
    expect(出.join("\n")).toContain("漏写 3");
    改("update Project set assignMode='暂不分配' where id='pi1'"); // i：项目变了，现算已是现值
    改("update Customer set assignLock='人工锁定' where id='b'"); // b：被锁
    expect(跑(["--check", 快照路径()])).toBe(1);
    expect(出.join("\n")).toContain("漏写 1");
    改("update Customer set assignWay='指定分配' where id='a'"); // a：现值变了（不再是旧值）
    expect(跑(["--check", 快照路径()])).toBe(0);
    expect(出.join("\n")).toContain("漏写 0");
  });

  it("M1 中间一段重试 3 次放弃：--check 漏写 500、退出码 1；补写后 0；整批撤回过的不受影响", () => {
    for (let i = 0; i < 1100; i++) { 客(`k${String(i).padStart(4, "0")}`, null); 项(`pk${i}`, `k${String(i).padStart(4, "0")}`, "自动分配", 1); }
    expect(跑(["--snap", 快照路径()])).toBe(0);
    expect(跑(写命令(1100), { CONFIRM: "yes" }, { 段前: (段) => { if (段 === 1) throw new Error("假的忙"); } })).toBe(1);
    expect(跑(["--check", 快照路径()])).toBe(1);
    expect(出.join("\n")).toContain("漏写 500");
    // 整批撤回后：没写的那 500 位不再算漏写
    expect(跑(["--undo", 快照路径(), "--operator", "op"], { CONFIRM: "yes" })).toBe(0);
    expect(出.join("\n")).toContain("已撤回 600 位");
    expect(跑(["--check", 快照路径()])).toBe(0);
    expect(出.join("\n")).toContain("漏写 0");
  });

  it("M1 补写完整后 --check 退出码 0（漏写 0）", () => {
    取快照();
    expect(跑(写命令(3), { CONFIRM: "yes" })).toBe(0);
    expect(跑(["--check", 快照路径()])).toBe(0);
    expect(出.join("\n")).toContain("漏写 0");
  });

  it("S1 只有 updatedAt 一个痕迹：现值 = 按项目现算 = 正常（退出码 0）；不等 = 待看，单列、退出码 1", () => {
    取快照();
    expect(跑(写命令(3), { CONFIRM: "yes" })).toBe(0);
    改("update Customer set updatedAt=6000000 where id='b'"); // 现值仍是新值：对
    expect(跑(["--check", 快照路径()])).toBe(0);
    改("update Customer set assignWay='暂不分配', updatedAt=6000000 where id='b'");
    expect(跑(["--check", 快照路径()])).toBe(1);
    expect(出.join("\n")).toContain("待看 1");
    expect(出.join("\n")).toContain("对不上 0");
    改("update Project set assignMode='暂不分配' where id='pb'"); // 项目现算也是暂不分配 = 正常
    expect(跑(["--check", 快照路径()])).toBe(0);
    expect(出.join("\n")).toContain("待看 0");
  });

  it("S2 --undo 撤前拿留痕里的原值 / 新值和快照比：不一致整体不撤、退出码 1", () => {
    取快照();
    expect(跑(写命令(3), { CONFIRM: "yes" })).toBe(0);
    const 原文 = fs.readFileSync(快照路径(), "utf8");
    for (const 字段 of ["新", "原"]) {
      const j = JSON.parse(原文);
      j.rows.find((x: { id: string }) => x.id === "b")[字段] = "展会X";
      fs.writeFileSync(快照路径(), JSON.stringify(j));
      expect(跑(["--undo", 快照路径(), "--operator", "op"], { CONFIRM: "yes" })).toBe(1);
      expect(错.join("\n")).toContain("不一致");
      expect([现("a"), 现("b"), 现("i")]).toEqual(["自动分配", "自动分配", "指定分配"]);
      expect(查("select count(*) n from AuditLog where json_extract(detail,'$.批次') like '%-undo'")[0]).toEqual({ n: 0 });
    }
    fs.writeFileSync(快照路径(), 原文);
    expect(跑(["--undo", 快照路径(), "--operator", "op"], { CONFIRM: "yes" })).toBe(0);
  });

  it("S3 .batch 内容不是「14 位数字-assign-derive」：--write / --undo / --check 都拒绝、什么都不写", () => {
    取快照();
    for (const 坏 of ["乱写", "123-assign-derive", `${零批次}\nx`, "../../x"]) {
      fs.writeFileSync(快照路径() + ".batch", 坏);
      expect(跑(写命令(3), { CONFIRM: "yes" })).not.toBe(0);
      expect(跑(["--undo", 快照路径(), "--operator", "op"], { CONFIRM: "yes" })).not.toBe(0);
      expect(跑(["--check", 快照路径()])).not.toBe(0);
      expect(错.join("\n")).toContain("批次文件内容不对");
      expect(查("select count(*) n from AuditLog")[0]).toEqual({ n: 0 });
      expect(现("a")).toBeNull();
    }
  });

  it("S3 写 .batch 先写临时文件再改名：写完后没有 .batch.tmp 留下，内容合格", () => {
    取快照();
    expect(跑(写命令(3), { CONFIRM: "yes" })).toBe(0);
    expect(fs.existsSync(快照路径() + ".batch.tmp")).toBe(false);
    expect(fs.readFileSync(快照路径() + ".batch", "utf8")).toMatch(/^\d{14}-assign-derive$/);
  });

  it("S4 撤回多于一段（1100 位）：事务里按 entityId 分段查，全部还原、每位一条撤回日志", () => {
    for (let i = 0; i < 1100; i++) { 客(`k${String(i).padStart(4, "0")}`, null); 项(`pk${i}`, `k${String(i).padStart(4, "0")}`, "自动分配", 1); }
    expect(跑(["--snap", 快照路径()])).toBe(0);
    expect(跑(写命令(1100), { CONFIRM: "yes" })).toBe(0);
    expect(跑(["--undo", 快照路径(), "--operator", "op"], { CONFIRM: "yes" })).toBe(0);
    expect(出.join("\n")).toContain("已撤回 1100 位");
    expect(查("select count(*) n from Customer where assignWay is null")[0]).toEqual({ n: 1100 });
    expect(查("select count(*) n, count(distinct entityId) m from AuditLog where json_extract(detail,'$.批次') like '%-undo'")[0]).toEqual({ n: 1100, m: 1100 });
    const 源 = fs.readFileSync(path.join(__dirname, "../scripts/ent-assign-derive-backfill.cjs"), "utf8");
    expect(源).toContain("批次客户(批次, 全id)"); // 事务里带 id 清单查，不再整表扫
  });

  it("S5 头注释写明：写完本脚本不再跑锁定标记；真跑了，撤回前先撤那一批", () => {
    const 源 = fs.readFileSync(path.join(__dirname, "../scripts/ent-assign-derive-backfill.cjs"), "utf8");
    expect(源).toContain("写完本脚本之后不要再跑锁定标记脚本");
    expect(源).toContain("先撤锁定标记那一批");
  });
});
