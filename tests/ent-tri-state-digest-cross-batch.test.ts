/**
 * 已回公海「跨批」：同一晚同一轮里，第二批只就地改了站内那一行，飞书汇总里的家数也要跟着改。
 * 一晚 501 位：站内标题和飞书合成正文都是 501（不是第一批的 500）。时间全是注入的固定时刻 / 日标，不依赖真实今天。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 已回公海通知 } from "@/lib/enterprise/tri-state-notice";
import { 读组织 } from "@/lib/enterprise/org";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 飞书推送开关键, 清飞书推送令牌 } from "@/packs/feishu/lib/feishu-push";
import { beijingDay } from "@/lib/business-clock";
import { 在一轮里 } from "@/lib/enterprise/digest-round";

const 那晚 = new Date(1_800_000_000_000); // 固定注入的时刻（北京时间傍晚，离 00:00 远）
const 今天 = beijingDay(那晚);
const 一天 = 86_400_000;
let fetchMock: ReturnType<typeof vi.fn>;
let 乙: string, 甲: string;
const 回 = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
const 建人 = async (email: string, bizRole: string, managerId: string | null, 飞书: string) => {
  const id = (await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x", feishuOpenId: 飞书 } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole, managerId } });
  return id;
};
const 一位 = (id: string, 负责人: string, 第几次: number) => ({ id, name: `客户-${id}`, shortName: null, customerNo: null, 原负责人: 负责人, 第几次, bizLine: null as string | null });
/** 真进了公海的客户（成批造）：客户 + 公海 + 状态留痕 + 换负责人留痕，重建当晚用 */
const 造一批 = async (前缀: string, 负责人: string, 个数: number, 第几次: number, 起 = 0) => {
  const ids = Array.from({ length: 个数 }, (_, i) => `${前缀}${起 + i}`);
  await prisma.customer.createMany({ data: ids.map((id, i) => ({ id, name: `客户-${id}`, phone: `139${String(起 + i).padStart(4, "0")}${前缀.length}${前缀.charCodeAt(0) % 10}000`.slice(0, 11), salesOwnerId: 负责人, createdAt: new Date(那晚.getTime() - 40 * 一天) })) });
  await prisma.customerPool.createMany({ data: ids.map((id) => ({ customerId: id, reason: "自动", at: 那晚 })) });
  if (第几次 >= 2) await prisma.entCustomerStateLog.createMany({ data: ids.map((id) => ({ customerId: id, fromState: "待回收", toState: "公海", via: "自动", reason: "自动进客户公海（前一次）", at: new Date(那晚.getTime() - 10 * 一天) })) });
  await prisma.entCustomerStateLog.createMany({ data: ids.map((id) => ({ customerId: id, fromState: "待回收", toState: "公海", via: "自动", reason: "自动进客户公海", at: 那晚 })) });
  await prisma.customerOwnerLog.createMany({ data: ids.map((id) => ({ customerId: id, userId: 负责人, kind: "pool-release", fromOwnerId: 负责人, toOwnerId: null, at: new Date(那晚.getTime() + 1000) })) });
  return ids.map((id) => 一位(id, 负责人, 第几次));
};
const 发出的 = () => fetchMock.mock.calls.filter((c) => String(c[0]).includes("/im/v1/messages")).map((c) => JSON.parse((c[1] as { body: string }).body) as { receive_id: string; content: string });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清飞书推送令牌();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.stubEnv("ENT_FEISHU_APP_ID", "cli_test");
  vi.stubEnv("ENT_FEISHU_APP_SECRET", "s3cr3t");
  vi.stubEnv("ENT_PUBLIC_URL", "https://crm.example.test/");
  await setSetting(飞书推送开关键, true);
  甲 = await 建人("jia", "sales_mgr", null, "ou_jia");
  乙 = await 建人("yi", "sales", 甲, "ou_yi");
  fetchMock = vi.fn(async (url: string) => (String(url).includes("tenant_access_token") ? 回({ code: 0, tenant_access_token: "tok", expire: 7200 }) : 回({ code: 0, data: { message_id: "om_1" } })));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(async () => {
  await 等通知推完();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("已回公海：同一晚跨批，飞书汇总家数跟站内一致", () => {
  it("一晚 501 位：第一批 500、第二批 1 位（同一轮）→ 站内 501、飞书汇总里也是 501", async () => {
    const org = await 读组织();
    const 甲自己 = await 造一批("j", 甲, 1, 1);
    const 前 = await 造一批("a", 乙, 500, 2);
    const 后 = await 造一批("b", 乙, 1, 2);
    await 在一轮里(async () => {
      await 已回公海通知([...甲自己, ...前], org, 今天); // 第一批：甲收「本人 1 家」+「抄送 500 家」两组 → 飞书合成一条
      await 已回公海通知(后, org, 今天); // 第二批：只就地改站内那行
    });
    await 等通知推完();
    const 甲站内 = await prisma.entNotice.findMany({ where: { userId: 甲, dedupeKey: { startsWith: "tri-pooled:" } } });
    expect(甲站内.map((n) => n.title).some((t) => t.includes("501 位"))).toBe(true);
    const 甲飞 = 发出的().filter((x) => x.receive_id === "ou_jia");
    expect(甲飞).toHaveLength(1);
    expect(甲飞[0].content).toContain("501 条");
    expect(甲飞[0].content).not.toContain("500 条");
    const 乙站内 = await prisma.entNotice.findMany({ where: { userId: 乙, dedupeKey: { startsWith: "tri-pooled:" } } });
    expect(乙站内).toHaveLength(1);
    expect(乙站内[0].title).toContain("501 位");
  }, 180_000);
});
