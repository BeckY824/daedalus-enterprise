/**
 * 全页面 AI 写入卡（企业版只用项目，lib/agent/project-tools.ts → project-proposals.ts → apply-project.ts）。
 *
 * 每种卡钉四件事：
 *   - buildProposal 收卡：不合法当场拒（模型重说）
 *   - missingFields：没填的照样出卡，但确认按钮灰着（落库那一步再拦一次）
 *   - 确认后转给页面上同一个 server action（下面把这些 action 包一层 spy，真实逻辑照跑）
 *   - 没权限 / 看不到的人确认：原话回卡片，一行不写
 * 同事被拒：项目类 action 自己按负责人拦（卡确认后照样转进去、由它拒）；联系人、删客户 action 里没拦，卡在转之前先拦。
 * 另外：同名的不止一个时不替人挑（候选），挑之前不能确认；只用项目关着时不给这批工具
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "ADMIN", title: "" } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
/* 包一层 spy：看 apply 调的是不是那个 action；里面照原样跑（权限、团队范围都是真的） */
vi.mock("@/actions/project-actions", async (原) => {
  const m = await 原<typeof import("@/actions/project-actions")>();
  return { ...m, 改项目节点: vi.fn(m.改项目节点), 终止项目进程: vi.fn(m.终止项目进程) };
});
vi.mock("@/actions/project-verify-actions", async (原) => {
  const m = await 原<typeof import("@/actions/project-verify-actions")>();
  return { ...m, 线索初判Action: vi.fn(m.线索初判Action) };
});
vi.mock("@/actions/project-followup-actions", async (原) => {
  const m = await 原<typeof import("@/actions/project-followup-actions")>();
  return { ...m, 记项目沟通Action: vi.fn(m.记项目沟通Action) };
});
vi.mock("@/lib/enterprise/blocker-finish", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/blocker-finish")>();
  return { ...m, 完成卡点并收尾: vi.fn(m.完成卡点并收尾) };
});
vi.mock("@/packs/finance/ui/projects/payment-actions", async (原) => {
  const m = await 原<typeof import("@/packs/finance/ui/projects/payment-actions")>();
  return { ...m, 记回款: vi.fn(m.记回款), 删回款: vi.fn(m.删回款) };
});
vi.mock("@/actions/customer-detail-actions", async (原) => {
  const m = await 原<typeof import("@/actions/customer-detail-actions")>();
  return { ...m, saveContact: vi.fn(m.saveContact) };
});
vi.mock("@/actions/customer-actions", async (原) => {
  const m = await 原<typeof import("@/actions/customer-actions")>();
  return { ...m, deleteCustomers: vi.fn(m.deleteCustomers) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 规则 } from "@/lib/biz-core/rules";
import { TOOLS } from "@/lib/agent/tools";
import { 这一家的工具 } from "@/lib/agent/run";
import { buildProposal, missingFields, describeProposal, type Proposal } from "@/lib/agent/proposals";
import { 不可撤销, 跨阶段提醒, type 项目卡 } from "@/lib/agent/project-proposals";
import { applyProposal, undoProposal } from "@/actions/ai-apply";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import * as 项目动作 from "@/actions/project-actions";
import * as 初判动作 from "@/actions/project-verify-actions";
import * as 记沟通动作 from "@/actions/project-followup-actions";
import * as 卡点动作 from "@/lib/enterprise/blocker-finish";
import * as 回款动作 from "@/packs/finance/ui/projects/payment-actions";
import * as 联系人动作 from "@/actions/customer-detail-actions";
import * as 客户动作 from "@/actions/customer-actions";
import { 记回款 as 库记回款 } from "@/packs/finance/lib/payment-db";
import { 记项目沟通 } from "@/lib/flows/project-follow";
import { 发卡点判断, 能发卡点 } from "@/lib/biz-core/blocker";
import { 字典of } from "@/lib/project-core/nodes";
import { 可选项 } from "@/lib/biz-core/dict";
import { 本轮点名 } from "@/lib/agent/project-tools";
import { 北京日期, 北京时刻 } from "./helpers/beijing-date";

type 人 = { id: string; name: string; role: string };
let 老板: 人, 乙: 人, 丙: 人;
let 客户id: string, 项目id: string;

async function 造人(email: string, name: string, role: string): Promise<人> {
  const u = await prisma.user.create({ data: { email, name, title: "", role, password: "x" } });
  return { id: u.id, name: u.name, role };
}
const 当 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name, role: u.role }; 忘掉企业版范围(); };
const b = { ...DEFAULT_BUSINESS, projectMode: true };
const ctx = (me: 人) => ({ userId: me.id, userName: me.name, b, recordOffset: 0, proposals: [] as Proposal[] });

/** 以某人身份调一个 propose_* 工具，拿回它出的那张卡 */
async function 出(name: string, args: Record<string, unknown>, me: 人 = 乙, 问题?: string) {
  当(me);
  const c = { ...ctx(me), ...(问题 ? { 问题 } : {}) };
  const r = await 以谁的身份(me.id, () => TOOLS.find((t) => t.name === name)!.run(args, c as never));
  return { r, 卡: c.proposals[0] as 项目卡 | undefined };
}
/** 以某人身份点确认 */
async function 确认(p: Proposal, me: 人) {
  当(me);
  return 以谁的身份(me.id, () => applyProposal(p));
}
const 收 = (kind: string, args: Record<string, unknown>, 客户 = { id: "", name: "" }) => buildProposal("t", kind as never, 客户, { reason: "人说的", ...args }, b);

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.clearAllMocks();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  老板 = await 造人("boss", "老板", "ADMIN");
  乙 = await 造人("yi", "乙", "SALES");
  丙 = await 造人("bing", "丙", "SALES");
  // 11-01 权限只认业务角色：老板也要有总管理（删除只给总管理）
  await prisma.entMember.createMany({ data: [{ userId: 老板.id, bizRole: "director" }, { userId: 乙.id, bizRole: "sales" }, { userId: 丙.id, bizRole: "sales" }] });
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  客户id = (await prisma.customer.create({ data: { name: "云帆科技", phone: "13900000001", salesOwnerId: 乙.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "云帆一期", customerId: 客户id, ownerId: 乙.id, creatorId: 乙.id, phase: "线索", node: "潜客培育" } })).id;
  当(老板);
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });
/** 沟通须有联系人（T-0727）：要记成沟通的用例先给客户造一位 */
const 造联系人 = (customerId: string) => prisma.contact.create({ data: { customerId, name: "联系人甲", isPrimary: true } });
afterAll(async () => { await prisma.$disconnect(); });

describe("给不给工具", () => {
  it("只用项目开着才有 propose_project_node 等；关着没有", async () => {
    const 名 = (只用项目: boolean) => 这一家的工具(b, 只用项目).TOOLS.map((t) => t.name);
    expect(名(true)).toEqual(expect.arrayContaining(["propose_project_node", "propose_blocker_add", "propose_payment_add", "propose_lead_verify", "propose_contact_update", "propose_customer_delete"]));
    expect(名(false)).not.toContain("propose_project_node");
  });
});

describe("推进节点 / 定结局", () => {
  it("收卡：没有目标拒不了但算缺；终止要原因", () => {
    const r = 收("project_node", { targetId: 项目id, targetName: "云帆一期", 目标: "" });
    expect(r.ok).toBe(true);
    expect(missingFields((r as { proposal: Proposal }).proposal)).toEqual(expect.arrayContaining(["去哪一步"]));
    const 终 = 收("project_node", { targetId: 项目id, targetName: "x", 目标: "终止", 到: { phase: "线索", node: "潜客培育", result: "线索流失" } });
    expect(missingFields((终 as { proposal: Proposal }).proposal)).toContain("原因");
    expect(不可撤销("project_node")).toBe(true);
  });

  it("负责人确认终止：转给 终止项目进程，项目变线索流失、留一条 ai_apply 记录；同事确认一行不写", async () => {
    const { 卡 } = await 出("propose_project_node", { project: "云帆一期", 目标: "终止", 原因: "预算砍了", reason: "人说丢了" });
    expect(卡).toMatchObject({ kind: "project_node", targetId: 项目id, 到: { result: "线索流失" } });
    expect(missingFields(卡!)).toEqual([]);

    const 拒 = await 确认(卡!, 丙);
    expect(拒.ok).toBe(false);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 项目id } })).result).toBeNull();
    expect(await prisma.auditLog.count({ where: { action: "ai_apply" } })).toBe(0);

    const r = await 确认(卡!, 乙);
    expect(r).toMatchObject({ ok: true });
    expect(项目动作.终止项目进程).toHaveBeenCalledWith(项目id, { categoryId: null, 备注: "预算砍了" });
    expect(项目动作.改项目节点).not.toHaveBeenCalled();
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 项目id } })).result).toBe("线索流失");
    expect(await prisma.auditLog.count({ where: { action: "ai_apply" } })).toBe(1);
  });

  it("潜客培育 / 线索验证里终止（= 判无效）：卡片预告按判无效处理；回执和 ai_apply 记录用成了话，不写「定结局」（F-079）", async () => {
    // 乙自己建的项目：当场结束
    const 预告 = "按判无效处理：当场结束，不送审";
    const { 卡 } = await 出("propose_project_node", { project: "云帆一期", 目标: "终止", 原因: "预算砍了", reason: "人说丢了" });
    expect(卡).toMatchObject({ 从阶段: "线索", 从节点: "潜客培育" });
    expect(describeProposal(卡!, "客户")).toContain(预告);
    expect(describeProposal(卡!, "客户")).not.toContain("定结局");
    const r = await 确认(卡!, 乙);
    expect(r).toMatchObject({ ok: true, message: expect.stringContaining("已判无效，这条线索结束"), 结果话: expect.stringContaining("已判无效，这条线索结束") });
    expect((r as { message: string }).message).not.toContain("定结局");
    const 记 = await prisma.auditLog.findFirstOrThrow({ where: { action: "ai_apply" } });
    expect(记.summary).toContain("已判无效，这条线索结束");
    expect(记.summary).not.toContain("定结局");

    // 别人建的、在线索验证：送复核，回执写送复核
    const 另 = (await prisma.project.create({ data: { name: "云帆二期", customerId: 客户id, ownerId: 乙.id, creatorId: 老板.id, phase: "线索", node: "线索验证" } })).id;
    const { 卡: 卡二 } = await 出("propose_project_node", { project: "云帆二期", 目标: "终止", 原因: "预算砍了", reason: "人说丢了" });
    expect(卡二).toMatchObject({ targetId: 另, 从节点: "线索验证" });
    expect(describeProposal(卡二!, "客户")).toMatch(/按判无效处理：会送(市场复核|管理员最终确认)/);
    const r2 = await 确认(卡二!, 乙);
    expect(r2).toMatchObject({ ok: true, message: expect.stringMatching(/已送(市场复核|管理员最终确认)/) });
    expect((r2 as { message: string }).message).not.toContain("定结局");
    const 记二 = await prisma.auditLog.findMany({ where: { action: "ai_apply" }, orderBy: { at: "desc" } });
    expect(记二[0].summary).toMatch(/已送(市场复核|管理员最终确认)/);
    expect(记二[0].summary).not.toContain("定结局");
  });

  it("别的节点（线索推进）终止：卡片和回执照旧写「定结局」", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { node: "线索推进" } });
    const { 卡 } = await 出("propose_project_node", { project: "云帆一期", 目标: "终止", 原因: "预算砍了", reason: "人说丢了" });
    expect(describeProposal(卡!, "客户")).toContain("定结局");
    expect(describeProposal(卡!, "客户")).not.toContain("按判无效处理");
    const r = await 确认(卡!, 乙);
    expect(r).toMatchObject({ ok: true, message: expect.stringContaining("定结局") });
  });

  it("跨阶段推（线索→商机、商机→订单）卡上带「进了 X 就退不回 Y」；同阶段、定结局不带", async () => {
    // 还没走到线索最后一步就直接跳商机：越级，点了确认也必被拒，不出卡（T-1516）
    const 原 = (await prisma.project.findUniqueOrThrow({ where: { id: 项目id }, select: { node: true } })).node;
    const 越 = await 出("propose_project_node", { project: "云帆一期", 目标: "痛点挖掘", reason: "人说聊到痛点了" });
    expect(越.卡).toBeUndefined();
    expect((越.r.data as { error: string }).error).toBeTruthy();
    await prisma.project.update({ where: { id: 项目id }, data: { node: 字典of(true).节点们.线索.at(-1)! } });
    const 跨 = await 出("propose_project_node", { project: "云帆一期", 目标: "痛点挖掘", reason: "人说聊到痛点了" });
    expect(跨.卡).toMatchObject({ kind: "project_node", 到: { phase: "商机", node: "痛点挖掘" }, 从阶段: "线索" });
    expect(跨阶段提醒(跨.卡!)).toBe("进了商机就退不回线索");
    await prisma.project.update({ where: { id: 项目id }, data: { node: 原 } });
    const 同 = await 出("propose_project_node", { project: "云帆一期", 目标: "下一步", reason: "往前推" });
    expect(同.卡).toMatchObject({ 到: { phase: "线索" } });
    expect(跨阶段提醒(同.卡!)).toBeNull();
    const 终 = await 出("propose_project_node", { project: "云帆一期", 目标: "终止", 原因: "x", reason: "y" });
    expect(跨阶段提醒(终.卡!)).toBeNull();
    await prisma.project.update({ where: { id: 项目id }, data: { phase: "商机", node: "首款到账" } });
    const 进订单 = await 出("propose_project_node", { project: "云帆一期", 目标: "下一步", reason: "首款到了" });
    expect(进订单.卡).toMatchObject({ 到: { phase: "订单" } });
    expect(跨阶段提醒(进订单.卡!)).toBe("进了订单就退不回商机");
    // 往回（商机 → 线索节点）不算「进了就退不回」
    expect(跨阶段提醒({ ...进订单.卡!, 到: { phase: "线索", node: "潜客培育" } } as 项目卡)).toBeNull();
  });

  it("同名两个：不替人挑，候选里两个，挑之前确认拦下", async () => {
    const 另 = (await prisma.customer.create({ data: { name: "云帆贸易", phone: "13900000002", salesOwnerId: 乙.id } })).id;
    await prisma.project.create({ data: { name: "云帆一期", customerId: 另, ownerId: 乙.id, creatorId: 乙.id, phase: "线索", node: "潜客培育" } });
    const { 卡 } = await 出("propose_project_node", { project: "云帆一期", 目标: "终止", 原因: "x", reason: "y" });
    expect(卡!.targetId).toBe("");
    expect(卡!.候选).toHaveLength(2);
    expect(missingFields(卡!)).toContain("选哪一个");
    expect(await 确认(卡!, 乙)).toMatchObject({ ok: false, error: expect.stringContaining("选哪一个") });
    expect(项目动作.终止项目进程).not.toHaveBeenCalled();
    // 人挑了第一个：补 合进卡里，就能确认
    const c = 卡!.候选![0];
    const 挑了 = { ...卡!, targetId: c.id, targetName: c.名, ...(c.补 ?? {}) } as 项目卡;
    expect(missingFields(挑了)).toEqual([]);
  });

  it("真模型把键「目标」写成 target：照样出卡到下一个进程，确认前库里不动，确认后才推", async () => {
    const [现, 下] = 字典of(true).节点们.线索;
    expect(现).toBe("潜客培育");
    const { r, 卡 } = await 出("propose_project_node", { project: "云帆一期", target: "下一步", reason: "人说往前推" });
    expect(卡).toMatchObject({ kind: "project_node", targetId: 项目id, 到: { phase: "线索", node: 下 } });
    // 模型只看得到 data：填了什么、还缺什么得写明，不然它会编「把要去的进程、下一步时间补上」
    expect(r.data).toMatchObject({ missing: [] });
    expect((r.data as { note: string }).note).toContain(`卡上已填好：把项目「云帆一期」推到 线索·${下}。还缺：无。`);
    expect(await prisma.project.findUniqueOrThrow({ where: { id: 项目id } })).toMatchObject({ phase: "线索", node: 现, result: null });
    expect(项目动作.改项目节点).not.toHaveBeenCalled();
    expect(await 确认(卡!, 乙)).toMatchObject({ ok: true });
    expect(await prisma.project.findUniqueOrThrow({ where: { id: 项目id } })).toMatchObject({ phase: "线索", node: 下 });
  });

  it("target 写「下一步」但推不动：最后一个进程、已有结局都不出卡，各回对应整句", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { phase: "订单", node: 字典of(true).节点们.订单.at(-1)! } });
    const 末 = await 出("propose_project_node", { project: "云帆一期", target: "下一步", reason: "往前推" });
    expect(末.卡).toBeUndefined();
    expect(末.r.data).toEqual({ error: "已经是最后一个进程了，只剩定结局" });
    await prisma.project.update({ where: { id: 项目id }, data: { phase: "线索", node: "潜客培育", result: "线索流失" } });
    const 完 = await 出("propose_project_node", { project: "云帆一期", target: "下一步", reason: "往前推" });
    expect(完.卡).toBeUndefined();
    expect(完.r.data).toEqual({ error: "这个项目已经有结局了，先恢复再推" });
  });

  it("目标 和 target 都给：以 目标 为准；两个都没有照旧报 目标 必填", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { node: 字典of(true).节点们.线索.at(-1)! } });
    const { 卡 } = await 出("propose_project_node", { project: "云帆一期", 目标: "痛点挖掘", target: "终止", reason: "往前推" });
    expect(卡).toMatchObject({ 到: { phase: "商机", node: "痛点挖掘" } });
    const 空 = await 出("propose_project_node", { project: "云帆一期", reason: "往前推" });
    expect(空.卡).toBeUndefined();
    expect((空.r.data as { error: string }).error).toContain("目标 必填");
  });
});

describe("真模型把中文参数键写成英文（lib/agent/arg-keys.ts）：和写中文键出同一张卡", () => {
  const 明天 = 北京日期(1), 昨天 = 北京日期(-1);
  const 沟通 = { project: "云帆一期", type: "电话沟通", content: "客户说接口对接不上", reason: "人说的" };
  it.each([
    ["推节点 target / signDate", "propose_project_node", { project: "云帆一期", reason: "签了" }, { 目标: "商机赢单", 签约日期: 昨天 }, { target: "商机赢单", signDate: 昨天 }, "商机"],
    ["记沟通 nextStep / nextStepTime", "propose_project_followup", 沟通, { 下一步: "寄样品", 下一步时间: 明天 }, { nextStep: "寄样品", nextStepTime: 明天 }, "线索"],
    ["记沟通 nextAt", "propose_project_followup", 沟通, { 下一步: "寄样品", 下一步时间: 明天 }, { 下一步: "寄样品", nextAt: 明天 }, "线索"],
    ["加卡点 cardType / impactLevel / blockers / nextAt", "propose_blocker_add", 沟通, { 卡点类型: "重要卡点", 影响等级: "可能丢单", 阻碍原因: ["技术方案不匹配"], 下一步: "发文档", 下一步时间: 明天 }, { cardType: "重要卡点", impactLevel: "可能丢单", blockers: ["技术方案不匹配"], nextStep: "发文档", nextAt: 明天 }, "线索"],
    ["加卡点 blockerType / blockReasons / nextStepTime", "propose_blocker_add", 沟通, { 卡点类型: "重要卡点", 阻碍原因: ["技术方案不匹配"], 下一步: "发文档", 下一步时间: 明天 }, { blockerType: "重要卡点", blockReasons: ["技术方案不匹配"], nextStep: "发文档", nextStepTime: 明天 }, "线索"],
    ["线索验证 judge / invalidReason / explanation", "propose_lead_verify", { project: "云帆一期", reason: "没预算" }, { 判: "无效", 无效原因: "", 说明: "今年没预算" }, { judge: "无效", invalidReason: "", explanation: "今年没预算" }, "验证"],
  ] as [string, string, Record<string, unknown>, Record<string, unknown>, Record<string, unknown>, string][])("%s", async (_名, 工具, 共, 中, 英, 在) => {
    const 典 = 字典of(true).节点们;
    await prisma.project.update({ where: { id: 项目id }, data: 在 === "商机" ? { phase: "商机", node: 典.商机.at(-1)! } : { phase: "线索", node: 在 === "验证" ? "线索验证" : "潜客培育" } });
    if (工具 === "propose_lead_verify") { const [因] = await 可选项("invalid"); 中 = { ...中, 无效原因: 因 }; 英 = { ...英, invalidReason: 因 }; }
    const 中卡 = await 出(工具, { ...共, ...中 });
    const 英卡 = await 出(工具, { ...共, ...英 });
    expect(中卡.卡, JSON.stringify(中卡.r)).toBeDefined();
    expect(missingFields(中卡.卡!)).toEqual([]);
    expect(中卡.卡).toMatchObject(工具 === "propose_project_node" ? { 签约日期: 昨天 } : 中.判 ? { 判: "无效", 说明: "今年没预算" } : { 下一步: 中.下一步 });
    expect(英卡.卡).toEqual(中卡.卡);
    expect((英卡.r.data as { note: string }).note).toContain("还缺：无。");
    expect(await prisma.followUp.count()).toBe(0);
  });
});

describe("沟通 + 卡点", () => {
  it("收卡：卡点类型不认得拒；没填下一步算缺（11-05 起不问明确回复）；11-19 没填阻碍原因算缺", () => {
    expect(收("project_followup", { targetId: 项目id, content: "x", 要卡点: true, 卡点类型: "超级卡点" })).toMatchObject({ ok: false });
    const r = 收("project_followup", { targetId: 项目id, targetName: "x", content: "聊了报价", 要卡点: true, 卡点类型: "" });
    expect(missingFields((r as { proposal: Proposal }).proposal)).toEqual(["下一步计划", "卡点类型", "阻碍原因"]);
    // 空白不算；一串字符串按顿号拆开、去重
    const 空白 = 收("project_followup", { targetId: 项目id, targetName: "x", content: "聊了", 下一步: "再聊", 要卡点: true, 卡点类型: "轻度卡点", 阻碍原因: ["  ", ""] });
    expect(missingFields((空白 as { proposal: Proposal }).proposal)).toEqual(["阻碍原因"]);
    const 串 = 收("project_followup", { targetId: 项目id, targetName: "x", content: "聊了", 下一步: "再聊", 要卡点: true, 卡点类型: "轻度卡点", 阻碍原因: "需求变更、需求变更、自填一条" });
    expect((串 as { proposal: { 阻碍原因: string[] } }).proposal.阻碍原因).toEqual(["需求变更", "自填一条"]);
    // 不要卡点的沟通卡：不问阻碍原因
    const 不要 = 收("project_followup", { targetId: 项目id, targetName: "x", content: "聊了", 下一步: "再聊" });
    expect(missingFields((不要 as { proposal: Proposal }).proposal)).toEqual([]);
  });

  it("负责人确认：转给 记项目沟通Action（带卡点）；沟通、卡点各一条；同事确认一行不写", async () => {
    await 造联系人(客户id);
    const { 卡 } = await 出("propose_blocker_add", { project: "云帆一期", 卡点类型: "中度卡点", 影响等级: "短期不影响", 阻碍原因: ["价格预算分歧"], content: "客户嫌贵", 明确回复: "否", 下一步: "下周再报价", reason: "人说卡在价格" });
    // 卡上带阻碍原因和下拉选项（设置里启用的原因）
    expect(卡).toMatchObject({ kind: "project_followup", 要卡点: true, 卡点类型: "中度卡点", 阻碍原因: ["价格预算分歧"], 原因可选们: expect.arrayContaining(["价格预算分歧", "其他"]) });
    expect(卡).not.toHaveProperty("卡点描述");

    expect((await 确认(卡!, 丙)).ok).toBe(false);
    expect(await prisma.followUp.count()).toBe(0);
    expect(await prisma.entBlocker.count()).toBe(0);

    const r = await 确认(卡!, 乙);
    expect(r).toMatchObject({ ok: true });
    expect(记沟通动作.记项目沟通Action).toHaveBeenCalledWith(
      项目id,
      expect.objectContaining({ content: "客户嫌贵", 下一步: "下周再报价", 阶段: "线索" }),
      { type: "中度卡点", impact: "短期不影响", reasons: ["价格预算分歧"] },
    );
    expect(await prisma.followUp.count()).toBe(1);
    expect(await prisma.entBlocker.count()).toBe(1);
  });
});

describe("沟通 + 卡点：原因字典、旧卡（11-19）", () => {
  it("出卡时把启用的原因名告诉模型；不在字典里的原因点名说会进待审核；零宽字符清掉", async () => {
    const { r, 卡 } = await 出("propose_blocker_add", { project: "云帆一期", 卡点类型: "轻度卡点", 阻碍原因: ["需求变更\u200b", "自造的原因"], content: "客户要改需求", 下一步: "下周再聊", reason: "人说的" });
    expect(卡).toMatchObject({ 阻碍原因: ["需求变更", "自造的原因"] });
    const note = (r.data as { note: string }).note;
    expect(note).toContain("设置里启用的阻碍原因：");
    expect(note).toContain("需求变更");
    expect(note).toContain("「自造的原因」不在里面");
    expect(note).not.toContain("「需求变更」不在里面");
  });

  it("T-0802 阻碍原因里有电话号码：告诉模型原因不收号码、写进沟通内容，不说「会作为新原因审核」；卡确认时整条拦下，沟通和字典都不写", async () => {
    const { r, 卡 } = await 出("propose_blocker_add", { project: "云帆一期", 卡点类型: "轻度卡点", 阻碍原因: ["打13900001111"], content: "客户要改需求", 下一步: "下周再聊", reason: "人说的" });
    const note = (r.data as { note: string }).note;
    expect(note).toContain("原因是大家共用的，号码请写在沟通内容里");
    expect(note).not.toContain("会作为新原因");
    const 前 = await prisma.entBlockerReason.count();
    const 结 = await 确认(卡!, 乙);
    expect(结).toMatchObject({ ok: false, error: "卡点：原因是大家共用的，号码请写在沟通内容里" });
    expect(await prisma.followUp.count()).toBe(0);
    expect(await prisma.entBlockerReason.count()).toBe(前);
  });

  it("组员让 AI 加卡点：发不了卡点的项目不出卡（出了也是死路），直接报错指路去只记沟通；几个候选的剔掉发不了的", async () => {
    await prisma.projectMember.create({ data: { projectId: 项目id, userId: 丙.id, inviteStatus: "JOINED" } });
    const { r, 卡 } = await 出("propose_blocker_add", { projectId: 项目id, 卡点类型: "中度卡点", 阻碍原因: ["其他"], content: "丙聊了", 下一步: "再聊", reason: "人说的" }, 丙);
    expect(卡).toBeUndefined();
    expect((r.data as { error: string }).error).toBe("你不能在这个项目上新建卡点，只能记沟通（propose_project_followup）");
    // 只记沟通照样出卡（组员记）
    expect((await 出("propose_project_followup", { projectId: 项目id, content: "丙聊了", reason: "人说的" }, 丙)).卡).toMatchObject({ 组员记: true, 要卡点: false });
    // 两个候选：一个是别人的（丙只是组员）、一个是丙自己的 → 剔掉一期，只剩二期也照候选出、不替人选；返回写明剔掉了哪个
    const 二期 = (await prisma.project.create({ data: { name: "云帆二期", customerId: 客户id, ownerId: 丙.id, creatorId: 丙.id, phase: "线索", node: "潜客培育" } })).id;
    const 两个 = await 出("propose_blocker_add", { project: "云帆", 卡点类型: "中度卡点", 阻碍原因: ["其他"], content: "丙聊了", 下一步: "再聊", reason: "人说的" }, 丙);
    expect(两个.卡).toMatchObject({ targetId: "", 要卡点: true });
    expect(两个.卡!.候选!.map((c) => c.id)).toEqual([二期]);
    expect(两个.卡!.候选![0].补).toMatchObject({ projectId: 二期, 组员记: false });
    const note = (两个.r.data as { note: string }).note;
    expect(note).toContain("另有 1 个项目你不能新建卡点，已去掉：云帆一期");
    expect(note).toContain("卡上列了它让人自己点选");
    // 只找到一个、能发的：照旧直接指向，不列候选
    const 一个 = await 出("propose_blocker_add", { project: "云帆二期", 卡点类型: "中度卡点", 阻碍原因: ["其他"], content: "丙聊了", 下一步: "再聊", reason: "人说的" }, 丙);
    expect(一个.卡).toMatchObject({ targetId: 二期, 要卡点: true });
    expect(一个.卡!.候选 ?? []).toEqual([]);
    expect((一个.r.data as { note: string }).note).not.toContain("已去掉");
  });

  /*
    11-19 3703 实操：客户名和其中一个项目名一样、名下两个项目，「给 X 那个项目加个卡点」模型先查客户、自己挑了「X（2）」出卡，
    卡上又换不了项目。工具层堵住：没点名、名下还有别的能加卡点的项目 → 和模糊名同一条路列候选，不替人选（名字都是虚构的）
  */
  it("客户名和项目名撞、名下两个项目：模型按项目名或自己查来的 id 出卡，照样列候选、确认拦下；人挑了才能确认", async () => {
    const 客 = (await prisma.customer.create({ data: { name: "青禾", phone: "13900000009", salesOwnerId: 乙.id } })).id;
    const 甲项 = (await prisma.project.create({ data: { name: "青禾", customerId: 客, ownerId: 乙.id, creatorId: 乙.id, phase: "线索", node: "潜客培育" } })).id;
    const 乙项 = (await prisma.project.create({ data: { name: "青禾（2）", customerId: 客, ownerId: 乙.id, creatorId: 乙.id, phase: "线索", node: "潜客培育" } })).id;
    const 话 = "给青禾那个项目加个卡点，客户预算还没批下来";
    const 参 = { 卡点类型: "中度卡点", 阻碍原因: ["价格预算分歧"], content: "客户预算还没批下来", 下一步: "下周再问", reason: "人说的" };
    for (const 指 of [{ project: "青禾（2）" }, { projectId: 乙项 }, { projectId: 甲项 }, { project: "青禾" }]) {
      const { r, 卡 } = await 出("propose_blocker_add", { ...指, ...参 }, 乙, 话);
      expect(卡).toMatchObject({ kind: "project_followup", targetId: "", 要卡点: true });
      expect(卡!.候选!.map((c) => c.id).sort()).toEqual([甲项, 乙项].sort());
      expect(missingFields(卡!)).toContain("选哪一个");
      expect((r.data as { note: string }).note).toContain("不要替人选");
      expect(await 确认(卡!, 乙)).toMatchObject({ ok: false, error: expect.stringContaining("选哪一个") });
    }
    expect(记沟通动作.记项目沟通Action).not.toHaveBeenCalled();
    await 造联系人(客);
    // 人在卡上挑了「青禾（2）」：补 合进卡里，能确认，卡点发在挑的那个项目上
    const { 卡 } = await 出("propose_blocker_add", { project: "青禾（2）", ...参 }, 乙, 话);
    const c = 卡!.候选!.find((x) => x.id === 乙项)!;
    const 挑了 = { ...卡!, targetId: c.id, targetName: c.名, ...(c.补 ?? {}) } as 项目卡;
    expect(missingFields(挑了)).toEqual([]);
    expect(await 确认(挑了, 乙)).toMatchObject({ ok: true });
    expect(记沟通动作.记项目沟通Action).toHaveBeenCalledWith(乙项, expect.anything(), expect.objectContaining({ type: "中度卡点" }));
    expect(await prisma.entBlocker.count({ where: { projectId: 乙项 } })).toBe(1);
  });

  it("这一轮人点名了是哪个项目（名字或 id）：直接出卡；名下只有一个项目：照常直接出卡", async () => {
    const 客 = (await prisma.customer.create({ data: { name: "青禾", phone: "13900000009", salesOwnerId: 乙.id } })).id;
    await prisma.project.create({ data: { name: "青禾", customerId: 客, ownerId: 乙.id, creatorId: 乙.id, phase: "线索", node: "潜客培育" } });
    const 乙项 = (await prisma.project.create({ data: { name: "青禾（2）", customerId: 客, ownerId: 乙.id, creatorId: 乙.id, phase: "线索", node: "潜客培育" } })).id;
    const 参 = { 卡点类型: "中度卡点", 阻碍原因: ["价格预算分歧"], content: "预算没批", 下一步: "下周再问", reason: "人说的" };
    // 从候选里挑定（下一轮说了名字 / 带着 id）后模型带 id 来：直接指向，卡上不再列候选
    for (const 话 of ["就加在青禾（2）上", `选 ${乙项}`]) {
      const { r, 卡 } = await 出("propose_blocker_add", { projectId: 乙项, ...参 }, 乙, 话);
      expect(卡).toMatchObject({ targetId: 乙项, 要卡点: true });
      expect(卡!.候选 ?? []).toEqual([]);
      expect(missingFields(卡!)).toEqual([]);
      expect((r.data as { note: string }).note).toContain("卡上换不了");
    }
    // 名下只有一个项目（beforeEach 的云帆科技 · 云帆一期）：按客户名、按项目 id 都直接指向
    for (const 指 of [{ project: "云帆科技" }, { projectId: 项目id }]) {
      const { 卡 } = await 出("propose_blocker_add", { ...指, ...参 }, 乙, "给云帆科技加个卡点");
      expect(卡).toMatchObject({ targetId: 项目id, 要卡点: true });
      expect(卡!.候选 ?? []).toEqual([]);
    }
  });

  it("同名兄弟项目、项目名是客户全称的一截：模型带 projectId 来，人说的名字分不清是哪个 → 照样列候选、确认拦下", async () => {
    const 参 = { 卡点类型: "中度卡点", 阻碍原因: ["价格预算分歧"], content: "预算没批", 下一步: "下周再问", reason: "人说的" };
    // 同一位客户名下两个都叫「青禾工程」
    const 客1 = (await prisma.customer.create({ data: { name: "青禾", phone: "13900000009", salesOwnerId: 乙.id } })).id;
    const 同1 = (await prisma.project.create({ data: { name: "青禾工程", customerId: 客1, ownerId: 乙.id, creatorId: 乙.id, phase: "线索", node: "潜客培育" } })).id;
    const 同2 = (await prisma.project.create({ data: { name: "青禾工程", customerId: 客1, ownerId: 乙.id, creatorId: 乙.id, phase: "线索", node: "潜客培育" } })).id;
    // 客户全称「甲方-乙方-丙方」，项目「甲方」是它的一截
    const 客2 = (await prisma.customer.create({ data: { name: "甲方-乙方-丙方", phone: "13900000008", salesOwnerId: 乙.id } })).id;
    const 截 = (await prisma.project.create({ data: { name: "甲方", customerId: 客2, ownerId: 乙.id, creatorId: 乙.id, phase: "线索", node: "潜客培育" } })).id;
    const 截2 = (await prisma.project.create({ data: { name: "二期改造", customerId: 客2, ownerId: 乙.id, creatorId: 乙.id, phase: "线索", node: "潜客培育" } })).id;
    for (const [id, 话, 该有] of [[同1, "给青禾工程加个卡点", [同1, 同2]], [截, "给甲方-乙方-丙方加个卡点", [截, 截2]]] as const) {
      const { 卡 } = await 出("propose_blocker_add", { projectId: id, ...参 }, 乙, 话);
      expect(卡).toMatchObject({ targetId: "", 要卡点: true });
      expect(卡!.候选!.map((c) => c.id).sort()).toEqual([...该有].sort());
      expect(await 确认(卡!, 乙)).toMatchObject({ ok: false, error: expect.stringContaining("选哪一个") });
    }
    expect(记沟通动作.记项目沟通Action).not.toHaveBeenCalled();
    // 项目名在客户名之外单独说了：算点名，直接指向
    const { 卡 } = await 出("propose_blocker_add", { projectId: 截, ...参 }, 乙, "甲方-乙方-丙方的甲方那个项目加个卡点");
    expect(卡).toMatchObject({ targetId: 截, 要卡点: true });
  });

  it("本轮点名：名字和客户名撞不算；说「X（2）」时只认 X（2），不认 X；没原话不算", () => {
    const 客 = { name: "青禾", shortName: null };
    const 甲 = { id: "p1", name: "青禾", customer: 客 }, 乙p = { id: "p2", name: "青禾（2）", customer: 客 };
    const 设备 = { id: "p3", name: "设备", customer: { name: "某厂", shortName: null } }, 设备2 = { id: "p4", name: "设备（2）", customer: { name: "某厂", shortName: null } };
    expect(本轮点名(甲, [甲, 乙p], "给青禾那个项目加卡点")).toBe(false);
    expect(本轮点名(乙p, [甲, 乙p], "给青禾那个项目加卡点")).toBe(false);
    expect(本轮点名(乙p, [甲, 乙p], "加在青禾（2）上")).toBe(true);
    expect(本轮点名(设备, [设备, 设备2], "给设备（2）加卡点")).toBe(false);
    expect(本轮点名(设备2, [设备, 设备2], "给设备（2）加卡点")).toBe(true);
    expect(本轮点名(设备, [设备, 设备2], "给某厂的设备加卡点")).toBe(true);
    expect(本轮点名(设备, [设备, 设备2], `就是 p3`)).toBe(true);
    expect(本轮点名(设备, [设备, 设备2], undefined)).toBe(false);
    // 同名兄弟：说了这个名字也分不清
    const 同a = { id: "p5", name: "设备", customer: { name: "某厂", shortName: null } };
    expect(本轮点名(设备, [设备, 同a], "给设备加卡点")).toBe(false);
    // 项目名只是客户全称（或简称）的一截：说客户名不算；项目名比客户名长不误伤
    const 截 = { id: "p6", name: "甲方", customer: { name: "甲方-乙方-丙方", shortName: "甲乙" } };
    expect(本轮点名(截, [截], "给甲方-乙方-丙方加卡点")).toBe(false);
    expect(本轮点名(截, [截], "甲方-乙方-丙方的甲方项目")).toBe(true);
    expect(本轮点名({ id: "p7", name: "甲乙", customer: 截.customer }, [], "给甲乙加卡点")).toBe(false);
    expect(本轮点名({ id: "p8", name: "甲方-乙方-丙方二期", customer: 截.customer }, [], "给甲方-乙方-丙方二期加卡点")).toBe(true);
  });

  it("发卡点判断（读一次权限和组织、每个项目同步判断）和 能发卡点 结果一致", async () => {
    const 二期 = (await prisma.project.create({ data: { name: "云帆二期", customerId: 客户id, ownerId: 丙.id, creatorId: 丙.id, phase: "线索", node: "潜客培育" } })).id;
    const 公海 = (await prisma.project.create({ data: { name: "云帆三期", customerId: 客户id, ownerId: 乙.id, creatorId: 乙.id, phase: "线索", node: "潜客培育", pooledAt: new Date() } })).id;
    const 项目们 = await prisma.project.findMany({ where: { id: { in: [项目id, 二期, 公海] } }, select: { id: true, ownerId: true, pooledAt: true } });
    const 表 = async (me: 人) => {
      当(me);
      return 以谁的身份(me.id, async () => {
        const 判 = await 发卡点判断(me);
        return Promise.all(项目们.map(async (p) => [p.id, !!判 && 判(p), await 能发卡点(me, p.id)] as const));
      });
    };
    const 全 = [...(await 表(老板)), ...(await 表(乙)), ...(await 表(丙))];
    for (const [, 同步, 查库] of 全) expect(同步).toBe(查库);
    // 不是全 false 糊过去：乙能发一期、丙能发二期，公海的谁都不能
    expect(全.filter(([, x]) => x).length).toBeGreaterThanOrEqual(2);
    expect(全.filter(([id, x]) => id === 公海 && x)).toEqual([]);
  });

  it("模型还传了卡点描述：并进沟通内容（已经写在内容里的不重复）", () => {
    const 有 = 收("project_followup", { targetId: 项目id, targetName: "x", content: "客户嫌贵", 下一步: "再聊", 要卡点: true, 卡点类型: "轻度卡点", 阻碍原因: ["其他"], 卡点描述: "财务卡着" });
    expect((有 as { proposal: { content: string } }).proposal.content).toBe("客户嫌贵\n卡点：财务卡着");
    const 重 = 收("project_followup", { targetId: 项目id, targetName: "x", content: "客户嫌贵，财务卡着", 下一步: "再聊", 要卡点: true, 卡点类型: "轻度卡点", 阻碍原因: ["其他"], 卡点描述: "财务卡着" });
    expect((重 as { proposal: { content: string } }).proposal.content).toBe("客户嫌贵，财务卡着");
  });

  it("老对话里的旧卡带着卡点描述、没有阻碍原因：要人补原因；补了确认时描述接在沟通内容后面，不丢", async () => {
    await 造联系人(客户id);
    const { 卡 } = await 出("propose_blocker_add", { project: "云帆一期", 卡点类型: "中度卡点", 阻碍原因: ["价格预算分歧"], content: "客户嫌贵", 下一步: "下周再报价", reason: "人说的" });
    const 旧 = { ...卡!, 阻碍原因: undefined, 原因可选们: undefined, 卡点描述: "报价比别家高一成" } as unknown as 项目卡;
    expect(missingFields(旧 as Proposal)).toContain("阻碍原因");
    expect(await 确认({ ...旧, 阻碍原因: ["价格预算分歧"] } as Proposal, 乙)).toMatchObject({ ok: true });
    expect(记沟通动作.记项目沟通Action).toHaveBeenCalledWith(
      项目id,
      expect.objectContaining({ content: "客户嫌贵\n卡点：报价比别家高一成" }),
      { type: "中度卡点", impact: undefined, reasons: ["价格预算分歧"] },
    );
    expect(await prisma.entBlocker.count()).toBe(1);
  });
});

describe("沟通 + 卡点：客户没有联系人（T-0727）", () => {
  const 参 = { project: "云帆一期", 卡点类型: "中度卡点", 阻碍原因: ["价格预算分歧"], content: "客户嫌贵", 下一步: "下周再报价", reason: "人说的" };

  it("确认后记成项目进程，沟通和卡点都不写，回话说清", async () => {
    const { 卡 } = await 出("propose_blocker_add", 参);
    expect(await 确认(卡!, 乙)).toMatchObject({ ok: true, message: expect.stringMatching(/^记了一条项目进程/), 结果话: "记了一条项目进程（云帆一期）", 提示: expect.stringContaining("卡点没有发布") });
    expect(await prisma.followUp.count()).toBe(0);
    expect(await prisma.entBlocker.count()).toBe(0);
    expect(await prisma.entProjectNote.count({ where: { projectId: 项目id } })).toBe(1);
  });

  it("晚上说「改到今天」没说几点：负责人的卡时间空着让人补，明天 08:30、说了别的钟点照旧；组员的卡没这一格，不叫人补（T-1445）", async () => {
    const 今 = 北京日期(), 明 = 北京日期(1);
    const 记 = (t: string) => ({ projectId: 项目id, content: "电话聊了报价", 下一步: "发报价", 下一步时间: t, reason: "人说的" });
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(北京时刻(`${今} 23:20`));
      for (const t of [今, `${今} 08:30`, `${今}T08:30:00`]) {
        const { r, 卡 } = await 出("propose_project_followup", 记(t), 乙);
        expect(卡).toMatchObject({ 下一步时间: "", 要时间: true });
        expect(JSON.stringify(r)).toContain("让人补");
      }
      for (const t of [`${明} 08:30`, `${今} 10:00`]) expect((await 出("propose_project_followup", 记(t), 乙)).卡).toMatchObject({ 下一步时间: t });
      await prisma.projectMember.create({ data: { projectId: 项目id, userId: 丙.id, inviteStatus: "JOINED" } });
      const 组 = await 出("propose_project_followup", 记(今), 丙);
      expect(组.卡).toMatchObject({ 组员记: true });
      expect(JSON.stringify(组.r)).not.toContain("让人补");
    } finally {
      vi.useRealTimers();
    }
  });

  it("晚上建线索只说「今天」没说几点：下一步时间空着让人补；别的钟点、明天、没提的照旧；过点确认不清掉（T-1529）", async () => {
    const 今 = 北京日期(), 明 = 北京日期(1);
    const 话 = "08:30 今天已经过了";
    const 记 = (nextAt?: string) => ({ name: "编造公司", reason: "人说的", ...(nextAt ? { nextAt } : {}) });
    const 建 = { 只用项目: true, 要下一步: false };
    const 缺时间 = (卡: unknown, b = 建) => missingFields(卡 as Proposal, undefined, b).includes("下一步时间");
    const 重收 = (卡: unknown) => { const r = buildProposal("x", "add_lead", { id: "", name: "" }, 卡 as Record<string, unknown>, DEFAULT_BUSINESS); if (!r.ok) throw new Error(r.error); return r.proposal; };
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(北京时刻(`${今} 23:20`));
      for (const t of [今, `${今} 08:30`, `${今}T08:30:00`]) {
        const { r, 卡 } = await 出("propose_lead", 记(t), 乙);
        expect(卡).toMatchObject({ 要时间: true });
        expect((卡 as { nextAt?: string }).nextAt).toBeUndefined();
        expect(JSON.stringify(r)).toContain(话);
        expect(缺时间(卡)).toBe(true);
        expect(缺时间(卡, { ...建, 要下一步: true })).toBe(true);
        expect(缺时间(重收(卡))).toBe(true);
        expect(重收({ ...卡, nextAt: `${明} 09:00` })).toMatchObject({ nextAt: `${明} 09:00` });
        expect(缺时间({ ...卡, nextAt: `${明} 09:00` })).toBe(false);
        expect(missingFields(卡 as Proposal)).not.toContain("下一步时间"); // 卡上不摆这格
      }
      for (const [t, 得] of [[`${今} 10:00`, `${今} 10:00`], [明, `${明} 08:30`]]) {
        const { r, 卡 } = await 出("propose_lead", 记(t), 乙);
        expect(卡).toMatchObject({ nextAt: 得 });
        expect(JSON.stringify(r)).not.toContain(话);
      }
      const 没提 = await 出("propose_lead", 记(), 乙);
      expect(没提.卡).not.toHaveProperty("要时间");
      expect(JSON.stringify(没提.r)).not.toContain(话);
      expect(缺时间(没提.卡)).toBe(false);
      vi.setSystemTime(北京时刻(`${今} 08:29`));
      const 早 = (await 出("propose_lead", 记(今), 乙)).卡;
      expect(早).toMatchObject({ nextAt: `${今} 08:30` });
      vi.setSystemTime(北京时刻(`${今} 08:31`));
      expect(重收(早)).toMatchObject({ nextAt: `${今} 08:30` });
    } finally {
      vi.useRealTimers();
    }
  });

  describe("晚上说「改到今天」：几个项目要挑、售后回访、真写库（T-1445 复审）", () => {
    const 今 = 北京日期(), 明 = 北京日期(1);
    const 记 = { projectId: "", content: "电话聊了报价方案细节", 下一步: "发报价", 下一步时间: 今, reason: "人说的" };
    const 二期 = () => prisma.project.create({ data: { name: "云帆二期", customerId: 客户id, ownerId: 乙.id, creatorId: 乙.id, phase: "线索", node: "潜客培育" } });
    beforeEach(() => { 记.projectId = 项目id; vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(北京时刻(`${今} 23:20`)); });
    afterEach(() => { vi.useRealTimers(); });

    it("组员、两个项目要挑：卡上没有时间格，不叫人补", async () => {
      const 二 = await 二期();
      for (const projectId of [项目id, 二.id]) await prisma.projectMember.create({ data: { projectId, userId: 丙.id, inviteStatus: "JOINED" } });
      const { r, 卡 } = await 出("propose_project_followup", 记, 丙);
      expect(卡!.候选!.map((c) => c.补?.组员记)).toEqual([true, true]);
      expect(JSON.stringify(r)).not.toContain("让人补");
    });
    it("售后回访：不叫人补", async () => {
      await prisma.project.update({ where: { id: 项目id }, data: { phase: "交付", node: "项目交付", result: "交付结清" } });
      const { r, 卡 } = await 出("propose_project_followup", 记, 乙);
      expect(卡).toMatchObject({ 售后回访: true });
      expect(JSON.stringify(r)).not.toContain("让人补");
    });
    it("负责人、两个项目要挑：仍叫人补，挑完缺的就是时间", async () => {
      await 二期();
      const { r, 卡 } = await 出("propose_project_followup", 记, 乙);
      expect(卡!.候选!.length).toBe(2);
      expect(JSON.stringify(r)).toContain("让人补");
      const c = 卡!.候选![0];
      expect(missingFields({ ...卡!, targetId: c.id, targetName: c.名, ...(c.补 ?? {}) } as Proposal)).toEqual(["下一步时间"]);
    });
    it("空着确认被拒、什么都没写；补上时间后写进项目的就是补的那个", async () => {
      await 造联系人(客户id);
      const { 卡 } = await 出("propose_project_followup", 记, 乙);
      const 取 = () => prisma.project.findUniqueOrThrow({ where: { id: 项目id } });
      const 前 = await 取();
      const 拒 = await 确认(卡!, 乙);
      expect(拒).toMatchObject({ ok: false });
      expect(JSON.stringify(拒)).toContain("下一步时间");
      expect((await 取()).nextStepAt).toEqual(前.nextStepAt);
      expect(await prisma.followUp.count()).toBe(0);
      expect(await 确认({ ...卡!, 下一步时间: `${明} 10:00` } as Proposal, 乙)).toMatchObject({ ok: true });
      const 后 = await 取();
      expect(后.nextStepAt?.getTime()).toBe(北京时刻(`${明} 10:00`).getTime());
      expect(后.nextStepText).toBe("发报价");
    });
  });

  it("出卡以后才加上联系人：确认时按最新的算，照常记沟通、发卡点", async () => {
    const { 卡 } = await 出("propose_blocker_add", 参);
    await 造联系人(客户id);
    expect(await 确认(卡!, 乙)).toMatchObject({ ok: true });
    expect(await prisma.followUp.count()).toBe(1);
    expect(await prisma.entBlocker.count()).toBe(1);
    expect(await prisma.entProjectNote.count()).toBe(0);
  });
});

describe("沟通：组员记不改项目下一步（11-19 客户答复）", () => {
  it("组员出的卡不要求下一步、标着组员记；确认后沟通记上，项目下一步不动；负责人的卡照旧要下一步", async () => {
    await 造联系人(客户id);
    await prisma.project.update({ where: { id: 项目id }, data: { nextStepText: "乙定的下一步" } });
    await prisma.projectMember.create({ data: { projectId: 项目id, userId: 丙.id, inviteStatus: "JOINED" } });
    const { r: 组员回, 卡: 组员卡 } = await 出("propose_project_followup", { projectId: 项目id, content: "丙打了电话", 下一步: "丙想改", reason: "人说的" }, 丙);
    // 卡上不摆下一步：不能告诉模型「已填好」
    expect((组员回.data as { note: string }).note).toContain("这张卡不收下一步");
    expect((组员回.data as { note: string }).note).not.toContain("丙想改");
    expect(组员卡).toMatchObject({ kind: "project_followup", 组员记: true });
    expect(missingFields({ ...组员卡!, 下一步: "" } as Proposal)).toEqual([]);
    expect(await 确认({ ...组员卡!, 下一步: "" } as Proposal, 丙)).toMatchObject({ ok: true });
    expect(await prisma.followUp.count({ where: { ownerId: 丙.id } })).toBe(1);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 项目id } })).nextStepText).toBe("乙定的下一步");

    const 负责人卡 = (await 出("propose_project_followup", { projectId: 项目id, content: "乙打了电话", reason: "人说的" }, 乙)).卡;
    expect(负责人卡).not.toHaveProperty("组员记");
    expect(missingFields(负责人卡 as Proposal)).toEqual(["下一步计划"]);
  });
});

describe("解决卡点", () => {
  async function 一个处理中的卡点(handler: string) {
    const f = await 记项目沟通({ id: 乙.id, role: "SALES" }, 项目id, { type: "PHONE", content: "聊了", occurredAt: 北京日期(), 阶段: "线索", 明确回复: true });
    return prisma.entBlocker.create({
      data: {
        code: "BLK-20261101-001", title: "报价高", projectId: 项目id, followUpId: f.followUpId!, customerId: 客户id, phase: "线索", type: "中度卡点", impact: "短期不影响", obstacle: "价格", description: "报价高", dueDays: 3, dueAt: new Date(), creatorId: 乙.id, status: "处理中",
        claims: { create: { userId: handler } },
      },
    });
  }

  it("收卡：没写方案、结果算缺", () => {
    const r = 收("blocker_resolve", { targetId: "b1", targetName: "BLK" });
    expect(missingFields((r as { proposal: Proposal }).proposal)).toEqual(["解决方案", "解决结果"]);
  });

  it("唯一认领人确认：转给 完成卡点并收尾（我已完成），变已解决；不是认领人的确认一行不写", async () => {
    const k = await 一个处理中的卡点(乙.id);
    const { 卡 } = await 出("propose_blocker_resolve", { project: "云帆一期", reason: "人说解决了" });
    expect(卡).toMatchObject({ kind: "blocker_resolve", targetId: k.id });
    const 填好 = { ...卡!, solution: "降价 5%", result: "客户接受" } as 项目卡;

    const 拒 = await 确认(填好, 丙);
    expect(拒.ok).toBe(false);
    expect((await prisma.entBlocker.findUniqueOrThrow({ where: { id: k.id } })).status).toBe("处理中");

    const r = await 确认(填好, 乙);
    expect(r).toMatchObject({ ok: true });
    expect(卡点动作.完成卡点并收尾).toHaveBeenCalledWith(expect.objectContaining({ name: expect.any(String) }), k.id, { note: "客户接受", solution: "降价 5%", result: "客户接受" });
    expect((await prisma.entBlocker.findUniqueOrThrow({ where: { id: k.id } })).status).toBe("已解决");
  });
});

describe("解决卡点：方案 / 结果只有最后一个完成的人必填（11-01 定稿）", () => {
  it("收卡：最后一个 = false 不缺方案 / 结果；缺省按最后一个算", () => {
    const 不是 = 收("blocker_resolve", { targetId: "b1", targetName: "BLK", 最后一个: false });
    expect((不是 as { proposal: Proposal }).proposal).toMatchObject({ 最后一个: false });
    expect(missingFields((不是 as { proposal: Proposal }).proposal)).toEqual([]);
    // 模型乱填 true / 字符串：都不当「不是最后一个」
    for (const v of [true, "false", undefined]) {
      const r = 收("blocker_resolve", { targetId: "b1", targetName: "BLK", 最后一个: v });
      expect(missingFields((r as { proposal: Proposal }).proposal)).toEqual(["解决方案", "解决结果"]);
    }
  });

  it("两人认领：别人没完成时我的卡不要方案、点完成只记说明；别人完成了我的卡就要方案；旧卡被抢先时落库再挡一次", async () => {
    const f = await 记项目沟通({ id: 乙.id, role: "SALES" }, 项目id, { type: "PHONE", content: "聊了", occurredAt: 北京日期(), 阶段: "线索", 明确回复: true });
    const k = await prisma.entBlocker.create({
      data: {
        code: "BLK-20261101-002", title: "交期紧", projectId: 项目id, followUpId: f.followUpId!, customerId: 客户id, phase: "线索", type: "中度卡点", impact: "短期不影响", obstacle: "其他", description: "交期紧", dueDays: 3, dueAt: new Date(), creatorId: 乙.id, status: "处理中",
        claims: { create: [{ userId: 乙.id }, { userId: 丙.id }] },
      },
    });
    const { 卡: 早 } = await 出("propose_blocker_resolve", { project: "云帆一期", result: "催了工厂", reason: "人说他那份做完了" });
    expect(早).toMatchObject({ kind: "blocker_resolve", targetId: k.id, 最后一个: false });
    expect(missingFields(早!)).toEqual([]);

    // 另一位先点了完成：再出卡就是最后一个，方案 / 结果必填
    await prisma.entBlockerClaim.updateMany({ where: { blockerId: k.id, userId: 丙.id }, data: { done: true } });
    const { 卡: 晚 } = await 出("propose_blocker_resolve", { project: "云帆一期", reason: "人说解决了" });
    expect(晚).toMatchObject({ targetId: k.id });
    expect((晚 as { 最后一个?: boolean }).最后一个).not.toBe(false);
    expect(missingFields(晚!)).toEqual(["解决方案", "解决结果"]);

    // 早出的那张卡（当时不是最后一个）现在点确认：完成卡点按当时的人数再挡，不会空着方案就解决
    const 拒 = await 确认(早!, 乙);
    expect(拒.ok).toBe(false);
    expect((await prisma.entBlocker.findUniqueOrThrow({ where: { id: k.id } })).status).toBe("处理中");
    expect(await prisma.entBlockerClaim.findFirstOrThrow({ where: { blockerId: k.id, userId: 乙.id } })).toMatchObject({ done: false });

    expect(await 确认({ ...晚!, solution: "换了备选工厂", result: "按期交付" } as 项目卡, 乙)).toMatchObject({ ok: true });
    expect(await prisma.entBlocker.findUniqueOrThrow({ where: { id: k.id } })).toMatchObject({ status: "已解决", solution: "换了备选工厂", result: "按期交付" });
  });

  it("不是最后一个：点完成只写自己的处理说明，卡点还在处理中", async () => {
    const f = await 记项目沟通({ id: 乙.id, role: "SALES" }, 项目id, { type: "PHONE", content: "聊了", occurredAt: 北京日期(), 阶段: "线索", 明确回复: true });
    const k = await prisma.entBlocker.create({
      data: {
        code: "BLK-20261101-003", title: "样品没到", projectId: 项目id, followUpId: f.followUpId!, customerId: 客户id, phase: "线索", type: "轻度卡点", impact: "短期不影响", obstacle: "其他", description: "样品没到", dueDays: 3, dueAt: new Date(), creatorId: 乙.id, status: "处理中",
        claims: { create: [{ userId: 乙.id }, { userId: 丙.id }] },
      },
    });
    const { 卡 } = await 出("propose_blocker_resolve", { project: "云帆一期", reason: "人说他那份做完了" });
    expect(卡).toMatchObject({ targetId: k.id, 最后一个: false });
    expect(await 确认({ ...卡!, result: "已寄出" } as 项目卡, 乙)).toMatchObject({ ok: true });
    expect(await prisma.entBlockerClaim.findFirstOrThrow({ where: { blockerId: k.id, userId: 乙.id } })).toMatchObject({ done: true, note: "已寄出" });
    expect(await prisma.entBlocker.findUniqueOrThrow({ where: { id: k.id } })).toMatchObject({ status: "处理中", solution: null, result: null });
  });
});

describe("回款", () => {
  it("收卡：金额负数、日子看不懂拒；没金额算缺；新记的能撤，删的不能", () => {
    expect(收("payment_add", { targetId: 项目id, amount: -1, paidAt: "2026-11-01" })).toMatchObject({ ok: false });
    expect(收("payment_add", { targetId: 项目id, amount: 10, paidAt: "下周" })).toMatchObject({ ok: false });
    const r = 收("payment_add", { targetId: 项目id, targetName: "x", paidAt: "2026-11-01" });
    expect(missingFields((r as { proposal: Proposal }).proposal)).toEqual(["金额"]);
    expect(不可撤销("payment_add")).toBe(false);
    expect(不可撤销("payment_delete")).toBe(true);
  });

  it("负责人记一笔：转给 记回款，能从卡上撤销；同事确认一行不写", async () => {
    const { 卡 } = await 出("propose_payment_add", { project: "云帆一期", paidAt: "2026-11-01", amount: 5000, currency: "CNY", reason: "人说到账了" });
    expect(卡).toMatchObject({ kind: "payment_add", targetId: 项目id, amount: 5000 });

    expect((await 确认(卡!, 丙)).ok).toBe(false);
    expect(await prisma.entProjectPayment.count()).toBe(0);

    const r = await 确认(卡!, 乙);
    expect(r).toMatchObject({ ok: true, 撤销: { kind: "payment_add", projectId: 项目id } });
    expect(回款动作.记回款).toHaveBeenCalledWith(项目id, { paidAt: "2026-11-01", currency: "CNY", amount: 5000 });
    expect(await prisma.entProjectPayment.count()).toBe(1);
    expect(await undoProposal((r as unknown as { 撤销: never }).撤销)).toMatchObject({ ok: true });
    expect(await prisma.entProjectPayment.count()).toBe(0);
  });

  it("删一笔：转给 删回款；同事确认一行不删", async () => {
    const 笔 = await 库记回款({ id: 乙.id, role: "SALES" }, 项目id, { paidAt: "2026-10-20", currency: "CNY", amount: 800 });
    const { 卡 } = await 出("propose_payment_delete", { project: "云帆一期", amount: 800, reason: "人说记错了" });
    expect(卡).toMatchObject({ kind: "payment_delete", targetId: 笔.id });
    // 删了不能恢复：卡上先写日期、金额，项目名放后面（窄屏截也只截项目名；「删除」那格折行，11-20 审查）
    expect(卡!.targetName).toBe("2026-10-20 CNY 800 · 云帆一期");

    expect((await 确认(卡!, 丙)).ok).toBe(false);
    expect(await prisma.entProjectPayment.count()).toBe(1);

    expect(await 确认(卡!, 乙)).toMatchObject({ ok: true });
    expect(回款动作.删回款).toHaveBeenCalledWith(笔.id);
    expect(await prisma.entProjectPayment.count()).toBe(0);
  });

  it("按金额字串找要删的那笔（审查 11-20）：「0.08万」按万算；「800元」只找人民币那笔，「US$800」不拿同数目的人民币那笔", async () => {
    const 人民币 = await 库记回款({ id: 乙.id, role: "SALES" }, 项目id, { paidAt: "2026-10-20", currency: "CNY", amount: 800 });
    const 美元 = await 库记回款({ id: 乙.id, role: "SALES" }, 项目id, { paidAt: "2026-10-21", currency: "USD", amount: 800 });
    await 库记回款({ id: 乙.id, role: "SALES" }, 项目id, { paidAt: "2026-10-22", currency: "CNY", amount: 8000 });
    const { 卡: 两笔 } = await 出("propose_payment_delete", { project: "云帆一期", amount: "0.08万", reason: "人说记错了" });
    expect(两笔).toMatchObject({ kind: "payment_delete", targetId: "" });
    expect(两笔?.候选?.map((x) => x.id).sort()).toEqual([人民币.id, 美元.id].sort());
    const { 卡: 元 } = await 出("propose_payment_delete", { project: "云帆一期", amount: "800元", reason: "人说记错了" });
    expect(元).toMatchObject({ kind: "payment_delete", targetId: 人民币.id });
    const { 卡: 刀 } = await 出("propose_payment_delete", { project: "云帆一期", amount: "US$800", reason: "人说记错了" });
    expect(刀).toMatchObject({ kind: "payment_delete", targetId: 美元.id });
  });
});

describe("线索验证", () => {
  beforeEach(async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { node: "线索验证" } });
  });

  it("收卡：这一步判不了的拒；初判无效没原因算缺", () => {
    expect(收("lead_verify", { targetId: 项目id, 步: "初判", 判: "接受" })).toMatchObject({ ok: false });
    const r = 收("lead_verify", { targetId: 项目id, targetName: "x", 步: "初判", 判: "无效" });
    expect(missingFields((r as { proposal: Proposal }).proposal)).toEqual(["无效原因"]);
  });

  it("负责人初判无效：转给 线索初判Action；创建人是销售，初判即终判记无效线索；不归他判的人确认一行不写", async () => {
    const { 卡 } = await 出("propose_lead_verify", { project: "云帆一期", 判: "无效", 无效原因: "联系方式无效", 说明: "打了三次", reason: "人说是空号" });
    expect(卡).toMatchObject({ kind: "lead_verify", targetId: 项目id, 步: "初判", 判: "无效" });

    const 拒 = await 确认(卡!, 丙);
    expect(拒.ok).toBe(false);
    expect(await prisma.entLeadVerify.count()).toBe(0);

    const r = await 确认(卡!, 乙);
    expect(r).toMatchObject({ ok: true });
    expect(初判动作.线索初判Action).toHaveBeenLastCalledWith(项目id, "无效", expect.objectContaining({ invalidReason: "联系方式无效", verifyNote: "打了三次" }));
    expect(await prisma.entLeadVerify.findUnique({ where: { projectId: 项目id } })).toMatchObject({ verdict: "无效线索" });
  });
});

describe("联系人", () => {
  it("收卡：电话不让 AI 改；性别只认男女；姓名改空算缺", () => {
    expect(收("contact_update", { targetId: "c", 改: [{ field: "phone", value: "1" }] })).toMatchObject({ ok: false });
    expect(收("contact_update", { targetId: "c", 改: [{ field: "gender", value: "未知" }] })).toMatchObject({ ok: false });
    const r = 收("contact_update", { targetId: "c", targetName: "x", 改: [{ field: "name", value: "" }] });
    expect(missingFields((r as { proposal: Proposal }).proposal)).toEqual(["姓名"]);
  });

  it("负责人确认：转给 saveContact，职位改了、电话不动；看不到这位客户的同事确认一行不写", async () => {
    const 人 = await prisma.contact.create({ data: { name: "王经理", position: "采购", phone: "13700000001", customerId: 客户id } });
    const { 卡 } = await 出("propose_contact_update", { contact: "王经理", 改: [{ field: "position", value: "采购总监" }], reason: "人说升职了" });
    expect(卡).toMatchObject({ kind: "contact_update", targetId: 人.id, 现值: { position: "采购" } });

    expect((await 确认(卡!, 丙)).ok).toBe(false);
    expect(联系人动作.saveContact).not.toHaveBeenCalled();
    expect((await prisma.contact.findUniqueOrThrow({ where: { id: 人.id } })).position).toBe("采购");

    expect(await 确认(卡!, 乙)).toMatchObject({ ok: true });
    expect(联系人动作.saveContact).toHaveBeenCalledWith(expect.objectContaining({ id: 人.id, position: "采购总监", phone: "13700000001" }));
    expect(await prisma.contact.findUniqueOrThrow({ where: { id: 人.id } })).toMatchObject({ position: "采购总监", phone: "13700000001" });
  });

  it("真模型把键「改」写成 changes：照样出卡，确认前库里不动；两个都给以 改 为准", async () => {
    const 人 = await prisma.contact.create({ data: { name: "赵小测", customerId: 客户id, position: "采购" } });
    const { 卡 } = await 出("propose_contact_update", { contact: "赵小测", changes: [{ field: "职位", value: "采购经理" }], reason: "人说的" });
    expect(卡).toMatchObject({ kind: "contact_update", targetId: 人.id, 改: [{ field: "position", value: "采购经理" }] });
    expect((await prisma.contact.findUniqueOrThrow({ where: { id: 人.id } })).position).toBe("采购");
    const 都给 = await 出("propose_contact_update", { contact: "赵小测", 改: [{ field: "职位", value: "总监" }], changes: [{ field: "职位", value: "采购经理" }], reason: "人说的" });
    expect(都给.卡).toMatchObject({ 改: [{ field: "position", value: "总监" }] });
  });

  it("销管确认改下属客户的联系人：看得到但不能改，saveContact 拒、一行不写（11-18 审核 P0-1）", async () => {
    const 经 = await 造人("jing", "经理", "SALES");
    await prisma.entMember.create({ data: { userId: 经.id, bizRole: "sales_mgr" } });
    await prisma.entMember.update({ where: { userId: 乙.id }, data: { managerId: 经.id } });
    const 人 = await prisma.contact.create({ data: { name: "王经理", position: "采购", phone: "13700000001", customerId: 客户id } });
    const { 卡 } = await 出("propose_contact_update", { contact: "王经理", 改: [{ field: "position", value: "采购总监" }], reason: "人说升职了" });
    expect(卡).toMatchObject({ kind: "contact_update", targetId: 人.id });

    expect(await 确认(卡!, 经)).toMatchObject({ ok: false });
    expect((await prisma.contact.findUniqueOrThrow({ where: { id: 人.id } })).position).toBe("采购");
    expect(await prisma.auditLog.count({ where: { action: "ai_apply" } })).toBe(0);
  });
});

describe("删客户", () => {
  it("卡上写「删除」和名字，不可撤销", async () => {
    const { r, 卡 } = await 出("propose_customer_delete", { customer: "云帆科技", reason: "人说是重复的" });
    expect(r.summary).toContain("删除客户「云帆科技」");
    expect(卡).toMatchObject({ kind: "customer_delete", targetId: 客户id });
    expect(不可撤销("customer_delete")).toBe(true);
  });

  it("卡上带还没发出的录音条数（T-0889）", async () => {
    await prisma.entCoachRecording.create({ data: { projectId: 项目id, authorId: 乙.id, status: "待确认", sourceKind: "上传" } });
    const { 卡 } = await 出("propose_customer_delete", { customer: "云帆科技", reason: "人说是重复的" });
    expect(卡).toMatchObject({ kind: "customer_delete", 录音: 1 });
    await prisma.entCoachRecording.deleteMany({});
  });

  it("负责人本人确认：转给 deleteCustomers，进回收站；看不到的同事确认一行不删", async () => {
    const { 卡 } = await 出("propose_customer_delete", { customer: "云帆科技", reason: "人说是重复的" });

    expect((await 确认(卡!, 丙)).ok).toBe(false);
    expect(客户动作.deleteCustomers).not.toHaveBeenCalled();
    expect(await prisma.customer.count()).toBe(1);

    // V3.5.1：删除给负责人本人或系统管理员
    const r = await 确认(卡!, 乙);
    expect(r).toMatchObject({ ok: true });
    expect(客户动作.deleteCustomers).toHaveBeenCalledWith([客户id], undefined);
    expect(await prisma.customer.count()).toBe(0);
  });
});

/*
  11-20：首页 AI 记沟通卡（propose_project_followup）补上 #374 那层保护；两张卡的候选只列在推项目（P-沟通-03）；
  模型看到的候选和卡上的是同一份（工具返回里带候选清单，回答只许提这几个）。名字都是虚构的
*/
describe("记沟通卡：多个在推项目列候选、只列在推的、回话只提卡上的（11-20）", () => {
  const 沟通参 = { content: "电话聊了排期", 下一步: "下周再报价", reason: "人说的" };
  async function 一客两项() {
    const 客 = (await prisma.customer.create({ data: { name: "青禾", phone: "13900000009", salesOwnerId: 乙.id } })).id;
    const 甲项 = (await prisma.project.create({ data: { name: "青禾", customerId: 客, ownerId: 乙.id, creatorId: 乙.id, phase: "线索", node: "潜客培育" } })).id;
    const 乙项 = (await prisma.project.create({ data: { name: "青禾（2）", customerId: 客, ownerId: 乙.id, creatorId: 乙.id, phase: "线索", node: "潜客培育" } })).id;
    return { 客, 甲项, 乙项 };
  }

  it("客户名下两个在推项目、没点名：模型按项目名或 id 出记沟通卡，照样列候选、确认拦下；挑了才能确认", async () => {
    const { 甲项, 乙项 } = await 一客两项();
    const 话 = "给青禾记一下，电话聊了排期";
    for (const 指 of [{ project: "青禾（2）" }, { projectId: 乙项 }, { projectId: 甲项 }, { project: "青禾" }]) {
      const { r, 卡 } = await 出("propose_project_followup", { ...指, ...沟通参 }, 乙, 话);
      expect(卡).toMatchObject({ kind: "project_followup", targetId: "", 要卡点: false });
      expect(卡!.候选!.map((c) => c.id).sort()).toEqual([甲项, 乙项].sort());
      expect(missingFields(卡!)).toContain("选哪一个");
      expect((r.data as { note: string }).note).toContain("不要替人选");
      expect(await 确认(卡!, 乙)).toMatchObject({ ok: false, error: expect.stringContaining("选哪一个") });
    }
    expect(记沟通动作.记项目沟通Action).not.toHaveBeenCalled();
    const { 卡 } = await 出("propose_project_followup", { project: "青禾（2）", ...沟通参 }, 乙, 话);
    const c = 卡!.候选!.find((x) => x.id === 乙项)!;
    const 挑了 = { ...卡!, targetId: c.id, targetName: c.名, ...(c.补 ?? {}) } as 项目卡;
    expect(missingFields(挑了)).toEqual([]);
    expect(await 确认(挑了, 乙)).toMatchObject({ ok: true });
    expect(记沟通动作.记项目沟通Action).toHaveBeenCalledWith(乙项, expect.anything(), undefined);
  });

  it("点名了是哪个项目、或名下只有一个在推项目：直接出卡，不列候选", async () => {
    const { 乙项 } = await 一客两项();
    const { 卡 } = await 出("propose_project_followup", { projectId: 乙项, ...沟通参 }, 乙, "记在青禾（2）上");
    expect(卡).toMatchObject({ targetId: 乙项 });
    expect(卡!.候选 ?? []).toEqual([]);
    const 一个 = await 出("propose_project_followup", { project: "云帆科技", ...沟通参 }, 乙, "给云帆科技记一下");
    expect(一个.卡).toMatchObject({ targetId: 项目id });
    expect(一个.卡!.候选 ?? []).toEqual([]);
  });

  it("兄弟项目只算我能记的在推项目：已结束、在公海、进了回收站、我记不了（同事负责、我没进组）的不进候选", async () => {
    const { 客, 甲项 } = await 一客两项();
    // 把（2）结掉（丢单；交付结清的 11-25 起能记售后回访、进候选，见下一条）；另加一个公海里的、一个丙负责的
    await prisma.project.updateMany({ where: { customerId: 客, name: "青禾（2）" }, data: { result: "线索流失" } });
    await prisma.project.create({ data: { name: "青禾（公海）", customerId: 客, ownerId: 乙.id, creatorId: 乙.id, phase: "线索", node: "潜客培育", pooledAt: new Date() } });
    await prisma.project.create({ data: { name: "青禾（丙的）", customerId: 客, ownerId: 丙.id, creatorId: 丙.id, phase: "线索", node: "潜客培育" } });
    // 进了回收站的（软删）也不算
    await prisma.project.create({ data: { name: "青禾（删了）", customerId: 客, ownerId: 乙.id, creatorId: 乙.id, phase: "线索", node: "潜客培育", deletedAt: new Date() } });
    const { 卡 } = await 出("propose_project_followup", { projectId: 甲项, ...沟通参 }, 乙, "给青禾记一下");
    expect(卡).toMatchObject({ targetId: 甲项 });
    expect(卡!.候选 ?? []).toEqual([]);
  });

  it("让人挑的候选按「最近在跟」排：兄弟项目里最近有沟通的排在项目更新时间更晚但没沟通的前面（T-0668）", async () => {
    const 天 = 86_400_000;
    const 客行 = await prisma.customer.create({ data: { name: "近水", phone: "13900000029", salesOwnerId: 乙.id } });
    const 客 = 客行.id;
    const 前 = (n: number) => new Date(客行.createdAt.getTime() - n * 天); // 以刚建的客户时间为基准往前推，不单独取真实今天
    const 建 = (名: string, 更新前天: number) => prisma.project.create({ data: { name: 名, customerId: 客, ownerId: 乙.id, creatorId: 乙.id, phase: "线索", node: "潜客培育", updatedAt: 前(更新前天) } });
    const 一 = await 建("近水一期", 30);
    const 二 = await 建("近水二期", 20); // 项目更新早，但昨天刚跟过
    const 三 = await 建("近水三期", 2); // 项目更新最晚，没有沟通
    const 沟通 = await prisma.followUp.create({ data: { type: "PHONE", title: "", content: "昨天聊了", customerId: 客, ownerId: 乙.id, occurredAt: 前(1) } });
    await prisma.followUpProject.create({ data: { followUpId: 沟通.id, projectId: 二.id, node: "潜客培育" } });
    const { 卡 } = await 出("propose_project_followup", { projectId: 一.id, ...沟通参 }, 乙, "给近水记一下");
    // 模型自己挑了一期（人没点名）：兄弟里二（昨天跟过）→ 三（项目 2 天前更新）排在前，一（模型挑的）排第一；旧排法按项目更新时间是 三、二、一
    expect(卡!.候选!.map((c) => c.id)).toEqual([一.id, 二.id, 三.id]); // 旧排法（项目更新时间）兄弟顺序是 三、二
  });

  /** 以刚建的客户时间为基准往前推，不单独取真实今天 */
  async function 一客多项(名: string, 号: string) {
    const 客行 = await prisma.customer.create({ data: { name: 名, phone: 号, salesOwnerId: 乙.id } });
    const 前 = (n: number) => new Date(客行.createdAt.getTime() - n * 86_400_000);
    const 建 = async (项名: string, 更新前天: number, 跟过前天?: number, result?: string) => {
      const p = await prisma.project.create({ data: { name: 项名, customerId: 客行.id, ownerId: 乙.id, creatorId: 乙.id, phase: "线索", node: "潜客培育", updatedAt: 前(更新前天), ...(result ? { result } : {}) } });
      if (跟过前天 !== undefined) {
        const f = await prisma.followUp.create({ data: { type: "PHONE", title: "", content: `聊了${项名}`, customerId: 客行.id, ownerId: 乙.id, occurredAt: 前(跟过前天) } });
        await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: p.id, node: "潜客培育" } });
      }
      return p.id;
    };
    return 建;
  }

  it("按客户名找到几个项目：截断之前按最近在跟排，超过上限时最近在跟的不被项目更新时间挤掉（T-0668）", async () => {
    const 建 = await 一客多项("深湾", "13900000059");
    const 号们: string[] = [];
    for (let i = 1; i <= 11; i++) 号们.push(await 建(`深湾${i}号`, i));
    const 在跟 = await 建("深湾老项目", 300, 0.5); // 项目更新最早，半天前刚跟过
    const { 卡 } = await 出("propose_project_followup", { project: "深湾", ...沟通参 }, 乙, "给深湾记一下");
    expect(卡!.候选).toHaveLength(10);
    expect(卡!.候选![0].id).toBe(在跟);
    expect(卡!.候选![1].id).toBe(号们[0]);
  });

  it("加卡点：先筛能不能发再截 10 个，自己负责的不被更近在跟、但只是组员的项目挤掉；去掉的名字最多列 10 个（T-0711）", async () => {
    const 建 = await 一客多项("北岭", "13900000079");
    for (let i = 1; i <= 11; i++) {
      const id = await 建(`北岭${i}号`, i, i);
      await prisma.projectMember.create({ data: { projectId: id, userId: 丙.id, inviteStatus: "JOINED" } });
    }
    const 自己 = await 建("北岭老项目", 300);
    // 更新时间要一起写回去，不然改负责人会把它刷成最新、排到第一，挤不掉
    const { updatedAt } = await prisma.project.findUniqueOrThrow({ where: { id: 自己 }, select: { updatedAt: true } });
    await prisma.project.update({ where: { id: 自己 }, data: { ownerId: 丙.id, updatedAt } });
    const { r, 卡 } = await 出("propose_blocker_add", { project: "北岭", 卡点类型: "中度卡点", 阻碍原因: ["其他"], ...沟通参 }, 丙, "给北岭加个卡点");
    expect(卡?.候选?.map((c) => c.id), JSON.stringify(r.data)).toEqual([自己]);
    const note = (r.data as { note: string }).note;
    expect(note).toContain("另有 11 个项目你不能新建卡点");
    expect(note).toContain("北岭10号 等 11 个。");
    expect(note).not.toContain("北岭11号");
  });

  it("找到的都记不了：名字最多列 10 个，超出写「等 N 个」；刚好 10 个全列、不写「等」（T-0711）", async () => {
    const 经 = await 造人("jing2", "经理", "SALES");
    await prisma.entMember.create({ data: { userId: 经.id, bizRole: "sales_mgr" } });
    await prisma.entMember.update({ where: { userId: 乙.id }, data: { managerId: 经.id } });
    const 建 = await 一客多项("南屿", "13900000089");
    const 话 = async () => ((await 出("propose_project_followup", { project: "南屿", ...沟通参 }, 经)).r.data as { error: string }).error;
    for (let i = 1; i <= 10; i++) await 建(`南屿${i}号`, i);
    const 十 = await 话();
    expect(十.match(/南屿\d+号/g)).toHaveLength(10);
    expect(十).not.toContain(" 等 ");
    await 建("南屿11号", 11);
    const 十一 = await 话();
    expect(十一.match(/南屿\d+号/g)).toHaveLength(10);
    expect(十一).toContain(" 等 11 个）都记不了");
  });

  it("兄弟项目和按客户名找到的几个：在推的排在交付结清的前面再截（T-0668）；模型挑中的仍排第一", async () => {
    const 建 = await 一客多项("长汀", "13900000069");
    const 挑 = await 建("长汀一期", 40);
    for (let i = 1; i <= 9; i++) await 建(`长汀结清${i}`, 50 + i, i, "交付结清");
    const 推 = await 建("长汀二期", 30); // 没跟过，比每个结清的都旧
    for (const [指, 首] of [[{ projectId: 挑 }, [挑, 推]], [{ project: "长汀" }, [推, 挑]]] as const) {
      const { 卡 } = await 出("propose_project_followup", { ...指, ...沟通参 }, 乙, "给长汀记一下");
      expect(卡!.候选).toHaveLength(10);
      expect(卡!.候选!.slice(0, 2).map((c) => c.id)).toEqual(首);
    }
  });

  it("候选只列在推项目：已交付结清（更近改过）不排在前面；加卡点卡不列它，记沟通卡把它列成售后回访（11-25）", async () => {
    const 客 = (await prisma.customer.create({ data: { name: "远山", phone: "13900000019", salesOwnerId: 乙.id } })).id;
    const 推1 = (await prisma.project.create({ data: { name: "远山一期", customerId: 客, ownerId: 乙.id, creatorId: 乙.id, phase: "线索", node: "潜客培育" } })).id;
    const 推2 = (await prisma.project.create({ data: { name: "远山二期", customerId: 客, ownerId: 乙.id, creatorId: 乙.id, phase: "商机", node: "痛点挖掘" } })).id;
    // 最后改的是已结束那个（updatedAt 最新），原来按 updatedAt 排它在最前
    const 结清的 = (await prisma.project.create({ data: { name: "远山三期", customerId: 客, ownerId: 乙.id, creatorId: 乙.id, phase: "订单", node: "尾款结算", result: "交付结清" } })).id;
    for (const 工具 of ["propose_project_followup", "propose_blocker_add"]) {
      const 参 = 工具 === "propose_blocker_add" ? { ...沟通参, 卡点类型: "中度卡点", 阻碍原因: ["价格预算分歧"] } : 沟通参;
      const { r, 卡 } = await 出(工具, { project: "远山", ...参 }, 乙);
      // 记沟通卡：交付结清的「远山三期」我能记售后回访（项目负责人、客户不在公海），进候选、排在在推的后面也行，候选上明写 售后回访
      const 售后 = 工具 === "propose_project_followup";
      const 名们 = 售后 ? ["远山一期", "远山三期", "远山二期"] : ["远山一期", "远山二期"];
      expect(卡!.候选!.map((c) => c.id).sort()).toEqual((售后 ? [推1, 推2, 结清的] : [推1, 推2]).sort());
      if (售后) expect(Object.fromEntries(卡!.候选!.map((c) => [c.id, (c.补 as { 售后回访?: boolean }).售后回访]))).toEqual({ [推1]: false, [推2]: false, [结清的]: true });
      // 回话和卡对得上：返回里就是卡上那一份候选，并说只能提这几个
      const d = r.data as { note: string; 候选清单: string[] };
      expect(d.候选清单.map((x) => x.split("（")[0]).sort()).toEqual(名们);
      expect(d.note).toContain(`卡上的候选只有这 ${名们.length} 个`);
      expect(d.note).toContain("别的一概不提");
      if (!售后) expect(d.note).not.toContain("远山三期");
    }
    // 直接点名交付结清的：加卡点卡照旧说已结束；记沟通卡出一张售后回访卡（锁着标记、不要下一步）
    const 结 = await 出("propose_blocker_add", { project: "远山三期", ...沟通参, 卡点类型: "中度卡点", 阻碍原因: ["价格预算分歧"] }, 乙);
    expect(结.卡).toBeUndefined();
    expect((结.r.data as { error: string }).error).toBe("项目「远山三期」已结束或在公海，沟通只能记在还在推进的项目上（没结局、不在公海）；交付结清的不能加卡点，只能记售后回访（propose_project_followup）");
    const 访 = await 出("propose_project_followup", { project: "远山三期", ...沟通参 }, 乙, "给远山三期记一条售后回访");
    expect(访.卡).toMatchObject({ 售后回访: true });
    expect(missingFields({ ...(访.卡 as Extract<项目卡, { kind: "project_followup" }>), 下一步: "" })).toEqual([]);
  });

  it("只指向一个：返回里说回答只提它这一个", async () => {
    const { r } = await 出("propose_project_followup", { project: "云帆一期", ...沟通参 }, 乙);
    expect((r.data as { note: string }).note).toContain("回答里只说「云帆一期」这一个");
  });

  it("精确名字对上的项目都已结束：直接说已结束，不落到「包含」去模糊匹配别的在推项目（11-20 审查）", async () => {
    // 远山：已结束（丢单）的「远山三期」和在推的「远山三期扩建」同一位客户（交付结清的 11-25 起记沟通卡认成售后回访，见上一条）
    const 远 = (await prisma.customer.create({ data: { name: "远山", phone: "13900000029", salesOwnerId: 乙.id } })).id;
    await prisma.project.create({ data: { name: "远山三期", customerId: 远, ownerId: 乙.id, creatorId: 乙.id, phase: "订单", node: "尾款结算", result: "丢单" } });
    const 扩建 = (await prisma.project.create({ data: { name: "远山三期扩建", customerId: 远, ownerId: 乙.id, creatorId: 乙.id, phase: "线索", node: "潜客培育" } })).id;
    // 华东：名下全已结束；另一位客户「华东展具」有在推项目
    const 华 = (await prisma.customer.create({ data: { name: "华东", phone: "13900000039", salesOwnerId: 乙.id } })).id;
    await prisma.project.create({ data: { name: "华东一期", customerId: 华, ownerId: 乙.id, creatorId: 乙.id, phase: "线索", node: "潜客培育", result: "线索流失" } });
    const 展 = (await prisma.customer.create({ data: { name: "华东展具", phone: "13900000049", salesOwnerId: 乙.id } })).id;
    await prisma.project.create({ data: { name: "展具采购", customerId: 展, ownerId: 乙.id, creatorId: 乙.id, phase: "线索", node: "潜客培育" } });
    for (const 工具 of ["propose_project_followup", "propose_blocker_add"]) {
      const 参 = 工具 === "propose_blocker_add" ? { ...沟通参, 卡点类型: "中度卡点", 阻碍原因: ["价格预算分歧"] } : 沟通参;
      const 三期 = await 出(工具, { project: "远山三期", ...参 }, 乙, "给远山三期记一条沟通");
      expect(三期.卡).toBeUndefined();
      // 记沟通（企业版）补半句交付结清的可以记售后回访（11-25 复审 S4）；加卡点不说
      const 尾 = 工具 === "propose_project_followup" ? "；交付结清的可以记售后回访" : "";
      expect((三期.r.data as { error: string }).error).toBe(`项目「远山三期」已结束或在公海，沟通只能记在还在推进的项目上（没结局、不在公海）${尾}`);
      const 华东 = await 出(工具, { project: "华东", ...参 }, 乙, "给华东记一条沟通");
      expect(华东.卡).toBeUndefined();
      expect((华东.r.data as { error: string }).error).toBe(`项目「华东一期」已结束或在公海，沟通只能记在还在推进的项目上（没结局、不在公海）${尾}`);
    }
    // 精确一个都没对上，才去「包含」找（只找在推的）
    const 包含 = await 出("propose_project_followup", { project: "三期扩", ...沟通参 }, 乙, "给三期扩建记一条");
    expect(包含.卡).toMatchObject({ targetId: 扩建 });
  });

  it("名字直接对上的主候选也要我能记沟通（同兄弟项目一个口径）：上级看得到下属的项目，但记不了，不出卡 / 不进候选", async () => {
    const 经 = await 造人("jing", "经理", "SALES");
    await prisma.entMember.create({ data: { userId: 经.id, bizRole: "sales_mgr" } });
    await prisma.entMember.update({ where: { userId: 乙.id }, data: { managerId: 经.id } });
    // 只对上乙的项目：经理记不了，直接说
    const 单 = await 出("propose_project_followup", { project: "云帆一期", ...沟通参 }, 经);
    expect(单.卡).toBeUndefined();
    expect((单.r.data as { error: string }).error).toContain("只有项目负责人或项目组员能把沟通记到这个项目上");
    // 同名对上两个：乙的、经理自己的 → 只留经理自己的
    const 客 = (await prisma.customer.create({ data: { name: "松石", phone: "13900000059", salesOwnerId: 经.id } })).id;
    const 自己 = (await prisma.project.create({ data: { name: "松石改造", customerId: 客, ownerId: 经.id, creatorId: 经.id, phase: "线索", node: "潜客培育" } })).id;
    await prisma.project.create({ data: { name: "松石改造", customerId: 客户id, ownerId: 乙.id, creatorId: 乙.id, phase: "线索", node: "潜客培育" } });
    const 两 = await 出("propose_project_followup", { project: "松石改造", ...沟通参 }, 经);
    const ids = 两.卡!.targetId ? [两.卡!.targetId] : 两.卡!.候选!.map((c) => c.id);
    expect(ids).toEqual([自己]);
  });
});
