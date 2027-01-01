/** T-0389 复审后修：只读管理员（bizRole=admin）转微信聊天：动手前先判只读，回「只能查看，没有写入」；漏网的只读权限错也按权限原因回。真身份、不注入权限替身。 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { invalidateSettingsCache } from "@/lib/settings";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => true }));
vi.mock("next/headers", () => ({ cookies: async () => { throw new Error("请求已结束"); } }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));
vi.mock("@/lib/agent/paste-autofill", () => ({ 粘贴直写后续: async () => ({}) }));

import { 处理入站消息 } from "@/packs/feishu/lib/feishu-direct";
import { 只读回执话, 只读原因话 } from "@/packs/feishu/lib/feishu-receipt-text";
import { 只读角色话 } from "@/lib/enterprise/permissions";

const 事件 = JSON.stringify({ event: { message: { message_id: "om_1", message_type: "text", content: JSON.stringify({ text: "星河贸易有限公司报价" }) } } });
const 发们: string[] = [];
const 假发 = async (_o: string, m: { 正文: string }) => { 发们.push(m.正文); };

async function 造(bizRole: string) {
  const u = await prisma.user.create({ data: { email: `u-${bizRole}`, name: bizRole, title: "", role: "SALES", password: "x", feishuOpenId: `ou_${bizRole}` } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `e-${bizRole}`, senderExternalId: `ou_${bizRole}`, rawContent: 事件, status: "pending" } });
}
beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  开关.clear();
  开关.set("feishu-inbound", true);
  发们.length = 0;
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("只读管理员转聊天", () => {
  it("动手前先判只读：不出卡，回只能查看，草稿原因同话", async () => {
    const 行 = await 造("admin"); let 出过 = 0;
    await 处理入站消息(行.id, { 出卡: async () => { 出过++; return { 卡们: [] }; }, 回执发: 假发 });
    expect(出过).toBe(0);
    expect(发们).toEqual([只读回执话]);
    const 后 = await prisma.inboundCommunicationIngest.findUnique({ where: { id: 行.id } });
    expect(后?.status).toBe("draft");
    expect(JSON.parse(后!.draftJson!).原因).toBe(只读原因话);
  });
  it("漏网：出卡抛「管理员只能看」→ 也按权限原因回，不说处理出错", async () => {
    const 行 = await 造("sales"); // 销售能过先判；出卡里抛只读错（模拟漏网）
    await 处理入站消息(行.id, { 出卡: async () => { throw new Error(只读角色话); }, 回执发: 假发 });
    expect(发们).toEqual([只读回执话]);
    const 后 = await prisma.inboundCommunicationIngest.findUnique({ where: { id: 行.id } });
    expect(JSON.parse(后!.draftJson!).原因).toBe(只读原因话);
  });
});
