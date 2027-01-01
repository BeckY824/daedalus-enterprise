/** T-1431：同一段聊天贴两次、转两次，出卡时提示已经记过（情况表） */
import { readFileSync } from "node:fs";
import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/headers", () => ({ cookies: async () => { throw new Error("请求已结束"); } }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));
vi.mock("@/lib/business", async (原) => ({ ...(await 原<object>()), getBusiness: async () => ({ ...(await import("@/lib/business-config")).DEFAULT_BUSINESS, projectMode: true }) }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { dayjs } from "@/lib/utils";
import { 代某人跑, type SessionUser } from "@/lib/auth";
import { 以谁的身份 } from "@/lib/enterprise/visibility";
import { applyProposal, undoProposal } from "@/app/(app)/dashboard/apply";
import { 记项目进程Action } from "@/app/(app)/projects/process-actions";
import { 拼文件 } from "@/lib/ask-files";
import { 带段号, 段号of, 飞书记过话 } from "@/lib/enterprise/chat-segment";
import { businessDayjs } from "@/lib/business-clock";

/** 编造的聊天 */
const 聊天 = "示例甲 09:12\n报价单收到了，下周三前给答复，手机 13900000001\n示例乙 09:15\n好的，我周三再问";
const 时 = 3600_000, 天 = 24 * 时;

let 甲: SessionUser, 乙: SessionUser, 客户 = "", 项目 = "";
const 人 = async (email: string, bizRole = "sales", managerId?: string): Promise<SessionUser> => {
  const u = await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(managerId ? { managerId } : {}) } });
  return { id: u.id, name: email, email, role: "SALES", title: "", avatar: null } as SessionUser;
};
beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  甲 = await 人("s1");
  乙 = await 人("s2");
  客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13900000002", salesOwnerId: 甲.id, contacts: { create: { name: "测试联系人", isPrimary: true } } } })).id;
  项目 = (await prisma.project.create({ data: { name: "项目一", customerId: 客户, ownerId: 甲.id, creatorId: 甲.id, phase: "商机", node: "明确需求" } })).id;
});

const 卡 = (id = "add_followup-1") => ({ id, kind: "add_followup" as const, customerId: 客户, customerName: "客户甲", projectId: 项目, type: "PHONE", title: "", content: "聊了报价单", reason: "r", occurredAt: dayjs().format("YYYY-MM-DD HH:mm") });
const 出 = (原话 = 聊天, 现在?: Date, 我 = 甲) => 代某人跑(我, () => 以谁的身份(我.id, async () => (await 带段号([卡()], 我.id, 原话, 现在))[0]));
let 卡数 = 0;
const 记 = (段号?: string, 再记?: boolean, 行纹?: string[]) => 代某人跑(甲, async () => { const r = await applyProposal(卡(), { 段号, 行纹, 再记, 卡号: `home:t:${++卡数}` }); if (!r.ok) console.log("错", r.error); return r; });
const 条数 = () => prisma.followUp.count({ where: { customerId: 客户 } });
const 记一条 = async () => { const c = await 出(); expect(await 记(c.段号, false, c.行纹)).toMatchObject({ ok: true }); };

describe("首页 X³ 出记沟通卡", () => {
  it("贴两次、第一张已确认：第二张带那句，直接确认不写，点「还是再记一条」才写", async () => {
    await 记一条();
    const 二 = await 出();
    expect(二.记过).toMatch(/^这段 (昨天 )?\d\d:\d\d 已经记过（客户甲）$/);
    expect(await 记(二.段号)).toMatchObject({ ok: false, 记过: true });
    expect(await 条数()).toBe(1);
    expect((await 记(二.段号, true)).ok).toBe(true);
    expect(await 条数()).toBe(2);
  });
  it("两张都没确认就出卡：第二张没有那句，先后确认不拦", async () => {
    const 一 = await 出(), 二 = await 出();
    expect(二.记过).toBeUndefined();
    expect((await 记(一.段号)).ok).toBe(true);
    expect(await 记(二.段号)).toMatchObject({ ok: false, 记过: true });
    expect(await 条数()).toBe(1);
  });
  it("撤销后再贴没有那句；沟通被删掉的也不算", async () => {
    const r = await 记((await 出()).段号);
    expect(r.ok && r.撤销 && (await 代某人跑(甲, () => undoProposal(r.撤销!))).ok).toBe(true);
    expect((await 出()).记过).toBeUndefined();
    await 记一条();
    await prisma.followUp.updateMany({ data: { deletedAt: businessDayjs().toDate() } });
    expect((await 出()).记过).toBeUndefined();
  });
  it("只多了空格换行算同一段；改了长句、短句不算；多贴一行还认得", async () => {
    await 记一条();
    expect((await 出(`  ${聊天.replace(/\n/g, "\n\n ")} `)).记过).toBeTruthy();
    expect((await 出(聊天.replace("周三", "周四"))).记过).toBeUndefined();
    expect((await 出(`${聊天}\n示例甲 09:20\n行`)).记过).toBeTruthy();
    expect(段号of("帮我记一下")).toBeUndefined();
    expect((await 出("帮我记一下")).段号).toBeUndefined();
  });
  it("同一句话带两份不同的文件不算同一段；带同一份才算", () => {
    const 带 = (text: string) => 段号of(拼文件(聊天, [{ name: "聊天.txt", text }]));
    expect(带("第一份")).not.toBe(带("第二份"));
    expect(带("第一份")).toBe(带("第一份"));
    // 接口里出卡用的就是连文件一起的那份
    expect(readFileSync("src/app/api/ai/stream/route.ts", "utf8")).toContain("带段号(名片 ?? r.proposals, user.id, 名片 ? undefined : 拼文件(question, files))");
  });
  it("同事贴同一段不提示", async () => {
    await 记一条();
    expect((await 出(聊天, undefined, 乙)).记过).toBeUndefined();
  });
  it("一段出两张卡互不提示；待办卡不带段号", async () => {
    const 们 = await 代某人跑(甲, () => 带段号([卡(), 卡("add_followup-2"), { id: "p", kind: "add_plan" }], 甲.id, 聊天));
    expect(们.map((c) => [!!c.段号, c.记过])).toEqual([[true, undefined], [true, undefined], [false, undefined]]);
  });
  it("客户已转走：只写时间", async () => {
    await 记一条();
    await prisma.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 乙.id } });
    await prisma.project.update({ where: { id: 项目 }, data: { ownerId: 乙.id, creatorId: 乙.id } });
    expect((await 出()).记过).toMatch(/^这段 (昨天 )?\d\d:\d\d 已经记过$/);
  });
  it("隔 25 小时不提示；隔天写昨天（假时钟）", async () => {
    await 记一条();
    expect((await 出(聊天, businessDayjs().add(25, "hour").toDate())).记过).toBeUndefined();
    const 零点 = businessDayjs().startOf("day").valueOf();
    await prisma.entAiCardOnce.updateMany({ data: { at: new Date(零点 - 时) } });
    expect((await 出(聊天, new Date(零点 + 时))).记过).toContain("这段 昨天 23:00 已经记过");
  });
  it("段号格式不对就丢掉，照常写成", async () => {
    expect((await 记("abc")).ok).toBe(true);
    expect((await 出()).记过).toBeUndefined();
  });
  it("卡上改记「项目进程」那条路也带段号", async () => {
    const 段号 = (await 出()).段号;
    const r = await 代某人跑(甲, () => 记项目进程Action(项目, { kind: "准备", content: "聊了报价单", 卡号: "home:p:1", 段号 }));
    if (!r.ok) console.log("错", r.error);
    expect(r.ok).toBe(true);
    expect((await 出()).记过).toContain("已经记过（客户甲）");
  });
});

describe("飞书转发", () => {
  const 发送人 = "ou_s1";
  let n = 0;
  const 行 = (followUpId?: string) => prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `seg${++n}`, senderExternalId: 发送人, rawContent: "{}", draftJson: JSON.stringify({ 文: 聊天 }), ...(followUpId ? { followUpId } : {}) } });
  const 已写 = async (ownerId: string) => {
    await prisma.customer.update({ where: { id: 客户 }, data: { salesOwnerId: ownerId } });
    await prisma.project.update({ where: { id: 项目 }, data: { ownerId, creatorId: ownerId } });
    const f = await prisma.followUp.create({ data: { customerId: 客户, ownerId: 甲.id, type: "WECHAT", title: "", content: "聊了报价单", occurredAt: businessDayjs().toDate() } });
    await 行(f.id);
    return (await 行()).id;
  };
  const 查 = (入站id: string, 现在?: Date) => 飞书记过话({ 入站id, 发送人, 我: 甲, 文: `${聊天}\n`, 现在 });
  it("同一段已写成：带那句；25 小时后不带", async () => {
    const id = await 已写(甲.id);
    expect(await 查(id)).toContain("已经记过（客户甲）");
    expect(await 查(id, businessDayjs().add(25, "hour").toDate())).toBeUndefined();
  });
  it("客户转给了不相干的同事：只写时间", async () => {
    expect(await 查(await 已写(乙.id))).toMatch(/已经记过$/);
  });
  it("客户在下属名下（本人是主管）：不是本人负责，只写时间", async () => {
    甲 = await 人("m1", "sales_mgr");
    const 下 = await 人("s3", "sales", 甲.id);
    expect(await 查(await 已写(下.id))).toMatch(/已经记过$/);
  });
});
