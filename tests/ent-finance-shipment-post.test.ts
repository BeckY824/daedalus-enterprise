/**
 * T-1056 修审 1：岗位账号（只在生产 / 发运名单、没有业务角色）从动作入口点得了自己那三步，别的动作照旧进不去。
 * 认人走真的 lib/auth（代某人跑），不 mock requireUser。人和数据都是编的。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日 } from "./helpers/beijing-date";
import { 代某人跑 } from "@/lib/auth";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 指定人键 } from "@/lib/enterprise/finance-people-core";
import { 看全部 } from "@/lib/team-scope";
import { 内容版本 } from "@/packs/finance/lib/board/content-version";
import * as 动作 from "@/packs/finance/ui/projects/id/finance/shipment-actions";

const T0 = new Date(1_900_000_000_000);
type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 生产: 人, 发运: 人, 项目id: string, 单id: string;

const 造 = async (key: string, bizRole: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role: "SALES", password: "x" } });
  if (bizRole !== null) await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role: u.role, title: "", avatar: null };
};
const 刷 = () => { invalidateSettingsCache(); 清能力缓存(); 忘掉企业版范围(); };
const 态 = () => 看全部(() => prisma.entShipment.findUniqueOrThrow({ where: { id: 单id } }));

beforeEach(async () => {
  await resetDb(); 刷(); vi.stubEnv("CRM_ENTERPRISE", "1");
  const 销售 = await 造("s1", "sales");
  生产 = await 造("p1", ""); 发运 = await 造("y1", "");
  await setSetting(指定人键, { 生产: [生产.id], 发运: [发运.id] });
  const 客户 = await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } });
  项目id = (await prisma.project.create({ data: { name: "编造项目甲", customerId: 客户.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货" } })).id;
  单id = (await prisma.entShipment.create({ data: { projectId: 项目id, status: "待备货", method: "叫车", content: "设备一套", requestedById: 销售.id, requestedAt: T0 } })).id;
  for (const k of ["finance-mgmt", "finance-board"] as const) await 写能力开关(k, true);
  刷(); await 载入能力开关();
});
afterEach(() => { vi.unstubAllEnvs(); 刷(); });
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

describe("岗位账号走动作入口", () => {
  it("货已备好、安排发车、点已发货点得动", async () => {
    const version = 内容版本(await 态());
    expect(await 代某人跑(生产, () => 动作.货已备好动作(单id, version))).toMatchObject({ ok: true });
    expect((await 态()).status).toBe("待放行");
    await 看全部(() => prisma.entShipment.update({ where: { id: 单id }, data: { status: "已放行" } }));
    expect(await 代某人跑(发运, () => 动作.安排发车动作(单id, { pickupAt: `${北京日(T0)}T09:00`, trackingNo: "T-1" }))).toEqual({ ok: true });
    expect(await 代某人跑(发运, () => 动作.点已发货动作(单id, {}))).toMatchObject({ ok: true });
    expect((await 态()).status).toBe("已发货");
  });
  it("别的动作照旧跳回发货待办", async () => {
    const 表 = { content: "x" };
    const 们: (() => Promise<unknown>)[] = [
      () => 动作.需要发货动作(项目id, 表), () => 动作.改发货申请动作(项目id, 单id, 表), () => 动作.再提发货动作(项目id, 单id), () => 动作.改完再提动作(项目id, 单id, 表),
      () => 动作.撤回发货动作(项目id, 单id, "x"), () => 动作.取消发货动作(项目id, 单id, "x"), () => 动作.请代办动作(项目id, 单id),
      () => 动作.填自提时间动作(项目id, 单id, { pickupAt: "" }), () => 动作.签收动作(项目id, 单id), () => 动作.放行摆数动作(项目id),
      () => 动作.放行发货动作(项目id, 单id, {}), () => 动作.批量放行动作([]), () => 动作.开通前已发货动作(项目id),
      () => 动作.批量开通前已发货动作([项目id]), () => 动作.退回开通前已发货动作(项目id, "x"),
    ];
    for (const [i, 调] of 们.entries()) await expect(代某人跑(生产, 调), `第 ${i + 1} 个`).rejects.toMatchObject({ digest: expect.stringContaining("/shipping") });
  });
});
