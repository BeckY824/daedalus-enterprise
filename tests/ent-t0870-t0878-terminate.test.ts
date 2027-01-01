/**
 * 终止线索的两个入口（首页 AI、页面）同一处判：
 *   T-0870 ① 停在潜客培育、正等复核的线索，AI 复核卡确认得了；没在等的不出卡、说清去哪做。② 终止改走判无效也查「商机阶段」字段权限。
 *   T-0878 选「其他」手打、AI 写的一句，和选项「销售自述客户终止、无沟通佐证」同一个意思的，一样要附件佐证。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "ADMIN", title: "" } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 规则 } from "@/lib/biz-core/rules";
import { 字段权限key } from "@/lib/biz-core/field-perm";
import { 企业字典 } from "@/lib/biz-core/dict";
import { 需附件的无效原因, 无效要附件话, 要附件佐证 } from "@/lib/biz-core/invalid-attach-texts";
import { TOOLS } from "@/lib/agent/tools";
import type { Proposal } from "@/lib/agent/proposals";
import { applyProposal } from "@/app/(app)/dashboard/apply";
import { 终止项目进程, 改项目节点 } from "@/app/(app)/projects/actions";
import { 线索初判Action, 市场复核Action } from "@/actions/project-verify-actions";
import { 标无效客户 } from "@/actions/pool-mark-actions";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

type 人 = { id: string; name: string; role: string };
const 刻 = new Date(1_000_000_000_000);
let 老板: 人, 乙: 人, 市场: 人;
let 客户id: string;
const 近似 = "销售自述客户终止，没有沟通佐证";

async function 造人(name: string, role: string, bizRole: string): Promise<人> {
  const u = await prisma.user.create({ data: { email: name, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, role };
}
const 作为 = <T,>(u: 人, fn: () => Promise<T>) => { mocks.user = { ...mocks.user, ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };
async function 出(name: string, args: Record<string, unknown>, me: 人) {
  const c = { userId: me.id, userName: me.name, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [] as Proposal[] };
  const r = await 作为(me, async () => TOOLS.find((t) => t.name === name)!.run(args, c as never));
  return { 卡: c.proposals[0] as Proposal | undefined, 话: JSON.stringify(r) };
}
const 确认 = (p: Proposal, me: 人) => 作为(me, () => applyProposal(p));
const 建 = async (名: string, data: Record<string, unknown> = {}) =>
  (await prisma.project.create({ data: { name: 名, customerId: 客户id, ownerId: 乙.id, creatorId: 市场.id, phase: "线索", node: "潜客培育", ...data } as never })).id;
const 等 = (projectId: string, pending: string) =>
  prisma.entLeadVerify.create({ data: { projectId, verdict: "初验无效", pending, invalidReason: 需附件的无效原因, verifiedById: 乙.id, verifiedAt: 刻 } });
const 项 = (id: string) => prisma.project.findUniqueOrThrow({ where: { id } });
const 验 = (projectId: string) => prisma.entLeadVerify.findUnique({ where: { projectId } });
async function 带附件的沟通() {
  const f = await prisma.followUp.create({ data: { type: "PHONE", title: "沟通", content: "聊了", customerId: 客户id, ownerId: 乙.id, occurredAt: 刻 } });
  await prisma.attachment.create({ data: { followUpId: f.id, name: "截图.jpg", mime: "image/jpeg", size: 10, sha256: "a".repeat(64) } });
}
async function 凭证(projectId: string) {
  const a = await prisma.attachment.create({ data: { name: "截图.jpg", mime: "image/jpeg", size: 10, sha256: "b".repeat(64), userId: 乙.id } });
  return (await prisma.entInvalidProof.create({ data: { customerId: 客户id, projectId, attachmentId: a.id, createdById: 乙.id } })).id;
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  老板 = await 造人("老板", "ADMIN", "director");
  乙 = await 造人("乙", "SALES", "sales");
  市场 = await 造人("市场甲", "SALES", "marketing_mgr");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await 企业字典("invalid");
  await prisma.entDictItem.create({ data: { kind: "invalid", name: 需附件的无效原因, sort: 99 } });
  客户id = (await prisma.customer.create({ data: { name: "云帆科技", phone: "13900000001", salesOwnerId: 乙.id } })).id;
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });

describe("T-0870 ① 停在潜客培育的线索，AI 复核卡", () => {
  it("等市场复核：出卡，确认得了，线索结束", async () => {
    const id = await 建("甲线索");
    await 等(id, "市场复核");
    const { 卡 } = await 出("propose_lead_verify", { project: "甲线索", 判: "无效", reason: "确认无效" }, 市场);
    expect(卡).toMatchObject({ kind: "lead_verify", 步: "市场复核", targetId: id });
    expect(await 确认(卡!, 市场)).toMatchObject({ ok: true });
    expect((await 项(id)).result).toBe("线索流失");
  });
  it("同名两条线索判无效：每个候选都带着写的理由，挑完就在「说明」格里（T-1853 审）", async () => {
    for (const _ of [1, 2]) await 等(await 建("丁线索"), "市场复核");
    const { 卡 } = await 出("propose_lead_verify", { project: "丁线索", 判: "无效", reason: "确认无效" }, 市场);
    const 候 = (卡 as unknown as { 候选: { 补?: unknown }[] }).候选;
    expect(候).toHaveLength(2);
    for (const c of 候) expect(c.补).toMatchObject({ 步: "市场复核", 说明: "确认无效" });
  });
  it("判无效卡：理由预填在「说明」格；清空再确认就说要写，线索不变；改一句再确认成（T-1853）", async () => {
    const id = await 建("丙线索");
    await 等(id, "市场复核");
    const { 卡 } = await 出("propose_lead_verify", { project: "丙线索", 判: "无效", reason: "确认无效" }, 市场);
    expect(卡).toMatchObject({ 说明: "确认无效" });
    expect(await 确认({ ...卡!, 说明: "  " } as Proposal, 市场)).toMatchObject({ ok: false, error: "请写一句判无效的理由" });
    expect((await 项(id)).result).toBeNull();
    expect(await 确认({ ...卡!, 说明: "改过的一句" } as Proposal, 市场)).toMatchObject({ ok: true });
  });
  it("看得到项目的管理员、等总管理终判：也出卡、确认得了", async () => {
    const id = await 建("乙线索");
    await 等(id, "总管理终判");
    const { 卡 } = await 出("propose_lead_verify", { project: "乙线索", 判: "有效", reason: "还能跟" }, 老板);
    expect(卡).toMatchObject({ 步: "总管理终判" });
    expect(await 确认(卡!, 老板)).toMatchObject({ ok: true });
    expect(await 验(id)).toMatchObject({ pending: "销售认领" });
  });
  it("没在等复核：不出卡，说清去项目详情判", async () => {
    await 建("丙线索");
    const { 卡, 话 } = await 出("propose_lead_verify", { project: "丙线索", 判: "无效", reason: "没戏" }, 乙);
    expect(卡).toBeUndefined();
    expect(话).toContain("请到项目详情判");
  });
  it("在等别人判：不给没权限的人出卡", async () => {
    const id = await 建("丁线索");
    await 等(id, "市场复核");
    const { 卡, 话 } = await 出("propose_lead_verify", { project: "丁线索", 判: "无效", reason: "没戏" }, 乙);
    expect(卡).toBeUndefined();
    expect(话).toContain("不归你判");
  });
});

describe("T-0870 ③ 先判能不能出卡、再截候选", () => {
  const 排 = (名: string, 序: number, data: Record<string, unknown> = {}) => 建(名, { updatedAt: new Date(刻.getTime() + 序 * 1000), ...data });
  it("12 条没在等的潜客培育排在前面：后面那条线索验证照样出卡", async () => {
    const id = await 排("云帆验证", 0, { node: "线索验证" });
    for (let i = 1; i <= 12; i++) await 排(`云帆潜${i}`, i);
    const { 卡 } = await 出("propose_lead_verify", { project: "云帆", 判: "有效", reason: "能跟" }, 乙);
    expect(卡).toMatchObject({ kind: "lead_verify", 步: "初判", targetId: id });
  });
  it("排在后面、正等我复核的潜客不丢", async () => {
    const id = await 排("云帆等复核", 0);
    await 等(id, "总管理终判");
    for (let i = 1; i <= 12; i++) await 排(`云帆潜${i}`, i);
    const { 卡 } = await 出("propose_lead_verify", { project: "云帆", 判: "无效", reason: "没戏" }, 老板);
    expect(卡).toMatchObject({ 步: "总管理终判", targetId: id });
  });
  it("前面 12 条都是等别人判的：我能判的那条仍在候选里，候选最多 10 个", async () => {
    const id = await 排("云帆等复核", 0);
    await 等(id, "总管理终判");
    for (let i = 1; i <= 12; i++) await 等(await 排(`云帆验${i}`, i, { node: "线索验证" }), "市场复核");
    const { 卡 } = await 出("propose_lead_verify", { project: "云帆", 判: "无效", reason: "没戏" }, 老板);
    const 候 = (卡 as unknown as { 候选: { id: string }[] }).候选;
    expect(候).toHaveLength(10);
    expect(候[0].id).toBe(id);
  });
});

describe("T-0870 ② 终止改走判无效也查「商机阶段」字段权限", () => {
  const 只能看 = async () => { await setSetting(规则.字段权限.key, true); await setSetting(字段权限key, { 商机阶段: { sales: "看", marketing_mgr: "看" } }); invalidateSettingsCache(); };
  it.each(["潜客培育", "线索验证"])("停在%s：页面终止、改进程、判无效、首页 AI 都拦，什么都不写", async (node) => {
    const id = await 建("甲线索", { node });
    const { 卡 } = await 出("propose_project_node", { project: "甲线索", 目标: "终止", 原因: "预算砍了", reason: "丢了" }, 乙);
    await 只能看();
    const 拦 = { ok: false, error: expect.stringContaining("你的角色不能改") };
    expect(await 作为(乙, () => 终止项目进程(id, { 无效原因: "预算不足" }))).toMatchObject(拦);
    expect(await 作为(乙, () => 改项目节点(id, { phase: "线索", node, result: "线索流失" } as never, { 无效原因: "预算不足" }))).toMatchObject(拦);
    expect(await 作为(乙, () => 线索初判Action(id, "无效", { invalidReason: "预算不足" }))).toMatchObject(拦);
    expect(await 确认(卡!, 乙)).toMatchObject(拦);
    expect((await 项(id)).result).toBeNull();
    expect(await 验(id)).toBeNull();
  });
  it("复核是审批，不查这一格：只能看的市场管理照旧能复核", async () => {
    const id = await 建("甲线索");
    await 等(id, "市场复核");
    await 只能看();
    expect(await 作为(市场, () => 市场复核Action(id, false, "信息不实"))).toMatchObject({ ok: true });
  });
});

describe("[P-线索-10] T-0878 手打和 AI 写的「无沟通佐证」一样要附件", () => {
  it("归一：空格、标点、近似写法都认；别的原因不认", () => {
    for (const s of [需附件的无效原因, `其他：${需附件的无效原因}`, "其他： 销售自述 客户终止,无沟通佐证。", 近似, "销售自述客户终止无佐证", "客户终止，暂无任何沟通凭证", "销售口述终止、缺少聊天证据", "销售自述客户终止，没有聊天记录", "客户终止，沟通佐证缺失", "销售自述\u200b客户终止、无沟\u3000通佐证"]) expect(要附件佐证(s), s).toBe(true);
    for (const s of ["客户终止", "联系方式无效", "预算不足", "其他：客户终止合作，有聊天截图佐证", "其他：客户终止，近期无沟通记录", "其他：项目终止，无预算", "", null, undefined]) expect(要附件佐证(s), String(s)).toBe(false);
  });
  it("写明有佐证的不拦；没佐证的几种常见写法都拦", () => {
    for (const s of ["客户终止合作，有聊天记录佐证，无后续需求", "客户终止采购，已上传凭证，暂无预算", "客户终止合作，沟通记录佐证，缺预算", "客户终止项目，凭证无误", "客户终止合作 有聊天记录佐证 无后续需求", "销售自述客户终止，已有沟通凭证；没有预算", "客户终止，暂无预算、凭证已上传"]) expect(要附件佐证(s), s).toBe(false);
    for (const s of ["无沟通佐证", "客户取消，无沟通佐证", "客户终止，没留下凭证", "客户终止，未留下任何凭证", "客户终止，无法佐证", "客户终止，沟通佐证：无", "客户终止，佐证缺失，预算不足", "客户终止，凭证没有提供", "客户终止，无“沟通”佐证", "客户终止，无沟通/聊天佐证", "客户终止（无佐证）"]) expect(要附件佐证(s), s).toBe(true);
  });
  it("逗号、句号、分号、换行断开：前一句没沟通、后一句写着佐证已传的不拦；顿号、斜杠才连着并列的词", () => {
    for (const s of ["客户无微信，佐证已传", "客户没有微信，佐证已传", "联系不上，无通话。证据已附", "客户没有聊天，凭证见附件", "客户需求不存在，未通话，凭证已传", "客户没有微信，凭证已上传", "客户无微信；佐证已传", "客户无微信,佐证已传", "客户无微信\n佐证已传", "客户无微信 佐证已传", "客户无微信、佐证已传", "联系不上，无通话（证据已附）", "客户终止，没有微信，佐证已传", "客户终止，暂无微信/凭证已附"]) expect(要附件佐证(s), s).toBe(false);
    for (const s of ["客户终止，无沟通、聊天佐证", "客户终止，无沟通/聊天/通话佐证", "销售自述客户终止、无沟通/佐证", "客户终止，没有聊天记录、佐证", "销售自述客户终止，没有 佐证", "客户终止，无法 佐证", "销售自述客户终止、无 沟 通 佐 证"]) expect(要附件佐证(s), s).toBe(true);
  });
  it("「没有凭证」倒过来说的、括号里插词的也拦", () => {
    for (const s of ["客户终止，凭证无法提供", "客户终止，凭证无从取得", "客户终止，佐证无人提供", "客户终止，佐证缺少", "客户终止，没有佐证", "客户终止，没有任何佐证", "客户终止，没有（任何）佐证", "客户终止，没有(聊天)佐证", "销售自述客户终止，没有、佐证", "客户终止，凭证无法提供，预算不足"]) expect(要附件佐证(s), s).toBe(true);
    for (const s of ["客户终止，凭证无误", "客户终止，凭证无法辨认真伪，已重传", "客户终止，佐证缺少盖章页，已补", "客户终止，佐证无需补充"]) expect(要附件佐证(s), s).toBe(false);
  });
  // 前两轮审查用过的句子：判法改动时一起重跑，不许按下葫芦起了瓢
  it("前两轮的正例反例照旧", () => {
    for (const s of ["客户终止，有佐证，没有后续", "客户终止，佐证齐全，缺预算", "客户终止，凭证有，合同没有", "客户终止，有沟通佐证", "客户终止，已补佐证:无误", "客户终止，沟通佐证无误", "客户没有预算，有沟通佐证", "客户无沟通意愿，凭证已传", "客户终止，无需佐证", "客户需求不存在，无沟通记录", "客户终止，有聊天佐证，无", "客户终止，已附证据。无法再联系", "客户自述无预算", "客户自述已停产", "客户终止，佐证已补，没有意向", "项目终止，客户缺乏有效资质证据", "客户终止，有聊天记录佐证", "客户终止，凭证已上传", "客户终止佐证无后续需求"]) expect(要附件佐证(s), s).toBe(false);
    for (const s of ["客户终止，佐证无。", "客户终止，证据无", "客户终止，凭证无", "客户终止，证据暂无", "客户终止，凭证暂无，后补", "客户终止，尚无佐证", "客户终止，无佐证，有电话", "客户终止，佐证缺", "客户终止，凭证缺，后补", "客户取消，无沟通佐证", "销售自述客户终止、无沟通的佐证", "客户终止，未留佐证", "客户终止，没留下凭证", "客户终止，佐证：无", "客户终止，无法佐证", "客户终止没法提供聊天佐证", "客户终止，未能提供佐证", "客户终止，无 “佐证”", "客户终止，佐证没有了", "客户终止，佐证没有拿到", "客户终止，凭证没有上传"]) expect(要附件佐证(s), s).toBe(true);
  });
  it("首页 AI：没附件拦下、说清到哪传；补了带附件的沟通就过", async () => {
    const id = await 建("甲线索");
    const { 卡 } = await 出("propose_project_node", { project: "甲线索", 目标: "终止", 原因: 近似, reason: "丢了" }, 乙);
    const r = await 确认(卡!, 乙);
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("上传客户终止凭证") });
    expect(await 验(id)).toBeNull();
    await 带附件的沟通();
    expect(await 确认(卡!, 乙)).toMatchObject({ ok: true });
    expect(await 验(id)).toMatchObject({ pending: "市场复核" });
  });
  it("页面选「其他」手打：没附件拦下；传了凭证就过，凭证挂上", async () => {
    const id = await 建("甲线索");
    const 原因 = `其他：${近似}`;
    expect(await 作为(乙, () => 终止项目进程(id, { 无效原因: 原因 }))).toEqual({ ok: false, error: 无效要附件话 });
    expect(await 作为(乙, () => 线索初判Action(id, "无效", { invalidReason: 原因 }))).toEqual({ ok: false, error: 无效要附件话 });
    const 证 = await 凭证(id);
    expect(await 作为(乙, () => 终止项目进程(id, { 无效原因: 原因, 凭证: 证 }))).toMatchObject({ ok: true });
    expect((await prisma.entInvalidProof.findUniqueOrThrow({ where: { id: 证 } })).usedAt).not.toBeNull();
  });
  it("不走判无效、直接结束的线索（线索推进）：只写一句的也拦", async () => {
    const id = await 建("甲线索", { node: "线索推进" });
    expect(await 作为(乙, () => 终止项目进程(id, { 备注: 近似 }))).toEqual({ ok: false, error: 无效要附件话 });
    expect(await 作为(乙, () => 改项目节点(id, { phase: "线索", node: "线索推进", result: "线索流失" } as never, { 备注: 近似 }))).toEqual({ ok: false, error: 无效要附件话 });
    expect((await 项(id)).result).toBeNull();
    expect(await 作为(乙, () => 终止项目进程(id, { 备注: "预算砍了" }))).toMatchObject({ ok: true });
  });
  it("公海标无效选「其他」手打：同样拦", async () => {
    await prisma.customerPool.create({ data: { customerId: 客户id, reason: "线索质量不达标" } as never });
    expect(await 作为(老板, () => 标无效客户([客户id], `其他：${近似}`))).toEqual({ ok: false, error: 无效要附件话 });
  });
  it("已经送出去等复核的不受影响：没附件也照常复核结束", async () => {
    const id = await 建("甲线索");
    await prisma.entLeadVerify.create({ data: { projectId: id, verdict: "初验无效", pending: "市场复核", invalidReason: `其他：${近似}`, verifiedById: 乙.id, verifiedAt: 刻 } });
    expect(await 作为(市场, () => 市场复核Action(id, false, "信息不实"))).toMatchObject({ ok: true });
    expect((await 项(id)).result).toBe("线索流失");
  });
});
