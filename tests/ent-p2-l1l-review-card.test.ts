/**
 * P2-L1l：项目一键 AI 复盘卡（lib/project/review-card.ts + projects/review-card-actions.ts）。
 * 真库、模型打桩（chatJSON）、授权状态打桩（读授权）；用户 id 编造。每条结尾 对账（afterEach）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 入账, 余额, 对账 } from "@/lib/enterprise/credit";
import { 清授权缓存 } from "@/lib/enterprise/credit-meter";
import { 当前计量 } from "@/lib/enterprise/credit-meter-ctx";
import type { 授权, 授权状态 } from "@/lib/license";
import { 注入授权读取, 注入开关读取 } from "@/lib/capability";

const mocks = vi.hoisted(() => ({
  回: null as unknown, 抛: false, 提示们: [] as string[], 授权: { 状态: "缺失" } as unknown, 当前人: "",
}));
vi.mock("@/lib/llm", () => ({
  llmEnabled: async () => true,
  chatJSON: async (prompt: string) => {
    mocks.提示们.push(prompt);
    const c = 当前计量(); if (c) c.token += 2500; // 计量模式下模拟模型回包带的用量：2500 token = 3 点
    if (mocks.抛) throw new Error("模型挂了");
    return mocks.回;
  },
}));
vi.mock("@/lib/license", async (orig) => ({ ...(await orig<Record<string, unknown>>()), 读授权: () => mocks.授权 }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: mocks.当前人, name: "测试人", role: "SALES" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

const { 生成项目复盘卡, 脱敏, 整理复盘卡 } = await import("@/lib/project/review-card");
const { 项目复盘卡Action } = await import("@/app/(app)/projects/review-card-actions");

const 基 = (改: Partial<授权> = {}): 授权 => ({ 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: 1000, 点数只记账: false, 启用功能: ["*"], 签发时间: "2000-12-01T00:00:00Z", ...改 });
const 有效 = (改: Partial<授权> = {}): 授权状态 => ({ 状态: "有效", 授权: 基(改) });

const 手机 = "13912345678";
const 邮箱 = "zhang.san@example.com";
const 微信 = "wxid_abc12345";
let 甲: string; let 乙: string; let 项目id: string; let 沟通id: string; let 节点日志id: string;

let 还原能力授权: (() => void) | null = null;
let 还原开关: (() => void) | null = null;
let 复盘开关: boolean | undefined = true; // 新增 key：显式 true 才开
beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  复盘开关 = true;
  还原开关 = 注入开关读取((k) => (k === "review-card" ? 复盘开关 : undefined));
  还原能力授权 = 注入授权读取(() => mocks.授权 as 授权状态); // 能力("review-card") 跟着同一份授权桩走
  await resetDb();
  清授权缓存();
  mocks.抛 = false; mocks.提示们 = []; mocks.授权 = { 状态: "缺失" };
  const 人 = async (e: string) => (await prisma.user.create({ data: { email: e, name: e, title: "", role: "SALES", password: "x" } })).id;
  甲 = await 人("l1l-jia"); 乙 = await 人("l1l-yi");
  await prisma.entMember.createMany({ data: [{ userId: 甲, bizRole: "sales" }, { userId: 乙, bizRole: "sales" }] });
  const 客户 = await prisma.customer.create({ data: { name: "QA客户", phone: "13800001111", salesOwnerId: 甲 } });
  const 联系人 = await prisma.contact.create({ data: { name: "张三", phone: 手机, email: 邮箱, wechat: 微信, customerId: 客户.id } as never }).catch(() => null);
  await prisma.contactMethod.create({ data: { customerId: 客户.id, contactId: 联系人?.id ?? null, kind: "phone", value: 手机, numberKey: 手机 } });
  项目id = (await prisma.project.create({ data: { name: "QA项目", customerId: 客户.id, ownerId: 甲, creatorId: 甲 } })).id;
  const f = await prisma.followUp.create({ data: { customerId: 客户.id, ownerId: 甲, type: "PHONE", title: "", content: `客户嫌价格高，让我打 ${手机} 或发邮件到 ${邮箱}，微信：${微信}，下周再谈` } });
  沟通id = f.id;
  await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: 项目id, node: "明确需求" } });
  节点日志id = (await prisma.projectNodeLog.create({ data: { projectId: 项目id, userId: 甲, fromNode: "潜客培育", toNode: "明确需求", toPhase: "线索" } })).id;
  mocks.回 = { 结论: "价格是主要阻力", 关键节点: ["12-01 进入明确需求"], 卡点: ["客户嫌价格高"], 下次可以怎么做: ["带案例对比报价"], 依据记录ids: ["F1", "N1", "Z99"] };
});
afterEach(async () => {
  还原能力授权?.();
  还原开关?.();
  vi.unstubAllEnvs();
  const r = await 对账();
  expect(r, JSON.stringify(r)).toMatchObject({ 成立: true });
});

describe("权限", () => {
  it("没有查看权的人（别的销售）被拒：不调模型、不写账", async () => {
    mocks.授权 = 有效(); await 入账({ 点数: 100, 来源: "月额" });
    const r = await 生成项目复盘卡(项目id, 乙);
    expect(r).toEqual({ ok: false, error: expect.stringContaining("没有查看权限") });
    expect(mocks.提示们).toHaveLength(0);
    expect(await 余额()).toBe(100);
  });
  it("不存在的项目 / 不存在的用户同样拒绝", async () => {
    expect((await 生成项目复盘卡("nope", 甲)).ok).toBe(false);
    expect((await 生成项目复盘卡(项目id, "ghost")).ok).toBe(false);
    expect(mocks.提示们).toHaveLength(0);
  });
  it("负责人能出卡；依据 id 换回真实记录 id、不在材料里的编号丢掉", async () => {
    const r = await 生成项目复盘卡(项目id, 甲);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.卡.结论).toBe("价格是主要阻力");
      expect(r.卡.依据记录ids.sort()).toEqual([沟通id, 节点日志id].sort());
    }
  });
});

describe("脱敏", () => {
  it("提示词里没有手机号、邮箱、微信号（沟通正文里写了的，也包括库里存的联系方式值）", async () => {
    const r = await 生成项目复盘卡(项目id, 甲);
    expect(r.ok).toBe(true);
    expect(mocks.提示们).toHaveLength(1);
    const p = mocks.提示们[0];
    for (const 值 of [手机, 邮箱, 微信, "13800001111"]) expect(p).not.toContain(值);
    expect(p).toContain("客户嫌价格高");
  });
  it("脱敏纯函数：已知值、形状兜底（带空格 / 横线的号码、+ 区号）都抹掉；短数字不误伤", () => {
    const s = 脱敏("打 139 1234 5678 或 +86-139-1234-5678，mail a@b.co，vx: abcd1234，预算 5000 元，第 3 次", ["secret-id-99"]);
    expect(s).not.toMatch(/1234 5678|139|a@b\.co|abcd1234/);
    expect(s).toContain("预算 5000 元");
    expect(脱敏("编号 secret-id-99", ["secret-id-99"])).not.toContain("secret-id-99");
  });
  it("模型回包里回显了号码也会被抹掉", () => {
    const 卡 = 整理复盘卡({ 结论: `联系 ${手机}`, 关键节点: [], 卡点: [], 下次可以怎么做: [], 依据记录ids: [] }, [], []);
    expect(卡?.结论).not.toContain(手机);
  });
});

describe("模型回包校验", () => {
  it.each([
    ["不是对象", "乱七八糟"],
    ["缺结论", { 关键节点: [], 卡点: [], 下次可以怎么做: [], 依据记录ids: [] }],
    ["数组字段类型不对", { 结论: "x", 关键节点: "一条", 卡点: [], 下次可以怎么做: [], 依据记录ids: [] }],
    ["缺依据记录ids", { 结论: "x", 关键节点: [], 卡点: [], 下次可以怎么做: [] }],
  ])("坏 JSON（%s）：回 { ok:false, error }，不抛", async (_n, 回) => {
    mocks.回 = 回;
    const r = await 生成项目复盘卡(项目id, 甲);
    expect(r).toEqual({ ok: false, error: expect.stringContaining("没有给出可用的复盘") });
  });
  it("模型抛错：回 { ok:false, error }，不抛", async () => {
    mocks.抛 = true;
    expect(await 生成项目复盘卡(项目id, 甲)).toEqual({ ok: false, error: "模型挂了" });
  });
});

describe("计量", () => {
  it("计量模式：冻结后按实耗扣点（2500 token = 3 点）", async () => {
    mocks.授权 = 有效(); await 入账({ 点数: 100, 来源: "月额" });
    expect((await 生成项目复盘卡(项目id, 甲)).ok).toBe(true);
    expect(await 余额()).toBe(97);
    expect(await prisma.entCreditHold.findFirstOrThrow()).toMatchObject({ entry: "ai-review-card", userId: 甲, status: "已结算" });
  });
  it("计量模式：模型抛错但已产生用量：按实耗结算、不退回（模型已经花了钱）", async () => {
    mocks.授权 = 有效(); await 入账({ 点数: 100, 来源: "月额" });
    mocks.抛 = true;
    await 生成项目复盘卡(项目id, 甲);
    expect(await 余额()).toBe(97); // 模型已经花了 token（mock 先记了用量），不退
  });
  it("计量模式：点数不够回 { ok:false }，不调模型", async () => {
    mocks.授权 = 有效(); await 入账({ 点数: 2, 来源: "月额" });
    const r = await 生成项目复盘卡(项目id, 甲);
    expect(r).toEqual({ ok: false, error: expect.stringContaining("点数不够") });
    expect(mocks.提示们).toHaveLength(0);
    expect(await 余额()).toBe(2);
  });
  it("非计量模式（没授权，c2 现状）：不碰账本，一行都不写", async () => {
    expect((await 生成项目复盘卡(项目id, 甲)).ok).toBe(true);
    expect(await prisma.entCreditHold.count()).toBe(0);
    expect(await prisma.entCreditSettle.count()).toBe(0);
    expect(await prisma.entCreditRefund.count()).toBe(0);
    expect(await prisma.entCreditGrant.count()).toBe(0);
  });
});

describe("server action", () => {
  it("开关没设 / false（含授权全开）不可调用：回未开通、不调模型、不写账；true 才可调用", async () => {
    mocks.当前人 = 甲; mocks.授权 = 有效({ 点数月额: null, 点数只记账: false });
    for (const v of [undefined, false]) {
      复盘开关 = v;
      expect(await 项目复盘卡Action(项目id)).toEqual({ ok: false, error: "项目复盘卡暂未开通" });
    }
    expect(mocks.提示们).toHaveLength(0);
    复盘开关 = true;
    expect((await 项目复盘卡Action(项目id)).ok).toBe(true);
  });
  it("c2 现状（没有授权文件）开关没设：不可调用：回未开通、不调模型、不写账", async () => {
    复盘开关 = undefined;
    mocks.当前人 = 甲;
    expect(await 项目复盘卡Action(项目id)).toEqual({ ok: false, error: "项目复盘卡暂未开通" });
    expect(mocks.提示们).toHaveLength(0);
    expect(await prisma.entCreditHold.count()).toBe(0);
  });
  it("授权启用功能没有 * 也没有 review-card：不可调用；写了 review-card 可调用", async () => {
    mocks.当前人 = 甲;
    mocks.授权 = 有效({ 启用功能: ["别的功能"], 点数月额: null, 点数只记账: false });
    expect((await 项目复盘卡Action(项目id)).ok).toBe(false);
    mocks.授权 = 有效({ 启用功能: ["review-card"], 点数月额: null, 点数只记账: false });
    expect((await 项目复盘卡Action(项目id)).ok).toBe(true);
  });
  it("非企业版不可调用", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "0");
    mocks.当前人 = 甲; mocks.授权 = 有效();
    expect((await 项目复盘卡Action(项目id)).ok).toBe(false);
  });
});
