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
  去号: (原: string, 要删: string[], 连字母?: boolean) => string;
  取号: (s: string) => string[];
  疑似微信串们: (原: string, 要删: string[]) => string[];
  疑似微信明细: (原: string, 要删: string[]) => { 值: string; 键: string; 字母: string; 号: string }[];
  去号留字: (原: string, 要删: string[]) => string;
  收了标签: (原: string, 要删: string[]) => boolean;
  main: (argv: string[], env: Record<string, string>, 现在?: () => number) => number;
};
const 钟 = () => 6_000_000;

describe("M-清理-14 去号：删号后收拾空格、空括号、首尾标点", () => {
  it.each([
    ["张三 13800000001 公司", "张三 公司"],
    ["张三13800000001公司", "张三公司"],
    ["李四(+86 138-0000-0002)科技", "李四科技"],
    ["李四（138 0000 0002）", "李四"],
    ["13800000003，王小明", "王小明"],
    ["王小明 - 13800000003", "王小明"],
    ["公司(张三 13800000001)", "公司(张三)"],
    ["张三 +8613800000001 / 李四 13800000001", "张三 / 李四"],
    // 紧贴在号前后的空标签一起收
    ["张三 微信 13800000001", "张三"],
    ["张三 微信：13800000001 公司", "张三 公司"],
    ["13800000001 微信 张三", "张三"],
    ["张三 13800000001微信", "张三"],
    ["联系电话：13800000001 王小明", "王小明"],
    ["王小明 手机 13800000001 / 电话 13800000002", "王小明"],
    // 夹在别的文字里的不动
    ["微信 张三 13800000001 公司", "微信 张三 公司"],
    ["联系人 张三 13800000001", "联系人 张三"],
    ["张三 13800000001 微信公司", "张三 微信公司"],
  ])("%s → %s", (原, 新) => {
    expect(脚本.去号(原, 脚本.取号(原))).toBe(新);
  });
  it("取号：整串号码也认得出号；11 位以外的数字不当号", () => {
    expect(脚本.取号("A 138 0000 0001 B")).toEqual(["13800000001"]);
    expect(脚本.取号("订单 2380000000123")).toEqual([]);
    expect(脚本.取号("12800000001")).toEqual([]);
  });
});

describe("M-清理-14 脚本读写（合成库）", () => {
  let 目录: string, 库: string, 日志: string[], 回: string;
  const 跑 = (args: string[], env: Record<string, string> = {}) => 脚本.main([库, ...args], env, 钟);
  const 查 = <T>(sql: string, ...a: (string | number)[]) => { const d = new DatabaseSync(库, { readOnly: true }); const r = d.prepare(sql).all(...a) as T[]; d.close(); return r; };
  const 改 = (sql: string, ...a: (string | number | null)[]) => { const d = new DatabaseSync(库); d.prepare(sql).run(...a); d.close(); };
  const 全部 = () => 日志.join("\n");
  const 出名单 = (方式: string) => { const f = path.join(目录, "list.tsv"); 日志 = []; expect(跑(["--missing", 方式, "--list-out", f])).toBe(0); return f; };
  const 写 = (名单: string, n: number, 方式: string, 额外: string[] = []) => 跑(["--missing", 方式, "--apply", "--list", 名单, "--expect", String(n), ...(额外.includes("--expect-wechat") ? [] : ["--expect-wechat", "0"]), "--rollback", 回, "--operator", "op", ...额外], { CONFIRM: "yes" });
  const 客名 = () => 查<{ id: string; name: string }>("select id, name from Customer order by customerNo").map((r) => `${r.id}=${r.name}`);
  beforeEach(() => {
    目录 = fs.mkdtempSync(path.join(os.tmpdir(), "namephone-"));
    库 = path.join(目录, "t.db");
    回 = path.join(目录, "rb.json");
    const d = new DatabaseSync(库);
    d.exec(`create table User(id text primary key, name text, active integer);
      create table Customer(id text primary key, name text not null, shortName text, remark text, phone text not null default '', customerNo integer, updatedAt integer, deletedAt integer);
      create table Contact(id text primary key, name text, phone text, wechat text, email text, isPrimary integer, createdAt integer, customerId text, deletedAt integer);
      create table CustomerExtra(customerId text primary key, wechat text, whatsapp text, email text, alibabaId text);
      create table Project(id text primary key, name text, customerId text, deletedAt integer);
      create table AuditLogTarget(auditLogId text, entity text, entityId text);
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
    联.run("k8", "庚 13800000008", null, null, 1, 1, "c8", null);                       // 联系人姓名里也带着号
    d.prepare("insert into ContactCustomer values('l1','k9','c8')").run();             // 吴九名下的联系人挂靠到 c8
    d.prepare("insert into ContactMethod values('m1','c9','k9','phone','13800000008','13800000008','ok',NULL,1)").run();
    d.prepare("insert into EntExternalRef values('x1','customer','c2')").run();
    d.prepare("update Customer set remark='备注含 13800000008' where id='c8'").run();
    const 项 = d.prepare("insert into Project values(?,?,?,?)");
    项.run("p1", "张三 13800000001 项目", "c1", null); 项.run("p2", "李四项目 13800000002", "c2", null); 项.run("p3", "13800000002 微", "c2", null); 项.run("p4", "旧项目 13800000001", "c1", 1);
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
    expect(文).toMatch(/C .*号 \/ 微信串撞到别的客户 1 位；这位客户没有联系人 1 位）：2 位/);
    expect(文).toMatch(/D .*：1 位/);
    expect(文).toMatch(/简称里有同样的号、一并处理 1 位/);
    expect(文).toMatch(/原系统同步来的客户 1 位/);
    expect(文).toMatch(/合计要写 3 位/);
    expect(文).toMatch(/名下项目名还带着同一个号的 3 个项目（2 位客户）；联系人姓名里带同一个号的 1 位；备注里带同一个号的 1 位/); // 不带 --with-projects 也报
    expect(文).not.toMatch(/要改的项目名/);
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
    expect(跑(["--missing", "contact", "--apply", "--list", f, "--expect", "3", "--expect-wechat", "0", "--rollback", 回2, "--operator", "op"], { CONFIRM: "yes" })).toBe(0);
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
    expect(跑(["--missing", "contact", "--apply", "--list", f, "--expect", "3", "--expect-wechat", "0", "--rollback", 回, "--operator", "op"], {})).toBe(2);
    expect(跑(["--missing", "contact", "--apply", "--list", f, "--expect", "3", "--expect-wechat", "0", "--rollback", 回, "--operator", "nobody"], { CONFIRM: "yes" })).toBe(1);
    expect(fs.existsSync(回)).toBe(false);
    expect(fs.existsSync(回 + ".tmp")).toBe(false);
    expect(查("select count(*) n from AuditLog")[0]).toEqual({ n: 0 });
    expect(客名()[0]).toBe("c1=张三 13800000001 公司");
  });
  it("撞别家和应用查重同口径：别的客户的联系人微信 / 邮箱、档案微信 / WhatsApp / 邮箱、任何种类的子表、回收站里的客户 / 联系人，以及自己回收站里的联系人，都算撞，整位单列", () => {
    const 号 = "13800000002"; // c2 本来是「补」
    const 撞 = [
      ["联系人微信（别家）", `insert into Contact(id,name,wechat,isPrimary,createdAt,customerId) values('kx','x','${号}',1,1,'c10')`],
      ["联系人邮箱（别家）", `insert into Contact(id,name,email,isPrimary,createdAt,customerId) values('kx','x','${号}',1,1,'c10')`],
      ["回收站里的联系人（别家）", `insert into Contact(id,name,phone,isPrimary,createdAt,customerId,deletedAt) values('kx','x','${号}',1,1,'c10',5)`],
      ["自己回收站里的联系人", `insert into Contact(id,name,phone,isPrimary,createdAt,customerId,deletedAt) values('kx','x','${号}',0,1,'c2',5)`],
      ["档案微信", `insert into CustomerExtra(customerId,wechat) values('c10','${号}')`],
      ["档案 WhatsApp（带空格）", `insert into CustomerExtra(customerId,whatsapp) values('c10','138 0000 0002')`],
      ["档案邮箱格", `insert into CustomerExtra(customerId,email) values('c10','${号}')`],
      ["回收站里的客户的子表（任何种类）", `insert into ContactMethod values('mx','c7',NULL,'telegram','${号}','${号}','ok',NULL,1)`],
      ["回收站里的客户的电话格", `update Customer set phone='${号}' where id='c7'`],
    ];
    for (const [名, sql] of 撞) {
      改(sql);
      日志 = [];
      expect(跑(["--missing", "contact", "--list-out", path.join(目录, "l.tsv")]), 名).toBe(0);
      const 行 = fs.readFileSync(path.join(目录, "l.tsv"), "utf8").split("\n").filter((l) => l.startsWith("c2\t"));
      expect(行[0].split("\t")[1], 名).toBe("撞");
      改("delete from Contact where id='kx'"); 改("delete from CustomerExtra where customerId='c10'"); 改("delete from ContactMethod where id='mx'"); 改("update Customer set phone='' where id='c7'");
    }
  });

  it("名单第 6 列和空跑计数：去号后同名、留着夹在别的文字里的标签、首尾杂符；紧贴的标签收掉", () => {
    改("insert into Customer(id,name,customerNo,updatedAt) values('c12','微信 钱十 13800000012 厂',12,22)");
    改("insert into Contact(id,name,phone,isPrimary,createdAt,customerId) values('k12','z','13800000012',1,1,'c12')");
    改("insert into Customer(id,name,customerNo,updatedAt) values('c13','吴九公司 13800000013',13,23)");
    改("insert into Contact(id,name,phone,isPrimary,createdAt,customerId) values('k13','z','13800000013',1,1,'c13')");
    改("insert into Customer(id,name,customerNo,updatedAt) values('c14','孔十四 电话：13800000014 *',14,24)");
    改("insert into Contact(id,name,phone,isPrimary,createdAt,customerId) values('k14','z','13800000014',1,1,'c14')");
    const f = 出名单("contact");
    const 文 = 全部();
    expect(文).toMatch(/同名 1 位；.*留着「微信 \/ 手机 \/ 电话 \/ 联系」字样（夹在别的文字里、没自动收）1 位；去号后首尾剩杂符 1 位/);
    const 行 = Object.fromEntries(fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => l.split("\t")).map((c) => [c[0], c]));
    expect(行.c12[5]).toBe("留标签");
    expect(行.c13[5]).toBe("同名");
    expect(行.c14[5]).toBe("收标签,杂符"); // 「电话：」紧贴号被收掉，去号后还剩首尾杂符
    expect(JSON.parse(行.c14[2])).toBe("孔十四 *"); // 「电话：」紧贴号，收掉
  });

  const 读行 = (f: string) => Object.fromEntries(fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => l.split("\t")).map((c) => [c[0], c]));
  const 加客 = (id: string, n: number, 名: string, 联系微信: string | null, 联系电话: string | null, 备注: string | null = null) => {
    改("insert into Customer(id,name,customerNo,updatedAt,remark) values(?,?,?,?,?)", id, 名, n, 20 + n, 备注);
    改("insert into Contact(id,name,phone,wechat,isPrimary,createdAt,customerId) values(?,?,?,?,1,1,?)", "k" + id, "z", 联系电话, 联系微信, id);
  };
  const 微信行 = () => 查<{ customerId: string; contactId: string; value: string; numberKey: string }>("select customerId, contactId, value, numberKey from ContactMethod where kind='wechat' order by customerId");

  it("疑似微信号：整串没存过 → 先存进主联系人的微信、再从名字删（组 微信，单独计数）；存过的只删；--include-wechat-like 已去掉；写要给 --expect-wechat；撤回一并撤", () => {
    expect(脚本.疑似微信串们("张三 wx13800000015", ["13800000015"])).toEqual(["wx13800000015"]);
    expect(脚本.疑似微信串们("张三 wx 13800000015", ["13800000015"])).toEqual([]);
    expect(脚本.疑似微信明细("张三 Wx13800000015", ["13800000015"])).toEqual([{ 值: "Wx13800000015", 键: "wx13800000015", 字母: "Wx", 号: "13800000015" }]);
    expect(脚本.收了标签("张三 微信 13800000015", ["13800000015"])).toBe(true);
    expect(脚本.收了标签("微信 张三 13800000015", ["13800000015"])).toBe(false);
    加客("c15", 15, "钱十五 wx13800000015", null, null);                 // 联系人微信空 → 加子表、补微信格
    加客("c16", 16, "孙十六 ab13800000016", "AB13800000016", "13800000016"); // 整串存过 → 只删
    加客("c17", 17, "周十七 微信 13800000017", null, "13800000017");       // 收标签
    加客("c18", 18, "吴十八 vx13800000018", "别的微信", null);             // 联系人微信已有别的值 → 不覆盖、只加子表
    加客("c19", 19, "郑十九 vx13800000019", null, null);                  // 整串撞别的客户 → 撞
    改("insert into ContactMethod values('mx','c15x','kx','wechat','VX13800000019','vx13800000019','ok',NULL,1)");
    改("insert into Customer(id,name,customerNo,updatedAt) values('c15x','别家',99,1)");
    改("insert into Customer(id,name,customerNo,updatedAt) values('c20','没人 zz13800000020',20,40)"); // 没联系人 → 无联系人
    expect(跑(["--missing", "contact", "--include-wechat-like"])).toBe(2);
    const f = 出名单("contact");
    const 行 = 读行(f);
    expect(行.c15[1]).toBe("微信"); expect(行.c15[2]).toBe(JSON.stringify("钱十五")); expect(行.c15[5]).toBe("疑似微信号,补微信");
    expect(行.c16[1]).toBe("删"); expect(行.c16[5]).toBe("疑似微信号");
    expect(行.c17[1]).toBe("删"); expect(行.c17[5]).toBe("收标签");
    expect(行.c18[1]).toBe("微信");
    expect(行.c19[1]).toBe("撞");
    expect(行.c20[1]).toBe("无联系人");
    expect(全部()).toMatch(/E 号前紧贴字母.*（组 微信，单独计数，共 2 个整串）：2 位/);
    expect(全部()).toMatch(/写入时带：--expect \d+ --expect-wechat 2/);
    const n = Object.values(行).filter((c) => c[1] === "删" || c[1] === "补").length;
    // 写：--expect-wechat 缺 / 不等都拒；整笔没动
    expect(写(f, n, "contact", ["--expect-wechat", "1"])).toBe(2);
    expect(跑(["--missing", "contact", "--apply", "--list", f, "--expect", String(n), "--rollback", 回, "--operator", "op"], { CONFIRM: "yes" })).toBe(2);
    expect(微信行().filter((m) => m.customerId !== "c15x")).toEqual([]);
    const 前 = 客名();
    日志 = [];
    expect(写(f, n, "contact", ["--expect-wechat", "2"])).toBe(0);
    expect(全部()).toMatch(/其中微信组 2 位/);
    expect(客名()).toContain("c15=钱十五"); expect(客名()).toContain("c18=吴十八");
    expect(客名()).toContain("c16=孙十六"); expect(客名()).toContain("c19=郑十九 vx13800000019"); expect(客名()).toContain("c20=没人 zz13800000020");
    expect(微信行().filter((m) => m.customerId !== "c15x")).toEqual([
      { customerId: "c15", contactId: "kc15", value: "wx13800000015", numberKey: "wx13800000015" },
      { customerId: "c18", contactId: "kc18", value: "vx13800000018", numberKey: "vx13800000018" },
    ]);
    expect(查<{ wechat: string }>("select wechat from Contact where id='kc15'")[0].wechat).toBe("wx13800000015");
    expect(查<{ wechat: string }>("select wechat from Contact where id='kc18'")[0].wechat).toBe("别的微信");
    // 再空跑：这两位不再出现（名字里没号了），待改 0
    expect(出名单("contact")).toBeTruthy();
    expect(读行(path.join(目录, "list.tsv")).c15).toBeUndefined();
    // 撤回：名字还原、新加的微信行 / 补的微信格撤掉；联系人原有的微信不动
    日志 = [];
    expect(跑(["--undo", 回, "--operator", "op"], { CONFIRM: "yes" })).toBe(0);
    expect(全部()).toMatch(/本批加的微信联系方式已撤 2 条/);
    expect(客名()).toEqual(前);
    expect(微信行().filter((m) => m.customerId !== "c15x")).toEqual([]);
    expect(查<{ wechat: string | null }>("select wechat from Contact where id='kc15'")[0].wechat).toBeNull();
    expect(查<{ wechat: string }>("select wechat from Contact where id='kc18'")[0].wechat).toBe("别的微信");
    // 第二次撤回：什么都不再动
    日志 = [];
    expect(脚本.main([库, "--undo", 回, "--operator", "op"], { CONFIRM: "yes" }, () => 7_000_000)).toBe(0); // 换个时刻：回读按「时刻 + 批次」数日志
    expect(全部()).toMatch(/已撤回 0 位/);
  });

  it("撤回：本批加的微信行被人改过值就不删，没改的才删", () => {
    加客("c15", 15, "钱十五 wx13800000015", null, null);
    const f = 出名单("contact");
    const n = Object.values(读行(f)).filter((c) => c[1] === "删" || c[1] === "补").length;
    expect(写(f, n, "contact", ["--expect-wechat", "1"])).toBe(0);
    改("update ContactMethod set value='wx-changed' where kind='wechat' and customerId='c15'");
    日志 = [];
    expect(跑(["--undo", 回, "--operator", "op"], { CONFIRM: "yes" })).toBe(0);
    expect(全部()).toMatch(/本批加的微信联系方式已撤 0 条/);
    expect(微信行().length).toBe(1);
  });

  it("--with-contacts-remarks：默认不带不动联系人姓名和备注；带了要给两个 expect；清后太短 / 空的不动；备注别的字不动；撤回还原", () => {
    expect(脚本.去号留字("联系 138 0000 0001 电话\n别的 字  不动", ["13800000001"])).toBe(" 电话\n别的 字  不动"); // 备注不收号右边的标签
    expect(脚本.去号留字("甲  乙 微信：13800000001，丙", ["13800000001"])).toBe("甲  乙 ，丙");
    expect(脚本.去号留字("无关 13800000009", ["13800000001"])).toBe("无关 13800000009");
    // c8：联系人 k8 姓名「庚 13800000008」、备注「备注含 13800000008」
    改("update Contact set name='庚某 13800000008' where id='k8'");
    加客("c21", 21, "甲乙 13800000021 公司", null, "13800000021", "13800000021");   // 备注只有号 → 清后为空，不动
    改("insert into Contact(id,name,phone,isPrimary,createdAt,customerId) values('k21b','13800000021 丙',null,0,2,'c21')"); // 清后只剩 1 字 → 不动
    const f = path.join(目录, "l.tsv"); 日志 = [];
    expect(跑(["--missing", "contact", "--with-contacts-remarks", "--list-out", f])).toBe(0);
    expect(全部()).toMatch(/联系人姓名可改 1 位（清后不足 2 字不动 1、.*备注可改 1 位（清后为空不动 1、/);
    expect(全部()).toMatch(/--expect-contact-names 1 --expect-remarks 1/);
    const n = Object.values(读行(f)).filter((c) => c[1] === "删" || c[1] === "补").length;
    expect(写(f, n, "contact", ["--with-contacts-remarks"])).toBe(2);
    expect(写(f, n, "contact", ["--expect-contact-names", "1", "--expect-remarks", "1"])).toBe(2);
    expect(写(f, n, "contact", ["--with-contacts-remarks", "--expect-contact-names", "0", "--expect-remarks", "1"])).toBe(1); // 比报的多：整笔回滚
    expect(查<{ name: string }>("select name from Contact where id='k8'")[0].name).toBe("庚某 13800000008");
    expect(写(f, n, "contact", ["--with-contacts-remarks", "--expect-contact-names", "1", "--expect-remarks", "1"])).toBe(0);
    expect(查<{ name: string }>("select name from Contact where id='k8'")[0].name).toBe("庚某");
    expect(查<{ remark: string }>("select remark from Customer where id='c8'")[0].remark).not.toMatch(/1380000/);
    expect(查<{ name: string }>("select name from Contact where id='k21b'")[0].name).toBe("13800000021 丙");
    expect(查<{ remark: string }>("select remark from Customer where id='c21'")[0].remark).toBe("13800000021");
    expect(全部()).toMatch(/联系人姓名去号 1 位、备注去号 1 位/);
    日志 = [];
    expect(跑(["--undo", 回, "--operator", "op"], { CONFIRM: "yes" })).toBe(0);
    expect(查<{ name: string }>("select name from Contact where id='k8'")[0].name).toBe("庚某 13800000008");
    expect(查<{ remark: string }>("select remark from Customer where id='c8'")[0].remark).toBe("备注含 13800000008");
  });

  it("--with-projects：默认不带不改项目；带了要同时给 --expect-projects；实际比报的多整笔不写；写、历史、撤回（后来被改过的项目不动）", () => {
    const f = 出名单("contact");
    expect(写(f, 3, "contact")).toBe(0); // 不带：项目名不动
    expect(查<{ name: string }>("select name from Project order by id").map((r) => r.name)).toEqual(["张三 13800000001 项目", "李四项目 13800000002", "13800000002 微", "旧项目 13800000001"]);
    expect(跑(["--undo", 回, "--operator", "op"], { CONFIRM: "yes" })).toBe(0);
    fs.rmSync(回);
    日志 = [];
    expect(跑(["--missing", "contact", "--with-projects", "--list-out", f])).toBe(0);
    expect(全部()).toMatch(/要改的项目名 2 个（去号后不足 2 字、不动 1 个）；写时带 --with-projects --expect-projects 2/);
    expect(写(f, 3, "contact", ["--with-projects"])).toBe(2);
    expect(写(f, 3, "contact", ["--expect-projects", "2"])).toBe(2);
    expect(写(f, 3, "contact", ["--with-projects", "--expect-projects", "1"])).toBe(1); // 比报的多：整笔回滚
    expect(fs.existsSync(回)).toBe(false);
    expect(客名()[0]).toBe("c1=张三 13800000001 公司");
    日志 = [];
    expect(写(f, 3, "contact", ["--with-projects", "--expect-projects", "2"])).toBe(0);
    expect(全部()).toMatch(/项目名已改 2 个（去号后不足 2 字不动 1 个，并发跳过 0 个；带 --with-projects）/);
    expect(查<{ name: string }>("select name from Project order by id").map((r) => r.name)).toEqual(["张三 项目", "李四项目", "13800000002 微", "旧项目 13800000001"]);
    expect(查("select count(*) n from AuditLog where entity='Project'")[0]).toEqual({ n: 2 });
    expect(查("select count(*) n from AuditLogTarget where entity='Customer'")[0]).toEqual({ n: 2 });
    expect(查<{ summary: string; detail: string }>("select summary, detail from AuditLog where entity='Project'").map((x) => x.summary + x.detail).join("")).not.toMatch(/(?<!\d)1[3-9]\d{9}(?!\d)/);
    改("update Project set name='李四项目 改' where id='p2'"); // 写后被人改过
    日志 = [];
    expect(跑(["--undo", 回, "--operator", "op"], { CONFIRM: "yes" })).toBe(0);
    expect(全部()).toMatch(/项目名已还原 1 个，现值不是本批的或之后改过 1 个没动/);
    expect(查<{ name: string }>("select name from Project order by id").map((r) => r.name)).toEqual(["张三 13800000001 项目", "李四项目 改", "13800000002 微", "旧项目 13800000001"]);
  });

  it("撤回：本批加的联系方式行值被人改过就不删（客户名照还原），没改才删", () => {
    const f = 出名单("contact");
    expect(写(f, 3, "contact")).toBe(0);
    改("update ContactMethod set value='13800009999' where customerId='c2'");
    日志 = [];
    expect(跑(["--undo", 回, "--operator", "op"], { CONFIRM: "yes" })).toBe(0);
    expect(全部()).toMatch(/已撤回 3 位/);
    expect(全部()).toMatch(/联系方式行没删（值 \/ 类型 \/ 联系人变过或已不在）1 条/);
    expect(查("select count(*) n from ContactMethod where customerId='c2'")[0]).toEqual({ n: 1 });
    expect(客名()[0]).toBe("c1=张三 13800000001 公司");
  });

  /* ───────── 审10 返工（12-14）：标签 / 字母 / 项目名 / 查重 / 格式 / 跳过 / 撤回对称 ───────── */
  it("去号：号左边收了标签就不再连删字母；号右边是下一项的标签（带冒号和内容）不收；字母前还有标签的再收一次；备注不收右标签", () => {
    const 去 = (t: string, 字 = true) => 脚本.去号(t, 脚本.取号(t), 字);
    expect(去("张三Tom微信：13800000001")).toBe("张三Tom");
    expect(去("张三 13800000001 微信：abc123")).toBe("张三 微信：abc123");
    expect(去("张三微信wx13800000001")).toBe("张三");
    expect(去("张三 微信 wx13800000001")).toBe("张三");
    expect(去("13800000001 微信 张三")).toBe("张三");
    expect(脚本.去号留字("号 13800000001 微信：abc123", ["13800000001"])).toBe("号  微信：abc123");
    expect(脚本.收了标签("张三微信wx13800000001", ["13800000001"])).toBe(true);
    expect(脚本.收了标签("张三 13800000001 微信：abc", ["13800000001"])).toBe(false);
  });

  it("项目名：整串已存 / 这次先存进的整串一起删；没存过的整串不动、单列；联系人微信格式不合的单列；同批两位同一整串都不动", () => {
    加客("c15", 15, "钱十五 wx13800000015", null, null);
    改("insert into Project values('pw1','钱十五项目 wx13800000015','c15',null)");
    改("insert into Project values('pw2','旧 zz13800000015','c15',null)");
    加客("c30", 30, "赵三十 ab13800000030", null, null);
    加客("c31", 31, "孙三一 ab13800000030", null, null);
    加客("c32", 32, "周三二 abcdefghijk13800000032", null, null); // 字母 11 个：整串超 20 位，不合应用的微信格式
    const f = path.join(目录, "l.tsv"); 日志 = [];
    expect(跑(["--missing", "contact", "--with-projects", "--list-out", f])).toBe(0);
    const 行 = 读行(f);
    expect(行.c15[1]).toBe("微信");
    expect(行.c30[1]).toBe("撞"); expect(行.c31[1]).toBe("撞");
    expect(行.c32[1]).toBe("格式");
    expect(全部()).toMatch(/F 不动、单列.*：1 位/);
    expect(全部()).toMatch(/项目名里含没存过的微信整串、项目不动 1 个/);
    expect(全部()).toMatch(/--expect-projects \d+$/m);
    const n = Object.values(行).filter((c) => c[1] === "删" || c[1] === "补").length;
    const 期 = Number(/要改的项目名 (\d+) 个/.exec(全部())![1]);
    expect(写(f, n, "contact", ["--with-projects", "--expect-projects", String(期), "--expect-wechat", "1"])).toBe(0);
    expect(查<{ name: string }>("select name from Project where id='pw1'")[0].name).toBe("钱十五项目");
    expect(查<{ name: string }>("select name from Project where id='pw2'")[0].name).toBe("旧 zz13800000015");
    expect(客名()).toContain("c30=赵三十 ab13800000030");
  });

  it("简称里的字母 + 号整串：存过 / 这次先存进的才连字母删；没存过的简称不动", () => {
    加客("c15", 15, "钱十五 wx13800000015", null, null);
    改("update Customer set shortName='钱十五 wx13800000015' where id='c15'");
    加客("c16", 16, "孙十六 wx13800000016", null, null);
    改("update Customer set shortName='孙 zz13800000016' where id='c16'");
    const f = 出名单("contact");
    const 行 = 读行(f);
    expect(行.c15[3]).toBe(JSON.stringify("钱十五"));
    expect(行.c16[3] ?? "").toBe("");
    expect(全部()).toMatch(/简称去号后不足 2 个字、简称不动 1 位/);
  });

  it("微信查重和应用一样宽：别家联系人电话 / 邮箱格、别家档案 WhatsApp / 邮箱 / 国际站 ID 带同一整串都算撞", () => {
    const 串 = "wx13800000015";
    const 撞 = [
      ["别家联系人电话格", `insert into Contact(id,name,phone,isPrimary,createdAt,customerId) values('kx','x','${串}',1,1,'c10')`],
      ["别家联系人邮箱格", `insert into Contact(id,name,email,isPrimary,createdAt,customerId) values('kx','x','${串.toUpperCase()}',1,1,'c10')`],
      ["别家档案邮箱", `insert into CustomerExtra(customerId,email) values('c10','${串}')`],
      ["别家档案国际站 ID", `insert into CustomerExtra(customerId,alibabaId) values('c10','${串}')`],
      ["别家档案 WhatsApp", `insert into CustomerExtra(customerId,whatsapp) values('c10','${串}')`],
    ];
    加客("c15", 15, "钱十五 wx13800000015", null, null);
    for (const [名, sql] of 撞) {
      改(sql);
      const f = path.join(目录, "l.tsv"); 日志 = [];
      expect(跑(["--missing", "contact", "--list-out", f]), 名).toBe(0);
      expect(读行(f).c15[1], 名).toBe("撞");
      改("delete from Contact where id='kx'"); 改("delete from CustomerExtra where customerId='c10'");
    }
    expect(读行(出名单("contact")).c15[1]).toBe("微信");
  });

  it("按客户编号跳过：编号 12791 默认跳过单列；--unskip 放开；--skip 追加；EXPECT 随之算；参数写错整个不跑", () => {
    加客("c40", 12791, "钱钱 q13800000040", null, null);
    加客("c41", 41, "孙孙 wx13800000041", null, null);
    let f = 出名单("contact");
    expect(读行(f).c40[1]).toBe("跳"); expect(读行(f).c41[1]).toBe("微信");
    expect(全部()).toMatch(/G 按客户编号跳过.*：1 位/);
    expect(全部()).toMatch(/--expect-wechat 1$/m);
    f = path.join(目录, "l2.tsv"); 日志 = [];
    expect(跑(["--missing", "contact", "--skip", "41", "--list-out", f])).toBe(0);
    expect(读行(f).c40[1]).toBe("跳"); expect(读行(f).c41[1]).toBe("跳");
    expect(全部()).toMatch(/--expect-wechat 0$/m);
    f = path.join(目录, "l3.tsv"); 日志 = [];
    expect(跑(["--missing", "contact", "--unskip", "12791", "--list-out", f])).toBe(0);
    expect(读行(f).c40[1]).not.toBe("跳");
    expect(跑(["--missing", "contact", "--skip", "abc"])).toBe(2);
    expect(跑(["--missing", "contact", "--skip", "5", "--unskip", "5"])).toBe(2);
    // 写：名单里是跳的人不写；跳过参数在写时也按同一套重算
    f = 出名单("contact");
    const n = Object.values(读行(f)).filter((c) => c[1] === "删" || c[1] === "补").length;
    expect(写(f, n, "contact", ["--expect-wechat", "1"])).toBe(0);
    expect(客名()).toContain("c40=钱钱 q13800000040");
    expect(客名()).toContain("c41=孙孙");
  });

  it("撤回对称：联系方式行已被页面删了重建（行 id 变了）→ 删不掉，联系人的微信格 / 电话格也不清；行删掉了才清", () => {
    加客("c15", 15, "钱十五 wx13800000015", null, null);
    加客("c16", 16, "孙十六 wx13800000016", null, null);
    const f = 出名单("contact");
    const n = Object.values(读行(f)).filter((c) => c[1] === "删" || c[1] === "补").length;
    expect(写(f, n, "contact", ["--expect-wechat", "2"])).toBe(0);
    // c15：页面存一次联系人，号码行删掉重建（id 变）
    改("delete from ContactMethod where kind='wechat' and customerId='c15'");
    改("insert into ContactMethod values('mnew','c15','kc15','wechat','wx13800000015','wx13800000015','ok',NULL,9)");
    日志 = [];
    expect(跑(["--undo", 回, "--operator", "op"], { CONFIRM: "yes" })).toBe(0);
    expect(全部()).toMatch(/本批加的微信联系方式已撤 1 条/);
    expect(全部()).toMatch(/没清的联系人微信格 \/ 电话格 1 个/);
    expect(查<{ wechat: string | null }>("select wechat from Contact where id='kc15'")[0].wechat).toBe("wx13800000015");
    expect(查<{ wechat: string | null }>("select wechat from Contact where id='kc16'")[0].wechat).toBeNull();
  });

  it("组 项（客户名已清、只剩项目名带号）：号属于本客户 → 只改项目名、客户名不动、可撤回；号不属于本客户不动；写后再空跑为 0", () => {
    加客("c61", 61, "孙六十一 13800000061", null, "13800000061");
    加客("c62", 62, "周六十二", null, "13800000062"); // 名字已清
    改("insert into Project(id,name,customerId) values('p61','六十二项目 13800000062','c62'),('p62','别人的 13800000099','c62')");
    const f = path.join(目录, "list61.tsv");
    日志 = [];
    expect(跑(["--missing", "remark", "--with-projects", "--list-out", f])).toBe(0);
    expect(读行(f)["c62"][1]).toBe("项");
    expect(全部()).toMatch(/只清名下项目名里本客户的号.*：1 位；名下项目名带号但号不属于这位客户、不动 0 个客户/);
    const n = Object.values(读行(f)).filter((c) => c[1] === "删" || c[1] === "补" || c[1] === "项").length;
    expect(写(f, n, "remark", ["--with-projects", "--expect-projects", "3"])).toBe(0);
    expect(查<{ name: string }>("select name from Customer where id='c62'")[0].name).toBe("周六十二");
    expect(查<{ name: string }>("select name from Project where id='p61'")[0].name).toBe("六十二项目");
    expect(查<{ name: string }>("select name from Project where id='p62'")[0].name).toBe("别人的 13800000099");
    日志 = [];
    expect(跑(["--missing", "remark", "--with-projects"])).toBe(0);
    expect(全部()).toMatch(/合计要写 0 位/);
    expect(跑(["--undo", 回, "--operator", "op"], { CONFIRM: "yes" })).toBe(0);
    expect(查<{ name: string }>("select name from Project where id='p61'")[0].name).toBe("六十二项目 13800000062");
  });
  it("组 项：备注里只认整行等于「电话：号」的；备注里夹着的别的 11 位数不算本客户的号", () => {
    加客("c71", 71, "吴七十一", null, null, "订单号 13800000071 已发");
    改("insert into Project(id,name,customerId) values('p71','七一项目 13800000071','c71')");
    const f = path.join(目录, "list71.tsv");
    日志 = [];
    expect(跑(["--missing", "remark", "--with-projects", "--list-out", f])).toBe(0);
    expect(读行(f)["c71"]).toBeUndefined();
    expect(全部()).toMatch(/名下项目名带号但号不属于这位客户、不动 1 个客户/);
  });

  it("组 项：备注整行是「电话：号」的算本客户的号；客户名本身还带号的不进「项」组", () => {
    加客("c72", 72, "郑七十二", null, null, "电话：13800000072");
    改("insert into Project(id,name,customerId) values('p72','七二项目 13800000072','c72')");
    加客("c73", 73, "13800000073", null, "13800000073");
    改("insert into Project(id,name,customerId) values('p73','七三项目 13800000073','c73')");
    const f = path.join(目录, "list72.tsv");
    日志 = [];
    expect(跑(["--missing", "remark", "--with-projects", "--list-out", f])).toBe(0);
    expect(读行(f)["c72"][1]).toBe("项");
    expect(读行(f)["c73"]?.[1]).not.toBe("项");
  });
});
