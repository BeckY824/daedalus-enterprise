/** 「要处理」归谁、什么时候收掉（T-1318 二）：同一项目再次进市场复核，只有最新一条要办。编造数据、固定时刻 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 清能力缓存 } from "@/lib/capability-store";
import { 消息现况们 } from "@/lib/enterprise/notice-live";
import { 北京时刻 } from "./helpers/beijing-date";

const T0 = 北京时刻("2001-02-03 10:00").getTime();
const 刻 = (分: number) => new Date(T0 + 分 * 60_000);
type 人 = { id: string; role: string };
let 市: 人, 甲: 人;
const 建 = async (key: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, role: "SALES" };
};
const 刷 = () => { invalidateSettingsCache(); 清能力缓存(); 忘掉企业版范围(); };
const 项目 = async (号: number) => {
  const c = await prisma.customer.create({ data: { name: `编造${号}公司`, phone: "", salesOwnerId: 甲.id } });
  const p = await prisma.project.create({ data: { customerId: c.id, ownerId: 甲.id, creatorId: 甲.id, name: `项目${号}`, phase: "线索", node: "线索验证" } });
  await prisma.entLeadVerify.create({ data: { projectId: p.id, pending: "市场复核" } });
  return p.id;
};
const 发 = (项: string, 分: number) => prisma.entNotice.create({ data: { userId: 市.id, kind: "编造", title: "编造", dedupeKey: `verify:${项}:市场复核:${刻(分).getTime()}`, createdAt: 刻(分) } });
const 态 = async (行们: { id: string }[]) => { 忘掉企业版范围(); const 况 = await 消息现况们(市, 行们, 刻(60)); return 行们.map((n) => 况[n.id].态); };

beforeEach(async () => {
  await resetDb(); 刷();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  甲 = await 建("甲", "sales");
  市 = await 建("市", "marketing_mgr");
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  await setSetting("enterprise.rule.market_review", true);
  刷();
});
afterEach(() => { vi.unstubAllEnvs(); 刷(); });
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

describe("市场复核再来一次", () => {
  it("旧的已办、最新的要办，和传入顺序无关；别的项目不受影响", async () => {
    const a = await 项目(1), b = await 项目(2);
    const 旧 = await 发(a, 1), 别 = await 发(b, 2), 新 = await 发(a, 6);
    expect(await 态([旧, 别, 新])).toEqual(["已办", "要办", "要办"]);
    expect(await 态([新, 别, 旧])).toEqual(["要办", "要办", "已办"]);
  });
  it("办完后两条都收掉", async () => {
    const a = await 项目(1);
    const 旧 = await 发(a, 1), 新 = await 发(a, 6);
    await prisma.entLeadVerify.update({ where: { projectId: a }, data: { pending: null } });
    expect(await 态([旧, 新])).toEqual(["已办", "已办"]);
  });
  it("最新那条不在手上这批（翻页）：旧的照按现状判，仍算要办", async () => {
    const a = await 项目(1);
    const 旧 = await 发(a, 1);
    await 发(a, 6);
    expect(await 态([旧])).toEqual(["要办"]);
  });
});
