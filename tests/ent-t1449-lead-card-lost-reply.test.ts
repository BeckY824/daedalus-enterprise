/** T-1449：建客户卡写成了、回包丢了：再点认出、重开对话仍显示已写入，不重复建 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "SALES", title: "" }, 炸: "" }));
// 写库之前抛一次：模拟服务端出错、什么都没写成
vi.mock("@/packs/feishu/lib/feishu-card-key", async (原) => { const m = await 原<typeof import("@/packs/feishu/lib/feishu-card-key")>(); return { ...m, 卡键of: (...a: Parameters<typeof m.卡键of>) => { const 话 = mocks.炸; mocks.炸 = ""; if (话) throw new Error(话); return m.卡键of(...a); } }; });
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/view-as", async (原) => ({ ...(await 原<object>()), 正在切换视图: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { applyProposal } from "@/app/(app)/dashboard/apply";
import { 读对话, 落一轮 } from "@/app/(app)/dashboard/threads";
import { 历史成屏 } from "@/lib/thread-history";
import { 记带卡 } from "@/lib/ai-card-refs";

let 乙: string, 丙: string;
const 当 = (id: string) => { mocks.user = { ...mocks.user, id, name: id }; };
const 卡 = (号: string, 补: Record<string, unknown> = {}) => ({
  id: 号, 卡号: 号, kind: "add_lead" as const, customerId: "", customerName: "", reason: "测试",
  name: "编造公司", contact: "周经理", phone: "13900000001", source: "展会", status: "待跟进", remark: "",
  业务线: "内贸", 节点: "潜客培育", 分配方式: 4, ...补,
});
const 点 = (c: ReturnType<typeof 卡>) => applyProposal(c as never, { 卡号: c.卡号 });
const 存 = async (卡们: unknown[]) => (await 落一轮({ question: "建客户", answer: "好", refs: { records: [], customers: [], ...记带卡(卡们) } })).conversationId;
const 屏 = async (id: string) => 历史成屏((await 读对话(id))!.messages).jobs[0].value.answer!;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const 人 = async (email: string, bizRole: string, line: string | null = null) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole, line } });
    return id;
  };
  const 老板 = await 人("boss", "director");
  乙 = await 人("yi", "sales", "内贸");
  丙 = await 人("bing", "sales", "外贸");
  await setSetting("business", { projectMode: true });
  await setSetting(自动分配不参与key, { [老板]: "禁止" });
  await prisma.channel.create({ data: { name: "展会", channelOwnerId: 老板 } });
  当(乙);
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

describe("T-1449 建客户卡回包丢了", () => {
  it("再点：回「已记下」带项目（卡上「查看」去得到），改一个字再点说明已记过，只有一位", async () => {
    await 点(卡("k1"));
    const 再 = await 点(卡("k1"));
    const p = await prisma.project.findFirstOrThrow();
    expect(再).toMatchObject({ ok: true, message: "已记下", 项目: p.id });
    const 改 = await 点(卡("k1", { name: "编造公司甲" }));
    expect(改.ok && 改.message).toContain("已经记过了");
    expect(await prisma.customer.count()).toBe(1);
  });
  it("没再点直接重开：显示已写入带链接，不再说已失效；别人的记号查不到", async () => {
    const id = await 存([卡("k1")]);
    await 点(卡("k1"));
    const p = await prisma.project.findFirstOrThrow();
    const 答 = await 屏(id);
    expect(答.已写入).toEqual([{ href: `/projects/${p.id}` }]);
    expect(答.卡已失效).toBeUndefined();
    当(丙);
    const 他 = await 存([卡("k1")]);
    expect(await 屏(他)).toMatchObject({ 卡已失效: true });
  });
  it("没写进去、老对话没存卡号：照旧已失效", async () => {
    const id = await 存([卡("k1")]);
    expect((await 屏(id)).卡已失效).toBe(true);
    const 老 = (await 落一轮({ question: "建客户", answer: "好", refs: { 带卡: true } })).conversationId;
    expect((await 屏(老)).卡已失效).toBe(true);
  });
  it("写成后进了公海、删了：说后来改动了，不带链接，不说请再说一遍", async () => {
    const id = await 存([卡("k1")]);
    await 点(卡("k1"));
    for (const data of [{ pooledAt: new Date(0) }, { pooledAt: null, deletedAt: new Date(0) }]) {
      await prisma.project.updateMany({ data });
      const 答 = await 屏(id);
      expect(答.已写入).toEqual([{ 话: "这条记过，后来改动了" }]);
      expect(答.卡已失效).toBeUndefined();
    }
  });
  it("服务端抛错、查记号确认没写成：回没写进去和原因，再点能写", async () => {
    for (const [话, 要] of [["boom from the database", "没写进去：服务出错了，可以再点一次"], ["名额满了。", "没写进去：名额满了，可以再点一次"]]) {
      mocks.炸 = 话;
      expect(await 点(卡("k1"))).toEqual({ ok: false, error: 要 });
    }
    expect(await prisma.customer.count()).toBe(0);
    expect((await 点(卡("k1"))).ok).toBe(true);
    expect(await prisma.customer.count()).toBe(1);
  });
  it("两张卡只写成一张：一行已写入，另一张照旧已失效", async () => {
    const id = await 存([卡("k1"), 卡("k2", { phone: "13900000002" })]);
    await 点(卡("k1"));
    const 答 = await 屏(id);
    expect(答.已写入).toHaveLength(1);
    expect(答.卡已失效).toBe(true);
  });
});
