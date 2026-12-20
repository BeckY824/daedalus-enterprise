/**
 * T-0551：首页 AI 新线索卡，市场成员选「终止」，开了超时回收也不必填下一步（服务端 applyProposal 重判，不信卡上字段）。
 * 非市场成员 / 非终止仍报缺下一步。时钟固定毫秒常量，数据编造。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "SALES", title: "" } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { applyProposal } from "@/app/(app)/dashboard/apply";
import { 写市场判定开关 } from "@/lib/enterprise/market-judge";
import { 默认组织规则 } from "@/lib/project/org-rules";

afterAll(() => prisma.$disconnect());
const T0 = 1_700_000_000_000;
let 市场: string, 销管: string;
const 当 = (id: string) => { mocks.user = { ...mocks.user, id, name: id }; };
let 序 = 0;
const 卡 = (补: Record<string, unknown> = {}) => ({
  id: `p${++序}`, kind: "add_lead" as const, customerId: "", customerName: "", reason: "测试",
  name: `编造公司${序}`, contact: "周经理", phone: `1380000${String(序).padStart(4, "0")}`, source: "展会", status: "待跟进", remark: "",
  业务线: "内贸", 节点: "潜客培育", 分配方式: 3, ...补,
});

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(T0));
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  const 人 = async (email: string, bizRole: string, line: string | null = null) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole, line } });
    return id;
  };
  await 人("boss", "director");
  市场 = await 人("mkt", "marketing_mgr");
  销管 = await 人("smgr", "sales_mgr", "内贸");
  await 人("yi", "sales", "内贸");
  await setSetting("business", { projectMode: true });
  await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 开: true } });
  await 写市场判定开关(true, new Date(T0 - 1000));
  invalidateSettingsCache();
  await prisma.channel.create({ data: { name: "展会", channelOwnerId: 市场 } });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });

describe("AI 新线索卡 · 终止免下一步（服务端放行）", () => {
  it("市场成员 + 终止：建成客户和项目，结局线索流失", async () => {
    当(市场);
    const r = await applyProposal(卡({ 市场判定: { 去向: "终止", 原因: "客户明确不需要" } }) as never);
    expect(r).toMatchObject({ ok: true });
    const p = await prisma.project.findFirstOrThrow();
    expect(p.result).toBe("线索流失");
  });
  it("市场成员 + 非终止：仍报缺下一步", async () => {
    当(市场);
    const r = await applyProposal(卡({ 分配方式: 2, 市场判定: { 去向: "暂不分配" } }) as never);
    expect(r).toMatchObject({ ok: false });
    expect((r as { error: string }).error).toContain("下一步时间");
    expect(await prisma.project.count()).toBe(0);
  });
  it("非市场成员 + 带终止判定：仍报缺下一步，库内没建", async () => {
    当(销管);
    const r = await applyProposal(卡({ 市场判定: { 去向: "终止", 原因: "客户明确不需要" } }) as never);
    expect(r).toMatchObject({ ok: false });
    expect((r as { error: string }).error).toContain("下一步时间");
    expect(await prisma.project.count()).toBe(0);
  });
});
