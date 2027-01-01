/** T-1674 甲：同一段聊天传两次只记一次（情况表逐行） */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/headers", () => ({ cookies: async () => { throw new Error("请求已结束"); } }));
const 版 = vi.hoisted(() => ({ 企: true }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => 版.企 }));
vi.mock("@/lib/business", async (原) => ({ ...(await 原<object>()), getBusiness: async () => ({ ...(await import("@/lib/business-config")).DEFAULT_BUSINESS, projectMode: true }) }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { dayjs } from "@/lib/utils";
import { 代某人跑, type SessionUser } from "@/lib/auth";
import { 以谁的身份 } from "@/lib/enterprise/visibility";
import { applyProposal, undoProposal } from "@/app/(app)/dashboard/apply";
import { 记项目进程Action } from "@/app/(app)/projects/process-actions";
import { 带段号, 行纹of, 认段料 } from "@/lib/enterprise/chat-segment";

/** 编造的聊天 */
const 聊天 = "示例甲 09:12\n报价单收到了，下周三前给答复，手机 13900000001\n示例乙 09:15\n好的，我周三再问";
const 现在 = new Date(1_700_020_000_000);

let 甲: SessionUser, 乙: SessionUser, 客户 = "", 项目 = "";
const 人 = async (email: string, bizRole = "sales", managerId?: string): Promise<SessionUser> => {
  const u = await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(managerId ? { managerId } : {}) } });
  return { id: u.id, name: email, email, role: "SALES", title: "", avatar: null } as SessionUser;
};
beforeEach(async () => {
  版.企 = true;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  await resetDb();
  invalidateSettingsCache();
  甲 = await 人("s1");
  乙 = await 人("s2");
  客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13900000002", salesOwnerId: 甲.id, contacts: { create: { name: "测试联系人", isPrimary: true } } } })).id;
  项目 = (await prisma.project.create({ data: { name: "项目一", customerId: 客户, ownerId: 甲.id, creatorId: 甲.id, phase: "商机", node: "明确需求" } })).id;
});

const 卡 = (id = "add_followup-1") => ({ id, kind: "add_followup" as const, customerId: 客户, customerName: "客户甲", projectId: 项目, type: "PHONE", title: "", content: "聊了报价单", reason: "r", occurredAt: "" });
afterEach(() => { vi.useRealTimers(); });
const 出 = (原话 = 聊天, 我 = 甲) => 代某人跑(我, () => 以谁的身份(我.id, async () => (await 带段号([卡()], 我.id, 原话))[0]));
type 出的 = Awaited<ReturnType<typeof 出>>;
let 卡数 = 0;
const 记 = (c: 出的, 再记?: boolean) => 代某人跑(甲, () => applyProposal(卡(), { 段号: c.段号, 行纹: c.行纹, 段批: c.段批, 再记, 卡号: `home:n:${++卡数}` }));
const 条数 = () => prisma.followUp.count({ where: { customerId: 客户 } });
const 三句 = "\n示例甲 09:20\n另外合同模板也发我一份\n示例乙 09:21";
const 挡 = { ok: false, 记过: true };

describe("同一段聊天只记一次", () => {
  it("一字不差贴两次都确认：只一条；第二次回那句，点「还是再记一条」记第二条", async () => {
    const 一 = await 出(), 二 = await 出();
    expect((await 记(一)).ok).toBe(true);
    const r = await 记(二);
    expect(r).toMatchObject(挡);
    expect(!r.ok && r.error).toMatch(/^这段 \d\d:\d\d 已经记过（客户甲）$/);
    expect(await 条数()).toBe(1);
    expect((await 记(二, true)).ok).toBe(true);
    expect(await 条数()).toBe(2);
  });
  it("第二次多带三句：认出大半记过，写明多出几行", async () => {
    await 记(await 出());
    const 二 = await 出(聊天 + 三句);
    expect(二.记过).toMatch(/^这段大半在 \d\d:\d\d 已经记过（客户甲），多出 3 行$/);
    expect(await 记(二)).toMatchObject({ ...挡, error: 二.记过 });
    expect(await 条数()).toBe(1);
  });
  it("只有寒暄行相同的两段不算同一段", async () => {
    const 寒暄 = "示例甲：您好在吗\n示例乙：您好我在的\n";
    await 记(await 出(`${寒暄}样品已经寄出去了请查收\n快递单号稍后发给您看`));
    const 二 = await 出(`${寒暄}下个月的排产计划能否提前\n工厂那边需要两周确认`);
    expect(二.记过).toBeUndefined();
    expect((await 记(二)).ok).toBe(true);
  });
  it("前一条撤销了、删掉了：照常记", async () => {
    const r = await 记(await 出());
    await 代某人跑(甲, () => undoProposal((r as { 撤销: Parameters<typeof undoProposal>[0] }).撤销));
    expect((await 记(await 出())).ok).toBe(true);
    await prisma.followUp.updateMany({ data: { deletedAt: new Date() } });
    expect((await 记(await 出())).ok).toBe(true);
  });
  it("别人记过同一段：不提示", async () => {
    await 记(await 出());
    expect((await 出(聊天, 乙)).记过).toBeUndefined();
  });
  it("行纹缺了或伪造：丢掉不报错，只认段号", async () => {
    expect(认段料({ 段号: "x", 行纹: ["zz"], 段批: 1 })).toEqual({});
    expect(认段料({ 行纹: Array(201).fill("0".repeat(12)) }).行纹).toBeUndefined();
    await 记(await 出());
    const 二 = await 出();
    expect(await 记({ ...二, 行纹: ["伪造"] })).toMatchObject(挡);
    const 多 = await 出(聊天 + 三句);
    expect((await 记({ ...多, 行纹: undefined })).ok).toBe(true);
  });
  it("同一次出的两张卡先后确认都写", async () => {
    const 们 = await 代某人跑(甲, () => 带段号([卡(), 卡("add_followup-2")], 甲.id, 聊天));
    expect((await 记(们[0])).ok && (await 记(们[1])).ok).toBe(true);
    expect(await 条数()).toBe(2);
  });
  it("两张卡同时确认：只写一条", async () => {
    const 一 = await 出(), 二 = await 出();
    await Promise.all([记(一), 记(二)]);
    expect(await 条数()).toBe(1);
  });
  it("项目页那种卡和卡上「记成进程」也挡，带「再记」才写", async () => {
    await 记(await 出());
    const c = await 出();
    const 项目卡 = { id: "project_followup-1", kind: "project_followup" as const, projectId: 项目, projectName: "项目一", customerId: 客户, type: "PHONE", content: "聊了报价单", reason: "r", occurredAt: "" };
    expect(await 代某人跑(甲, () => applyProposal(项目卡 as never, { 段号: c.段号, 行纹: c.行纹, 卡号: "proj:n:1" }))).toMatchObject(挡);
    const 进程 = (再记?: boolean) => 代某人跑(甲, () => 记项目进程Action(项目, { kind: "准备", content: "聊了报价单", 卡号: "home:p:9", 段号: c.段号, 行纹: c.行纹, 再记 }));
    expect(await 进程()).toMatchObject(挡);
    expect(await prisma.entProjectNote.count()).toBe(0);
    expect((await 进程(true)).ok).toBe(true);
  });
  it("不是企业版：不带行纹，确认不挡", async () => {
    await 记(await 出());
    版.企 = false;
    const 二 = await 出();
    expect(二.行纹).toBeUndefined();
    expect((await 记(二)).ok).toBe(true);
  });
  it("行纹：短行不要、去重、最多 200 行", () => {
    expect(行纹of("好的\n收到了收到了啊\n收到了 收到了啊")).toHaveLength(1);
    expect(行纹of(Array.from({ length: 300 }, (_, i) => `这是第 ${i} 行聊天内容`).join("\n"))).toHaveLength(200);
  });
});
