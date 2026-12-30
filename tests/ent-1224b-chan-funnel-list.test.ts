/**
 * T-1096 渠道漏斗的商机数、订单数点开看名单：名单和看板数的是同一批项目，行数 = 数（全都看得到时）；
 * 只列看的人在项目列表 / 公海页看得到的；时间段、待认领同看板。
 */
import { 北京日 } from "./helpers/beijing-date";
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "a@x", role: "ADMIN", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 读看板底数 } from "@/packs/channels/lib/channel-dash-db";
import { 读漏斗名单 } from "@/packs/channels/lib/channel-funnel-list";
import { 自定义 } from "@/packs/channels/lib/channel-dash";

/** 固定时钟：从纪元起算的某一天 */
const 第几天 = (偏: number): Date => new Date((12_000 + 偏) * 86_400_000 + 4 * 3_600_000);
const 今 = 第几天(100);

type 人 = { id: string; name: string; role: string };
let 老板: 人, 销售: 人, 别人: 人;
let 渠道: string;

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  const 建人 = async (email: string, name: string, role: string, bizRole: string): Promise<人> => {
    const id = (await prisma.user.create({ data: { email, name, title: "", role, password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole } });
    return { id, name, role };
  };
  老板 = await 建人("boss", "老板", "ADMIN", "director");
  销售 = await 建人("s1", "销售甲", "SALES", "sales");
  别人 = await 建人("s2", "销售乙", "SALES", "sales");
  渠道 = (await prisma.channel.create({ data: { name: "渠道甲", channelOwnerId: 老板.id } })).id;
  const 建 = async (名: string, 主: 人, 阶段: string, 节点天: [string, number][]) => {
    const c = await prisma.customer.create({ data: { name: `${名}客户`, phone: "", salesOwnerId: 主.id } });
    await prisma.project.create({
      data: {
        name: 名, customerId: c.id, channelId: 渠道, ownerId: 主.id, creatorId: 主.id, phase: 阶段, createdAt: 第几天(节点天[0][1]),
        logs: { create: 节点天.map(([toPhase, 天], i) => ({ kind: "node", toNode: toPhase, fromPhase: i ? 节点天[i - 1][0] : null, toPhase, at: 第几天(天), userId: 主.id })) },
      },
    });
  };
  await 建("甲的商机", 销售, "商机", [["线索", 1], ["商机", 2]]);
  await 建("甲的订单", 销售, "订单", [["线索", 1], ["商机", 3], ["订单", 4]]);
  await 建("乙的商机", 别人, "商机", [["线索", 1], ["商机", 5]]);
  await 建("甲的线索", 销售, "线索", [["线索", 1]]);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => { await prisma.$disconnect(); });

async function 看(谁: 人, 层: "商机" | "订单", 段?: { from: string; to: string }) {
  mocks.user = { ...mocks.user, id: 谁.id, name: 谁.name, role: 谁.role };
  return 以谁的身份(谁.id, async () => {
    const 底 = await 读看板底数([渠道], 今, null, 谁);
    const 行 = await 读漏斗名单(谁, { channelIds: [渠道], 层, 期: 段 ? 自定义 : "全部", ...段 }, 今);
    return { 数: 底.全部[渠道][层], 名单: 底.全部[渠道].名单!, 行 };
  });
}

describe("漏斗名单", () => {
  it("总监：行数 = 漏斗上的数，新到的在前，客户名带着", async () => {
    const 商 = await 看(老板, "商机");
    expect(商.数).toBe(3);
    expect(商.行.map((r) => r.项目名)).toEqual(["乙的商机", "甲的订单", "甲的商机"]);
    expect(商.行[0]).toMatchObject({ 客户名: "乙的商机客户", 阶段: "商机", 公海: false });
    const 订 = await 看(老板, "订单");
    expect(订.数).toBe(1);
    expect(订.行.map((r) => r.项目名)).toEqual(["甲的订单"]);
  });

  it("销售：只列自己看得到的，别人的项目名、客户名不出现，行数仍 = 他看到的那个数", async () => {
    const 商 = await 看(销售, "商机");
    expect(商.行.length).toBe(商.数);
    expect(商.行.map((r) => r.项目名)).toEqual(["甲的订单", "甲的商机"]);
    expect(JSON.stringify(商.行)).not.toContain("乙的");
  });

  it("纯教练：项目名、客户名里的手机号打码；总监看全名（T-1099）", async () => {
    const id = (await prisma.user.create({ data: { email: "c1", name: "教练", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole: "coach" } });
    const c = await prisma.customer.findFirstOrThrow({ where: { name: "甲的商机客户" } });
    await prisma.customer.update({ where: { id: c.id }, data: { name: "漏斗客13812340001" } });
    await prisma.project.updateMany({ where: { customerId: c.id }, data: { name: "漏斗项13912340002" } });
    忘掉企业版范围();
    const 教 = JSON.stringify((await 看({ id, name: "教练", role: "SALES" }, "商机")).行);
    expect(教).toContain("漏斗客138****0001");
    expect(教).toContain("漏斗项139****0002");
    expect(教).not.toMatch(/13812340001|13912340002/);
    expect(JSON.stringify((await 看(老板, "商机")).行)).toContain("漏斗项13912340002");
  });

  it("时间段按到达时间（不按创建时间）；认不得的层、空渠道给空", async () => {
        const 商 = await 看(老板, "商机", { from: 北京日(第几天(5)), to: 北京日(第几天(5)) });
    expect(商.行.map((r) => r.项目名)).toEqual(["乙的商机"]);
    expect(await 读漏斗名单(老板, { channelIds: [], 层: "商机", 期: "全部" }, 今)).toEqual([]);
    expect(await 读漏斗名单(老板, { channelIds: [渠道], 层: "线索" as never, 期: "全部" }, 今)).toEqual([]);
  });
});
