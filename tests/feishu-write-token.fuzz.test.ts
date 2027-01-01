/**
 * 飞书「不重复写」令号：带种子的随机顺序测试（T-0440 第三轮）。
 *
 * 每一步在一个全新的小世界里（一位客户、1～2 个项目、一条消息）演一遍「同一条消息被写两次」，随机组合这几维：
 *   慢写 —— 第一次写卡住，钟往后拨过 2 分钟（只拨 Date.now，不等真实时间），第二次点才放回待写、才写；
 *   两个进程 —— 第二次的卡内容带上不同的进程标记，绕开进程内的「确认过的卡」去重（等于另一个服务进程写的）；
 *   直写 —— 第一次是飞书直写那条链（处理入站消息），不是消息页上点的；
 *   另有：第二次选了另一个项目、第一次的结局（真写成 / 写成后抛错 / 写成后返回失败 / 没写返回失败）、两次谁先提交。
 * 每步之后查：① 这条消息最多一条有效跟进；② 再点一次（含拨过 2 分钟）不会停在「处理中」；③ 有跟进 = 入站行上记着它的编号。页上那条路最终必须恰好一条。
 *
 * 平常跑 12 个种子 × 6 步；长测：FUZZ_SEEDS=300 npx vitest run tests/feishu-write-token.fuzz.test.ts；FUZZ_SEED=种子 只跑那一个。
 * 故意验证：把写令号条件去掉（feishu-write-mark.ts 的 令条件 / 记入站编号）这个测试必须红。
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from "vitest";
import { defaultClient } from "@/lib/prisma";
import { resetDb } from "./reset";

const 开关 = new Map<string, boolean>();
const 身 = vi.hoisted(() => ({ 我: "", 偏: 0 }));
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => 开关.get("feishu-inbound") === true }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({ projectMode: true }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => ({ id: 身.我, name: "测试销售", email: "me", role: "SALES", title: "" }) }));

import * as 提醒模块 from "@/lib/biz-core/reclaim-day";
import { 挑客户写入 } from "@/packs/feishu/lib/feishu-inbox";
import { 处理入站消息 } from "@/packs/feishu/lib/feishu-direct";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 直写功能键 } from "@/lib/agent/direct-write";
import type { Proposal } from "@/lib/agent/proposals";

const 种子数 = Number(process.env.FUZZ_SEEDS ?? 12);
const 步数 = Number(process.env.FUZZ_STEPS ?? 6);
const 号我 = "ou_me";
let 我 = "";
let 序 = 0;

function 随机(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type 结局 = "真写成" | "写成后抛错" | "写成后返回失败" | "没写返回失败";
type 一步 = { 直写: boolean; 直写二占位: boolean; 慢: boolean; 另进程: boolean; 两项目: boolean; 二选另一个项目: boolean; 一结局: 结局; 二先完成: boolean };
const 出步 = (r: () => number): 一步 => ({
  直写: r() < 0.3,
  慢: r() < 0.8,
  另进程: r() < 0.5,
  两项目: r() < 0.5,
  二选另一个项目: r() < 0.5,
  一结局: (["真写成", "写成后抛错", "写成后返回失败", "没写返回失败"] as const)[Math.floor(r() * 4)],
  二先完成: r() < 0.5,
  // 直写被放回待写后，第二次（页上点的）也占位、卡在写那一步：第一次（直写）后来的收尾不能把它冲掉
  直写二占位: r() < 0.6,
});

const 门 = () => { let 开!: () => void; const 等 = new Promise<void>((x) => { 开 = x; }); return { 开, 等 }; };
const 真写 = async (c: unknown) => (await import("@/app/(app)/dashboard/apply")).applyProposal(c as never);
const 读 = (id: string) => defaultClient.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } });
const 挑 = (id: string, 客: string, 写?: (c: Proposal) => Promise<unknown>, 项?: string) =>
  以谁的身份(我, () => 挑客户写入({ id: 我 } as never, id, 客, 写 as never, 项).then((r) => r as unknown, (e: Error) => ({ 抛: e.message })));
const 统计 = { 步: 0, 页: 0, 直: 0, 写成: 0, 慢: 0, 直占: 0 };

async function 演一步(标: string, p: 一步, 记: string[]) {
  身.偏 = 0;
  统计.步++;
  const 客 = (await defaultClient.customer.create({ data: { contacts: { create: { name: "王经理", isPrimary: true } }, name: `${标}星河公司`, phone: "", salesOwnerId: 我 } })).id;
  const 甲 = await defaultClient.project.create({ data: { name: `${标}项目甲`, customerId: 客, ownerId: 我, creatorId: 我 } });
  const 乙 = p.两项目 && !p.直写 ? await defaultClient.project.create({ data: { name: `${标}项目乙`, customerId: 客, ownerId: 我, creatorId: 我 } }) : null;
  const 文 = `${标}第${++序}条 客户问了报价和交期`;
  const 跟进们 = () => defaultClient.followUp.findMany({ where: { customerId: 客, deletedAt: null }, select: { id: true } });
  const g1 = 门(), g2 = 门();
  const 一写 = (c: Proposal) => async (): Promise<unknown> => {
    if (p.一结局 === "没写返回失败") { await g1.等; return { ok: false, error: "没写成" }; }
    await g1.等;
    const r = await 真写({ ...c, 进程: 1 });
    if (p.一结局 === "写成后抛错") throw new Error("收尾出错");
    if (p.一结局 === "写成后返回失败") return { ok: false, error: "写完才报错" };
    return r;
  };
  const 钟拨过 = () => { 身.偏 += 3 * 60_000; 统计.慢++; };
  let 行id = "";
  let r一: Promise<unknown>;
  if (p.直写) {
    统计.直++;
    // 直写：认出唯一一位客户，直接写；一个项目才直写（几个项目会改出选项目的卡）
    开关.set(直写功能键, true);
    const 行 = await defaultClient.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `${标}-d${序}`, senderExternalId: 号我, rawContent: JSON.stringify({ event: { message: { message_id: `om_${标}`, message_type: "text", content: JSON.stringify({ text: `${标}星河公司${文}` }) } } }), status: "pending" } });
    行id = 行.id;
    const 卡 = { id: "c1", kind: "add_followup", customerId: 客, customerName: "x", type: "WECHAT", title: "", content: 文, occurredAt: "", reason: "r" } as unknown as Proposal;
    if (p.一结局 === "写成后抛错") vi.spyOn(提醒模块, "客户跟进后勾掉将回收提醒").mockRejectedValueOnce(new Error("库没通"));
    r一 = 处理入站消息(行.id, { 接口: { 取消息: async () => null, 下载: async () => null } as never, 识图: async () => null, 出卡: async () => ({ 卡们: [卡] }), 写卡: (async (_u: unknown, c: Proposal) => 一写(c)()) as never, 回执发: async () => {}, 卡: { 不发卡: true } as never }).then((r) => r as unknown, (e: Error) => ({ 抛: e.message }));
    await vi.waitFor(async () => { expect((await 读(行id)).draftJson ?? "").toContain("写令"); }, { timeout: 5000 });
    let r二直: Promise<unknown> | null = null;
    let 二直占住 = false;
    if (p.慢) {
      钟拨过(); await 挑(行id, 客);
      if (p.直写二占位) {
        const 令前 = (await 读(行id)).draftJson;
        r二直 = 挑(行id, 客, async (c) => { await g2.等; return 真写(p.另进程 ? { ...c, 进程: 2 } : c); });
        await Promise.race([vi.waitFor(async () => { const x = await 读(行id); expect(x.status === "processing" && x.draftJson !== 令前).toBe(true); }, { timeout: 3000 }).then(() => { 二直占住 = true; }, () => {}), r二直]);
      }
    }
    记.push(`直写 慢=${p.慢} 一结局=${p.一结局} 第二次占位=${二直占住} 二先完成=${p.二先完成}`);
    let 二直结果: unknown = null;
    if (r二直 && p.二先完成) { g2.开(); 二直结果 = await r二直; g1.开(); await r一; }
    else { g1.开(); await r一; if (r二直) { g2.开(); 二直结果 = await r二直; } }
    // 第二次已占位（拿到了新令号）：直写那一次不管怎么收场，都不能误伤它
    if (二直占住) 统计.直占++;
    if (二直占住) expect(二直结果, "⑤ 直写被放回后第二次已占位，却被直写第一次的收尾误伤").toMatchObject({ ok: true });
  } else {
    统计.页++;
    const 草 = { 文, 卡: { id: "c1", kind: "add_followup", customerId: "", customerName: "x", type: "WECHAT", title: "", content: 文, occurredAt: "", reason: "r" }, 候选: [客], 原因: "x" };
    const 行 = await defaultClient.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `${标}-p${序}`, senderExternalId: 号我, rawContent: "{}", status: "draft", draftJson: JSON.stringify({ ...草, 成员id: 我 }) } });
    行id = 行.id;
    if (p.一结局 === "写成后抛错") vi.spyOn(提醒模块, "客户跟进后勾掉将回收提醒").mockRejectedValueOnce(new Error("库没通"));
    r一 = 挑(行id, 客, async (c) => 一写(c)(), 甲.id);
    await vi.waitFor(async () => { expect((await 读(行id)).status).toBe("processing"); }, { timeout: 5000 });
    if (p.慢) { 钟拨过(); await 挑(行id, 客); }
    const 项二 = p.二选另一个项目 && 乙 ? 乙.id : 甲.id;
    const 令前 = (await 读(行id)).draftJson;
    const r二 = 挑(行id, 客, async (c) => { await g2.等; return 真写(p.另进程 ? { ...c, 进程: 2 } : c); }, 项二);
    // 二已占位（卡在门口）或者被挡回来（没满 2 分钟）：两种都往下走
    let 二占住 = false;
    await Promise.race([vi.waitFor(async () => { const x = await 读(行id); expect(x.status === "processing" && x.draftJson !== 令前).toBe(true); }, { timeout: 3000 }).then(() => { 二占住 = true; }, () => {}), r二]);
    let 二结果: unknown;
    if (p.二先完成) { g2.开(); 二结果 = await r二; g1.开(); await r一; } else { g1.开(); await r一; g2.开(); 二结果 = await r二; }
    // ⑤ 二已占位（拿到了新令号）：不管一怎么收场（失败退回 / 抛错 / 先写成），二都不该被一误伤——二要么自己写成，要么认到一写成的那条，回的是成功
    if (二占住) expect(二结果, "⑤ 二已占位却被第一次的收尾误伤（退回待写 / 清编号）").toMatchObject({ ok: true });
    记.push(`页 慢=${p.慢} 另进程=${p.另进程} 二选另一个项目=${p.二选另一个项目 && !!乙} 一结局=${p.一结局} 二先完成=${p.二先完成}`);
  }
  // 再点一次（含拨过 2 分钟）：不许停在处理中、不许多一条
  钟拨过();
  for (let i = 0; i < 2; i++) await 挑(行id, 客, undefined, 甲.id);
  const 后们 = await 跟进们();
  const 行 = await 读(行id);
  expect(后们.length, "① 一条消息有了两条有效跟进").toBeLessThanOrEqual(1);
  expect(行.status, "② 再点以后还停在处理中").not.toBe("processing");
  if (后们.length) { 统计.写成++; expect(行.followUpId, "③ 写成的跟进没记到入站行上（再点会写第二条）").toBe(后们[0].id); }
  if (!p.直写) expect(后们.length, "④ 页上这条路最终没写成（卡死 / 丢了）").toBe(1);
}

beforeAll(async () => {
  await resetDb();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const u = await defaultClient.user.create({ data: { email: "me", name: "测试销售", title: "销售", role: "SALES", password: "x", feishuOpenId: 号我 } });
  我 = 身.我 = u.id;
  await defaultClient.entMember.create({ data: { userId: 我, bizRole: "sales" } });
  await defaultClient.$queryRawUnsafe("PRAGMA synchronous=OFF");
  invalidateSettingsCache();
  await setSetting("enterprise.rule.org_scope", true);
  忘掉企业版范围();
  开关.set("feishu-inbound", true);
  // 只拨 Date.now（不拨 new Date），注入的钟
  const 真 = Date.now.bind(Date);
  vi.spyOn(Date, "now").mockImplementation(() => 真() + 身.偏);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
beforeEach(async () => { await defaultClient.inboundCommunicationIngest.deleteMany(); });
afterAll(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await resetDb();
  await defaultClient.$disconnect();
});

describe("飞书不重复写：令号 + 慢写 / 两个进程 / 直写 随机顺序", () => {
  const 种子们 = process.env.FUZZ_SEED ? [Number(process.env.FUZZ_SEED)] : Array.from({ length: 种子数 }, (_, i) => 20260 + i * 7919);
  it(`${种子们.length} 个种子 × ${步数} 步`, async () => {
    const 挂们: string[] = [];
    for (const seed of 种子们) {
      const r = 随机(seed);
      const 记: string[] = [];
      try {
        for (let i = 0; i < 步数; i++) await 演一步(`s${seed}b${i}`, 出步(r), 记);
      } catch (e) {
        挂们.push(`种子 ${seed}：${(e as Error).message.split("\n")[0]}\n  ${记.map((x, i) => `${i + 1}. ${x}`).join("\n  ")}`);
        if (挂们.length >= 3) break;
      }
    }
    if (种子数 > 50) process.stdout.write(`令号随机统计 ${JSON.stringify(统计)}\n`);
    expect(挂们.join("\n"), "随机顺序查出问题").toBe("");
    expect(统计.写成, "几乎没写成过，随机测试在空转").toBeGreaterThanOrEqual(种子们.length);
    expect(统计.慢, "没有走到慢写").toBeGreaterThan(0);
    expect(统计.直, "没有走到直写").toBeGreaterThan(0);
    expect(统计.直占, "没有走到「直写被放回后第二次也占位」").toBeGreaterThan(0);
  }, Math.max(120_000, 种子们.length * 步数 * 400));
});
