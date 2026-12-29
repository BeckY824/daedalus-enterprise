/** T-1559：建客户以外的卡确认写成后，重开对话写「已写入」；撤销过、没确认的照旧「已失效」 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "小王", email: "s1", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/enterprise/view-as", async (原) => ({ ...(await 原<object>()), 正在切换视图: async () => false }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/business", async (原) => ({ ...(await 原<object>()), getBusiness: async () => ({ ...(await import("@/lib/business-config")).DEFAULT_BUSINESS, projectMode: true }) }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { dayjs } from "@/lib/utils";
import { applyProposal, undoProposal } from "@/app/(app)/dashboard/apply";
import { 记项目进程Action } from "@/app/(app)/projects/process-actions";
import { 读对话, 落一轮 } from "@/app/(app)/dashboard/threads";
import { 历史成屏 } from "@/lib/thread-history";
import { 记带卡 } from "@/lib/ai-card-refs";
import { recordAudit } from "@/lib/audit";

let 客户 = "", 项目 = "";
beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  mocks.user.id = (await prisma.user.create({ data: { email: "s1", name: "小王", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: mocks.user.id, bizRole: "sales" } });
  客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13800000001", salesOwnerId: mocks.user.id, contacts: { create: { name: "测试联系人", isPrimary: true } } } })).id;
  项目 = (await prisma.project.create({ data: { name: "项目一", customerId: 客户, ownerId: mocks.user.id, creatorId: mocks.user.id, phase: "商机", node: "明确需求" } })).id;
});

// 编号照线上：同一种卡每轮都叫 add_followup-1，只有卡号不重
const 沟通 = (卡号: string, content = "聊了报价方案") => ({ id: "add_followup-1", 卡号, kind: "add_followup" as const, customerId: 客户, customerName: "客户甲", projectId: 项目, type: "PHONE", title: "", content, occurredAt: dayjs().format("YYYY-MM-DD HH:mm"), reason: "测试" });
const 回款 = (卡号: string) => ({ id: "payment_add-1", 卡号, kind: "payment_add" as const, customerId: 客户, customerName: "客户甲", targetId: 项目, targetName: "项目一", paidAt: dayjs().format("YYYY-MM-DD"), currency: "CNY", amount: 1000, reason: "测试" });
const 存 = async (卡们: unknown[]) => (await 落一轮({ question: "记一下", answer: "好", refs: { records: [], customers: [], ...记带卡(卡们) } })).conversationId;
const 屏 = async (id: string) => { const a = 历史成屏((await 读对话(id))!.messages).jobs[0].value.answer!; return { 写: a.已写入, 失: a.卡已失效 }; };
const 点 = async (c: { 卡号: string }) => { const r = await applyProposal(c as never, { 卡号: c.卡号 }); if (!r.ok) throw new Error(r.error); return r; };
const 失效 = { 写: undefined, 失: true };
const 写成 = (种 = "沟通") => ({ 写: [{ 话: `${种}已写入`, href: `/projects/${项目}` }], 失: undefined });

describe("T-1559 重开对话认已写入", () => {
  it("没确认是已失效；确认后已写入带查看；撤销后回到已失效；重写又是已写入", async () => {
    const c = 沟通("a1"), id = await 存([c]);
    expect(await 屏(id)).toEqual(失效);
    const r = await 点(c);
    expect(await 屏(id)).toEqual(写成());
    expect((await undoProposal(r.撤销!)).ok).toBe(true);
    expect(await 屏(id)).toEqual(失效);
    await 点(c);
    expect(await 屏(id)).toEqual(写成());
  });
  it("落库之前就确认了也认得出；回款卡同样；撤了回款不再说已写入", async () => {
    await prisma.project.update({ where: { id: 项目 }, data: { amount: 100000 } });
    const c = 回款("b1"), r = await 点(c), id = await 存([c]);
    expect(await 屏(id)).toEqual(写成("回款"));
    expect((await undoProposal(r.撤销!)).ok).toBe(true);
    expect(await 屏(id)).toEqual(失效);
  });
  it("两张确认一张：两行都有；同编号的上一轮卡不串", async () => {
    const id = await 存([沟通("c1"), 沟通("c2", "聊了交期")]), 另 = await 存([沟通("c3", "聊了样品")]);
    await 点(沟通("c1"));
    expect(await 屏(id)).toEqual({ ...写成(), 失: true });
    expect(await 屏(另)).toEqual(失效);
  });
  it("客户后来删了：不带查看；别人的留痕不认；老对话没记卡号照旧", async () => {
    const id = await 存([沟通("d1")]);
    await 点(沟通("d1"));
    await prisma.customer.updateMany({ data: { deletedAt: dayjs().toDate() } });
    expect((await 屏(id)).写?.[0].href).toBeUndefined();
    expect((await 屏(id)).写).toHaveLength(1);
    await recordAudit({ user: { id: "别人", name: "别人" }, action: "ai_apply", entity: "Ai", entityId: "set_status", summary: "x", detail: { 卡号: "d2" } });
    expect(await 屏(await 存([沟通("d2")]))).toEqual(失效);
    expect(await 屏((await 落一轮({ question: "记", answer: "好", refs: { 带卡: true } })).conversationId)).toEqual(失效);
  });
  it("没有记号的卡只凭留痕认；补画像逐项退了一部分仍算写入，全退了才不算", async () => {
    const 记 = (action: string, detail: object) => recordAudit({ user: mocks.user, action, entity: "Ai", entityId: "project_profile", summary: "x", detail });
    const id = await 存([{ kind: "project_profile", 卡号: "e1" }]);
    await 记("ai_apply", { 卡号: "e1", 撤: "号1", targetId: 项目 });
    await 记("ai_undo", { 号: "号1" });
    expect(await 屏(id)).toEqual(写成("项目资料"));
    await 记("ai_undo", { 号: "号1", 全退: true });
    expect(await 屏(id)).toEqual(失效);
  });
  it("删客户只提了申请的照实写；直接删的写已写入", async () => {
    const 记 = (卡号: string, 多: object) => recordAudit({ user: mocks.user, action: "ai_apply", entity: "Ai", entityId: "customer_delete", summary: "x", detail: { 卡号, ...多 } });
    const id = await 存([{ kind: "customer_delete", 卡号: "f1" }, { kind: "customer_delete", 卡号: "f2" }]);
    await 记("f1", { 删除只是申请: true }); await 记("f2", {});
    expect((await 屏(id)).写?.map((x) => x.话)).toEqual(["已申请删客户，等系统管理员同意", "删客户已写入"]);
  });
  it("两次改成同一个值：撤第二次，第一次照旧算写入", async () => {
    const 记 = (action: string, detail: object) => recordAudit({ user: mocks.user, action, entity: "Ai", entityId: "set_status", summary: "x", detail });
    const 甲 = await 存([{ kind: "set_status", 卡号: "g1" }]), 乙 = await 存([{ kind: "set_status", 卡号: "g2" }]);
    await 记("ai_apply", { 卡号: "g1", 撤: "客:followStatus:X" });
    const 号 = await 记("ai_apply", { 卡号: "g2", 撤: "客:followStatus:X" });
    await 记("ai_undo", { 撤: 号 });
    expect((await 屏(甲)).写?.[0].话).toBe("状态已写入");
    expect(await 屏(乙)).toEqual(失效);
  });
});
