/**
 * 1214A-W：客户名字里夹着的手机号清掉（scripts/ent-name-phone-clean.cjs，E-1279）。
 * 合成小库，号码一律是 138 0000 000x 这类假号；时钟注入（固定毫秒数），不依赖真实今天。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const 脚本 = createRequire(import.meta.url)("../scripts/ent-name-phone-clean.cjs") as {
  去号: (原: string, 要删: string[]) => string;
  取号: (s: string) => string[];
  main: (argv: string[], env: Record<string, string>, 现在?: () => number) => number;
};
const 钟 = () => 6_000_000;

describe("去号：删号后收拾空格、空括号、首尾标点", () => {
  it.each([
    ["张三 13800000001 公司", "张三 公司"],
    ["张三13800000001公司", "张三公司"],
    ["李四(+86 138-0000-0002)科技", "李四科技"],
    ["李四（138 0000 0002）", "李四"],
    ["13800000003，王小明", "王小明"],
    ["王小明 - 13800000003", "王小明"],
    ["公司(张三 13800000001)", "公司(张三)"],
    ["张三 +8613800000001 / 李四 13800000001", "张三 / 李四"],
  ])("%s → %s", (原, 新) => {
    expect(脚本.去号(原, 脚本.取号(原))).toBe(新);
  });
  it("取号：整串号码也认得出号；11 位以外的数字不当号", () => {
    expect(脚本.取号("A 138 0000 0001 B")).toEqual(["13800000001"]);
    expect(脚本.取号("订单 2380000000123")).toEqual([]);
    expect(脚本.取号("12800000001")).toEqual([]);
  });
});

describe("脚本读写（合成库）", () => {
  let 目录: string, 库: string, 日志: string[], 回: string;
  const 跑 = (args: string[], env: Record<string, string> = {}) => 脚本.main([库, ...args], env, 钟);
  const 查 = <T>(sql: string, ...a: (string | number)[]) => { const d = new DatabaseSync(库, { readOnly: true }); const r = d.prepare(sql).all(...a) as T[]; d.close(); return r; };
  const 改 = (sql: string, ...a: (string | number | null)[]) => { const d = new DatabaseSync(库); d.prepare(sql).run(...a); d.close(); };
  const 全部 = () => 日志.join("\n");
  const 出名单 = (方式: string) => { const f = path.join(目录, "list.tsv"); 日志 = []; expect(跑(["--missing", 方式, "--list-out", f])).toBe(0); return f; };
  const 写 = (名单: string, n: number, 方式: string, 额外: string[] = []) => 跑(["--missing", 方式, "--apply", "--list", 名单, "--expect", String(n), "--rollback", 回, "--operator", "op", ...额外], { CONFIRM: "yes" });
  const 客名 = () => 查<{ id: string; name: string }>("select id, name from Customer order by customerNo").map((r) => `${r.id}=${r.name}`);
  beforeEach(() => {
    目录 = fs.mkdtempSync(path.join(os.tmpdir(), "namephone-"));
    库 = path.join(目录, "t.db");
    回 = path.join(目录, "rb.json");
    const d = new DatabaseSync(库);
    d.exec(`create table User(id text primary key, name text, active integer);
      create table Customer(id text primary key, name text not null, shortName text, remark text, phone text not null default '', customerNo integer, updatedAt integer, deletedAt integer);
      create table Contact(id text primary key, name text, phone text, wechat text, isPrimary integer, createdAt integer, customerId text, deletedAt integer);
      create table ContactCustomer(id text primary key, contactId text, customerId text);
      create table ContactMethod(id text primary key, customerId text, contactId text, kind text, value text, numberKey text, formatStatus text, region text, createdAt integer);
      create table EntExternalRef(id text primary key, entity text, targetId text);
      create table AuditLog(id text primary key, at integer, userId text, userName text, action text, entity text, entityId text, summary text, detail text);`);
    d.prepare("insert into User values('op','操作员',1)").run();
    const 客 = d.prepare("insert into Customer(id,name,shortName,remark,customerNo,updatedAt,deletedAt) values(?,?,?,?,?,?,?)");
    客.run("c1", "张三 13800000001 公司", "张三 13800000001", "旧备注", 1, 11, null);   // 号已在联系人里 → 删
    客.run("c2", "李四(+86 138-0000-0002)科技", null, null, 2, 12, null);             // 号不在名下 → 补
    客.run("c3", "13800000003 王", null, null, 3, 13, null);                           // 去号后只剩 1 个字 → 短
    客.run("c4", "赵六 13800000004 公司", null, "有备注", 4, 14, null);               // 号在别的客户名下 → contact 撞 / remark 补
    客.run("c5", "孙七 13800000005 集团", null, null, 5, 15, null);                   // 没有联系人 → contact 无联系人 / remark 补
    客.run("c6", "138 0000 0006", null, null, 6, 16, null);                           // 整串号码，不动
    客.run("c7", "已删 13800000007 公司", null, null, 7, 17, 1);                      // 已删，不动
    客.run("c8", "周八 13800000008 厂", null, null, 8, 18, null);                     // 号在挂靠联系人的子表里 → 删
    客.run("c9", "吴九公司", null, null, 9, 19, null);
    客.run("c10", "外人公司", null, null, 10, 20, null);
    const 联 = d.prepare("insert into Contact(id,name,phone,wechat,isPrimary,createdAt,customerId,deletedAt) values(?,?,?,?,?,?,?,?)");
    联.run("k1", "甲", "138 0000 0001", null, 1, 1, "c1", null);
    联.run("k2", "乙", null, null, 1, 1, "c2", null);
    联.run("k3", "丙", "13800000003", null, 1, 1, "c3", null);
    联.run("k4", "丁", null, null, 1, 1, "c4", null);
    联.run("k9", "戊", null, null, 1, 1, "c9", null);
    联.run("k10", "己", "+86 138 0000 0004", null, 1, 1, "c10", null);                // 别的客户名下有 c4 的号
    联.run("k8", "庚", null, null, 1, 1, "c8", null);
    d.prepare("insert into ContactCustomer values('l1','k9','c8')").run();             // 吴九名下的联系人挂靠到 c8
    d.prepare("insert into ContactMethod values('m1','c9','k9','phone','13800000008','13800000008','ok',NULL,1)").run();
    d.prepare("insert into EntExternalRef values('x1','customer','c2')").run();
    d.close();
    日志 = [];
    vi.spyOn(console, "log").mockImplementation((s: string) => { 日志.push(String(s)); });
    vi.spyOn(console, "error").mockImplementation((s: string) => { 日志.push(String(s)); });
  });
  afterEach(() => { vi.restoreAllMocks(); fs.rmSync(目录, { recursive: true, force: true }); });

  it("不给 --missing 或给错值：空跑、写都拒跑，什么都不做", () => {
    expect(跑([])).toBe(2);
    expect(跑(["--missing", "x"])).toBe(2);
    expect(跑(["--apply", "--list", "x", "--expect", "1", "--rollback", 回, "--operator", "op"], { CONFIRM: "yes" })).toBe(2);
    expect(全部()).toMatch(/--missing/);
    expect(fs.existsSync(回)).toBe(false);
  });

  it("空跑 contact：四类计数、名单 600 权限含 id 和组，不写库，输出里没有号码和名字", () => {
    const f = 出名单("contact");
    const 文 = 全部();
    expect(文).toMatch(/夹着手机号的 6 位（共 6 个号：名下已有 3、名下没有 3）/);
    expect(文).toMatch(/A .*：2 位/);
    expect(文).toMatch(/B .*：1 位/); // c2
    expect(文).toMatch(/C .*号撞到别的客户 1 位；这位客户没有联系人 1 位）：2 位/);
    expect(文).toMatch(/D .*：1 位/);
    expect(文).toMatch(/简称里有同样的号、一并处理 1 位/);
    expect(文).toMatch(/原系统同步来的客户 1 位/);
    expect(文).toMatch(/合计要写 3 位/);
    expect(文).not.toMatch(/(?<!\d)1[3-9]\d{9}(?!\d)|张三|李四|赵六/);
    expect((fs.statSync(f).mode & 0o777).toString(8)).toBe("600");
    const 行 = fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => l.split("\t").slice(0, 2).join(":"));
    expect(行).toEqual(["c1:删", "c2:补", "c3:短", "c4:撞", "c5:无联系人", "c8:删"]);
    expect(查("select count(*) n from AuditLog")[0]).toEqual({ n: 0 });
  });

  it("空跑 remark：撞和无联系人都变成补（备注不查重）", () => {
    出名单("remark");
    expect(全部()).toMatch(/B .*：3 位/);
    expect(全部()).toMatch(/合计要写 5 位/);
  });

  it("写 contact：删名字里的号；补号进主联系人的联系方式和空的电话格；历史里号码打码；重复写 0 位；撤回还原、第二次撤回不动", () => {
    const f = 出名单("contact");
    const sha = createHash("sha256").update(fs.readFileSync(f)).digest("hex");
    日志 = [];
    expect(写(f, 3, "contact", ["--list-sha256", sha])).toBe(0);
    expect((fs.statSync(回).mode & 0o777).toString(8)).toBe("600");
    expect(全部()).toMatch(/已写 3 位（只删名字 2、另补号 1）/);
    expect(客名()).toEqual(["c1=张三 公司", "c2=李四科技", "c3=13800000003 王", "c4=赵六 13800000004 公司", "c5=孙七 13800000005 集团", "c6=138 0000 0006", "c7=已删 13800000007 公司", "c8=周八 厂", "c9=吴九公司", "c10=外人公司"]);
    expect(查("select shortName from Customer where id='c1'")[0]).toEqual({ shortName: "张三" });
    expect(查("select kind, value, numberKey, contactId, customerId from ContactMethod where customerId='c2'")).toEqual([{ kind: "phone", value: "13800000002", numberKey: "13800000002", contactId: "k2", customerId: "c2" }]);
    expect(查("select phone from Contact where id='k2'")[0]).toEqual({ phone: "13800000002" });
    expect(查("select count(*) n from ContactMethod")[0]).toEqual({ n: 2 });
    expect(查("select updatedAt from Customer order by customerNo limit 3").map((r) => (r as { updatedAt: number }).updatedAt)).toEqual([11, 12, 13]);
    const 志 = 查<{ summary: string; detail: string }>("select summary, detail from AuditLog");
    expect(志).toHaveLength(3);
    expect(志.map((x) => x.summary).join("") + 志.map((x) => x.detail).join("")).not.toMatch(/(?<!\d)1[3-9]\d{9}(?!\d)/);
    expect(志.some((x) => x.summary.includes("138****0001"))).toBe(true);
    expect(志[0].summary).toMatch(/^\[批次 namephone-\d+-[0-9a-f]{6} · 执行：.*依据 E-1279\] 修改客户「.+」：名称去掉手机号/);
    // 重复写 = 0
    const 回2 = path.join(目录, "rb2.json");
    日志 = [];
    expect(跑(["--missing", "contact", "--apply", "--list", f, "--expect", "3", "--rollback", 回2, "--operator", "op"], { CONFIRM: "yes" })).toBe(0);
    expect(全部()).toMatch(/已写 0 位.*名单里跳过 3 位/);
    expect(查("select count(*) n from AuditLog")[0]).toEqual({ n: 3 });
    // 撤回
    日志 = [];
    expect(跑(["--undo", 回, "--operator", "op"], { CONFIRM: "yes" })).toBe(0);
    expect(全部()).toMatch(/已撤回 3 位/);
    expect(客名()[0]).toBe("c1=张三 13800000001 公司");
    expect(查("select shortName from Customer where id='c1'")[0]).toEqual({ shortName: "张三 13800000001" });
    expect(查("select count(*) n from ContactMethod")[0]).toEqual({ n: 1 });
    expect(查("select phone from Contact where id='k2'")[0]).toEqual({ phone: null });
    日志 = [];
    expect(脚本.main([库, "--undo", 回, "--operator", "op"], { CONFIRM: "yes" }, () => 钟() + 1000)).toBe(0); // 第二次撤回换一个时刻（同一毫秒的回读按时刻 + 批次数，固定时钟会把第一次的算进来）
    expect(全部()).toMatch(/已撤回 0 位；现值已不是本批写的 3 位/);
  });

  it("写 remark：号追加到备注末尾（一行「电话：号」），已有备注保留；撤回还原", () => {
    const f = 出名单("remark");
    expect(写(f, 5, "remark")).toBe(0);
    expect(查<{ id: string; remark: string | null }>("select id, remark from Customer where id in ('c2','c4','c5','c1') order by customerNo")).toEqual([
      { id: "c1", remark: "旧备注" }, { id: "c2", remark: "电话：13800000002" }, { id: "c4", remark: "有备注\n电话：13800000004" }, { id: "c5", remark: "电话：13800000005" },
    ]);
    expect(查("select count(*) n from ContactMethod")[0]).toEqual({ n: 1 });
    expect(跑(["--undo", 回, "--operator", "op"], { CONFIRM: "yes" })).toBe(0);
    expect(查<{ remark: string | null }>("select remark from Customer where id in ('c2','c4') order by customerNo").map((r) => r.remark)).toEqual([null, "有备注"]);
  });

  it("写的过程中被人改过的跳过并计数；名单外新增只单列不写；撤回时之后被人改过名称的不动", () => {
    const f = 出名单("contact");
    改("update Customer set name='张三 公司改' where id='c1'"); // 名单之后被人改
    改("insert into Customer(id,name,customerNo,updatedAt) values('c11','新增 13800000011 厂',11,21)");
    改("insert into Contact(id,name,phone,isPrimary,createdAt,customerId) values('k11','辛','13800000011',1,1,'c11')"); // 名单外新增（号已在名下 → 删）
    日志 = [];
    expect(写(f, 3, "contact")).toBe(0);
    expect(全部()).toMatch(/已写 2 位/);
    expect(全部()).toMatch(/跳过的名单行 1 位：\s+c1\t/);
    expect(全部()).toMatch(/名单外新增 1 位，已跳过/);
    expect(客名()[0]).toBe("c1=张三 公司改");
    expect(fs.readFileSync(回 + ".extra.tsv", "utf8").split("\t")[0]).toBe("c11");
    expect(客名()[10]).toBe("c11=新增 13800000011 厂");
    改("update Customer set name='周八 厂2' where id='c8'");
    日志 = [];
    expect(跑(["--undo", 回, "--operator", "op"], { CONFIRM: "yes" })).toBe(0);
    expect(全部()).toMatch(/已撤回 1 位；现值已不是本批写的 1 位/);
  });

  it("名单哈希不对 / expect 不等 / 缺 CONFIRM / 操作人不在职 都整体不写", () => {
    const f = 出名单("contact");
    expect(写(f, 3, "contact", ["--list-sha256", "0".repeat(64)])).toBe(2);
    expect(写(f, 4, "contact")).toBe(2);
    expect(跑(["--missing", "contact", "--apply", "--list", f, "--expect", "3", "--rollback", 回, "--operator", "op"], {})).toBe(2);
    expect(跑(["--missing", "contact", "--apply", "--list", f, "--expect", "3", "--rollback", 回, "--operator", "nobody"], { CONFIRM: "yes" })).toBe(1);
    expect(fs.existsSync(回)).toBe(false);
    expect(fs.existsSync(回 + ".tmp")).toBe(false);
    expect(查("select count(*) n from AuditLog")[0]).toEqual({ n: 0 });
    expect(客名()[0]).toBe("c1=张三 13800000001 公司");
  });
});
