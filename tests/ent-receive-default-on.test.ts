/**
 * E-1240（1212A-62）：新成员「周末、节假日也接收」默认开 + 首次登录提示一次 + 老成员显式关的脚本。
 * 休息日 / 工作日都按公司日历现扫（注入的时钟），不写日期。
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { spawnSync } from "node:child_process";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日, 是工作日, 刷新公司自定日 } from "@/lib/biz-core/cn-workday";
import { 存本人接收, 本人不接收问题, 本人不接收名单, 记新成员待提示, 该弹接收提示, 消接收提示, 读本人接收 } from "@/lib/enterprise/receive-self";
import { 要弹接收提示 } from "@/lib/enterprise/receive-notice";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";

const 日 = 24 * 3600 * 1000;
async function 找日(休息: boolean): Promise<Date> {
  await 刷新公司自定日();
  const 起 = Date.now();
  for (let i = 0; i < 800; i++) {
    const d = new Date(起 + i * 日);
    if (是工作日(北京日(d)) !== 休息) return d;
  }
  throw new Error("日历里找不到这种日子");
}
async function 建人(名: string, 角色?: string) {
  const id = (await prisma.user.create({ data: { email: `${名}-${Math.random().toString(36).slice(2)}@x.test`, name: 名, password: "x", role: "SALES" } })).id;
  if (角色) await prisma.entMember.create({ data: { userId: id, bizRole: 角色 } });
  忘掉企业版范围();
  return id;
}

let 原企业版: string | undefined;
beforeEach(async () => { await resetDb(); 原企业版 = process.env.CRM_ENTERPRISE; process.env.CRM_ENTERPRISE = "1"; });
afterEach(() => { if (原企业版 === undefined) delete process.env.CRM_ENTERPRISE; else process.env.CRM_ENTERPRISE = 原企业版; });

describe("新成员默认", () => {
  it("读设置认得带批次标记的格；本人一存标记就没了", async () => {
    const a = await 建人("标记", "sales");
    const K = "enterprise.receive_self";
    await prisma.setting.create({ data: { key: K, value: JSON.stringify({ [a]: { 接收: true, 周末假日接收: false, 批次: "recvdef-1" } }) } });
    expect(await 读本人接收(a)).toEqual({ 接收: true, 周末假日接收: false });
    await 存本人接收(a, { 周末假日接收: true });
    expect(JSON.parse((await prisma.setting.findUnique({ where: { key: K } }))!.value)[a]).toEqual({ 接收: true, 周末假日接收: true, 周末接收: true, 节假日接收: true }); // 225 第 2 条：老入口改合并开关同步写周末 / 节假日接收
  });
  it("没存过 = 接收开、周末假日接收开：休息日分配不拦，自动分配休息日名单里没有他", async () => {
    const a = await 建人("甲", "sales");
    const 休 = await 找日(true);
    expect(await 读本人接收(a)).toEqual({ 接收: true, 周末假日接收: true });
    expect(await 本人不接收问题(a, 休)).toBeNull();
    expect(await 本人不接收名单(休)).not.toContain(a);
  });
  it("自动分配候选：休息日只有显式关了的人在不参与名单里，工作日只有关了接收的", async () => {
    const [新, 关周末, 关接收] = [await 建人("新", "sales"), await 建人("乙", "sales"), await 建人("丙", "sales")];
    await 存本人接收(关周末, { 周末假日接收: false });
    await 存本人接收(关接收, { 接收: false });
    expect((await 本人不接收名单(await 找日(true))).sort()).toEqual([关周末, 关接收].sort());
    expect(await 本人不接收名单(await 找日(false))).toEqual([关接收]);
    expect(新).toBeTruthy();
  });
  it("本人显式关了：再存别的、读回都不被还原成默认开", async () => {
    const a = await 建人("甲", "sales");
    await 存本人接收(a, { 周末假日接收: false });
    await 存本人接收(a, { 接收: true });
    expect((await 读本人接收(a)).周末假日接收).toBe(false);
  });
});

describe("首次登录提示：只弹一次", () => {
  it("新建成员（记了待提示）能弹；消掉后不再弹（关掉 / 刷新 / 换设备都一样）", async () => {
    const a = await 建人("甲", "sales");
    await 记新成员待提示(a);
    expect(await 要弹接收提示(a)).toBe(true);
    await 消接收提示(a);
    expect(await 要弹接收提示(a)).toBe(false);
    expect(await 要弹接收提示(a)).toBe(false);
  });
  it("老成员（没记待提示）不弹", async () => {
    const a = await 建人("老", "sales");
    expect(await 要弹接收提示(a)).toBe(false);
  });
  it("当天已在设置里存过接收设置（关了周末假日接收）就不弹", async () => {
    const a = await 建人("甲", "sales");
    await 记新成员待提示(a);
    await 存本人接收(a, { 周末假日接收: false });
    expect(await 该弹接收提示(a)).toBe(false);
  });
  it("只读管理员、销售教练、没设业务角色的新成员不弹", async () => {
    const [管, 教, 无] = [await 建人("管", "admin"), await 建人("教", "coach"), await 建人("无")];
    for (const id of [管, 教, 无]) {
      await 记新成员待提示(id);
      expect(await 要弹接收提示(id)).toBe(false);
    }
  });
  it("多人各记各的：消掉一个不影响别人", async () => {
    const [a, b] = [await 建人("甲", "sales"), await 建人("乙", "sales")];
    await 记新成员待提示(a);
    await 记新成员待提示(b);
    await 消接收提示(a);
    expect(await 要弹接收提示(a)).toBe(false);
    expect(await 要弹接收提示(b)).toBe(true);
  });
});

describe("入口接线（源码守卫）", () => {
  const 读 = (f: string) => fs.readFileSync(path.resolve(__dirname, "..", f), "utf8");
  it("设置页新建成员、通讯录同步新建账号都记待提示；应用壳挂提示组件", () => {
    expect(读("src/actions/member-admin-actions.ts")).toMatch(/记新成员待提示\(新id\)/);
    expect(读("src/lib/enterprise-import/org-sync.ts")).toMatch(/记新成员待提示\(id\)/);
    expect(读("src/app/(app)/layout.tsx")).toMatch(/弹接收提示 && <ReceiveNotice/);
  });
});

describe("脚本 ent-recv-weekend-default.cjs（老成员显式存成关）", () => {
  const 脚本 = path.resolve(__dirname, "../scripts/ent-recv-weekend-default.cjs");
  const K = "enterprise.receive_self";
  const 跑 = (args: string[], env: Record<string, string> = {}) => spawnSync("node", [脚本, ...args], { encoding: "utf8", env: { ...process.env, ...env } });
  let 目录: string, 库: string;
  const 老 = 1_000_000, 新 = 3_000_000, 线 = new Date(2_000_000).toISOString();
  beforeEach(() => {
    目录 = fs.mkdtempSync(path.join(os.tmpdir(), "recvdef-"));
    库 = path.join(目录, "t.db");
    const d = new DatabaseSync(库);
    d.exec(`create table User(id text primary key, name text, active integer, createdAt integer);
      create table EntMember(userId text primary key);
      create table Setting(key text primary key, value text, updatedAt integer);
      create table AuditLog(id text primary key, at integer, userId text, userName text, action text, entity text, entityId text, summary text, detail text);`);
    const 加 = (id: string, active: number, at: number, 成员 = true) => { d.prepare("insert into User values(?,?,?,?)").run(id, id, active, at); if (成员) d.prepare("insert into EntMember values(?)").run(id); };
    加("老1", 1, 老); 加("老2", 1, 老); 加("老已有格", 1, 老); 加("新人", 1, 新); 加("老停用", 0, 老); 加("非成员", 1, 老, false); 加("操作人", 1, 老);
    d.prepare("insert into Setting values(?,?,?)").run(K, JSON.stringify({ 老已有格: { 接收: true, 周末假日接收: true } }), 1);
    d.close();
  });
  afterEach(() => fs.rmSync(目录, { recursive: true, force: true }));
  const 表 = () => { const d = new DatabaseSync(库, { readOnly: true }); const v = d.prepare("select value from Setting where key=?").get(K) as { value: string }; d.close(); return JSON.parse(v.value); };
  const 审计数 = () => { const d = new DatabaseSync(库, { readOnly: true }); const n = (d.prepare("select count(*) c from AuditLog").get() as { c: number }).c; d.close(); return n; };

  it("默认空跑不写：只数在职成员里没格、建号早于 --before 的（老1、老2、操作人）", () => {
    const r = 跑([库, "--before", 线]);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("要显式写成关 3 人");
    expect(Object.keys(表())).toEqual(["老已有格"]);
  });
  it("写要 CONFIRM=yes、--expect、不存在的回滚文件和 --operator；实数不符不写", () => {
    const 回 = path.join(目录, "r.json");
    expect(跑([库, "--before", 线, "--apply", "--expect", "3", "--rollback", 回, "--operator", "操作人"]).status).toBe(2);
    expect(跑([库, "--before", 线, "--apply", "--expect", "9", "--rollback", 回, "--operator", "操作人"], { CONFIRM: "yes" }).status).toBe(1);
    expect(跑([库, "--before", 线, "--apply", "--expect", "3", "--rollback", 回], { CONFIRM: "yes" }).status).toBe(1); // 没给 operator
    expect(Object.keys(表())).toEqual(["老已有格"]);
    expect(审计数()).toBe(0);
  });
  it("写：只写没格的老成员，已有格、新人、停用、非成员不动；留一条审计；--undo 只撤没被本人改过的", () => {
    const 回 = path.join(目录, "r.json");
    const w = 跑([库, "--before", 线, "--apply", "--expect", "3", "--rollback", 回, "--operator", "操作人"], { CONFIRM: "yes" });
    expect(w.status).toBe(0);
    const 批次 = JSON.parse(fs.readFileSync(回, "utf8")).批次 as string;
    expect(表()).toEqual({
      老已有格: { 接收: true, 周末假日接收: true },
      老1: { 接收: true, 周末假日接收: false, 批次 }, 老2: { 接收: true, 周末假日接收: false, 批次 }, 操作人: { 接收: true, 周末假日接收: false, 批次 },
    });
    expect(审计数()).toBe(1);
    // 老2 在两次之间自己把周末假日接收打开了：撤回不碰他
    const d = new DatabaseSync(库); const t = 表(); t.老2 = { 接收: true, 周末假日接收: true };
    d.prepare("update Setting set value=? where key=?").run(JSON.stringify(t), K); d.close();
    expect(跑([库, "--undo", 回, "--operator", "操作人"]).status).toBe(2); // 没 CONFIRM
    const u = 跑([库, "--undo", 回, "--operator", "操作人"], { CONFIRM: "yes" });
    expect(u.status).toBe(0);
    expect(表()).toEqual({ 老已有格: { 接收: true, 周末假日接收: true }, 老2: { 接收: true, 周末假日接收: true } });
    expect(审计数()).toBe(2);
  });
  it("写完本人打开又关回（值和脚本写的一样）：撤回不动他；本人一存标记就没了；读设置认得带标记的格", () => {
    const 回 = path.join(目录, "r.json");
    expect(跑([库, "--before", 线, "--apply", "--expect", "3", "--rollback", 回, "--operator", "操作人"], { CONFIRM: "yes" }).status).toBe(0);
    expect((表().老1 as Record<string, unknown>).批次).toMatch(/^recvdef-/);
    // 老1 自己打开又关回：本人存的格不带批次标记，值和脚本写的一样
    const d = new DatabaseSync(库); const t = 表(); t.老1 = { 接收: true, 周末假日接收: false };
    d.prepare("update Setting set value=? where key=?").run(JSON.stringify(t), K); d.close();
    const u = 跑([库, "--undo", 回, "--operator", "操作人"], { CONFIRM: "yes" });
    expect(u.status).toBe(0);
    expect(表().老1).toEqual({ 接收: true, 周末假日接收: false });
    expect(表().老2).toBeUndefined();
  });
  it("--operator 无效时先拒，不留回滚文件、重试不被「文件已存在」拦", () => {
    const 回 = path.join(目录, "r.json");
    expect(跑([库, "--before", 线, "--apply", "--expect", "3", "--rollback", 回], { CONFIRM: "yes" }).status).toBe(1);
    expect(fs.existsSync(回)).toBe(false);
    expect(跑([库, "--before", 线, "--apply", "--expect", "3", "--rollback", 回, "--operator", "操作人"], { CONFIRM: "yes" }).status).toBe(0);
  });
  it("写完再空跑 = 0 人（幂等）", () => {
    const 回 = path.join(目录, "r.json");
    跑([库, "--before", 线, "--apply", "--expect", "3", "--rollback", 回, "--operator", "操作人"], { CONFIRM: "yes" });
    expect(跑([库, "--before", 线]).stdout).toContain("要显式写成关 0 人");
  });
});
