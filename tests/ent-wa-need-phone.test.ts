/**
 * 外贸记 WhatsApp 沟通要先有手机号（规则「WhatsApp要手机号」，默认关、人工打开）。号码、名字都是编造的
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "销售甲", email: "a@local", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京时刻 } from "./helpers/beijing-date";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { dayjs } from "@/lib/utils";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 规则, 默认开的规则 } from "@/lib/enterprise/rules-table";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 缺手机号话, 号算数, WhatsApp缺手机号 } from "@/lib/enterprise/wa-need-phone";
import { saveFollowUp, type FollowUpInput } from "@/app/(app)/customers/[id]/actions";
import { 记项目沟通 } from "@/lib/project/db";

const 真号 = "+447911123456";
let 我: string, 客户: string, 联系人: string, 外贸项目: string, 内贸项目: string;
const 开关 = async (v: boolean) => { await setSetting(规则.WhatsApp要手机号.key, v); invalidateSettingsCache(); };
const 此刻 = () => dayjs().format("YYYY-MM-DD HH:mm");
const 记 = (补: Partial<FollowUpInput> = {}) => saveFollowUp({
  customerId: 客户, projectId: 外贸项目, type: "WHATSAPP", method: "WhatsApp", content: "客户问了交期和包装方式，约好再报价", status: "已完成", occurredAt: 此刻(), ...补,
} as FollowUpInput);
const 项目上记 = (projectId: string, method = "WhatsApp") => 记项目沟通({ id: 我, role: "SALES" } as never, projectId,
  { type: method === "WhatsApp" ? "WHATSAPP" : "PHONE", method, content: "客户问了交期和包装方式，约好再报价", occurredAt: 此刻(), 阶段: "商机" } as never);
const 加号 = (kind: string, value: string, formatStatus = "ok") =>
  prisma.contactMethod.create({ data: { customerId: 客户, contactId: 联系人, kind, value, numberKey: value.replace(/^\+/, ""), formatStatus } });

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 忘掉企业版范围();
  await setSetting("business", { ...DEFAULT_BUSINESS, projectMode: true });
  我 = (await prisma.user.create({ data: { name: "销售甲", email: "a@local", title: "", password: "x", role: "SALES" } })).id;
  mocks.user = { ...mocks.user, id: 我 };
  await prisma.entMember.create({ data: { userId: 我, bizRole: "sales", line: "外贸" } });
  客户 = (await prisma.customer.create({ data: { name: "测试客户", phone: "", salesOwnerId: 我, channelOwnerId: 我 } })).id;
  联系人 = (await prisma.contact.create({ data: { name: "Test Person", customerId: 客户, isPrimary: true } })).id;
  const 建 = async (name: string, bizLine: string) => (await prisma.project.create({ data: { name, bizLine, customerId: 客户, ownerId: 我, creatorId: 我, phase: "商机", node: "明确需求" } })).id;
  外贸项目 = await 建("外贸项目", "外贸"); 内贸项目 = await 建("内贸项目", "内贸");
  忘掉企业版范围(); invalidateSettingsCache();
});

describe("外贸 WhatsApp 沟通要有手机号", () => {
  it("默认关；关着照存", async () => {
    expect(默认开的规则).not.toContain("WhatsApp要手机号");
    expect(await 记()).toMatchObject({ ok: true });
  });
  it("开着：客户页、项目页都拦，一条没写进去；内贸项目、别的方式不拦", async () => {
    await 开关(true);
    expect(await 记()).toMatchObject({ ok: false, error: 缺手机号话, 缺手机号: true });
    expect(await 项目上记(外贸项目)).toMatchObject({ ok: false, error: 缺手机号话, 缺手机号: true });
    expect(await prisma.followUp.count()).toBe(0);
    expect(await 记({ projectId: 内贸项目 })).toMatchObject({ ok: true });
    expect(await 记({ type: "PHONE", method: "手机通话" })).toMatchObject({ ok: true });
  });
  it("补了手机号就能存；用户名、格式不对的、删了的联系人不算", async () => {
    await 开关(true);
    await 加号("wa_username", "@test_person"); await 加号("phone", "12", "格式错误");
    expect(await 记()).toMatchObject({ ok: false, error: 缺手机号话 });
    await prisma.contact.create({ data: { name: "Gone", customerId: 客户, phone: 真号, deletedAt: 北京时刻("2001-01-03 11:00") } });
    expect(await 记()).toMatchObject({ ok: false, error: 缺手机号话 });
    await 加号("phone", 真号);
    expect(await 记()).toMatchObject({ ok: true });
    expect(await 项目上记(外贸项目)).toMatchObject({ ok: true });
  });
  it("老 phone 格、项目挂的别家联系人的号都算", async () => {
    await 开关(true);
    const 别家 = await prisma.customer.create({ data: { name: "别家", phone: "", salesOwnerId: 我, channelOwnerId: 我 } });
    const 人 = await prisma.contact.create({ data: { name: "Other", customerId: 别家.id, phone: 真号 } });
    expect(await 项目上记(外贸项目)).toMatchObject({ ok: false });
    await prisma.projectContact.create({ data: { projectId: 外贸项目, contactId: 人.id } });
    expect(await 项目上记(外贸项目)).toMatchObject({ ok: true });
  });
  it("编辑：原来就是 WhatsApp 的照改，别的方式改成 WhatsApp 才拦", async () => {
    const 旧 = await 记(), 电话 = await 记({ type: "PHONE", method: "手机通话", content: "电话里聊了付款方式和发货时间" });
    if (!旧.ok || !电话.ok) throw new Error("没建成");
    await 开关(true);
    // 改已有的照页面原样带回联系人（T-0727 起新记的自动挂上一位）
    expect(await 记({ id: 旧.id, contactId: 联系人, content: "客户改口要海运，等他确认数量" })).toMatchObject({ ok: true });
    expect(await 记({ id: 电话.id, contactId: 联系人 })).toMatchObject({ ok: false, error: 缺手机号话 });
    expect((await prisma.followUp.findUniqueOrThrow({ where: { id: 电话.id } })).method).toBe("手机通话");
  });
  it("没挂项目看记录人的线；要新建的项目看它自己的线、一起录的号算数", async () => {
    await 开关(true);
    const 沟通 = { type: "WHATSAPP", method: "WhatsApp" };
    expect(await WhatsApp缺手机号({ 沟通, 记录人: 我, customerId: 客户 })).toBe(缺手机号话);
    expect(await WhatsApp缺手机号({ 沟通, 记录人: 我, 新项目: { bizLine: "暂不分配", ownerId: 我 } })).toBeNull();
    expect(await WhatsApp缺手机号({ 沟通, 记录人: 我, 新项目: { bizLine: "外贸" }, 新号们: [{ 类型: "WhatsApp用户名", 值: "@test_person" }] })).toBe(缺手机号话);
    expect(await WhatsApp缺手机号({ 沟通, 记录人: 我, 新项目: { bizLine: "外贸" }, 新号们: [{ 类型: "手机号", 值: 真号 }] })).toBeNull();
    await prisma.entMember.update({ where: { userId: 我 }, data: { line: "内贸" } }); 忘掉企业版范围(); invalidateSettingsCache();
    expect(await WhatsApp缺手机号({ 沟通, 记录人: 我, customerId: 客户 })).toBeNull();
  });
  it("占位假号、用户名不算号；手机、座机算", () => {
    for (const v of ["", "11111111111", "13800000000", "@test_person"]) expect(号算数(v)).toBe(false);
    for (const v of [真号, "0755-26543217"]) expect(号算数(v)).toBe(true);
  });
});
