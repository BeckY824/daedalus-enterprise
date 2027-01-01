import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";

/** T-1259：财务板块关着时，关着办不了的财务消息不算要处理、不计红数，全部里照样在；再打开又算。素材编造 */
const 态 = vi.hoisted(() => ({ 开: false }));
const 身份 = vi.hoisted(() => ({ me: { id: "fo_u1", name: "甲", role: "MEMBER" } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => 身份.me }));
vi.mock("@/lib/project-core/finance-board/switch", async (原) => ({ ...(await 原<object>()), 财务板块开着: () => 态.开 }));

import { prisma } from "@/lib/prisma";
import { 读消息页, 读未读通知数 } from "@/app/(app)/notice-actions";
import { 数角标 } from "@/lib/enterprise/reminders-db";
import { 通知种类数 } from "@/lib/enterprise/notify";
import { 办不了条件 } from "@/lib/enterprise/finance-off";

const 旧 = process.env.CRM_ENTERPRISE;
const 清 = async () => { await prisma.entNotice.deleteMany({ where: { userId: "fo_u1" } }); await prisma.customer.deleteMany({ where: { id: "fo_c" } }); await prisma.user.deleteMany({ where: { id: "fo_u1" } }); };
const 建 = (id: string, dedupeKey: string, kind = "财务待办") => prisma.entNotice.create({ data: { id, userId: "fo_u1", dedupeKey, kind, title: "有一件事", body: "", feishuStatus: "没推" } });

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  await 清();
  await prisma.user.create({ data: { id: "fo_u1", name: "甲", email: "fo_u1@t.local", password: "x" } });
  await prisma.customer.create({ data: { id: "fo_c", name: "编造客户", phone: "", salesOwnerId: "fo_u1" } });
  await prisma.project.create({ data: { id: "fo_p", name: "编造项目", customerId: "fo_c", ownerId: "fo_u1", creatorId: "fo_u1" } });
  await prisma.entInvoiceRequest.create({ data: { id: "fo_i", projectId: "fo_p", title: "抬头", invoiceKind: "普票", amount: 1, currency: "CNY", byUserId: "fo_u1" } });
});
afterAll(async () => { await 清(); process.env.CRM_ENTERPRISE = 旧; });
beforeEach(async () => {
  态.开 = false;
  await prisma.entNotice.deleteMany({ where: { userId: "fo_u1" } });
  await 建("fo_ask", "invoice-ask:fo_i");
  await 建("fo_remind", "fin-remind:x", "财务提醒");
  await 建("fo_other", "owner-change:x", "分配");
});

const 三个红数 = async () => [await 读未读通知数(), (await 数角标("fo_u1", true)).通知未读, (await 通知种类数("fo_u1")).reduce((n, g) => n + g.未读, 0)];

describe("财务板块关着", () => {
  it("不计红数、不在未读里，全部里还看得到；不改库", async () => {
    const 页 = await 读消息页({ 看: "全部" });
    expect(页.行们.map((r) => r.id).sort()).toEqual(["fo_ask", "fo_other", "fo_remind"]);
    expect(页.现况.fo_ask).toEqual({ 态: "只看", 话: "财务板块已关" });
    expect(页.现况.fo_remind).toEqual({ 态: "只看", 话: "财务板块已关" });
    expect(页.要办).toHaveLength(0);
    expect(await 三个红数()).toEqual([1, 1, 1]);
    expect((await 读消息页({ 看: "未读" })).行们.map((r) => r.id)).toEqual(["fo_other"]);
    expect(await prisma.entNotice.count({ where: { id: { in: ["fo_ask", "fo_remind"] }, readAt: null } })).toBe(2);
  });
  it("「可以发货了，请叫车」关着时不计；告诉负责人的放行结果照计（T-1592）", async () => {
    await 建("fo_car", "ship-verdict:s1:1:岗");
    await 建("fo_res", "ship-verdict:s1:1");
    expect(await 三个红数()).toEqual([2, 2, 2]);
    expect((await 读消息页({ 看: "未读" })).行们.map((r) => r.id).sort()).toEqual(["fo_other", "fo_res"]);
  });
  it("同意后等传签好件的关着时不计，接手那条也是（传件要板块开着）", async () => {
    await 建("fo_sign", "contract-change:c1:已同意:1");
    await 建("fo_take", "contract-change:c2:已同意:1:接手");
    await 建("fo_no", "contract-change:c3:已拒绝:1");
    expect(await 三个红数()).toEqual([2, 2, 2]);
    expect((await 读消息页({ 看: "未读" })).行们.map((r) => r.id).sort()).toEqual(["fo_no", "fo_other"]);
  });
  it("客户退回、退回记错两种关着时也不计（T-1717）", async () => {
    await 建("fo_ret", "ship-returned:s1:1");
    await 建("fo_und", "ship-return-undone:s1:1");
    expect(await 三个红数()).toEqual([1, 1, 1]);
    expect((await 读消息页({ 看: "未读" })).行们.map((r) => r.id)).toEqual(["fo_other"]);
  });
  it("要排的名单空了：条件一条都不匹配，不是不限（空「或」套在 AND 里会被丢掉）", async () => {
    expect(办不了条件([])).toEqual({ id: { in: [] } });
    expect(await prisma.entNotice.count({ where: { AND: [{ userId: "fo_u1" }, 办不了条件([])!] } })).toBe(0);
  });

  it("再打开，没办完的又算要处理、计进红数", async () => {
    await 读消息页({ 看: "全部" });
    态.开 = true;
    const 页 = await 读消息页({ 看: "全部" });
    expect(页.现况.fo_ask).toEqual({ 态: "要办" });
    expect(页.要办.map((r) => r.id)).toEqual(["fo_ask"]);
    expect(await 三个红数()).toEqual([3, 3, 3]);
  });
});
