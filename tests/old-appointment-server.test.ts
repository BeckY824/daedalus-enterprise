// 约好的日子（T-1315）服务端两件事：完成节点清掉的约，撤销后日期和文字一起回到库里；项目沟通须知 带出的「原约」只给能改项目的人。时钟固定注入
import { describe, it, expect, beforeEach, afterEach, beforeAll, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "乙", email: "yi", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 as 开关 } from "@/lib/enterprise/rules";
import { 改项目节点, 项目沟通须知 } from "@/app/(app)/projects/actions";
import { 约好话 } from "@/components/OldAppointment";
import { 下一步墙钟 } from "@/lib/project/next-step-time";

const 此刻 = new Date(700 * 30 * 86_400_000);
const 天后 = (天: number) => new Date(此刻.getTime() + 天 * 86_400_000);
beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(此刻); });
afterAll(async () => { vi.useRealTimers(); await prisma.$disconnect(); });

let 乙: { id: string; role: string; name: string };
let 客户: string;
async function 人(email: string) {
  const u = await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales" } });
  return { id: u.id, role: "SALES", name: email };
}
const 当 = (u: typeof 乙) => { mocks.user = { ...mocks.user, id: u.id, name: u.name, role: u.role }; 忘掉企业版范围(); };
const 项目 = (补: Record<string, unknown> = {}) =>
  prisma.project.create({ data: { name: "约好的项目", customerId: 客户, ownerId: 乙.id, creatorId: 乙.id, phase: "商机", node: "痛点挖掘", ...补 } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("business", { projectMode: true });
  await setSetting(开关.按组织看客户.key, true);
  乙 = await 人("yi");
  当(乙);
  客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13800000001", salesOwnerId: 乙.id } })).id;
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });

describe("完成节点清掉的约，撤销带回", () => {
  it("撤销条按服务端回的「原」交回去：库里日期和文字一起回来", async () => {
    const p = await 项目({ nextStepText: "约好当面聊", nextStepAt: 天后(7) });
    const r = await 以谁的身份(乙.id, () => 改项目节点(p.id, { phase: "商机", node: "方案敲定", result: null }, null, null, "完成节点"));
    if (!r.ok || !("原" in r) || !r.原) throw new Error(JSON.stringify(r));
    expect(await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).toMatchObject({ node: "方案敲定", nextStepText: null, nextStepAt: null });
    const 原 = r.原;
    const 撤 = await 以谁的身份(乙.id, () => 改项目节点(p.id, { phase: 原.phase, node: 原.node, result: 原.result }, null, { 期望在: { phase: "商机", node: "方案敲定", result: null }, 下一步: { 文字: 原.下一步文字, 时间: 原.下一步时间 } }));
    expect(撤).toMatchObject({ ok: true, 变了: true });
    expect(await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).toMatchObject({ node: "痛点挖掘", nextStepText: "约好当面聊", nextStepAt: 天后(7) });
  });
});

describe("项目沟通须知 带出的原约", () => {
  const 须知 = async (id: string) => {
    const r = await 以谁的身份(mocks.user.id, () => 项目沟通须知(id));
    if (!r.ok) throw new Error(r.error);
    return r;
  };
  it("有未来的约：给北京墙钟，界面说得出", async () => {
    const r = await 须知((await 项目({ nextStepAt: 天后(7) })).id);
    expect(r).toMatchObject({ 能记: true, 原约: 下一步墙钟(天后(7)) });
    expect(r.能记 && 约好话(r.原约)).toBeTruthy();
  });
  it("约已过期：给的是过去的时间，界面不说", async () => {
    const r = await 须知((await 项目({ nextStepAt: 天后(-2) })).id);
    expect(r).toMatchObject({ 能记: true, 原约: 下一步墙钟(天后(-2)) });
    expect(r.能记 && 约好话(r.原约)).toBeNull();
  });
  it("没约：null", async () => {
    expect(await 须知((await 项目()).id)).toMatchObject({ 能记: true, 原约: null });
  });
  it("看不到项目的人：只回不能记，什么都不多给", async () => {
    const p = await 项目({ nextStepAt: 天后(7) });
    当(await 人("bing"));
    expect(await 须知(p.id)).toEqual({ ok: true, 能记: false });
  });
});
