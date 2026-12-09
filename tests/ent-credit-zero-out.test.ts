/**
 * E-771 第 3 条：「只记账」切回正常扣点之前，把负余额清零（透支不收费、从 0 开始）。
 * 测库内函数 透支清零 和手工脚本 scripts/credit-zero-out.mjs 两条路；用户 id 都是编造的。
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 入账, 冻结, 结算, 余额, 对账, 透支清零, 撤回清零, 清零行id, 清零备注, 清零备注全, 清零审计动作, 撤回清零审计动作 } from "@/lib/enterprise/credit";
import { 计量调用, 清授权缓存, 点数不足错 } from "@/lib/enterprise/credit-meter";
import { DatabaseSync } from "node:sqlite";
import { 清零 as 脚本清零函数, 清零备注 as 脚本备注, 清零行id as 脚本行id, 清零备注全 as 脚本备注全 } from "../scripts/credit-zero-out.mjs";
import type { 授权, 授权状态 } from "@/lib/license";

/** 固定注入的时钟（不读真实今天；纯数字，不是日历日期串） */
const 固定时钟 = 4_102_444_800_000;
const 记账 = { 点数只记账: true };
const 正常 = { 点数只记账: false };
const dbFile = path.resolve(__dirname, "../prisma/test.db");
const 基 = (改: Partial<授权> = {}): 授权状态 => ({ 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: 1000, 点数只记账: false, 启用功能: ["*"], 签发时间: "2000-12-01T00:00:00Z", ...改 } });

/**
 * 脚本一律开子进程跑（和线上一样是另一个进程）：同进程里 node:sqlite 开关同一个库文件，会丢掉 Prisma 持有的文件锁，
 * Prisma 之后读到的是旧页（试出来的，余额写成 0 了 Prisma 还读到 -20）
 */
const 脚本路径 = path.resolve(__dirname, "../scripts/credit-zero-out.mjs");
/** 子进程不继承本机授权路径，避免开发机上的授权文件把「没传授权」的用例拦下。要测路径时用 extra 显式放回去 */
function 脚本环境(extra: Record<string, string | undefined> = {}) {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.ENT_LICENSE_PATH;
  delete env.CRM_DATA_DIR;
  for (const [k, v] of Object.entries(extra)) {
    if (v === undefined) delete env[k];
    else env[k] = v;
  }
  return env;
}
function 跑脚本(args: string[], extra?: Record<string, string | undefined>): { code: number; stdout: string; stderr: string } {
  try {
    const stdout = execFileSync("node", [脚本路径, ...args], { encoding: "utf8", env: 脚本环境(extra) });
    return { code: 0, stdout, stderr: "" };
  } catch (e) {
    const err = e as { status?: number; stdout?: string; stderr?: string };
    return { code: err.status ?? -1, stdout: err.stdout ?? "", stderr: err.stderr ?? "" };
  }
}
function 脚本清零(o: { db?: string; key?: string; operator?: string; dry?: boolean; 已换正常授权?: boolean; license?: string; expect?: number }) {
  const args = ["--db", o.db ?? dbFile, "--json"];
  if (o.key) args.push("--key", o.key);
  if (o.operator) args.push("--operator", o.operator);
  if (o.dry) args.push("--dry");
  if (o.已换正常授权) args.push("--yes-normal-mode");
  if (o.license) args.push("--license", o.license);
  if (o.expect !== undefined) args.push("--expect", String(o.expect));
  const r = 跑脚本(args);
  if (r.code !== 0) throw new Error(r.stderr || r.stdout);
  return JSON.parse(r.stdout);
}
function 脚本失败码(args: string[]): number | undefined {
  return 跑脚本(args).code;
}
/** 不验签的授权文件：外层带一段假签名，内层只放 点数只记账 */
function 写授权(档: string, 只记账: boolean, 签名 = "不是签名") {
  fs.writeFileSync(档, JSON.stringify({ 授权: JSON.stringify({ 版本: 1, 客户: "测试", 点数只记账: 只记账 }), 签名 }));
}

/** 只记账期间用掉 n 点（冻结 + 结算），余额因此变负 */
async function 透支(n: number) {
  const r = await 冻结({ 入口: "ai-ask", 用户: "u1", 点数: n, 授权: 记账 });
  if (r.状态 !== "已冻结") throw new Error("应当冻结成功");
  await 结算(r.冻结id, n);
}

beforeEach(async () => {
  await resetDb();
  清授权缓存();
});
afterEach(async () => {
  for (const f of fs.readdirSync(path.dirname(dbFile))) if (f.startsWith(path.basename(dbFile) + ".zero-out-")) fs.rmSync(path.join(path.dirname(dbFile), f), { force: true });
  const r = await 对账();
  expect(r, JSON.stringify(r)).toMatchObject({ 成立: true });
});

describe("透支清零（库内函数）", () => {
  it("余额为负：补一笔「透支清零」入账，金额 = 负数绝对值，备注写明，余额回到 0", async () => {
    await 入账({ 点数: 10, 来源: "月额" });
    await 透支(35); // 10 - 35 = -25
    expect(await 余额()).toBe(-25);
    const r = await 透支清零({ 请求号: "k1", 授权: 正常, 操作人: "u-admin", 现在: new Date(固定时钟) });
    expect(r).toEqual({ 状态: "已清零", 点数: 25, 余额: 0 });
    expect(await 余额()).toBe(0);
    const g = await prisma.entCreditGrant.findFirstOrThrow({ where: { source: "透支清零" } });
    expect(g).toMatchObject({ id: 清零行id("k1"), points: 25, note: 清零备注全(-25, new Date(固定时钟), "库内函数"), operatorId: "u-admin" });
    expect(清零备注).toBe("只记账期间透支不收费（E-771）");
  });

  it("重复跑（同一请求号）不重复清零；换请求号也拒绝（已清过 + 那次请求号），带 再清 才放行", async () => {
    await 透支(40);
    expect((await 透支清零({ 请求号: "k1" })).状态).toBe("已清零");
    expect(await 透支清零({ 请求号: "k1" })).toEqual({ 状态: "已清过", 请求号: "k1" });
    expect(await 透支清零({ 请求号: "k2" })).toEqual({ 状态: "已清过", 请求号: "k1" });
    expect(await 透支(7)).toBeUndefined(); // 正常扣点阶段又出负余额
    expect(await 余额()).toBe(-7);
    expect(await 透支清零({ 请求号: "k3" })).toEqual({ 状态: "已清过", 请求号: "k1" });
    expect(await 余额()).toBe(-7);
    expect(await 透支清零({ 请求号: "k1", 再清: true })).toEqual({ 状态: "已清过", 请求号: "k1" }); // 同请求号永远不重清
    expect(await 透支清零({ 请求号: "k3", 再清: true })).toEqual({ 状态: "已清零", 点数: 7, 余额: 0 });
    expect(await prisma.entCreditGrant.count({ where: { source: "透支清零" } })).toBe(2);
    expect(await prisma.entCreditGrant.count({ where: { source: "透支清零" } })).toBe(1);
    expect(await 余额()).toBe(0);
  });

  it("余额为正（或刚好 0）：不动", async () => {
    await 入账({ 点数: 80, 来源: "月额" });
    expect(await 透支清零({ 请求号: "k1" })).toEqual({ 状态: "不用清零", 余额: 80 });
    expect(await 余额()).toBe(80);
    expect(await prisma.entCreditGrant.count({ where: { source: "透支清零" } })).toBe(0);
    await resetDb();
    expect(await 透支清零({ 请求号: "k0" })).toEqual({ 状态: "不用清零", 余额: 0 }); // 账户都不存在
  });

  it("预演：只报会补多少，不写", async () => {
    await 透支(12);
    expect(await 透支清零({ 请求号: "k1", 预演: true })).toEqual({ 状态: "预演", 点数: 12 });
    expect(await 余额()).toBe(-12);
    expect(await prisma.entCreditGrant.count()).toBe(0);
  });

  it("授权仍是只记账：拒绝清零", async () => {
    await 透支(12);
    expect(await 透支清零({ 请求号: "k1", 授权: 记账 })).toEqual({ 状态: "仍是只记账" });
    expect(await 余额()).toBe(-12);
  });

  it("请求号不能为空 / 带空白", async () => {
    await expect(透支清零({ 请求号: "" })).rejects.toThrow();
    await expect(透支清零({ 请求号: "a b" })).rejects.toThrow();
  });

  it("清零之后切正常扣点：从 0 开始，没余额就拦；入账多少用多少", async () => {
    await 入账({ 点数: 5, 来源: "月额" });
    await 透支(30); // -25
    await 透支清零({ 请求号: "k1", 授权: 正常 });
    expect(await 余额()).toBe(0);
    expect(await 冻结({ 入口: "ai-ask", 用户: "u1", 点数: 1, 授权: 正常 })).toMatchObject({ 状态: "余额不足", 余额: 0 });
    await expect(计量调用({ 入口: "ai-ask", 用户: "u1", 预估点数: 10, 授权状态: 基() }, async () => "答")).rejects.toBeInstanceOf(点数不足错);
    await 入账({ 点数: 100, 来源: "充值码" });
    await 计量调用({ 入口: "ai-ask", 用户: "u1", 预估点数: 10, 授权状态: 基() }, async () => "答", () => 4);
    expect(await 余额()).toBe(96); // 从 0 起：100 - 4，没有被旧透支吃掉
  });

  it("两个同时清：只成一次", async () => {
    await 透支(50);
    const rs = await Promise.all([透支清零({ 请求号: "k1" }), 透支清零({ 请求号: "k1" })]);
    expect(rs.map((r) => r.状态).sort()).toEqual(["已清过", "已清零"]);
    expect(await 余额()).toBe(0);
  });

  it("c2 零变化：没有授权文件不进计量，账本 0 行；计量调用根本没碰清零", async () => {
    expect(await 计量调用({ 入口: "ai-ask", 用户: "u1", 预估点数: 10 }, async () => "答")).toBe("答");
    expect(await prisma.entCreditAccount.count()).toBe(0);
    expect(await prisma.entCreditGrant.count()).toBe(0);
    expect(await prisma.entCreditHold.count()).toBe(0);
  });
});

describe("透支清零补强（8.3，移植自旧分支）：事务内读、冻结中不清、备注原值、审计同事务、撤回", () => {
  it("备注带原值 / 清零时刻 / 来源；审计与入账同事务，detail 带原值", async () => {
    await 透支(30);
    await 透支清零({ 请求号: "k1", 授权: 正常, 操作人: "u-admin", 操作来源: "测试", 现在: new Date(固定时钟) });
    const g = await prisma.entCreditGrant.findUniqueOrThrow({ where: { id: 清零行id("k1") } });
    expect(g.note).toBe(`${清零备注}；原值 -30；清零时刻 ${new Date(固定时钟).toISOString()}；来源 测试`);
    const 审 = await prisma.auditLog.findMany({ where: { action: 清零审计动作 } });
    expect(审).toHaveLength(1);
    expect(审[0]).toMatchObject({ userId: "u-admin", entity: "EntCreditAccount", entityId: "pool", at: new Date(固定时钟) });
    expect(JSON.parse(审[0].detail ?? "{}")).toEqual({ 请求号: "k1", 原值: -30, 补: 30, 来源: "测试" });
  });

  it("有冻结中的笔：不清，不写入账 / 审计；预演照常报点数", async () => {
    await 透支(20);
    const 挂 = await 冻结({ 入口: "ai-ask", 用户: "u1", 点数: 5, 授权: 记账 });
    if (挂.状态 !== "已冻结") throw new Error("应当冻结成功");
    expect(await 透支清零({ 请求号: "k1", 预演: true })).toEqual({ 状态: "预演", 点数: 25 });
    expect(await 透支清零({ 请求号: "k1" })).toEqual({ 状态: "有冻结中", 笔数: 1, 点数: 5 });
    expect(await 余额()).toBe(-25);
    expect(await prisma.entCreditGrant.count({ where: { source: "透支清零" } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: 清零审计动作 } })).toBe(0);
  });

  it("预期点数和事务里读到的不一样：不写；一样才写；预期点数不是正整数抛错", async () => {
    await 透支(20);
    expect(await 透支清零({ 请求号: "k1", 预期点数: 19 })).toEqual({ 状态: "与预期不符", 预期: 19, 实际: 20 });
    expect(await 余额()).toBe(-20);
    await expect(透支清零({ 请求号: "k1", 预期点数: 0 })).rejects.toThrow("预期点数");
    expect((await 透支清零({ 请求号: "k1", 预期点数: 20 })).状态).toBe("已清零");
  });

  it("撤回：删入账行、余额减回清零前的负数、写审计；再撤一次 / 没清过 = 没有这条；撤回后同一请求号可重清", async () => {
    await 透支(20);
    await 透支清零({ 请求号: "k1" });
    expect(await 撤回清零({ 请求号: "k1", 操作人: "u-admin", 现在: new Date(固定时钟) })).toEqual({ 状态: "已撤回", 点数: 20, 余额: -20 });
    expect(await 余额()).toBe(-20);
    expect(await prisma.entCreditGrant.count({ where: { source: "透支清零" } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: 撤回清零审计动作 } })).toBe(1);
    expect(await 撤回清零({ 请求号: "k1" })).toEqual({ 状态: "没有这条" });
    expect(await 撤回清零({ 请求号: "never" })).toEqual({ 状态: "没有这条" });
    expect((await 透支清零({ 请求号: "k1" })).状态).toBe("已清零");
  });

  it("清零 → 又扣 5 → 撤回：余额 = 清零前负数 - 5（减回的是当初补的点数，新扣的不丢）；审计摘要写减回 N 点、detail 带撤回后余额", async () => {
    await 透支(20);
    await 透支清零({ 请求号: "k1" });
    await 入账({ 点数: 5, 来源: "月额" });
    await 透支(10); // 清零后 +5 再用 10：余额 -5
    expect(await 余额()).toBe(-5);
    expect(await 撤回清零({ 请求号: "k1", 现在: new Date(固定时钟) })).toEqual({ 状态: "已撤回", 点数: 20, 余额: -25 });
    expect(await 余额()).toBe(-25);
    const 审 = await prisma.auditLog.findFirstOrThrow({ where: { action: 撤回清零审计动作 } });
    expect(审.summary).toBe("撤回透支清零，减回 20 点");
    expect(JSON.parse(审.detail ?? "{}")).toMatchObject({ 请求号: "k1", 点数: 20, 撤回后余额: -25 });
    expect((await 对账()).成立).toBe(true);
  });
});

describe("清零脚本 credit-zero-out.mjs", () => {
  it("写法和库内函数一致（行 id、备注）", () => {
    expect(脚本行id("x")).toBe(清零行id("x"));
    expect(脚本备注).toBe(清零备注);
    expect(脚本备注全(-20, 固定时钟, "脚本")).toBe(清零备注全(-20, new Date(固定时钟), "脚本"));
  });

  it("--dry 不写；真写要带确认；写一次、重跑不重复；清完余额 0、对账成立", async () => {
    await 入账({ 点数: 10, 来源: "月额" });
    await 透支(30); // -20
    expect(脚本清零({ db: dbFile, key: "k1", dry: true })).toEqual({ 状态: "预演", 点数: 20, 冻结中笔数: 0, 冻结中点数: 0 });
    expect(await 余额()).toBe(-20);
    expect(脚本失败码(["--db", dbFile, "--key", "k1"])).toBe(2);
    expect(await 余额()).toBe(-20);
    const 写 = 脚本清零({ db: dbFile, key: "k1", operator: "u-admin", 已换正常授权: true, expect: 20 });
    expect(写).toMatchObject({ 状态: "已清零", 点数: 20, 余额: 0 });
    expect(fs.existsSync(写.备份)).toBe(true);
    expect(await 余额()).toBe(0);
    expect(await prisma.entCreditGrant.findUniqueOrThrow({ where: { id: 清零行id("k1") } })).toMatchObject({ source: "透支清零", points: 20, note: expect.stringContaining(`${清零备注}；原值 -20；清零时刻 `), operatorId: "u-admin" });
    expect(脚本清零({ db: dbFile, key: "k1", 已换正常授权: true })).toEqual({ 状态: "已清过", 请求号: "k1" });
    expect(脚本清零({ db: dbFile, key: "k2", 已换正常授权: true })).toEqual({ 状态: "不用清零", 余额: 0 });
    expect(await prisma.entCreditGrant.count({ where: { source: "透支清零" } })).toBe(1);
  });

  it("--dry 不占写锁：别的进程持有写锁时空跑照样出结果、不报忙，也不写任何行", async () => {
    await 入账({ 点数: 10, 来源: "月额" });
    await 透支(30); // -20
    const 前 = await prisma.entCreditGrant.count();
    // 另起进程持写锁（BEGIN IMMEDIATE），在锁内跑 --dry；若 --dry 也要写锁，会等 5 秒后报 locked
    const 锁内 = `const { DatabaseSync } = require("node:sqlite");const { execFileSync } = require("node:child_process");
const d = new DatabaseSync(process.argv[1]);d.exec("BEGIN IMMEDIATE");
try { process.stdout.write(execFileSync("node", [process.argv[2], "--db", process.argv[1], "--key", "k1", "--dry", "--json"], { encoding: "utf8" })); } finally { d.exec("ROLLBACK"); d.close(); }`;
    const 出 = execFileSync("node", ["-e", 锁内, dbFile, 脚本路径], { encoding: "utf8", env: 脚本环境() });
    expect(出).not.toMatch(/locked/);
    expect(JSON.parse(出)).toEqual({ 状态: "预演", 点数: 20, 冻结中笔数: 0, 冻结中点数: 0 });
    expect(await prisma.entCreditGrant.count()).toBe(前);
    expect(await 余额()).toBe(-20);
  });

  it("库内函数和脚本共用同一个请求号：先脚本后函数，不重复", async () => {
    await 透支(9);
    脚本清零({ db: dbFile, key: "k1", 已换正常授权: true, expect: 9 });
    expect(await 透支清零({ 请求号: "k1" })).toEqual({ 状态: "已清过", 请求号: "k1" });
  });

  it("余额为正：不动", async () => {
    await 入账({ 点数: 7, 来源: "月额" });
    expect(脚本清零({ db: dbFile, key: "k1", 已换正常授权: true })).toEqual({ 状态: "不用清零", 余额: 7 });
    expect(await 余额()).toBe(7);
  });

  it("命令行：库文件不存在 / 真写没带确认 / 请求号带空白 退出码 2；--dry 退出码 0 且不写", async () => {
    for (const args of [["--db", "/nonexistent/x.db", "--dry"], ["--db", dbFile, "--key", "k1"], ["--db", dbFile, "--key", "a b", "--dry"]]) expect(脚本失败码(args)).toBe(2);
    await 透支(5);
    const 出 = 跑脚本(["--db", dbFile, "--dry"]);
    expect(出.code).toBe(0);
    expect(出.stdout).toContain("预演");
    expect(出.stdout).toContain("冻结中 0 笔 / 0 点");
    expect(await 余额()).toBe(-5);
  });

  it("--dry 报冻结中笔数和点数；真跑有冻结中就拒绝并提示等跑完，不写", async () => {
    await 入账({ 点数: 10, 来源: "月额" });
    await 透支(30); // 结算掉，余额 -20
    const 挂 = await 冻结({ 入口: "ai-ask", 用户: "u1", 点数: 5, 授权: 记账 });
    if (挂.状态 !== "已冻结") throw new Error("应当冻结成功");
    expect(await 余额()).toBe(-25);
    expect(脚本清零({ db: dbFile, key: "k1", dry: true })).toEqual({ 状态: "预演", 点数: 25, 冻结中笔数: 1, 冻结中点数: 5 });
    const 人话 = 跑脚本(["--db", dbFile, "--key", "k1", "--dry"]);
    expect(人话.code).toBe(0);
    expect(人话.stdout).toContain("冻结中 1 笔 / 5 点");
    expect(人话.stdout).toContain("等跑完再真跑");
    const 拒 = 跑脚本(["--db", dbFile, "--key", "k1", "--yes-normal-mode"]);
    expect(拒.code).toBe(2);
    expect(拒.stderr).toContain("冻结中 1 笔 / 5 点");
    expect(拒.stderr).toContain("等跑完再清");
    expect(await 余额()).toBe(-25);
    expect(await prisma.entCreditGrant.count({ where: { source: "透支清零" } })).toBe(0);
    expect((await prisma.entCreditHold.findUniqueOrThrow({ where: { id: 挂.冻结id } })).status).toBe("冻结中");
  });

  it("授权文件点数只记账仍为 true 就拒绝（不验签：假签名且为 false 仍让清）。--license 和 ENT_LICENSE_PATH 都认", async () => {
    await 透支(15);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "e771-lic-"));
    const 档 = path.join(dir, "license.json");
    try {
      写授权(档, true);
      for (const 次 of [
        跑脚本(["--db", dbFile, "--key", "k1", "--yes-normal-mode", "--license", 档]),
        跑脚本(["--db", dbFile, "--dry", "--license", 档]),
        跑脚本(["--db", dbFile, "--key", "k1", "--yes-normal-mode"], { ENT_LICENSE_PATH: 档 }),
      ]) {
        expect(次.code).toBe(2);
        expect(次.stderr).toContain("仍是只记账");
      }
      expect(await 余额()).toBe(-15);
      expect(await prisma.entCreditGrant.count({ where: { source: "透支清零" } })).toBe(0);
      fs.writeFileSync(档, "{");
      const 坏 = 跑脚本(["--db", dbFile, "--key", "k1", "--yes-normal-mode", "--license", 档]);
      expect(坏.code).toBe(2);
      expect(坏.stderr).toContain("不是合法 JSON");
      expect(await 余额()).toBe(-15);
      写授权(档, false);
      expect(脚本清零({ db: dbFile, key: "k1", 已换正常授权: true, license: 档, expect: 15 })).toMatchObject({ 状态: "已清零", 点数: 15, 余额: 0 });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("已清过的提示里写明确要再清一次请换 --key 并加 --again；换请求号也被拒（报那次请求号），--again 才清", async () => {
    await 透支(8);
    脚本清零({ db: dbFile, key: "k1", 已换正常授权: true, expect: 8 });
    const 出 = 跑脚本(["--db", dbFile, "--key", "k1", "--yes-normal-mode"]);
    expect(出.code).toBe(0);
    expect(出.stdout).toContain("已清过");
    expect(出.stdout).toContain("再清一次请换 --key 并加 --again");
    expect(出.stdout).not.toContain("已清零");
    expect(await prisma.entCreditGrant.count({ where: { source: "透支清零" } })).toBe(1);
    // 次日默认请求号换了，正常扣点阶段又负了 3：照样拒绝，报 k1
    await 透支(3);
    const 他 = JSON.parse(跑脚本(["--db", dbFile, "--key", "k2", "--yes-normal-mode", "--expect", "3", "--json"]).stdout);
    expect(他).toEqual({ 状态: "已清过", 请求号: "k1" });
    expect(await 余额()).toBe(-3);
    expect(JSON.parse(跑脚本(["--db", dbFile, "--key", "k2", "--yes-normal-mode", "--expect", "3", "--again", "--json"]).stdout)).toMatchObject({ 状态: "已清零", 点数: 3 });
    expect(await 余额()).toBe(0);
  });
});

describe("清零脚本补强：备份、--expect、审计、回滚、撤回", () => {
  const 读备份余额 = (f: string) => {
    const d = new DatabaseSync(f, { readOnly: true });
    try {
      return Number((d.prepare('SELECT "balance" AS b FROM "EntCreditAccount" WHERE "id" = \'pool\'').get() as { b: number }).b);
    } finally {
      d.close();
    }
  };
  const 备份们 = () => fs.readdirSync(path.dirname(dbFile)).filter((f) => f.startsWith(path.basename(dbFile) + ".zero-out-"));

  it("真写前先备份：备份里还是清零前的 -20；审计行同事务写入、带原值；备注带原值", async () => {
    await 入账({ 点数: 10, 来源: "月额" });
    await 透支(30);
    const r = 脚本清零({ db: dbFile, key: "k1", operator: "u-admin", 已换正常授权: true, expect: 20 });
    expect(读备份余额(r.备份)).toBe(-20);
    expect(await 余额()).toBe(0);
    const 审 = await prisma.auditLog.findFirstOrThrow({ where: { action: 清零审计动作 } });
    expect(审).toMatchObject({ userId: "u-admin", entityId: "pool" });
    expect(JSON.parse(审.detail ?? "{}")).toEqual({ 请求号: "k1", 原值: -20, 补: 20, 来源: "脚本" });
  });

  it("--dry、已清过、不用清零、有冻结中都不产生备份文件，重跑不重复清零也不重复写审计", async () => {
    await 透支(10);
    脚本清零({ db: dbFile, key: "k0", dry: true });
    expect(备份们()).toHaveLength(0);
    脚本清零({ db: dbFile, key: "k1", 已换正常授权: true, expect: 10 });
    expect(备份们()).toHaveLength(1);
    脚本清零({ db: dbFile, key: "k1", 已换正常授权: true, expect: 10 });
    脚本清零({ db: dbFile, key: "k2", 已换正常授权: true, expect: 10 });
    expect(备份们()).toHaveLength(1);
    expect(await prisma.auditLog.count({ where: { action: 清零审计动作 } })).toBe(1);
  });

  it("备份失败（备份路径写不进）：不写库、不留半截 .bak、退出码 2", async () => {
    await 透支(10);
    // 请求号里带不存在的子目录 → VACUUM INTO 打不开目标文件
    const r = 跑脚本(["--db", dbFile, "--key", "no-dir/x", "--yes-normal-mode", "--expect", "10"]);
    expect(r.code).toBe(2);
    expect(await 余额()).toBe(-10);
    expect(await prisma.entCreditGrant.count({ where: { source: "透支清零" } })).toBe(0);
    expect(await prisma.auditLog.count()).toBe(0);
    expect(备份们()).toHaveLength(0);
  });

  it("事务内 --expect 不符不写：预检通过、备份之后余额又动了 → 事务里重读发现不符，拒绝、回滚、入账 / 审计都没写", async () => {
    // 独立小库（纯 node:sqlite，不碰 Prisma 的库文件，避免同进程文件锁问题）；时钟用注入的固定值
    const 目录 = fs.mkdtempSync(path.join(os.tmpdir(), "zero-"));
    const 档 = path.join(目录, "t.db");
    const d = new DatabaseSync(档);
    d.exec(`CREATE TABLE "EntCreditAccount" ("id" TEXT PRIMARY KEY, "balance" INTEGER, "updatedAt" INTEGER);
      CREATE TABLE "EntCreditGrant" ("id" TEXT PRIMARY KEY, "accountId" TEXT, "points" INTEGER, "source" TEXT, "note" TEXT, "operatorId" TEXT, "createdAt" INTEGER);
      CREATE TABLE "EntCreditHold" ("id" TEXT PRIMARY KEY, "status" TEXT, "points" INTEGER);
      CREATE TABLE "AuditLog" ("id" TEXT, "at" INTEGER, "userId" TEXT, "userName" TEXT, "action" TEXT, "entity" TEXT, "entityId" TEXT, "summary" TEXT, "detail" TEXT);
      INSERT INTO "EntCreditAccount" VALUES ('pool', -10, 0);`);
    d.close();
    try {
      expect(() => 脚本清零函数({ db: 档, key: "k1", operator: undefined, license: undefined, 已换正常授权: true, expect: 10, now: () => 固定时钟, 备份后: () => {
        const w = new DatabaseSync(档);
        w.exec(`UPDATE "EntCreditAccount" SET "balance" = -13 WHERE "id" = 'pool'`);
        w.close();
      } })).toThrow("不一致");
      const r = new DatabaseSync(档, { readOnly: true });
      expect(Number((r.prepare('SELECT "balance" AS b FROM "EntCreditAccount"').get() as { b: number }).b)).toBe(-13);
      expect(Number((r.prepare('SELECT COUNT(*) AS n FROM "EntCreditGrant"').get() as { n: number }).n)).toBe(0);
      expect(Number((r.prepare('SELECT COUNT(*) AS n FROM "AuditLog"').get() as { n: number }).n)).toBe(0);
      r.close();
    } finally {
      fs.rmSync(目录, { recursive: true, force: true });
    }
  });

  it("--expect：不带 / 不一致 / 不是正整数 都退出码 2，不动账、不留备份、不写审计；一致才写", async () => {
    await 透支(10);
    for (const 额外 of [[], ["--expect", "9"], ["--expect", "abc"], ["--expect", "0"]]) {
      const r = 跑脚本(["--db", dbFile, "--key", "k1", "--yes-normal-mode", ...额外]);
      expect(r.code).toBe(2);
    }
    expect(await 余额()).toBe(-10);
    expect(备份们()).toHaveLength(0);
    expect(await prisma.auditLog.count()).toBe(0);
    expect(脚本清零({ db: dbFile, key: "k1", 已换正常授权: true, expect: 10 }).状态).toBe("已清零");
  });

  it("写到一半失败（审计写不进去）：整个事务回滚，余额 / 入账行都没变，之后修好可重跑", async () => {
    await 透支(10);
    await prisma.$executeRawUnsafe(`CREATE TRIGGER "t0308_fail_audit" BEFORE INSERT ON "AuditLog" BEGIN SELECT RAISE(ABORT, 'boom'); END`);
    try {
      const r = 跑脚本(["--db", dbFile, "--key", "k1", "--yes-normal-mode", "--expect", "10"]);
      expect(r.code).toBe(2);
      expect(r.stderr).toContain("boom");
      expect(await 余额()).toBe(-10);
      expect(await prisma.entCreditGrant.count({ where: { source: "透支清零" } })).toBe(0);
    } finally {
      await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "t0308_fail_audit"`);
    }
    expect(脚本清零({ db: dbFile, key: "k1", 已换正常授权: true, expect: 10 }).状态).toBe("已清零");
  });

  it("--undo：先备份，删入账行、余额减回 -20、写审计；再撤一次 = 没有这条（不再备份）；撤回后可重清", async () => {
    await 透支(20);
    脚本清零({ db: dbFile, key: "k1", operator: "u-admin", 已换正常授权: true, expect: 20 });
    const u = JSON.parse(跑脚本(["--db", dbFile, "--key", "k1", "--undo", "--operator", "u-admin", "--json"]).stdout);
    expect(u).toMatchObject({ 状态: "已撤回", 点数: 20, 余额: -20 });
    expect(读备份余额(u.备份)).toBe(0);
    expect(await 余额()).toBe(-20);
    expect(await prisma.entCreditGrant.count({ where: { source: "透支清零" } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: 撤回清零审计动作 } })).toBe(1);
    const n = 备份们().length;
    expect(JSON.parse(跑脚本(["--db", dbFile, "--key", "k1", "--undo", "--json"]).stdout)).toEqual({ 状态: "没有这条", 请求号: "k1" });
    expect(备份们()).toHaveLength(n);
    expect(脚本清零({ db: dbFile, key: "k1", 已换正常授权: true, expect: 20 }).状态).toBe("已清零");
  });
});
