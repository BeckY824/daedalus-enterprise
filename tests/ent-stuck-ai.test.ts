/**
 * T-1151 找卡点的服务端：单子情况表一格一条。真库、真限定层；模型换成假的（记提示词），计量只记入口名。数据全是编的。
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null }, 词: [] as string[], 计: [] as string[], 回: null as unknown }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/llm", async (原) => ({
  ...(await 原<typeof import("@/lib/llm")>()),
  llmEnabled: async () => true,
  chatJSON: async (prompt: string) => { mocks.词.push(prompt); return mocks.回; },
}));
vi.mock("@/lib/enterprise/credit-meter", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/credit-meter")>();
  return { ...m, 计量调用: (参数: Parameters<typeof m.计量调用>[0], fn: () => Promise<unknown>) => { mocks.计.push(参数.入口); return m.计量调用(参数, fn); } };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 原因字典 } from "@/lib/project/blocker";
import { 找卡点 } from "@/app/(app)/customers/[id]/stuck-ai";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string, managerId?: string): Promise<人> => {
  const email = `${key}@x`;
  const u = await prisma.user.create({ data: { email, name: key, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(managerId ? { managerId } : {}) } });
  return { id: u.id, name: key, email, role: "SALES", title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };
const 找 = (u: 人, id: string) => 以(u, () => 找卡点(id));

const 固定基准 = 20000 * 86400e3;
let 市管: 人, 下: 人, 负责: 人;
let 客户: string, 空客户: string, 短客户: string, 项目甲: string, 项目乙: string, 甲沟通: string, 乙沟通: string, 市管沟通: string, 原因: { id: string; name: string };

const 造沟通 = async (customerId: string, ownerId: string, content: string, 天前: number, projectId?: string, 原文?: string) => {
  const f = await prisma.followUp.create({ data: { type: "PHONE", title: "", content, customerId, ownerId, occurredAt: new Date(固定基准 - 天前 * 86400e3), ...(原文 ? { source: { create: { text: 原文 } } } : {}) } });
  if (projectId) await prisma.followUpProject.create({ data: { followUpId: f.id, projectId, node: "方案报价" } });
  return f.id;
};
const 造项目 = async (name: string, pooledAt: Date | null = null) =>
  (await prisma.project.create({ data: { name, customerId: 客户, ownerId: 负责.id, creatorId: 下.id, phase: "商机", node: "方案报价", pooledAt, updatedAt: new Date(固定基准) } })).id;
/** 模型回的一条；record 是时间线里的编号（新→旧） */
const 条 = (quote: string, record = 1, 改: object = {}) => ({ point: "预算还没批下来", quote, record, type: "中度卡点", impact: "项目暂停", reasons: [原因.name], resource: "请主管出面", ...改 });
const 成 = async (u: 人, id = 客户) => { const r = await 找(u, id); if (!r.ok) throw new Error(r.error); return r.们; };

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  invalidateSettingsCache();
  市管 = await 造人("shiguan", "marketing_mgr");
  const 中 = await 造人("zhong", "market", 市管.id);
  下 = await 造人("xiaji", "market", 中.id);
  负责 = await 造人("fuze", "sales");
  const 造客户 = async (name: string) => (await prisma.customer.create({ data: { name, phone: "", salesOwnerId: 负责.id } })).id;
  客户 = await 造客户("编造客户");
  空客户 = await 造客户("编造空客户");
  短客户 = await 造客户("编造短客户");
  await 造沟通(短客户, 负责.id, "打了电话", 1);
  项目甲 = await 造项目("编造项目甲");
  项目乙 = await 造项目("编造项目乙");
  await 造项目("编造公海项目", new Date(固定基准));
  甲沟通 = await 造沟通(客户, 负责.id, "对方说预算要等董事会批，暂时定不下来", 1, 项目甲, "客户：预算得等董事会\n批了才行");
  乙沟通 = await 造沟通(客户, 负责.id, "聊了交付周期，对方嫌太长", 2, 项目乙);
  市管沟通 = await 造沟通(客户, 市管.id, "展会上碰到，对方说还想再看看别家方案，回去比较一下", 3);
  原因 = (await 以(负责, () => 原因字典())).find((r) => r.status === "启用")!;
});
afterAll(() => { vi.unstubAllEnvs(); });
beforeEach(() => { mocks.词.length = 0; mocks.计.length = 0; mocks.回 = { stuck: [] }; });

describe("找卡点", () => {
  it("没沟通、只有很短的沟通：回空列表，不调模型、不计量", async () => {
    for (const id of [空客户, 短客户]) expect(await 找(负责, id)).toEqual({ ok: true, 们: [] });
    expect(mocks.词).toEqual([]);
    expect(mocks.计).toEqual([]);
  });

  it("原话在沟通里找不到的那条丢掉；对得上的带日期、类型、影响、原因、资源", async () => {
    mocks.回 = { stuck: [条("这句话谁也没说过"), 条("预算要等董事会批"), 条("预算要等董事会批", 2), 条("预算"), 条("预算得等董事会 / 批了才行")] };
    const 们 = await 成(负责);
    expect(们.map((x) => x.原话)).toEqual(["预算要等董事会批", "预算得等董事会 / 批了才行"]);
    expect(们[0]).toMatchObject({ 话: "预算还没批下来", 类型: "中度卡点", 影响: "项目暂停", 原因: [原因.name], 资源: "请主管出面" });
    expect(们[0].日期).toMatch(/^\d\d-\d\d$/);
    expect(mocks.计).toEqual(["ai-brief"]);
  });

  it("我看不到的沟通：不进提示、不当出处", async () => {
    mocks.回 = { stuck: [条("预算要等董事会批"), 条("想再看看别家方案")] };
    const 们 = await 成(市管);
    expect(mocks.词[0]).toContain("想再看看别家方案");
    expect(mocks.词[0]).not.toContain("董事会");
    expect(们.map((x) => x.原话)).toEqual(["想再看看别家方案"]);
  });

  it("回的不是约定格式：ok:false，照智能总结的失败话", async () => {
    mocks.回 = { story: "经过" };
    expect(await 找(负责, 客户)).toEqual({ ok: false, error: "AI 这次没回出卡点，请重试" });
  });

  it("字典外的原因丢掉；不认识的类型、影响留空", async () => {
    mocks.回 = { stuck: [条("预算要等董事会批", 1, { reasons: ["编出来的原因", 原因.name], type: "暂无卡点", impact: "很严重" })] };
    expect((await 成(负责))[0]).toMatchObject({ 原因: [原因.name], 类型: "", 影响: "" });
  });

  it("可记：出处沟通在这个项目上就用它，否则用该项目最近一条可见沟通；公海项目不列", async () => {
    mocks.回 = { stuck: [条("预算要等董事会批"), 条("对方嫌太长", 2)] };
    const 们 = await 成(负责);
    const 排 = (i: number) => [...们[i].可记].sort((a, b) => a.项目名.localeCompare(b.项目名));
    const 期 = [{ 项目id: 项目甲, 项目名: "编造项目甲", 沟通id: 甲沟通 }, { 项目id: 项目乙, 项目名: "编造项目乙", 沟通id: 乙沟通 }].sort((a, b) => a.项目名.localeCompare(b.项目名));
    expect(排(0)).toMatchObject(期);
    expect(排(1)).toMatchObject(期);
    expect(们[0].出处项目).toBe("编造项目甲");
    expect(排(0).map((x) => x.别处)).toEqual(期.map((x) => x.项目id !== 项目甲));
  });

  it("看得到项目、但不归 TA 跟：可记为空，说不归我，不叫人建项目", async () => {
    mocks.回 = { stuck: [条("想再看看别家方案")] };
    const 们 = await 成(市管);
    expect(们).toHaveLength(1);
    expect(们[0].可记).toEqual([]);
    expect(们[0].不能记).toBe("不归我");
    expect(市管沟通).toBeTruthy();
  });

  it("有能写的项目、项目上还没有沟通：可记为空，说没沟通", async () => {
    const id = (await prisma.customer.create({ data: { name: "编造未挂客户", phone: "", salesOwnerId: 负责.id } })).id;
    await 造沟通(id, 负责.id, "对方说预算要等董事会批，暂时定不下来，下个月再联系", 1);
    await prisma.project.create({ data: { name: "编造空项目", customerId: id, ownerId: 负责.id, creatorId: 下.id, phase: "商机", node: "方案报价", updatedAt: new Date(固定基准) } });
    mocks.回 = { stuck: [条("预算要等董事会批")] };
    const 们 = await 成(负责, id);
    expect(们).toHaveLength(1);
    expect(们[0]).toMatchObject({ 可记: [], 不能记: "没沟通" });
  });

  it("模型给了条目、原话全对不上：失败可重试", async () => {
    mocks.回 = { stuck: [条("这句话谁也没说过"), 条("另一句也没人说过"), 条("第三句同样没有")] };
    expect(await 找(负责, 客户)).toEqual({ ok: false, error: "这次找到的说法和沟通原文对不上，请重试" });
  });

  it("客户的项目都在公海：说在公海；客户真没项目：说没项目", async () => {
    const 造 = async (name: string) => {
      const id = (await prisma.customer.create({ data: { name, phone: "", salesOwnerId: 负责.id } })).id;
      await 造沟通(id, 负责.id, "对方说预算要等董事会批，暂时定不下来，下个月再联系", 1);
      return id;
    };
    const 海 = await 造("编造公海客户甲");
    await prisma.project.create({ data: { name: "编造公海项目二", customerId: 海, ownerId: 负责.id, creatorId: 下.id, phase: "商机", node: "方案报价", pooledAt: new Date(固定基准), updatedAt: new Date(固定基准) } });
    mocks.回 = { stuck: [条("预算要等董事会批")] };
    expect((await 成(负责, 海))[0]).toMatchObject({ 可记: [], 不能记: "公海" });
    expect((await 成(负责, await 造("编造无项目客户")))[0]).toMatchObject({ 可记: [], 不能记: "没项目" });
  });

  it("不是企业版：拒；企业版项目模式锁定开着，库里存了关也照常", async () => {
    const 存 = async (projectMode: boolean) => { await setSetting("business", { projectMode }); invalidateSettingsCache(); };
    try {
      await 存(false);
      expect(await 找(负责, 客户)).toEqual({ ok: true, 们: [] });
      expect(mocks.计).toEqual(["ai-brief"]);
      mocks.词.length = 0;
      mocks.计.length = 0;
      vi.stubEnv("CRM_ENTERPRISE", "");
      for (const 开 of [false, true]) {
        await 存(开);
        expect(await 找(负责, 客户)).toMatchObject({ ok: false });
      }
      expect(mocks.词).toEqual([]);
      expect(mocks.计).toEqual([]);
    } finally {
      vi.stubEnv("CRM_ENTERPRISE", "1");
      await 存(true);
    }
  });

  it("流式接口认 mode:stuck", async () => {
    mocks.回 = { stuck: [条("预算要等董事会批")] };
    const { POST } = await import("@/app/api/ai/stream/route");
    const 文 = await 以(负责, async () => (await POST(new Request("http://x/api/ai/stream", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: "stuck", customerId: 客户 }) }))).text());
    expect(文).toContain('"type":"result"');
    expect(文).toContain("预算还没批下来");
  });
});
