/**
 * P2-L1m 战前速览（lib/agent/prebrief.ts）：真库（拷出来的一份）、真限定层、真账本；模型 chatJSON 换成假的（记提示词、按剧本回）。
 * 覆盖：无权拒（客户 / 项目 / 客户项目对不上）、号码邮箱不进提示词（含「电话」字段权限藏着的人）、坏 JSON、
 * 计量模式扣点、非计量不碰账本（每条结尾 对账）。数据全是编造的。
 */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-prebrief-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 授权桩 = vi.hoisted(() => ({ 状态: undefined as unknown }));
const 剧本 = vi.hoisted(() => ({ 提示词们: [] as string[], 回: undefined as unknown, 抛: null as Error | null, token: 0 }));
vi.mock("@/lib/license", async (原) => ({ ...(await 原<typeof import("@/lib/license")>()), 读授权: () => 授权桩.状态 ?? { 状态: "缺失", 原因: "x" } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "pb_xs_a", name: "甲", role: "SALES" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});
vi.mock("@/lib/llm", async (原) => ({
  ...(await 原<typeof import("@/lib/llm")>()),
  chatJSON: async (prompt: string) => {
    剧本.提示词们.push(prompt);
    if (剧本.抛) throw 剧本.抛;
    const { 当前计量 } = await import("@/lib/enterprise/credit-meter-ctx");
    const c = 当前计量();
    if (c) { c.token += 剧本.token; c.次数 += 1; }
    return 剧本.回;
  },
}));

import { defaultClient as raw } from "@/lib/prisma";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 字段权限key } from "@/lib/enterprise/field-perm";
import { 入账, 余额, 对账 } from "@/lib/enterprise/credit";
import { 清授权缓存 } from "@/lib/enterprise/credit-meter";
import { 生成战前速览, 校验速览, 抹联系方式 } from "@/lib/agent/prebrief";
import type { 授权, 授权状态 } from "@/lib/license";

const 甲 = "pb_xs_a";
const 乙 = "pb_xs_b";
let 客户: string, 项目: string, 乙客户: string;
const 跟进们: string[] = [];

const 基 = (改: Partial<授权> = {}): 授权 => ({ 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: 1000, 点数只记账: false, 启用功能: ["*"], 签发时间: "2026-12-01T00:00:00Z", ...改 });
const 计量态 = (): 授权状态 => ({ 状态: "有效", 授权: 基() });
const 非计量态 = (): 授权状态 => ({ 状态: "缺失", 原因: "x" });
const 好回 = () => ({ 一句话现状: "项目在商机阶段，等对方确认方案", 上次聊到: "上次聊了报价，我方答应周五前发方案", 对方关注点: ["价格", "交期"], 这次建议问: ["方案收到没有", "预算何时批"], 风险提醒: ["已 10 天没联系"], 依据记录ids: [1, 2, 99] });

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["EntFollowUpMeta", "EntBlocker", "FollowUpProject", "ProjectMember", "ProjectContact", "ProjectCustomer", "ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "CustomerCreator", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const id of [甲, 乙]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES" } });
  await raw.entMember.createMany({ data: [{ userId: 甲, bizRole: "sales" }, { userId: 乙, bizRole: "sales" }] });
  客户 = (await raw.customer.create({ data: { name: "测试甲公司", phone: "13800138000", remark: "备注里写了 13911112222 和 a.b@demo.com", salesOwnerId: 甲 } })).id;
  乙客户 = (await raw.customer.create({ data: { name: "测试乙公司", phone: "13800000002", salesOwnerId: 乙 } })).id;
  const 联系人 = await raw.contact.create({ data: { customerId: 客户, name: "李联系", position: "采购", phone: "13700001111", email: "li@demo.com", wechat: "li_wx_123456", isPrimary: true } });
  项目 = (await raw.project.create({ data: { name: "甲的项目", customerId: 客户, ownerId: 甲, creatorId: 甲, phase: "商机", node: "方案报价", nextStepText: "周五前发方案，打 13600002222 确认", nextStepAt: new Date("2026-12-05T02:00:00Z"), contactId: 联系人.id } })).id;
  await raw.project.create({ data: { name: "乙的项目", customerId: 乙客户, ownerId: 乙, creatorId: 乙 } });
  await raw.projectContact.create({ data: { projectId: 项目, contactId: 联系人.id, roles: JSON.stringify(["决策人"]), stance: "支持" } });
  const 记 = async (title: string, content: string, 分: number) => {
    const f = await raw.followUp.create({ data: { type: "PHONE", title, content, customerId: 客户, ownerId: 甲, occurredAt: new Date(Date.UTC(2026, 10, 20, 2, 分)) } });
    await raw.followUpProject.create({ data: { followUpId: f.id, projectId: 项目, node: "方案报价" } });
    跟进们.push(f.id);
  };
  await 记("报价", "对方嫌贵，微信：zhang_wx_8888，邮箱 buyer@demo.com，电话 13500003333", 1);
  await 记("交期", "对方问交期，关注价格", 2);
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  忘掉企业版范围();
});
afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});
afterEach(async () => {
  剧本.提示词们.length = 0; 剧本.回 = undefined; 剧本.抛 = null; 剧本.token = 0;
  清授权缓存();
  授权桩.状态 = undefined;
  const r = await 对账();
  expect(r, JSON.stringify(r)).toMatchObject({ 成立: true });
});

const 号邮箱 = /\d{7,}|@|zhang_wx|li_wx/;

describe("战前速览", () => {
  it("无权拒：看不到的客户 / 项目、客户和项目对不上都拒，不调模型", async () => {
    剧本.回 = 好回();
    for (const input of [{ customerId: 客户 }, { projectId: 项目 }, { customerId: 乙客户, projectId: 项目 }]) {
      const r = await 生成战前速览(input, 乙, { 授权状态: 非计量态() });
      expect(r).toEqual({ ok: false, error: expect.stringContaining("没有权限") });
    }
    expect(剧本.提示词们).toHaveLength(0);
    // 自己的照常
    expect((await 生成战前速览({ projectId: 项目 }, 甲, { 授权状态: 非计量态() })).ok).toBe(true);
    // 没给入参
    expect((await 生成战前速览({}, 甲)).ok).toBe(false);
  });

  it("提示词不含号码邮箱微信号：档案、联系人、备注、沟通、下一步里夹带的都抹掉；输出六字段，依据换成真实 id、认不得的编号丢掉", async () => {
    剧本.回 = 好回();
    const r = await 生成战前速览({ customerId: 客户 }, 甲, { 授权状态: 非计量态() });
    expect(r.ok).toBe(true);
    const p = 剧本.提示词们[0];
    expect(p).not.toMatch(号邮箱);
    expect(p).toContain("[号码]");
    expect(p).toContain("决策人");
    expect(p).toContain("方案报价");
    expect(p).toContain("周五前发方案");
    if (r.ok) {
      expect(Object.keys(r.速览).sort()).toEqual(["一句话现状", "上次聊到", "依据记录ids", "对方关注点", "这次建议问", "风险提醒"].sort());
      expect(r.速览.依据记录ids.sort()).toEqual([...跟进们].sort());
    }
  });

  it("号码被藏着的人（字段权限：电话对 sales 藏）：提示词同样没有号码", async () => {
    await raw.setting.upsert({ where: { key: 规则.字段权限.key }, update: { value: "true" }, create: { key: 规则.字段权限.key, value: "true" } });
    await raw.setting.upsert({ where: { key: 字段权限key }, update: { value: JSON.stringify({ 电话: { sales: "藏" } }) }, create: { key: 字段权限key, value: JSON.stringify({ 电话: { sales: "藏" } }) } });
    忘掉企业版范围();
    剧本.回 = 好回();
    expect((await 生成战前速览({ projectId: 项目 }, 甲, { 授权状态: 非计量态() })).ok).toBe(true);
    expect(剧本.提示词们[0]).not.toMatch(号邮箱);
    await raw.setting.deleteMany({ where: { key: { in: [规则.字段权限.key, 字段权限key] } } });
    忘掉企业版范围();
  });

  it("抹联系方式：号码、邮箱、微信号都换占位符，日期不动", () => {
    expect(抹联系方式("12-05 打 138-0013-8000 或 a@b.com，微信：wx_abc123，日期 2026-12-05")).toBe("12-05 打 [号码] 或 [邮箱]，微信：[账号]，日期 2026-12-05");
  });

  it("坏 JSON：缺字段 / 类型不对 / 非对象 / 模型抛错都回 {ok:false,error}，不抛", async () => {
    for (const 坏 of [null, "文字", [], { 一句话现状: "x" }, { ...好回(), 对方关注点: "不是数组" }, { ...好回(), 这次建议问: [1, 2] }, { ...好回(), 依据记录ids: "1" }]) {
      剧本.回 = 坏;
      const r = await 生成战前速览({ customerId: 客户 }, 甲, { 授权状态: 非计量态() });
      expect(r, JSON.stringify(坏)).toEqual({ ok: false, error: expect.stringContaining("格式不对") });
    }
    剧本.抛 = new Error("AI 未启用");
    expect(await 生成战前速览({ customerId: 客户 }, 甲, { 授权状态: 非计量态() })).toEqual({ ok: false, error: "AI 未启用" });
  });

  it("校验速览：数组超长被截、依据可给字符串编号", () => {
    const 表 = new Map([[1, "f1"]]);
    const v = 校验速览({ ...好回(), 对方关注点: ["a", "b", "c", "d", "e", "f", "g"], 依据记录ids: ["[1]", "f1"] }, 表);
    expect(v?.对方关注点).toHaveLength(5);
    expect(v?.依据记录ids).toEqual(["f1"]);
  });

  it("计量模式：成功扣点（3500 token = 4 点），余额对得上；模型抛错全额退回", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    剧本.回 = 好回(); 剧本.token = 3500;
    expect((await 生成战前速览({ customerId: 客户 }, 甲, { 授权状态: 计量态() })).ok).toBe(true);
    expect(await 余额()).toBe(96);
    剧本.抛 = new Error("模型挂了");
    expect((await 生成战前速览({ customerId: 客户 }, 甲, { 授权状态: 计量态() })).ok).toBe(false);
    expect(await 余额()).toBe(96);
  });

  it("计量模式点数不足：回 {ok:false} 人话，不调模型、余额不动", async () => {
    const 前 = await 余额();
    // 先占走大部分余额，只剩 5 点，不够预估的 10 点
    const { 冻结, 结算 } = await import("@/lib/enterprise/credit");
    const 扣 = 前 - 5;
    const f = await 冻结({ 入口: "ai-test", 用户: "占", 点数: 扣, 授权: 基() });
    const 冻id = "冻结id" in f ? f.冻结id : null;
    expect(冻id).not.toBeNull();
    剧本.回 = 好回();
    const r = await 生成战前速览({ customerId: 客户 }, 甲, { 授权状态: 计量态() });
    expect(r).toEqual({ ok: false, error: expect.stringContaining("点数") });
    expect(剧本.提示词们).toHaveLength(0);
    await 结算(冻id!, 扣);
  });

  it("非计量（c2 现状）：不碰账本，冻结 / 结算 0 行新增", async () => {
    const 冻前 = await raw.entCreditHold.count();
    const 结前 = await raw.entCreditSettle.count();
    剧本.回 = 好回(); 剧本.token = 9999;
    expect((await 生成战前速览({ customerId: 客户 }, 甲, { 授权状态: 非计量态() })).ok).toBe(true);
    expect(await raw.entCreditHold.count()).toBe(冻前);
    expect(await raw.entCreditSettle.count()).toBe(结前);
  });

  it("入口 generatePrebrief 的授权门：没有授权文件 / 功能不含 prebrief 一律拒，不调模型、账本 0 行；含 prebrief 或 * 才放行", async () => {
    const { generatePrebrief } = await import("@/app/(app)/agent/prebrief-actions");
    const 冻前 = await raw.entCreditHold.count();
    const 结前 = await raw.entCreditSettle.count();
    剧本.回 = 好回();
    expect(await generatePrebrief({ customerId: 客户 })).toEqual({ ok: false, error: "该功能暂未开放" }); // 缺失
    授权桩.状态 = { 状态: "有效", 授权: 基({ 启用功能: ["review-card"] }) };
    expect(await generatePrebrief({ customerId: 客户 })).toEqual({ ok: false, error: "该功能暂未开放" });
    expect(剧本.提示词们).toHaveLength(0);
    expect(await raw.entCreditHold.count()).toBe(冻前);
    expect(await raw.entCreditSettle.count()).toBe(结前);
    await 入账({ 点数: 50, 来源: "月额" });
    for (const 功能 of [["prebrief"], ["*"]]) {
      授权桩.状态 = { 状态: "有效", 授权: 基({ 启用功能: 功能 }) };
      expect((await generatePrebrief({ customerId: 客户 })).ok).toBe(true);
    }
  });
});
