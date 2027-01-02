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
const 授权桩 = vi.hoisted(() => ({ 状态: undefined as unknown, 能力跟读: false }));
const 剧本 = vi.hoisted(() => ({
  提示词们: [] as string[],
  选项们: [] as ({ feature?: string; timeoutMs?: number } | undefined)[],
  回: undefined as unknown,
  抛: null as Error | null,
  token: 0,
  延迟毫秒: 0,
}));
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
  llmEnabled: async () => true,
  chatJSON: async (prompt: string, opts?: { feature?: string; timeoutMs?: number }) => {
    剧本.提示词们.push(prompt);
    剧本.选项们.push(opts);
    if (剧本.延迟毫秒 > 0) await new Promise((r) => setTimeout(r, 剧本.延迟毫秒));
    if (剧本.抛) throw 剧本.抛;
    const { 当前计量 } = await import("@/lib/credit-meter-ctx");
    const c = 当前计量();
    if (c) { c.token += 剧本.token; c.次数 += 1; }
    return 剧本.回;
  },
}));

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 规则 } from "@/lib/biz-core/rules";
import { 字段权限key } from "@/lib/biz-core/field-perm";
import { 入账, 余额, 对账 } from "@/lib/biz-core/credit";
import { 清授权缓存 } from "@/lib/biz-core/credit-meter";
import { 生成战前速览, 校验速览 } from "@/lib/agent/prebrief";
import { 抹联系方式 } from "@/lib/biz-core/scrub-contact";
import type { 授权, 授权状态 } from "@/lib/license";
import { 注入授权读取, 注入开关读取 } from "@/lib/capability";
import { invalidateSettingsCache } from "@/lib/settings";

const 甲 = "pb_xs_a";
const 乙 = "pb_xs_b";
let 客户: string, 项目: string, 乙客户: string;
const 跟进们: string[] = [];

/** 测试数据用的固定时刻（整天数毫秒，不写日历日期；期望值只看相对先后） */
const 固定基准 = 20000 * 86400e3;
const 基 = (改: Partial<授权> = {}): 授权 => ({ 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: 1000, 点数只记账: false, 启用功能: ["*"], 签发时间: "2000-12-01T00:00:00Z", ...改 });
const 计量态 = (): 授权状态 => ({ 状态: "有效", 授权: 基() });
const 非计量态 = (): 授权状态 => ({ 状态: "缺失", 原因: "x" });
const 好回 = () => ({ 一句话现状: "项目在商机阶段，等对方确认方案", 上次聊到: "上次聊了报价，我方答应周五前发方案", 对方关注点: ["价格", "交期"], 这次建议问: ["方案收到没有", "预算何时批"], 风险提醒: ["已 10 天没联系"], 依据记录ids: [1, 2, 99] });

// 能力("prebrief") 的授权来源：默认全开（lib 层用例不测入口授权门）；入口授权门那条置 能力跟读，跟着 授权桩 走
const 还原能力授权 = 注入授权读取(() =>
  授权桩.能力跟读 ? ((授权桩.状态 as 授权状态 | undefined) ?? { 状态: "缺失", 原因: "x" }) : { 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: ["*"], 签发时间: "2000-12-01T00:00:00Z" } },
);
// 开关源：战前速览是新增 key，显式 true 才开；默认 true，个别用例改成 undefined / false 看关的行为
let 预开关: boolean | undefined = true;
const 还原开关 = 注入开关读取((k) => (k === "prebrief" ? 预开关 : undefined));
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
  项目 = (await raw.project.create({ data: { name: "甲的项目", customerId: 客户, ownerId: 甲, creatorId: 甲, phase: "商机", node: "方案报价", nextStepText: "周五前发方案，打 13600002222 确认", nextStepAt: new Date(固定基准 + 5 * 86400e3), contactId: 联系人.id } })).id;
  await raw.project.create({ data: { name: "乙的项目", customerId: 乙客户, ownerId: 乙, creatorId: 乙 } });
  await raw.projectContact.create({ data: { projectId: 项目, contactId: 联系人.id, roles: JSON.stringify(["决策人"]), stance: "支持" } });
  const 记 = async (title: string, content: string, 分: number) => {
    const f = await raw.followUp.create({ data: { type: "PHONE", title, content, customerId: 客户, ownerId: 甲, occurredAt: new Date(固定基准 - 10 * 86400e3 + 分 * 60e3) } });
    await raw.followUpProject.create({ data: { followUpId: f.id, projectId: 项目, node: "方案报价" } });
    跟进们.push(f.id);
  };
  await 记("报价", "对方嫌贵，微信：zhang_wx_8888，邮箱 buyer@demo.com，电话 13500003333", 1);
  await 记("交期", "对方问交期，关注价格", 2);
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  忘掉企业版范围();
});
afterAll(async () => {
  还原能力授权();
  还原开关();
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});
afterEach(async () => {
  await raw.setting.deleteMany({ where: { key: { startsWith: "ai-card-" } } }); // 花钱闸的在途 / 每日次数记在 Setting 里，每条用例清空
  剧本.提示词们.length = 0; 剧本.选项们.length = 0; 剧本.回 = undefined; 剧本.抛 = null; 剧本.token = 0; 剧本.延迟毫秒 = 0;
  清授权缓存();
  授权桩.状态 = undefined;
  预开关 = true;
  授权桩.能力跟读 = false;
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
    expect(剧本.选项们[0]?.feature).toBe("prebrief");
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
    expect(抹联系方式("12-05 打 138-0013-8000 或 a@b.com，微信：wx_abc123，日期 2000-12-05")).toBe("12-05 打 [号码] 或 [邮箱]，微信：[账号]，日期 2000-12-05");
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
    const { 冻结, 结算 } = await import("@/lib/biz-core/credit");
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

  it("入口 generatePrebrief 的授权门：没设开关 / 授权功能不含 prebrief 一律拒，不调模型、账本 0 行；含 prebrief 或 * 才放行", async () => {
    const { generatePrebrief } = await import("@/app/(app)/agent/prebrief-actions");
    授权桩.能力跟读 = true;
    const 冻前 = await raw.entCreditHold.count();
    const 结前 = await raw.entCreditSettle.count();
    剧本.回 = 好回();
    预开关 = undefined;
    expect(await generatePrebrief({ customerId: 客户 })).toEqual({ ok: false, error: "该功能暂未开放" }); // 缺失（现状）且没设开关
    预开关 = true;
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

  it("开关：没设 = 关、显式 false = 关、显式 true = 开；入口和 lib 都在关时拒，不调模型、账本 0 行", async () => {
    const { generatePrebrief } = await import("@/app/(app)/agent/prebrief-actions");
    const 冻前 = await raw.entCreditHold.count();
    const 结前 = await raw.entCreditSettle.count();
    剧本.回 = 好回();
    for (const v of [undefined, false]) {
      预开关 = v;
      expect(await generatePrebrief({ customerId: 客户 })).toEqual({ ok: false, error: "该功能暂未开放" });
      expect(await 生成战前速览({ customerId: 客户 }, 甲, { 授权状态: 计量态() })).toEqual({ ok: false, error: "该功能暂未开放" });
    }
    expect(剧本.提示词们).toHaveLength(0);
    expect(await raw.entCreditHold.count()).toBe(冻前);
    expect(await raw.entCreditSettle.count()).toBe(结前);
    预开关 = true;
    expect((await 生成战前速览({ customerId: 客户 }, 甲, { 授权状态: 非计量态() })).ok).toBe(true);
  });

  it("联系人姓名与职位脱敏：姓名整串是号码（含短座机、双号连写）整段抹成（未留姓名），职位带号码脱敏、纯号码整段抹掉", async () => {
    const 客 = await raw.customer.create({ data: { name: "测试号名客户", phone: "13800009999", salesOwnerId: 甲 } });
    const 号名主 = await raw.contact.create({ data: { customerId: 客.id, name: "13812345678", position: "采购经理 13987654321", isPrimary: true } });
    const 短号人 = await raw.contact.create({ data: { customerId: 客.id, name: "61234567", position: "13766668888" } });
    const 双号角 = await raw.contact.create({ data: { customerId: 客.id, name: "13611112222/13533334444", position: "财务总监" } });
    const 混名人 = await raw.contact.create({ data: { customerId: 客.id, name: "王总 13455556666", position: "老板" } });
    const 项 = await raw.project.create({
      data: { name: "号名测试项目", customerId: 客.id, ownerId: 甲, creatorId: 甲, phase: "商机", node: "方案报价", contactId: 号名主.id },
    });
    await raw.projectContact.createMany({
      data: [
        { projectId: 项.id, contactId: 双号角.id, roles: JSON.stringify(["经济买方"]), stance: "中立 13377778888" },
        { projectId: 项.id, contactId: 短号角id(短号人.id), roles: JSON.stringify(["使用者"]), stance: "支持" },
        { projectId: 项.id, contactId: 混名人.id, roles: JSON.stringify(["决策人"]), stance: "支持" },
      ],
    });
    function 短号角id(id: string) { return id; }
    try {
      剧本.回 = 好回();
      const r = await 生成战前速览({ projectId: 项.id }, 甲, { 授权状态: 非计量态() });
      expect(r.ok).toBe(true);
      const p = 剧本.提示词们[0];
      for (const 漏 of ["13812345678", "13987654321", "61234567", "13766668888", "13611112222", "13533334444", "13455556666", "13377778888"]) {
        expect(p, `提示词不应含 ${漏}`).not.toContain(漏);
      }
      // 主联系人 name 整串是号码 → 抹成（未留姓名），职位里夹的号码变成 [号码]
      expect(p).toContain("主联系人：（未留姓名）（采购经理 [号码]）");
      // 纯号码职位整段抹掉，不留空括号或 [号码] 括号
      expect(p).toContain("（未留姓名）：使用者");
      // 双号连写姓名整串抹成（未留姓名）
      expect(p).toContain("（未留姓名）（财务总监）：经济买方");
      // 姓名混合文字与号码：保留称呼、抹掉号码
      expect(p).toContain("王总 [号码]（老板）");
    } finally {
      await raw.projectContact.deleteMany({ where: { projectId: 项.id } });
      await raw.project.delete({ where: { id: 项.id } });
      await raw.contact.deleteMany({ where: { customerId: 客.id } });
      await raw.customer.delete({ where: { id: 客.id } });
    }
  });

  it("市场挡（与项目详情页 项目页去向 同口径）：按项目进入拒市场只看进度的项目（含部门市场无市场角色），按客户进入过滤这类项目", async () => {
    const 市 = "pb_mkt_mgr";
    const 部市 = "pb_dept_mkt";
    const 市场部 = await raw.entDept.create({ data: { name: "市场部", sort: 1 } });
    await raw.user.createMany({
      data: [
        { id: 市, email: "mkt@x.com", name: "市场主管", password: "x", role: "SALES" },
        { id: 部市, email: "dmkt@x.com", name: "部门市场销售", password: "x", role: "SALES" },
      ],
    });
    await raw.entMember.createMany({
      data: [
        { userId: 市, bizRole: "marketing_mgr", deptId: 市场部.id },
        { userId: 部市, bizRole: "sales", deptId: 市场部.id },
      ],
    });
    // 市创建的客户，现已交给销售甲负责；名下既有分给甲的「分走项目」，也有市自己还负责的「自持项目」
    const 市建客 = await raw.customer.create({ data: { name: "市场建交接客户", phone: "13800007777", salesOwnerId: 甲 } });
    await raw.customerCreator.create({ data: { customerId: 市建客.id, userId: 市 } });
    const 分走项 = await raw.project.create({
      data: { name: "已分给销售的项目", customerId: 市建客.id, ownerId: 甲, creatorId: 市, phase: "商机", node: "方案报价", nextStepText: "销售私下报价机密", painPoints: "内部底价痛点" },
    });
    const f分走 = await raw.followUp.create({ data: { type: "PHONE", title: "销售跟进", content: "销售在分走项目上的私密沟通", customerId: 市建客.id, ownerId: 甲, occurredAt: new Date(固定基准 + 1 * 86400e3) } });
    await raw.followUpProject.create({ data: { followUpId: f分走.id, projectId: 分走项.id, node: "方案报价" } });

    // 部市（市场部但业务角色是 sales）自己建、已分给甲的项目：项目页去向 返回「转向」→ 按项目进入同样被拒
    const 部市客 = await raw.customer.create({ data: { name: "部门市场建客户", phone: "13800006666", salesOwnerId: 甲 } });
    await raw.customerCreator.create({ data: { customerId: 部市客.id, userId: 部市 } });
    const 部市分走项 = await raw.project.create({
      data: { name: "部门市场分走项目", customerId: 部市客.id, ownerId: 甲, creatorId: 部市, phase: "线索", node: "明确需求" },
    });
    忘掉企业版范围();

    try {
      剧本.回 = 好回();
      // 1) 按项目进入：市点分走项 → 被拒，不调模型
      const 拒1 = await 生成战前速览({ projectId: 分走项.id }, 市, { 授权状态: 非计量态() });
      expect(拒1).toEqual({ ok: false, error: expect.stringContaining("没有权限") });
      // 2) 部门市场无市场角色点自己建但已分走的项目 → 同样按 项目页去向 被拒，不调模型
      const 拒2 = await 生成战前速览({ projectId: 部市分走项.id }, 部市, { 授权状态: 非计量态() });
      expect(拒2).toEqual({ ok: false, error: expect.stringContaining("没有权限") });
      // 3) 按客户进入（名下只有分走项目且沟通挂在分走项目上）：分走项目与被遮沟通都被滤掉 → 暂无可速览内容，不调模型
      const 空回 = await 生成战前速览({ customerId: 市建客.id }, 市, { 授权状态: 非计量态() });
      expect(空回).toEqual({ ok: false, error: expect.stringContaining("暂时没有可速览") });
      expect(剧本.提示词们).toHaveLength(0);

      // 4) 同位客户名下再加一个市自己负责的项目：按项目进入自持项放行；按客户进入只出「自持项目」，过滤掉「已分给销售的项目」及其私密沟通
      const 自持项 = await raw.project.create({
        data: { name: "市场自持培育项目", customerId: 市建客.id, ownerId: 市, creatorId: 市, phase: "线索", node: "潜客培育", nextStepText: "市场二次回访" },
      });
      忘掉企业版范围();
      expect((await 生成战前速览({ projectId: 自持项.id }, 市, { 授权状态: 非计量态() })).ok).toBe(true);
      剧本.提示词们.length = 0;
      const 按客 = await 生成战前速览({ customerId: 市建客.id }, 市, { 授权状态: 非计量态() });
      expect(按客.ok).toBe(true);
      const p = 剧本.提示词们[0];
      expect(p).toContain("市场自持培育项目");
      expect(p).toContain("市场二次回访");
      expect(p).not.toContain("已分给销售的项目");
      expect(p).not.toContain("销售私下报价机密");
      expect(p).not.toContain("内部底价痛点");
      expect(p).not.toContain("销售在分走项目上的私密沟通");
      await raw.project.delete({ where: { id: 自持项.id } });
    } finally {
      await raw.followUpProject.deleteMany({ where: { projectId: 分走项.id } });
      await raw.followUp.deleteMany({ where: { customerId: { in: [市建客.id, 部市客.id] } } });
      await raw.project.deleteMany({ where: { id: { in: [分走项.id, 部市分走项.id] } } });
      await raw.customerCreator.deleteMany({ where: { customerId: { in: [市建客.id, 部市客.id] } } });
      await raw.customer.deleteMany({ where: { id: { in: [市建客.id, 部市客.id] } } });
      await raw.entMember.deleteMany({ where: { userId: { in: [市, 部市] } } });
      await raw.user.deleteMany({ where: { id: { in: [市, 部市] } } });
      await raw.entDept.delete({ where: { id: 市场部.id } });
      忘掉企业版范围();
    }
  });

  it("市场挡覆盖沟通挂着的全部项目：已有结局的分走项目，按客户进入时它上面的沟通也不进速览", async () => {
    const 市 = "pb_mkt_res";
    const 市场部 = await raw.entDept.create({ data: { name: "市场部结局", sort: 2 } });
    await raw.user.create({ data: { id: 市, email: "mktres@x.com", name: "市场结局主管", password: "x", role: "SALES" } });
    await raw.entMember.create({ data: { userId: 市, bizRole: "marketing_mgr", deptId: 市场部.id } });
    const 客 = await raw.customer.create({ data: { name: "结局挡客户", phone: "13800005555", salesOwnerId: 甲 } });
    await raw.customerCreator.create({ data: { customerId: 客.id, userId: 市 } });
    const 结局项 = await raw.project.create({
      data: { name: "已有结局的分走项目", customerId: 客.id, ownerId: 甲, creatorId: 市, phase: "商机", node: "方案报价", result: "成交" },
    });
    const 自持项 = await raw.project.create({ data: { name: "市场自持项目结局", customerId: 客.id, ownerId: 市, creatorId: 市, phase: "线索", node: "潜客培育" } });
    const f结局 = await raw.followUp.create({ data: { type: "PHONE", title: "结局项沟通", content: "结局项目上的私密沟通内容", customerId: 客.id, ownerId: 甲, occurredAt: new Date(固定基准 + 1 * 86400e3) } });
    await raw.followUpProject.create({ data: { followUpId: f结局.id, projectId: 结局项.id, node: "方案报价" } });
    忘掉企业版范围();
    try {
      剧本.回 = 好回();
      expect((await 生成战前速览({ customerId: 客.id }, 市, { 授权状态: 非计量态() })).ok).toBe(true);
      expect(剧本.提示词们[0]).toContain("市场自持项目结局");
      expect(剧本.提示词们[0]).not.toContain("结局项目上的私密沟通内容");
    } finally {
      await raw.followUpProject.deleteMany({ where: { projectId: 结局项.id } });
      await raw.followUp.deleteMany({ where: { customerId: 客.id } });
      await raw.project.deleteMany({ where: { id: { in: [结局项.id, 自持项.id] } } });
      await raw.customerCreator.deleteMany({ where: { customerId: 客.id } });
      await raw.customer.delete({ where: { id: 客.id } });
      await raw.entMember.deleteMany({ where: { userId: 市 } });
      await raw.user.delete({ where: { id: 市 } });
      await raw.entDept.delete({ where: { id: 市场部.id } });
      忘掉企业版范围();
    }
  });

  it("lib 直接调：能力 prebrief 关着时被拒，不冻结不结算、账本 0 行，且不调模型（计量授权态也一样）", async () => {
    预开关 = undefined;
    const 还原 = 注入授权读取(() => ({ 状态: "缺失", 原因: "x" }));
    try {
      const 冻前 = await raw.entCreditHold.count();
      const 结前 = await raw.entCreditSettle.count();
      剧本.回 = 好回();
      expect(await 生成战前速览({ customerId: 客户 }, 甲, { 授权状态: 计量态() })).toEqual({ ok: false, error: "该功能暂未开放" });
      expect(剧本.提示词们).toHaveLength(0);
      expect(await raw.entCreditHold.count()).toBe(冻前);
      expect(await raw.entCreditSettle.count()).toBe(结前);
    } finally {
      还原();
    }
  });

  it("公海原负责人回避名单超上限（>100 走 null 关联条件另一条路）：原负责人按项目、按客户进入都被拒；转手再退只避最后一任，总管理豁免", async () => {
    const { 现在的公海回避 } = await import("@/lib/team-scope");
    const 占位 = "pb_pool_holder";
    const 总管 = "pb_dir";
    await raw.user.createMany({
      data: [
        { id: 占位, email: "holder@x.com", name: "无负责人", password: "x", role: "SALES", active: false },
        { id: 总管, email: "dir@x.com", name: "总管理", password: "x", role: "SALES" },
      ],
    });
    await raw.entMember.create({ data: { userId: 总管, bizRole: "director" } });
    const 批客ids = Array.from({ length: 105 }, (_, i) => `pb_pool_c_${i}`);
    const 批项ids = Array.from({ length: 105 }, (_, i) => `pb_pool_p_${i}`);
    const 转手客 = "pb_pool_c_turn";
    const 转手项 = "pb_pool_p_turn";
    const 现在 = new Date(固定基准 + 2 * 86400e3);
    const 更晚 = new Date(固定基准 + 2 * 86400e3 + 3600e3);
    await raw.customer.createMany({
      // 回避只认「最近一次放进公海的人」那一列（poolPrevOwnerId）：批量客户都是甲放的，转手客最后是乙放的
      data: [...批客ids, 转手客].map((id, i) => ({ id, name: `公海批量客户${i}`, phone: "", salesOwnerId: 占位, poolPrevOwnerId: id === 转手客 ? 乙 : 甲 })),
    });
    await raw.customerPool.createMany({
      data: [...批客ids, 转手客].map((customerId) => ({ customerId, reason: "退回" })),
    });
    await raw.customerOwnerLog.createMany({
      data: [
        ...批客ids.map((customerId) => ({ customerId, fromOwnerId: 甲, toOwnerId: 占位, userId: 甲, kind: "pool-release", at: 现在 })),
        { customerId: 转手客, fromOwnerId: 甲, toOwnerId: 占位, userId: 甲, kind: "pool-release", at: 现在 },
        { customerId: 转手客, fromOwnerId: 乙, toOwnerId: 占位, userId: 乙, kind: "pool-release", at: 更晚 },
      ],
    });
    await raw.project.createMany({
      data: [...批项ids, 转手项].map((id, i) => ({
        id,
        name: `公海批量项目${i}`,
        customerId: i < 批客ids.length ? 批客ids[i] : 转手客,
        ownerId: "",
        creatorId: 甲,
        pooledAt: 现在,
        poolPrevOwnerId: id === 转手项 ? 乙 : 甲,
      })),
    });
    await raw.projectNodeLog.createMany({
      data: [
        ...批项ids.map((projectId) => ({ projectId, userId: 甲, kind: "pool-release", fromOwnerId: 甲, toPhase: "线索", toNode: "明确需求", at: 现在 })),
        { projectId: 转手项, userId: 甲, kind: "pool-release", fromOwnerId: 甲, toPhase: "线索", toNode: "明确需求", at: 现在 },
        { projectId: 转手项, userId: 乙, kind: "pool-release", fromOwnerId: 乙, toPhase: "线索", toNode: "明确需求", at: 更晚 },
      ],
    });
    const f0 = await raw.followUp.create({ data: { type: "PHONE", title: "退前", content: "进公海前跟进", customerId: 批客ids[0], ownerId: 甲, occurredAt: 现在 } });
    const f转 = await raw.followUp.create({ data: { type: "PHONE", title: "转手", content: "乙领走再退前跟进", customerId: 转手客, ownerId: 乙, occurredAt: 更晚 } });
    await raw.followUpProject.createMany({
      data: [
        { followUpId: f0.id, projectId: 批项ids[0], node: "明确需求" },
        { followUpId: f转.id, projectId: 转手项, node: "明确需求" },
      ],
    });
    忘掉企业版范围();

    try {
      // 钉住过上限路径：确认已进入「超 回避名单上限(100) → 客户:null, 项目:null」的关联条件分支，下面再断言该拒的拒、该放的放
      const 避 = await 以谁的身份(甲, () => 现在的公海回避(raw));
      expect(避).toMatchObject({ 客户: null, 项目: null });

      剧本.回 = 好回();
      // 原负责人甲：按项目、按客户进入都被拒，不调模型
      expect(await 生成战前速览({ projectId: 批项ids[0] }, 甲, { 授权状态: 非计量态() })).toEqual({ ok: false, error: expect.stringContaining("没有权限") });
      expect(await 生成战前速览({ customerId: 批客ids[0] }, 甲, { 授权状态: 非计量态() })).toEqual({ ok: false, error: expect.stringContaining("没有权限") });
      expect(剧本.提示词们).toHaveLength(0);

      // 同事乙、有回避豁免的总管理：照常可看批项ids[0]
      expect((await 生成战前速览({ projectId: 批项ids[0] }, 乙, { 授权状态: 非计量态() })).ok).toBe(true);
      expect((await 生成战前速览({ customerId: 批客ids[0] }, 总管, { 授权状态: 非计量态() })).ok).toBe(true);

      // 超上限下的例外（X-76）：甲早先退过、乙领走再退的转手单 → 甲看得到，最后一任乙被拒
      expect((await 生成战前速览({ projectId: 转手项 }, 甲, { 授权状态: 非计量态() })).ok).toBe(true);
      expect((await 生成战前速览({ customerId: 转手客 }, 甲, { 授权状态: 非计量态() })).ok).toBe(true);
      剧本.提示词们.length = 0;
      expect(await 生成战前速览({ projectId: 转手项 }, 乙, { 授权状态: 非计量态() })).toEqual({ ok: false, error: expect.stringContaining("没有权限") });
      expect(await 生成战前速览({ customerId: 转手客 }, 乙, { 授权状态: 非计量态() })).toEqual({ ok: false, error: expect.stringContaining("没有权限") });
      expect(剧本.提示词们).toHaveLength(0);
    } finally {
      const 全客 = [...批客ids, 转手客];
      const 全项 = [...批项ids, 转手项];
      await raw.followUpProject.deleteMany({ where: { projectId: { in: [批项ids[0], 转手项] } } });
      await raw.followUp.deleteMany({ where: { id: { in: [f0.id, f转.id] } } });
      await raw.projectNodeLog.deleteMany({ where: { projectId: { in: 全项 } } });
      await raw.project.deleteMany({ where: { id: { in: 全项 } } });
      await raw.customerOwnerLog.deleteMany({ where: { customerId: { in: 全客 } } });
      await raw.customerPool.deleteMany({ where: { customerId: { in: 全客 } } });
      await raw.customer.deleteMany({ where: { id: { in: 全客 } } });
      await raw.entMember.deleteMany({ where: { userId: 总管 } });
      await raw.user.deleteMany({ where: { id: { in: [占位, 总管] } } });
      忘掉企业版范围();
    }
  });

  it("计量调用带请求号：带同 requestId 或无 requestId 连点两次都只冻一笔、只调一次模型、不扣两笔；收口后同号不重跑、新点击正常", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    const 余前 = await 余额();
    const 冻前 = await raw.entCreditHold.count();
    const 结前 = await raw.entCreditSettle.count();
    剧本.回 = 好回();
    剧本.token = 3500; // 4 点
    剧本.延迟毫秒 = 40;

    // 1) 显式带同一 requestId 连点两次：只扣 1 笔（4 点），另一笔回正在生成中
    const [r1, r2] = await Promise.all([
      生成战前速览({ customerId: 客户, requestId: "req-click-0001" }, 甲, { 授权状态: 计量态() }),
      生成战前速览({ customerId: 客户, requestId: "req-click-0001" }, 甲, { 授权状态: 计量态() }),
    ]);
    expect([r1.ok, r2.ok].sort()).toEqual([false, true]);
    const 拒一 = r1.ok ? r2 : r1;
    if (!拒一.ok) expect(拒一.error).toMatch(/正在生成|处理过/);
    expect(剧本.提示词们).toHaveLength(1);
    expect(await raw.entCreditHold.count()).toBe(冻前 + 1);
    expect(await raw.entCreditSettle.count()).toBe(结前 + 1);
    expect(await 余额()).toBe(余前 - 4);
    expect(await raw.entCreditHold.findUnique({ where: { requestKey: "prebrief-req-click-0001" } })).toMatchObject({ status: "已结算" });

    // 已收口的同一 requestId 再发：拦截不放行，不调模型、不扣点
    const 重放 = await 生成战前速览({ customerId: 客户, requestId: "req-click-0001" }, 甲, { 授权状态: 计量态() });
    expect(重放).toEqual({ ok: false, error: expect.stringContaining("请求号") });
    expect(剧本.提示词们).toHaveLength(1);
    expect(await 余额()).toBe(余前 - 4);

    // 2) 不传 requestId 连点两次（在途自动复用同一请求号）：同样只扣 1 笔，结束后再点照常生成新号扣新笔
    剧本.提示词们.length = 0;
    const [b1, b2] = await Promise.all([
      生成战前速览({ projectId: 项目 }, 甲, { 授权状态: 计量态() }),
      生成战前速览({ projectId: 项目 }, 甲, { 授权状态: 计量态() }),
    ]);
    expect([b1.ok, b2.ok].sort()).toEqual([false, true]);
    expect(剧本.提示词们).toHaveLength(1);
    expect(await raw.entCreditHold.count()).toBe(冻前 + 2);
    expect(await raw.entCreditSettle.count()).toBe(结前 + 2);
    expect(await 余额()).toBe(余前 - 8);

    // 结束后再次点击同一项目：拿到新请求号，正常生成
    剧本.延迟毫秒 = 0;
    expect((await 生成战前速览({ projectId: 项目 }, 甲, { 授权状态: 计量态() })).ok).toBe(true);
    expect(await 余额()).toBe(余前 - 12);
  });

  it("号码脱敏：斜杠 / 横线 / 破折号连写两个号码两个都抹，全角 / 分隔符 / 社交号全覆盖，日期与金额不误伤", () => {
    const 连写双号: [string, string][] = [
      ["13800138000/13912345678", "[号码]/[号码]"],
      ["13800138000／13912345678", "[号码]／[号码]"],
      ["13800138000-13912345678", "[号码]-[号码]"],
      ["13800138000－13912345678", "[号码]－[号码]"],
      ["13800138000—13912345678", "[号码]—[号码]"],
      ["13800138000–13912345678", "[号码]–[号码]"],
      ["13800138000—0571-88888888", "[号码]—[号码]"],
      ["13800138000/0571-88888888", "[号码]/[号码]"],
      ["0571-88888888/13800138000", "[号码]/[号码]"],
      ["0571-88888888—138-0013-8000", "[号码]—[号码]"],
      ["0571-88888888-138-0013-8000", "[号码]-[号码]"],
      ["0571-88888888/021-61234567", "[号码]/[号码]"],
      ["400-820-8820/13800138000", "[号码]/[号码]"],
      ["(021)61234567/13800138000", "[号码]/[号码]"],
      ["（０２１）６１２３４５６７／１３８００１３８０００", "[号码]／[号码]"],
      ["+86 13800138000/+8613912345678", "[号码]/[号码]"],
      ["+852-2345-6789/021-61234567", "[号码]/[号码]"],
    ];
    for (const [原文, 期望] of 连写双号) {
      expect(抹联系方式(原文), 原文).toBe(期望);
    }
    // 单号码多分隔符、挨着字母、独立加v/v:、公海打码样式
    for (const 串 of ["138－1234－5678", "138—1234—5678", "138–1234–5678", "138/1234/5678", "021/12345678", "０２１－１２３４５６７８", "0571-88888888-808", "138****5678"]) {
      expect(抹联系方式(`联系 ${串} 确认`), 串).toBe("联系 [号码] 确认");
    }
    expect(抹联系方式("TEL13812345678 加v：abc12345 v：xyz98765")).toBe("TEL[号码] 加v：[账号] v：[账号]");

    // 号码后面跟「.数字」不当金额：整数部分限 9 位
    expect(抹联系方式("手机13812345678.12月回访")).toBe("手机[号码].12月回访");
    expect(抹联系方式("联系13812345678.5 确认")).not.toContain("1381234");
    expect(抹联系方式("QQ：1234567890.5 加一下")).toBe("QQ：[账号] 加一下");
    expect(抹联系方式("qq:12345678901.12月再聊")).not.toContain("12345678901");
    expect(抹联系方式("热线 400-123-4567.8 转接")).not.toContain("123-4567");
    expect(抹联系方式("2000-12-03 报价 123456789.5 元")).toBe("2000-12-03 报价 123456789.5 元");

    // 日期与金额原样保留，不误伤
    const 保留样本 = [
      "2000-12-03 客户签约",
      "2000/12/03 回访",
      "2000.12.03 立项",
      "2000年12月3日 付款",
      "2000-12-03 09:11 沟通",
      "2000/12/03-2000/12/10 排期",
      "预算 1500000 元，二期 15000000 元，总盘 4000000000 元",
      "报价 1,500,000 元，含税 13,800,000.50 元，回款 138123456.78 元",
      "微信 2000-12-05 沟通了增购 +1500000 元",
    ];
    for (const 原文 of 保留样本) {
      expect(抹联系方式(原文), 原文).toBe(原文);
    }
    expect(抹联系方式("2000-12-03 报价 1,500,000 元，打 13800138000/0571-88888888 确认")).toBe("2000-12-03 报价 1,500,000 元，打 [号码]/[号码] 确认");
  });
});

describe("1213A 审后修：花钱闸、计划口径、痛点藏、回避取法、金额抹", () => {
  const 现 = new Date(20000 * 86400e3 + 4 * 3600e3);
  it("并发点 3 次（双标签页）只调 1 次模型，其余回「正在生成中」", async () => {
    剧本.回 = 好回(); 剧本.延迟毫秒 = 400;
    const rs = await Promise.all([1, 2, 3].map(() => 生成战前速览({ projectId: 项目 }, 甲, { 授权状态: 非计量态(), 现在: 现 })));
    expect(剧本.提示词们).toHaveLength(1);
    expect(rs.filter((r) => r.ok)).toHaveLength(1);
    for (const r of rs) if (!r.ok) expect(r.error).toContain("正在生成中");
  });
  it("每人每日 20 次（非计量模式也生效）：第 21 次拒「今天的次数用完了，明天再试」，不调模型；次日重新计", async () => {
    剧本.回 = 好回();
    for (let i = 0; i < 20; i++) expect((await 生成战前速览({ projectId: 项目 }, 甲, { 授权状态: 非计量态(), 现在: 现 })).ok).toBe(true);
    const 满 = await 生成战前速览({ projectId: 项目 }, 甲, { 授权状态: 非计量态(), 现在: 现 });
    expect(满).toEqual({ ok: false, error: "今天的次数用完了，明天再试" });
    expect(剧本.提示词们).toHaveLength(20);
    expect((await 生成战前速览({ projectId: 项目 }, 甲, { 授权状态: 非计量态(), 现在: new Date(现.getTime() + 86400e3) })).ok).toBe(true);
  });
  it("下次计划：同客户别的项目的计划、同事项目的计划不混进按项目速览；没挂项目的和本项目的留下", async () => {
    const 他项目 = (await raw.project.create({ data: { name: "甲的别的项目", customerId: 客户, ownerId: 甲, creatorId: 甲 } })).id;
    const 加计划 = (subject: string, projectId: string | null, 天: number) => raw.followPlan.create({ data: { subject, plannedAt: new Date(固定基准 + 天 * 86400e3), customerId: 客户, ownerId: 甲, projectId } });
    await 加计划("别项目的最早计划", 他项目, 1);
    await 加计划("本项目的计划", 项目, 2);
    await 加计划("客户层的计划", null, 3);
    剧本.回 = 好回();
    await 生成战前速览({ projectId: 项目 }, 甲, { 授权状态: 非计量态(), 现在: 现 });
    expect(剧本.提示词们[0]).not.toContain("别项目的最早计划");
    expect(剧本.提示词们[0]).toContain("本项目的计划");
    await raw.followPlan.deleteMany({ where: { customerId: 客户 } });
    await raw.project.delete({ where: { id: 他项目 } });
  });
  it("痛点标注设成「藏」：痛点不进提示词；没藏照常进", async () => {
    await raw.project.update({ where: { id: 项目 }, data: { painPoints: "编的痛点：担心交期" } });
    剧本.回 = 好回();
    await 生成战前速览({ projectId: 项目 }, 甲, { 授权状态: 非计量态(), 现在: 现 });
    expect(剧本.提示词们[0]).toContain("编的痛点：担心交期");
    await raw.setting.upsert({ where: { key: 规则.字段权限.key }, update: { value: "true" }, create: { key: 规则.字段权限.key, value: "true" } });
    await raw.setting.upsert({ where: { key: 字段权限key }, update: { value: JSON.stringify({ 痛点标注: { sales: "藏" } }) }, create: { key: 字段权限key, value: JSON.stringify({ 痛点标注: { sales: "藏" } }) } });
    invalidateSettingsCache();
    忘掉企业版范围();
    await raw.setting.deleteMany({ where: { key: { startsWith: "ai-card-" } } });
    await 生成战前速览({ projectId: 项目 }, 甲, { 授权状态: 非计量态(), 现在: 现 });
    expect(剧本.提示词们[1]).not.toContain("编的痛点");
    await raw.setting.deleteMany({ where: { key: { in: [规则.字段权限.key, 字段权限key] } } });
    invalidateSettingsCache();
    忘掉企业版范围();
    await raw.project.update({ where: { id: 项目 }, data: { painPoints: null } });
  });
  it("提示词写明不要复述钱数", async () => {
    剧本.回 = 好回();
    await 生成战前速览({ projectId: 项目 }, 甲, { 授权状态: 非计量态(), 现在: 现 });
    expect(剧本.提示词们[0]).toContain("不要复述沟通记录里出现的任何钱数");
  });
  it("公海回避取法同详情页：满 90 天的原负责人不再被回避；冷却内的仍拒（poolPrevOwnerId + pooledAt）", async () => {
    // 钟固定在 固定基准：冷却内 = 放回在 1 天前；满 90 天 = 放回在 100 天前（相对注入的钟算，不依赖真实今天）
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(固定基准);
    try {
      const 天 = 86400e3;
      await raw.project.update({ where: { id: 项目 }, data: { pooledAt: new Date(固定基准 - 1 * 天), poolPrevOwnerId: 甲 } });
      剧本.回 = 好回();
      const 冷 = await 生成战前速览({ projectId: 项目 }, 甲, { 授权状态: 非计量态(), 现在: 现 });
      expect(冷.ok).toBe(false);
      await raw.setting.deleteMany({ where: { key: { startsWith: "ai-card-" } } });
      await raw.project.update({ where: { id: 项目 }, data: { pooledAt: new Date(固定基准 - 100 * 天) } });
      const 满 = await 生成战前速览({ projectId: 项目 }, 甲, { 授权状态: 非计量态(), 现在: 现 });
      // 满 90 天不再回避：不再因「回避」被拒（旧写法读 pool-release 日志，满 90 天也照拒）
      expect(满.ok).toBe(true);
    } finally {
      vi.useRealTimers();
    }
    await raw.project.update({ where: { id: 项目 }, data: { pooledAt: null, poolPrevOwnerId: null } });
  });
});
