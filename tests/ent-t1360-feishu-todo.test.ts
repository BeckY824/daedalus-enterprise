/**
 * T-1360 飞书点「记待办」走真写库：待办出自哪条沟通，那条记在哪个项目上就带哪个；没挂项目也照写
 */
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
// 回调请求没有登录态，带限定的客户端读回来是空的：造数、查库都用不限定的那个
import { defaultClient as prisma } from "@/lib/prisma";
import { resetDb } from "./reset";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => 开关.get("feishu-inbound") === true }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { 处理卡片回调 } from "@/packs/feishu/lib/feishu-card-action";
import { 存态, 初始态 } from "@/packs/feishu/lib/feishu-card-flow";
import type { Proposal } from "@/lib/agent/proposals";

const T0 = 1_800_000_000_000; // 固定时钟
const 号 = "ou_me";
const 原开关 = process.env.CRM_ENTERPRISE, 原地址 = process.env.ENT_PUBLIC_URL;
let 我 = "", 客 = "", 项 = "", 末卡 = "";

beforeEach(async () => {
  process.env.CRM_ENTERPRISE = "1";
  process.env.ENT_PUBLIC_URL = "https://crm.example.test";
  await resetDb();
  开关.clear();
  开关.set("feishu-inbound", true);
  我 = (await prisma.user.create({ data: { email: "me@t.local", name: "销售甲", role: "SALES", password: "x", feishuOpenId: 号 } })).id;
  await prisma.entMember.create({ data: { userId: 我, bizRole: "director" } });
  客 = (await prisma.customer.create({ data: { name: "测试客户", phone: "13900001301", salesOwnerId: 我 } })).id;
  项 = (await prisma.project.create({ data: { customerId: 客, ownerId: 我, creatorId: 我, name: "项目甲", node: "初步接洽" } })).id;
});
afterAll(async () => {
  if (原开关 === undefined) delete process.env.CRM_ENTERPRISE; else process.env.CRM_ENTERPRISE = 原开关;
  if (原地址 === undefined) delete process.env.ENT_PUBLIC_URL; else process.env.ENT_PUBLIC_URL = 原地址;
  await prisma.$disconnect();
});

async function 点记待办(挂项目: boolean, 日子: number[] = [1, 1]) {
  const f = await prisma.followUp.create({ data: { type: "WECHAT", title: "", content: "聊了报价", status: "已完成", customerId: 客, ownerId: 我 } });
  if (挂项目) await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: 项, node: "初步接洽" } });
  const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: f.id, senderExternalId: 号, rawContent: "{}", status: "confirmed", customerId: 客, followUpId: f.id } });
  // 两张：第一张写项目下一步，第二张退回写客户跟进计划
  const 待办卡 = ["发报价", "约演示"].map((subject, i) => ({ id: subject, kind: "add_plan", customerId: "", customerName: "测试客户", subject, plannedAt: new Date(T0 + 日子[i] * 864e5).toISOString(), method: "电话沟通", reason: "约好了" }) as unknown as Proposal);
  const 消息号 = `om_${行.id}`;
  await 存态(行.id, { ...初始态({ 模式: "已写入", 客户名: "测试客户", 要点: "聊了报价", 附: [], 待办卡, 写入内容: "聊了报价" }), 消息号 });
  const r = await 处理卡片回调({
    header: { event_id: `ev_${f.id}`, event_type: "card.action.trigger" },
    event: { operator: { open_id: 号 }, action: { value: { act: "todo" }, tag: "button" }, context: { open_message_id: 消息号 } },
  }, { 现在: () => T0, 更新卡: async (_态, 卡) => { 末卡 = JSON.stringify(卡); } });
  await r.后台;
  return prisma.followPlan.findFirst({ where: { subject: "约演示" }, select: { tagProjectId: true } });
}

describe("飞书记待办", () => {
  it("来源沟通挂着项目：写成，客户计划带上这个项目", async () => {
    expect(await 点记待办(true)).toEqual({ tagProjectId: 项 });
  });

  it("来源沟通没挂项目：写成，项目空着", async () => {
    expect(await 点记待办(false)).toEqual({ tagProjectId: null });
  });

  it("日子过了：不写，卡上说清并带客户页链接", async () => {
    await 点记待办(false, [-2, -2]);
    expect(await prisma.followPlan.count()).toBe(0);
    expect(末卡).toContain("待办的日子已经过了，这条待办没有记；要记请到客户页新建");
    expect(末卡).toContain("去客户页");
    expect(末卡).not.toContain("改日期");
    expect(末卡).toContain(`https://crm.example.test/customers/${客}`);
  });

  it("过期和没过期混着：只写没过期的，过期的说没有记", async () => {
    await 点记待办(false, [-2, 1]);
    expect((await prisma.followPlan.findMany({ select: { subject: true } })).map((p) => p.subject)).toEqual(["约演示"]);
    expect(末卡).toContain("写了 1 条待办");
    expect(末卡).toContain("这条待办没有记");
    expect(末卡).not.toContain("改日期");
  });

  it("日子没过（含当天）：照旧写，不带链接按钮", async () => {
    await 点记待办(false, [0, 1]);
    expect(await prisma.followPlan.count()).toBeGreaterThan(0);
    expect(末卡).not.toContain("日子已经过了");
    expect(末卡).not.toContain("去客户页");
  });
});
