/**
 * T-0521 补齐：回复认客户的守卫用例（改坏会红）、记忆确认卡的候选全、限定层、失败回滚带条件。
 * 真入口（处理入站消息）、编造数据、注入替身、固定时钟。
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";
import { zipSync, strToU8 } from "fflate";
import { prisma } from "@/lib/prisma";
import { 补业务角色 } from "./helpers/ent-role-fill";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => 开关.get("feishu-inbound") === true }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));
vi.mock("@/lib/agent/paste-autofill", async (原) => ({ ...(await 原<object>()), 粘贴直写后续: async () => ({}) }));
/** 搜客户被调用时先跑一下的钩子：模拟「读到草稿之后、写之前」别处动了这张卡 */
const 搜时钩: { f: (() => Promise<void>) | null } = { f: null };
vi.mock("@/packs/feishu/lib/feishu-inbox", async (原) => {
  const m = await 原<typeof import("@/packs/feishu/lib/feishu-inbox")>();
  return { ...m, 搜客户: async (q: string, me?: { id: string }) => { await 搜时钩.f?.(); return m.搜客户(q, me); } };
});
vi.mock("@/lib/agent/run", async (原) => ({ ...(await 原<object>()), runAgent: async () => ({ proposals: [], text: "" }) }));

import { 处理入站消息, 读草稿 } from "@/packs/feishu/lib/feishu-direct";
import { 读卡片态, 初始态, 存态, 忙超时毫秒, 画卡 } from "@/packs/feishu/lib/feishu-card-flow";
import { 处理卡片回调 } from "@/packs/feishu/lib/feishu-card-action";
import { 记忆确认卡候选全 } from "@/packs/feishu/lib/feishu-remember";
import { 清回执记录 } from "@/packs/feishu/lib/feishu-receipt";
import { 清认人缓存 } from "@/packs/feishu/lib/feishu-identity";
import { 直写功能键 } from "@/lib/agent/direct-write";
import type { Proposal } from "@/lib/agent/proposals";

afterAll(() => prisma.$disconnect());

const T0 = 1_800_000_000_000; // 固定时钟
const 号我 = "ou_me";
let 我 = "";
let 发号 = 号我;
let seq = 0;
const 回们: string[] = [];
const 更新们: unknown[] = [];
const 更新卡行为: { f: (() => Promise<void>) | null } = { f: null };
const 依赖 = (现在 = T0) => ({
  回执发: async (_o: string, m: { 正文: string }) => { 回们.push(m.正文); },
  卡: { 现在: () => 现在, 发卡: async () => "om_x", 更新卡: async (_h: string, c: unknown) => { await 更新卡行为.f?.(); 更新们.push(c); } },
  识图: async () => null,
  认人: { 查: async () => ({ ok: true as const, openId: 发号 }) },
  接口: { 取消息: async () => [], 取资源: async () => new Uint8Array() },
});
const 文事件 = (text: string) => JSON.stringify({ event: { sender: { sender_id: { open_id: 发号, union_id: "on_u" } }, message: { message_id: `om_${++seq}`, message_type: "text", content: JSON.stringify({ text }) } } });
const 建客户 = (name: string, 额外: Record<string, unknown> = {}) => prisma.customer.create({ data: { name, phone: "", salesOwnerId: 我, ...额外 } });
const 提案 = (): Proposal => ({ id: "c1", kind: "add_followup", customerId: "", customerName: "x", type: "WECHAT", title: "", content: "要点内容", occurredAt: "", reason: "r" }) as unknown as Proposal;
async function 选人卡(偏移 = 60_000, 消息号 = "om_card") {
  const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `pk${++seq}`, senderExternalId: 发号, rawContent: "{}", status: "draft", receivedAt: new Date(T0 - 偏移), draftJson: JSON.stringify({ 文: "原文", 卡: 提案(), 候选: [], 原因: "没能认出是哪位客户，请挑一位" }) } });
  await 存态(行.id, { ...初始态({ 模式: "选人", 客户名: "", 要点: "没能认出", 附: [], 待办卡: [], AI要点: "聊了报价" }), 消息号 });
  return 行;
}
const 回复 = async (text: string, 现在 = T0, 依 = 依赖(现在)) => {
  const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `rp${++seq}`, senderExternalId: 发号, rawContent: 文事件(text), status: "pending", receivedAt: new Date(T0) } });
  const r = await 处理入站消息(行.id, 依);
  return { r, 行: await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } }) };
};
const 读行 = (id: string) => prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } });
const 读卡 = async (id: string) => { const r = await 读行(id); return { r, 态: 读卡片态(r.draftJson), j: JSON.parse(r.draftJson!) as { 候选: string[]; 总结?: string; 候选全?: string[] } }; };

beforeEach(async () => {
  清回执记录(); 清认人缓存(); 发号 = 号我;
  await resetDb();
  开关.clear(); 开关.set("feishu-inbound", true); 开关.set(直写功能键, true);
  回们.length = 0; 更新们.length = 0; 搜时钩.f = null; 更新卡行为.f = null;
  for (const k of ["APP_ID", "APP_SECRET", "ENCRYPT_KEY", "VERIFICATION_TOKEN"]) vi.stubEnv(`ENT_FEISHU_BOT_${k}`, "");
  我 = (await prisma.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: 号我 } })).id;
  await 补业务角色();
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });

describe("守卫 1：找卡只认发送人自己的卡", () => {
  it("两位发送人各有一张选人卡：甲回客户名只改甲的，乙的卡和草稿一字不变；乙回只改乙的", async () => {
    const 乙号 = "ou_b";
    await prisma.user.create({ data: { email: "b", name: "bob", title: "销售", role: "SALES", password: "x", feishuOpenId: 乙号 } });
    await 补业务角色();
    const a = await 建客户("示例甲"); const b = await 建客户("示例乙");
    const 甲卡 = await 选人卡(120_000, "om_a");
    发号 = 乙号;
    const 乙卡 = await 选人卡(60_000, "om_b"); // 乙的卡更新，不限发送人的话甲回复会撞上它
    const 乙前 = await 读行(乙卡.id);
    发号 = 号我;
    await 回复("示例甲");
    expect((await 读卡(甲卡.id)).j.候选).toEqual([a.id]);
    const 乙后 = await 读行(乙卡.id);
    expect(乙后.draftJson).toBe(乙前.draftJson);
    expect(乙后.customerId).toBe(乙前.customerId);
    expect(乙后.status).toBe("draft");
    发号 = 乙号;
    await 回复("示例乙");
    expect((await 读卡(乙卡.id)).j.候选).toEqual([b.id]);
    expect((await 读卡(甲卡.id)).j.候选).toEqual([a.id]);
  });
});

describe("守卫 2：改卡是条件更新", () => {
  it("读到草稿之后、写之前别处改了草稿：这次不许盖掉别处写的，重读再合", async () => {
    const a = await 建客户("示例甲");
    const 卡 = await 选人卡();
    搜时钩.f = async () => {
      搜时钩.f = null;
      const 现 = await 读行(卡.id);
      await prisma.inboundCommunicationIngest.update({ where: { id: 卡.id }, data: { draftJson: JSON.stringify({ ...JSON.parse(现.draftJson!), 总结: "别处刚写进去的总结" }) } });
    };
    const { 行 } = await 回复("示例甲");
    expect(行.status).toBe("discarded");
    const { j, 态 } = await 读卡(卡.id);
    expect(j.总结).toBe("别处刚写进去的总结");
    expect(j.候选).toEqual([a.id]);
    expect(态?.模式).toBe("写前确认");
  });
});

describe("守卫 3：卡在「正在处理」", () => {
  it("忙锁内回客户名：回「这张卡正在处理」，卡一字不变，不改飞书上的卡", async () => {
    await 建客户("示例甲");
    const 卡 = await 选人卡();
    await 存态(卡.id, { ...(await 读卡(卡.id)).态!, 忙: T0 - 1000 });
    const 前 = (await 读行(卡.id)).draftJson;
    await 回复("示例甲");
    expect(回们.some((t) => t.includes("这张卡正在处理，请稍后再回一次"))).toBe(true);
    expect((await 读行(卡.id)).draftJson).toBe(前);
    expect(更新们.length).toBe(0);
  });
  it("忙锁已过期（超过忙超时）：不算正在处理，照常认", async () => {
    const a = await 建客户("示例甲");
    const 卡 = await 选人卡();
    await 存态(卡.id, { ...(await 读卡(卡.id)).态!, 忙: T0 - 忙超时毫秒 - 1000 });
    await 回复("示例甲");
    expect((await 读卡(卡.id)).j.候选).toEqual([a.id]);
  });
});

describe("并发的真实回话（原「网页先占位」「两条回复同时到」）", () => {
  it("找到卡之后、写之前网页占了位（状态离开 draft）：回「这张卡已经处理过了」，短句落已忽略，不改卡", async () => {
    await 建客户("示例甲");
    const 卡 = await 选人卡();
    搜时钩.f = async () => { 搜时钩.f = null; await prisma.inboundCommunicationIngest.update({ where: { id: 卡.id }, data: { status: "processing" } }); };
    const { 行 } = await 回复("示例甲");
    expect(回们.some((t) => t.includes("这张卡已经处理过了，请看最新的卡片或到系统里操作"))).toBe(true);
    expect(行.status).toBe("discarded");
    expect((await 读卡(卡.id)).态?.模式).toBe("选人");
    expect(更新们.length).toBe(0);
  });
  it("两条回复同时到（连跑 20 遍）：不看先后都稳——最后卡只认其中一位、选版只按成功次数涨、没有一条无声丢", async () => {
    for (let i = 0; i < 20; i++) {
      await resetDb();
      我 = (await prisma.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: 号我 } })).id;
      await 补业务角色();
  await 补业务角色();
      回们.length = 0; 更新们.length = 0;
      const a = await 建客户("示例甲"); const b = await 建客户("示例乙");
      const 卡 = await 选人卡();
      const 先前选版 = (await 读卡(卡.id)).态?.选版 ?? 0;
      const [x, y] = await Promise.all([回复("示例甲", T0 + 1), 回复("示例乙", T0 + 2)]);
      const 后 = await 读卡(卡.id);
      // 最后卡只认其中一位，且就是写成功的最后一条回复
      expect(后.j.候选.length, `第 ${i} 遍`).toBe(1);
      expect([a.id, b.id]).toContain(后.j.候选[0]);
      expect(后.j.候选[0], `第 ${i} 遍`).toBe(后.态?.选版 === T0 + 1 ? a.id : b.id);
      expect([T0 + 1, T0 + 2]).toContain(后.态!.选版);
      expect(后.态!.选版!).toBeGreaterThan(先前选版);
      // 每条回复要么改成了卡（更新卡一次）、要么回了「已处理过」，不会无声丢；两条都落已忽略
      const 已处理 = 回们.filter((t) => t.includes("已经处理过")).length;
      expect(更新们.length + 已处理, `第 ${i} 遍`).toBe(2);
      expect(更新们.length).toBeGreaterThanOrEqual(1);
      expect(x.行.status).toBe("discarded"); expect(y.行.status).toBe("discarded");
    }
  }, 180_000);
});

describe("失败回滚带条件", () => {
  it("改卡抛错、而这之间别处改了草稿：换回原样不许盖掉别处写的；回「没处理成」，短句不落已忽略", async () => {
    await 建客户("示例甲");
    const 卡 = await 选人卡();
    更新卡行为.f = async () => {
      更新卡行为.f = null;
      const 现 = await 读行(卡.id);
      await prisma.inboundCommunicationIngest.update({ where: { id: 卡.id }, data: { draftJson: JSON.stringify({ ...JSON.parse(现.draftJson!), 总结: "中间别人写的总结" }) } });
      throw new Error("飞书挂了");
    };
    const { 行 } = await 回复("示例甲");
    expect(行.status).not.toBe("discarded");
    expect(回们.some((t) => t.includes("没处理成，请再回一次"))).toBe(true);
    expect((await 读卡(卡.id)).j.总结).toBe("中间别人写的总结");
  });
  it("没人插手时：换回原样，连客户号也还原（回复认出的确认卡改人失败后仍指向原来那位）", async () => {
    const a = await 建客户("示例甲"); await 建客户("示例乙");
    const 卡 = await 选人卡();
    await 回复("示例甲");
    expect((await 读行(卡.id)).customerId).toBe(a.id);
    const 前 = (await 读行(卡.id)).draftJson;
    更新卡行为.f = async () => { 更新卡行为.f = null; throw new Error("飞书挂了"); };
    await 回复("示例乙", T0 + 1000);
    const 后 = await 读行(卡.id);
    expect(后.draftJson).toBe(前);
    expect(后.customerId).toBe(a.id);
  });
});

describe("记忆出确认卡：候选全", () => {
  const 微包 = (原文: string) => zipSync({ "聊天记录.txt": strToU8(["·路人乙", "2000年3月5日 09:05", 原文, "", "·becky", "2000年3月5日 09:06", "好的，下周给你报价"].join("\n")) });
  const 包事件 = JSON.stringify({ event: { message: { message_id: "om_zip", message_type: "file", content: JSON.stringify({ file_key: "k", file_name: "聊天.zip" }) } } });
  it("函数：认出的那位在最前，AI 其他候选和原文点名的本人客户并进来，去重", async () => {
    const a = await 建客户("示例甲"); const b = await 建客户("示例乙"); const c = await 建客户("示例丙");
    const 全 = await 以谁的身份(我, () => 记忆确认卡候选全({ 认id: a.id, AI候选: [c.id, a.id], 我id: 我, 点名文: "顺便问下示例乙的报价" }));
    expect(全[0]).toBe(a.id);
    expect([...全].sort()).toEqual([a.id, b.id, c.id].sort());
  });
  it("真入口：记住的昵称出确认卡，原文点名的另一位进草稿「候选全」；点「不是这位」回选人卡能看到他，被否认的那位不在内", async () => {
    const a = await 建客户("示例甲"); const b = await 建客户("示例乙");
    const f = await prisma.followUp.create({ data: { type: "WECHAT", title: "", content: "x", status: "已完成", customerId: a.id, ownerId: 我 } });
    await prisma.inboundCommunicationIngest.create({
      data: {
        channel: "feishu", externalMessageId: "rmold1", senderExternalId: 号我, rawContent: "", status: "confirmed", customerId: a.id, followUpId: f.id, receivedAt: new Date(1_000_000_000_000),
        draftJson: JSON.stringify({ 文: "x", 卡: null, 候选: [a.id], 原因: "认出多位可能的客户，请挑一位", 卡片态: { 模式: "已写入", 客户名: "x", 要点: "x", 附: [], 条: [{ 谁: "路人乙", 时间: "", 类: "文本", 文: "x" }, { 谁: "becky", 时间: "", 类: "文本", 文: "y" }] } }),
      },
    });
    const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: "rm1", senderExternalId: 号我, rawContent: 包事件, status: "pending" } });
    await 处理入站消息(行.id, { ...依赖(), 接口: { 取消息: async () => [], 取资源: async () => 微包("想了解一下示例乙那边的报价") }, 出卡: async () => ({ 卡们: [] }), 写卡: async () => ({ ok: true, message: "x" }) as never });
    const 后 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } });
    expect(读卡片态(后.draftJson)?.模式).toBe("写前确认");
    expect(读草稿(后.draftJson)?.候选).toEqual([a.id]);
    const 草 = JSON.parse(后.draftJson!) as { 候选全?: string[] };
    expect(草.候选全).toEqual(expect.arrayContaining([a.id, b.id]));
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { draftJson: JSON.stringify({ ...草, 卡片态: { ...读卡片态(后.draftJson)!, 消息号: "om_card" } }) } });
    const r = await 处理卡片回调(
      { header: { event_id: "ev_nt", event_type: "card.action.trigger" }, event: { operator: { open_id: 号我 }, action: { value: { act: "notthis" }, tag: "button" }, context: { open_message_id: "om_card" } } },
      { 现在: () => T0, 更新卡: async () => {}, 搜昵称: async () => [] },
    );
    await r.后台;
    const 终 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } });
    const j = JSON.parse(终.draftJson!) as { 候选: string[]; 否认?: string[] };
    expect(读卡片态(终.draftJson)?.模式).toBe("选人");
    expect(j.候选).toContain(b.id);
    expect(j.候选).not.toContain(a.id);
    expect(j.否认).toEqual([a.id]);
    void 画卡;
  });
});

describe("限定层：开着「按组织看客户」", () => {
  const 别人客户名 = "远山机电设备有限公司";
  let 同事id = "", 经理id = "";
  const 造组织 = async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await setSetting(规则.按组织看客户.key, true);
    const 甲部 = await prisma.entDept.create({ data: { name: "甲部" } });
    const 乙部 = await prisma.entDept.create({ data: { name: "乙部" } });
    const 经理 = await prisma.user.create({ data: { email: "mgr", name: "经理甲", title: "", role: "MANAGER", password: "x", feishuOpenId: "ou_mgr" } });
    const 别经理 = await prisma.user.create({ data: { email: "mgr2", name: "经理乙", title: "", role: "MANAGER", password: "x" } });
    const 同事 = await prisma.user.create({ data: { email: "other", name: "同事乙", title: "", role: "SALES", password: "x" } });
    await prisma.entMember.deleteMany();
    await prisma.entMember.createMany({
      data: [
        { userId: 经理.id, bizRole: "sales_mgr", deptId: 甲部.id },
        { userId: 别经理.id, bizRole: "sales_mgr", deptId: 乙部.id },
        { userId: 我, bizRole: "sales", deptId: 甲部.id, managerId: 经理.id },
        { userId: 同事.id, bizRole: "sales", deptId: 乙部.id, managerId: 别经理.id },
      ],
    });
    invalidateSettingsCache(); 忘掉企业版范围();
    同事id = 同事.id; 经理id = 经理.id;
  };
  it("销售回「看不到的客户」（别部同事名下）的名字：当没找到，回话不露全名、不露个数，卡不动", async () => {
    await 造组织();
    await prisma.customer.create({ data: { name: 别人客户名, phone: "", salesOwnerId: 同事id } });
    await prisma.customer.create({ data: { name: `${别人客户名}二部`, phone: "", salesOwnerId: 同事id } });
    const 卡 = await 选人卡();
    const 前 = (await 读行(卡.id)).draftJson;
    const { 行 } = await 回复("远山机电");
    const 话 = 回们.join("|");
    expect(话).toContain("没找到「远山机电」");
    expect(话).not.toContain(别人客户名);
    expect(话).not.toMatch(/找到 \d+ 位|多 位|还有/);
    expect(行.status).toBe("seen");
    expect((await 读行(卡.id)).draftJson).toBe(前);
    expect(更新们.length).toBe(0);
  });
  it("销售管理回下属的客户名：能认出（本人看得到的才进候选）", async () => {
    await 造组织();
    const 下属客 = await 建客户("下属名下的客户"); // 我 是经理的下属
    await prisma.customer.create({ data: { name: "别部的某客户", phone: "", salesOwnerId: 同事id } });
    await prisma.user.update({ where: { id: 经理id }, data: { feishuOpenId: "ou_mgr" } });
    发号 = "ou_mgr";
    const 卡 = await 选人卡();
    await 回复("下属名下的客户");
    expect((await 读卡(卡.id)).j.候选).toEqual([下属客.id]);
    expect((await 读卡(卡.id)).态?.模式).toBe("写前确认");
    // 别部的客户：销售管理也看不到，当没找到
    await 回复("别部的某客户");
    expect(回们.some((t) => t.includes("没找到「别部的某客户」"))).toBe(true);
  });
});
