/** 恢复沟通说清下一步没带回；沟通上选过的联系人删掉后写「原联系人（已删除）」（T-1505）。数据都是编的 */
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "小王", email: "s1", role: "SALES", title: "", avatar: null }, 查坏: false }));
vi.mock("@/lib/biz-core/follow-next-step", async (原) => {
  const m = await 原<typeof import("@/lib/biz-core/follow-next-step")>();
  return { ...m, 恢复后下一步空着: async (id: string) => { if (mocks.查坏) throw new Error("库忙"); return m.恢复后下一步空着(id); } };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 删项目沟通 } from "@/app/(app)/projects/actions";
import { 记项目沟通Action } from "@/actions/project-followup-actions";
import { 恢复回收站 } from "@/app/(app)/settings/trash-actions";
import { 标已删联系人 } from "@/lib/enterprise/follow-contact-gone";
import { 北京日期 } from "./helpers/beijing-date";

let 老板: string, 销售: string, 客户: string, 项目: string;
const 话 = "项目的下一步没有带回，请重新填";
const 记 = async (x: Record<string, unknown> = {}) => {
  const r = await 记项目沟通Action(项目, { type: "PHONE", content: `聊了报价 ${Math.random()}`, occurredAt: `${北京日期(-1)} 10:00`, 阶段: "线索", 明确回复: true, 下一步: "发报价单", 下一步时间: `${北京日期(3)} 10:00`, ...x } as never);
  if (!r.ok || !r.followUpId) throw new Error(JSON.stringify(r));
  return r.followUpId;
};
const 当 = (id: string, role: string) => { mocks.user = { ...mocks.user, id, role }; };
const 恢复它 = async (id: string) => { 当(老板, "ADMIN"); const r = await 恢复回收站("FollowUp" as never, id); expect(r).toMatchObject({ ok: true }); return r as { 说明?: string }; };

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  const 人 = async (email: string, role: string, bizRole: string) => {
    const id = (await raw.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
    await raw.entMember.create({ data: { userId: id, bizRole } });
    return id;
  };
  老板 = await 人("boss", "ADMIN", "director");
  销售 = await 人("s1", "SALES", "sales_mgr");
  当(销售, "SALES");
  客户 = (await raw.customer.create({ data: { contacts: { create: { name: "王经理", isPrimary: true } }, name: "示例客户", phone: "", salesOwnerId: 销售 } })).id;
  项目 = (await raw.project.create({ data: { customerId: 客户, ownerId: 销售, creatorId: 销售, name: "示例项目", phase: "线索", node: "潜客培育" } })).id;
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await prisma.$disconnect(); });

it("删沟通时下一步一起清了、还空着：恢复时提示重新填，下一步照旧不带回", async () => {
  const id = await 记();
  expect(await 删项目沟通(项目, id)).toEqual({ ok: true });
  expect((await 恢复它(id)).说明).toContain(话);
  expect(await raw.project.findUniqueOrThrow({ where: { id: 项目 }, select: { nextStepText: true } })).toEqual({ nextStepText: null });
});
it("删了以后又填了新的下一步：不提示", async () => {
  const id = await 记();
  await 删项目沟通(项目, id);
  await raw.project.update({ where: { id: 项目 }, data: { nextStepText: "寄样品" } });
  expect((await 恢复它(id)).说明 ?? "").not.toContain(话);
});
it("没带走过下一步的沟通：不提示", async () => {
  const f = await raw.followUp.create({ data: { type: "PHONE", title: "", content: "聊了交期", customerId: 客户, ownerId: 销售, occurredAt: new Date(0), deletedAt: new Date(0) } });
  expect((await 恢复它(f.id)).说明 ?? "").not.toContain(话);
});
it("已经恢复了、只是查下一步出错：照样算恢复成功，不报没完成", async () => {
  const id = await 记();
  await 删项目沟通(项目, id);
  mocks.查坏 = true;
  try { expect((await 恢复它(id)).说明 ?? "").not.toContain(话); } finally { mocks.查坏 = false; }
  expect(await raw.followUp.findUnique({ where: { id }, select: { deletedAt: true } })).toEqual({ deletedAt: null });
});
it("联系人删了才标；没选过、还在的、彻底没了的不标；没有候选不查库", async () => {
  const 建 = async (删: boolean) => (await raw.contact.create({ data: { name: "李工", customerId: 客户, ...(删 ? { deletedAt: new Date(0) } : {}) } })).id;
  const 删了 = await 建(true), 在 = await 建(false);
  const 行 = [{ contactId: 删了, contactName: null }, { contactId: 在, contactName: null }, { contactId: null, contactName: null }, { contactId: "没有这位", contactName: null }];
  expect((await 标已删联系人<{ contactId: string | null; contactName: string | null; contactGone?: true }>(行)).map((r) => !!r.contactGone)).toEqual([true, false, false, false]);
  const 都有名 = [{ contactId: 删了, contactName: "李工" }];
  expect(await 标已删联系人(都有名)).toBe(都有名);
});
