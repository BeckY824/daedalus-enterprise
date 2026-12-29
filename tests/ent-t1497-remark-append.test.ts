/**
 * T-1497 X³ 卡改备注：说加一句 / 没说清的接在旧备注后面，明说改成 / 清空的才整段换；回执和日志只列真写进库的格。
 * 从工具出卡走到确认落库；号码、名字都是编的。
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => mocks.user, requireUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache } from "@/lib/settings";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { resetDb } from "./reset";
import { 判备注写法, 理备注, 备注认回 } from "@/lib/agent/remark-append";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { TOOL_MAP, type ToolContext } from "@/lib/agent/tools";
import { applyProposal } from "@/app/(app)/dashboard/apply";
import type { Proposal } from "@/lib/agent/proposals";

type 改卡 = Extract<Proposal, { kind: "update_customer" }>;
let 甲: { id: string; name: string };
let 乙: { id: string; name: string };
let 客户: string;

async function 人(email: string, name: string, bizRole: string, role = "SALES") {
  const u = await prisma.user.create({ data: { email, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line: bizRole === "sales" ? "内贸" : null } });
  return { id: u.id, name: u.name };
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  忘掉企业版范围();
  await 人("boss@x", "老板", "director", "ADMIN");
  甲 = await 人("a@x", "销售甲", "sales");
  乙 = await 人("b@x", "销售乙", "sales");
  客户 = (await prisma.customer.create({ data: { name: "某某单位", phone: "", salesOwnerId: 甲.id, bizLine: "内贸", remark: "旧备注一句" } })).id;
  await 写能力开关("reason-write", true);
  mocks.user = { ...mocks.user, id: 甲.id, name: 甲.name };
});

const 库里 = async () => (await prisma.customer.findUniqueOrThrow({ where: { id: 客户 } })).remark;
const 设旧 = (remark: string | null) => prisma.customer.update({ where: { id: 客户 }, data: { remark } });
async function 调(工具: string, args: Record<string, unknown>, 问题?: string) {
  const ctx = { userId: 甲.id, userName: 甲.name, b: { customer: "客户", brief: "", statusLabels: {}, 术语: {}, projectMode: true } as never, recordOffset: 0, proposals: [], ...(问题 ? { 问题 } : {}) } as ToolContext;
  const r = await 以谁的身份(甲.id, () => TOOL_MAP.get(工具)!.run({ reason: "测", ...args }, ctx));
  return { r, 卡: ctx.proposals[0] };
}
const 改 = (changes: Record<string, string>, 问题?: string) => 调("propose_customer_update", { id: 客户, changes }, 问题);
const 确认 = (p: Proposal) => 以谁的身份(甲.id, () => applyProposal(p));
const 只备注 = (卡: Proposal): Proposal => ({ ...(卡 as 改卡), changes: (卡 as 改卡).changes.filter((c) => c.field === "remark") });

describe("T-1497 改备注", () => {
  it.each([
    { 名: "加一句、有旧的", 旧: "旧备注一句", 问: "备注加一句：下周来看样", 给: "下周来看样", 要: "旧备注一句\n下周来看样" },
    { 名: "加一句、旧的空", 旧: null, 问: "备注加一句：下周来看样", 给: "下周来看样", 要: "下周来看样" },
    { 名: "明说改成", 旧: "旧备注一句", 问: "把备注改成：下周来看样", 给: "下周来看样", 要: "下周来看样" },
    { 名: "明说清空", 旧: "旧备注一句", 问: "把备注清空", 给: "", 要: null },
    { 名: "没说清", 旧: "旧备注一句", 问: "备注：下周来看样", 给: "下周来看样", 要: "旧备注一句\n下周来看样" },
    { 名: "说的是客户想清空库存", 旧: "旧一：预算八万\n旧二：周三回访", 问: "备注一下客户想清空库存", 给: "客户想清空库存", 要: "旧一：预算八万\n旧二：周三回访\n客户想清空库存" },
    { 名: "说的是客户要改颜色", 旧: "旧备注一句", 问: "备注客户要把红色改成蓝色", 给: "客户要把红色改成蓝色", 要: "旧备注一句\n客户要把红色改成蓝色" },
    { 名: "说的是客户要换供应商", 旧: "旧备注一句", 问: "把客户要替换供应商记到备注", 给: "客户要替换供应商", 要: "旧备注一句\n客户要替换供应商" },
    { 名: "模型抄回旧的再加", 旧: "旧备注一句", 问: "备注补一句下周来看样", 给: "旧备注一句；下周来看样", 要: "旧备注一句\n下周来看样" },
  ])("$名：卡上看得见全文，确认后照卡写", async ({ 旧, 问, 给, 要 }) => {
    await 设旧(旧);
    const { r, 卡 } = await 改({ remark: 给 }, 问);
    expect(卡, r.summary).toBeTruthy();
    expect((卡 as 改卡).changes).toEqual([{ field: "remark", value: 要 ?? "" }]);
    expect(await 确认(卡)).toMatchObject({ ok: true });
    expect(await 库里()).toBe(要);
  });

  it("要加的那句旧备注里已有：只改备注的不出卡；还有别的项就只去掉备注", async () => {
    const 一 = await 改({ remark: "旧备注一句" }, "备注加一句：旧备注一句");
    expect(一.卡).toBeUndefined();
    expect(一.r.summary).toContain("已经有");
    const 二 = await 改({ remark: "旧备注一句", school: "编造单位" }, "备注加一句：旧备注一句");
    expect((二.卡 as 改卡).changes.map((c) => c.field)).toEqual(["school"]);
  });

  it("接上去超过上限：不出卡、不截旧字，说清放不下", async () => {
    await 设旧("旧".repeat(1990));
    const { r, 卡 } = await 改({ remark: "新".repeat(20) }, "备注加一句");
    expect(卡).toBeUndefined();
    expect(r.summary).toContain("放不下");
    expect(r.summary).toContain("1990");
  });

  it("出卡后别人改了备注：不写，两边都不丢", async () => {
    const { 卡 } = await 改({ remark: "新句" }, "备注加一句：新句");
    await 设旧("同事刚写的");
    expect((await 确认(卡)).ok).toBe(false);
    expect(await 库里()).toBe("同事刚写的");
  });

  it("换负责人加备注：备注写进，回执和日志只列备注；负责人不变", async () => {
    const { 卡 } = await 改({ salesOwnerName: 乙.name, remark: "新句" }, `把客户负责人改成${乙.name}，备注加一句：新句`);
    const r = await 确认(只备注(卡));
    expect(r).toMatchObject({ ok: true, 结果话: "改客户「某某单位」的备注" });
    expect(await prisma.customer.findUnique({ where: { id: 客户 } })).toMatchObject({ remark: "旧备注一句\n新句", salesOwnerId: 甲.id });
    const 志 = await prisma.auditLog.findFirstOrThrow({ where: { action: "ai_apply" } });
    expect(志.summary).toContain("备注");
    expect(志.summary).not.toContain("负责人");
  });

  it("交上来的格有一格和库里一样：回执、日志不列它；全都一样就不说已写入", async () => {
    await prisma.customer.update({ where: { id: 客户 }, data: { school: "原单位" } });
    const { 卡 } = await 改({ school: "原单位", remark: "新句" }, "备注加一句：新句");
    expect(await 确认(卡)).toMatchObject({ ok: true, 结果话: "改客户「某某单位」的备注" });
    expect((await prisma.auditLog.findFirstOrThrow({ where: { action: "ai_apply" } })).summary).not.toContain("、");
    const 二 = await 改({ school: "原单位" }, "再改一次");
    const r = await 确认(二.卡);
    expect(r.ok).toBe(false);
    expect(await prisma.auditLog.count({ where: { action: "ai_apply" } })).toBe(1);
  });

  it("交回来的备注带打码号：认回库里原号；认不回的拒，库里没有星号", async () => {
    await 设旧("采购电话 13900001234，周三回访");
    const { 卡 } = await 改({ remark: "新句" }, "备注加一句：新句");
    const 带码 = (v: string): Proposal => ({ ...(卡 as 改卡), changes: [{ field: "remark", value: v }] });
    expect((await 确认(带码("采购电话 137****9999，周三回访\n新句"))).ok).toBe(false);
    expect(await 库里()).toBe("采购电话 13900001234，周三回访");
    expect(await 确认(带码("采购电话 139****1234，周三回访\n新句"))).toMatchObject({ ok: true });
    expect(await 库里()).toBe("采购电话 13900001234，周三回访\n新句");
  });

  it("渠道卡的备注同样接在后面；卡上没带现值（渠道名是人改对的）也不盖掉", async () => {
    await prisma.channel.create({ data: { name: "编造渠道", remark: "渠道旧话", channelOwnerId: 甲.id } });
    const 读 = async () => (await prisma.channel.findFirstOrThrow({ where: { name: "编造渠道" } })).remark;
    const { r, 卡 } = await 调("propose_channel_update", { channelName: "编造渠道", remark: "新句" }, "给编造渠道备注加一句：新句");
    expect(卡, r.summary).toMatchObject({ remark: "渠道旧话\n新句" });
    // 渠道只有能管渠道的人写得进（按业务角色判）：换总监来确认
    const 总监 = await prisma.user.findUniqueOrThrow({ where: { email: "boss@x" } });
    mocks.user = { ...mocks.user, id: 总监.id, name: 总监.name, role: "ADMIN" };
    const 确认 = (p: Proposal) => 以谁的身份(总监.id, () => applyProposal(p));
    expect(await 确认(卡)).toMatchObject({ ok: true });
    expect(await 读()).toBe("渠道旧话\n新句");
    const { 现值: _无, ...没现值 } = { ...卡, id: "另一张", remark: "再一句" } as Proposal & { 现值?: unknown };
    expect(await 确认(没现值 as Proposal)).toMatchObject({ ok: true });
    expect(await 读()).toBe("渠道旧话\n新句\n再一句");
  });
});

describe("判备注写法：只看原话，拿不准按追加", () => {
  it.each([
    [undefined, "追加"], ["备注：下周来", "追加"], ["备注写客户要红色", "追加"], ["把负责人改成张三，备注加一句：改成红色", "追加"],
    ["把负责人改成张三备注写客户要红色", "追加"], ["不要删备注，补一句下周来", "追加"], ["备注加一句「备注改成大货」", "追加"],
    ["加一句备注：下周来", "追加"], ["备注改成下周来", "整段"], ["清空备注", "整段"], ["把备注删了，换成：下周来", "整段"],
    ["备注别加了改成下周来", "整段"], ["备注里的内容全部清空", "整段"], ["把备注里的红色改成蓝色", "局部"], ["删掉备注里的电话", "局部"],
    ["备注一下客户想清空库存", "追加"], ["备注客户要把红色改成蓝色", "追加"], ["把客户要替换供应商记到备注", "追加"], ["把客户删掉微信这事写进备注", "追加"],
    ["帮我备注客户已清空旧货", "追加"], ["给客户备注他把订单删了", "追加"], ["备注 客户想把交期改为月底", "追加"],
    ["他们包装换成纸盒的备注上", "追加"], ["备注要换成环保袋", "追加"], ["备注先改成小批量试单", "追加"], ["备注都改成走海运了", "追加"], ["客户送货单上的备注要改成英文", "追加"],
    ["清空编造公司的备注", "整段"], ["把备注直接改成下周来", "整段"], ["备注里周三那句改掉", "局部"],
  ] as const)("%s → %s", (话, 要) => expect(判备注写法(话)).toBe(要));
});

it("局部改只给了几个字：退回要整段；一个打码样子对上两个号：不猜", () => {
  const 现值 = { remark: "客户要红色大货，月底交，走海运" };
  expect(理备注("update_customer", { changes: { remark: "蓝色" } }, 现值, "把备注里的红色改成蓝色")).toHaveProperty("回");
  expect(理备注("update_customer", { changes: { remark: "客户要蓝色大货，月底交，走海运" } }, 现值, "把备注里的红色改成蓝色")).toEqual({ a: { changes: { remark: "客户要蓝色大货，月底交，走海运" } } });
  expect(备注认回("回访 139****1234", "甲 13900001234，乙 13911111234")).toBeNull();
  expect(备注认回("尺寸 5*8，**急**", "旧")).toBe("尺寸 5*8，**急**");
});
