/**
 * T-0389 审后修甲：飞书卡片回调的审后必改（真测试库 + 注入时钟 / 替身出卡）。
 * 钉住：改内容前核正文和版本不盖人刚改的、忙锁长过 AI 上限且丢锁的那次什么都不写、重出只认这位客户的唯一一张跟进卡、
 *       人挑的客户去文字后能更新、选人卡带搜索链接和 AI 要点、待办逐条记已写、勾选项超 30 个合成一行、真改内容 / 真撤销 / 真删附件走真函数。
 * 时间一律注入固定时钟；客户名、聊天内容都是编造。
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { 北京日 } from "./helpers/beijing-date";
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => 开关.get("feishu-inbound") === true }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({ projectMode: true }) }));

import "@/app/api/attachments/access"; // 认附件父记录开机时登记，这里照样登记（T-1798）
import { 处理卡片回调, type 回调依赖 } from "@/packs/feishu/lib/feishu-card-action";
import { 存态, 读卡片态, 初始态, 忙超时毫秒, 画卡, 项们of, type 卡片态 } from "@/packs/feishu/lib/feishu-card-flow";
import type { Proposal } from "@/lib/agent/proposals";

const T0 = 1_800_000_000_000;
const 号我 = "ou_me";
let 我 = "";
let 客户 = "";
let seq = 0;
const 更新们: { 号: string; 卡: unknown }[] = [];
const 依赖 = (额外: Partial<回调依赖> = {}): 回调依赖 => ({ 现在: () => T0, 更新卡: async (号, 卡) => { 更新们.push({ 号, 卡 }); }, ...额外 });
const 点 = (消息号: string, act: string, 额外: { i?: number; 表单?: Record<string, unknown>; 事件?: string } = {}) => ({
  header: { event_id: 额外.事件 ?? `ev${++seq}`, event_type: "card.action.trigger" },
  event: {
    operator: { open_id: 号我 },
    action: { value: { act, ...(额外.i !== undefined ? { i: 额外.i } : {}) }, ...(额外.表单 ? { form_value: 额外.表单 } : {}), tag: "button" },
    context: { open_message_id: 消息号 },
  },
});
const 跑 = async (事件: Record<string, unknown>, 依 = 依赖()) => {
  const r = await 处理卡片回调(事件, 依);
  await r.后台;
  return r.响应.toast;
};
const 读态 = async (id: string) => 读卡片态((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } })).draftJson)!;
const 正文 = async (id: string) => (await prisma.followUp.findUniqueOrThrow({ where: { id } })).content;
const 提案 = (c: string, 给 = ""): Proposal => ({ id: "c1", kind: "add_followup", customerId: 给 || 客户, customerName: "x", type: "WECHAT", title: "", content: c, occurredAt: "", reason: "r" }) as unknown as Proposal;
const 微信条 = [
  { 谁: "甲", 时间: "T1", 类: "文字" as const, 文: "你好" },
  { 谁: "甲", 时间: "T2", 类: "图片" as const, 文: "", 文件: "a.png" },
];

async function 已写入行(opts: { 内容?: string; 待办卡?: Proposal[]; 附数?: number; 附件id们?: string[] } = {}) {
  const 内容 = opts.内容 ?? "聊了报价";
  const f = await prisma.followUp.create({ data: { type: "WECHAT", title: "", content: 内容, status: "已完成", customerId: 客户, ownerId: 我, createdAt: new Date(T0 - 60_000) } });
  const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `e${++seq}`, senderExternalId: 号我, rawContent: "{}", status: "confirmed", customerId: 客户, followUpId: f.id } });
  const n = opts.附数 ?? 1;
  const 附 = Array.from({ length: n }, (_, i) => ({ 序号: i, 类: "图片" as const, 名: i === 0 ? "a.png" : `p${i}.png`, 识出: i === 0 ? "报价单" : null, 附件id: opts.附件id们?.[i] ?? `att${i}` }));
  const 态 = 初始态({ 模式: "已写入", 客户名: "星河", 要点: 内容, 附, 待办卡: opts.待办卡 ?? [], 写入内容: 内容 });
  态.条 = 微信条;
  态.图字 = [["a.png", "报价单"]];
  const 消息号 = `om_${行.id}`;
  await 存态(行.id, { ...态, 消息号 });
  return { 行, f, 消息号 };
}

beforeEach(async () => {
  await resetDb();
  开关.clear();
  更新们.length = 0;
  开关.set("feishu-inbound", true);
  vi.unstubAllEnvs();
  const u = await prisma.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: 号我 } });
  我 = u.id;
  客户 = (await prisma.customer.create({ data: { name: "星河贸易有限公司", phone: "", salesOwnerId: 我 } })).id;
});
afterAll(async () => { await prisma.$disconnect(); });

const 去文字表单 = { text: false, "img-0": true };

describe("必改 1：不盖人刚改的正文、锁过期的那次什么都不写", () => {
  it("A 出卡途中有人在网页改了正文：人写的保留，附件不动，卡落已变动（走真的改内容链）", async () => {
    const { 行, f, 消息号 } = await 已写入行();
    const 撤附件 = vi.fn(async () => null);
    await 跑(点(消息号, "update", { 表单: { text: false, "img-0": true } }), 依赖({
      能删附件: async () => null, 能改内容: async () => null, 撤附件,
      出卡: async () => { await prisma.followUp.update({ where: { id: f.id }, data: { content: "人刚改的内容" } }); return { 卡们: [提案("AI 要点")] }; },
    }));
    expect(await 正文(f.id)).toBe("人刚改的内容");
    expect(撤附件).not.toHaveBeenCalled();
    const 态 = await 读态(行.id);
    expect(态.终).toBe("已变动");
    expect(态.附.map((a) => a.附件id)).toEqual(["att0"]);
  });
  it("A' 只改了标题（正文没变、updatedAt 变了）：版本闸门挡住，什么都不改、卡回到可点", async () => {
    const { 行, f, 消息号 } = await 已写入行();
    const 撤附件 = vi.fn(async () => null);
    await 跑(点(消息号, "update", { 表单: { text: false, "img-0": true } }), 依赖({
      能删附件: async () => null, 能改内容: async () => null, 撤附件,
      出卡: async () => { await prisma.followUp.update({ where: { id: f.id }, data: { title: "改了标题", updatedAt: new Date(f.updatedAt.getTime() + 5000) } }); return { 卡们: [提案("AI 要点")] }; },
    }));
    expect(await 正文(f.id)).toBe("聊了报价");
    expect(撤附件).not.toHaveBeenCalled();
    expect(JSON.stringify(更新们.at(-1)?.卡)).toContain("没有成功");
    expect((await 读态(行.id)).忙).toBeUndefined();
  });
  it("B 锁过期后第二次点接手：先点的那次回来什么都不写、不删附件、不改卡", async () => {
    const { 行, f, 消息号 } = await 已写入行();
    let 放行!: () => void;
    const 卡住 = new Promise<void>((r) => { 放行 = r; });
    const 撤1 = vi.fn(async () => null);
    const 撤2 = vi.fn(async () => null);
    const 一 = await 处理卡片回调(点(消息号, "update", { 表单: { text: true, "img-0": false } }), 依赖({
      能删附件: async () => null, 能改内容: async () => null, 撤附件: 撤1,
      出卡: async () => { await 卡住; return { 卡们: [提案("第一次的要点")] }; },
    }));
    // 锁还没过期：第二次点被挡
    expect((await 处理卡片回调(点(消息号, "update", { 表单: 去文字表单 }), 依赖())).响应.toast.type).toBe("warning");
    // 锁过期（注入时钟）：第二次点接手并完成
    const 二 = await 处理卡片回调(点(消息号, "update", { 表单: 去文字表单 }), 依赖({
      现在: () => T0 + 忙超时毫秒 + 1000, 能删附件: async () => null, 能改内容: async () => null, 撤附件: 撤2,
      出卡: async () => ({ 卡们: [提案("第二次的要点")] }),
    }));
    await 二.后台;
    expect(await 正文(f.id)).toBe("第二次的要点");
    const 更新数 = 更新们.length;
    放行();
    await 一.后台;
    expect(await 正文(f.id)).toBe("第二次的要点");
    expect(撤1).not.toHaveBeenCalled();
    expect(更新们.length).toBe(更新数);
    const 态 = await 读态(行.id);
    expect(态.要点).toBe("第二次的要点");
    expect(态.忙).toBeUndefined();
  });
  it("忙锁长过 AI 总限；AI 超过总限当没跑成，什么都不改", async () => {
    const { f, 消息号 } = await 已写入行();
    expect(忙超时毫秒).toBeGreaterThan(120_000);
    const t = await 跑(点(消息号, "update", { 表单: { text: false, "img-0": true } }), 依赖({
      能删附件: async () => null, 能改内容: async () => null, AI总限: 30, 出卡: () => new Promise(() => {}),
    }));
    expect(t.type).toBe("info");
    expect(await 正文(f.id)).toBe("聊了报价");
    expect(JSON.stringify(更新们.at(-1)?.卡)).toContain("AI 这次没跑成");
  });
});

describe("必改 2、3：重出要点只认这位客户的唯一一张跟进卡；人挑的客户去文字后能更新", () => {
  it("出两张跟进卡（含另一位客户的）：取谁都不写，照实说", async () => {
    const 另 = await prisma.customer.create({ data: { name: "另一家公司", phone: "", salesOwnerId: 我 } });
    const { f, 消息号 } = await 已写入行();
    for (const 卡们 of [[提案("别人的要点", 另.id), 提案("这位的要点")], [提案("别人的要点", 另.id)]]) {
      await 跑(点(消息号, "update", { 表单: 去文字表单 }), 依赖({ 能删附件: async () => null, 能改内容: async () => null, 出卡: async () => ({ 卡们 }) }));
      expect(await 正文(f.id)).toBe("聊了报价");
      expect(JSON.stringify(更新们.at(-1)?.卡)).toContain("不是这位客户的");
    }
  });
  it("告诉 AI 客户是谁：昵称认不出 → 选人 → 去掉文字 → 能更新", async () => {
    const 草 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `e${++seq}`, senderExternalId: 号我, rawContent: "{}", status: "draft", draftJson: JSON.stringify({ 文: "原文", 卡: 提案("要点内容"), 候选: [客户], 原因: "x" }) } });
    const 态0 = 初始态({ 模式: "选人", 客户名: "", 要点: "x", 附: [{ 序号: 0, 类: "图片", 名: "a.png", 识出: "报价单" }, { 序号: 1, 类: "文件", 名: "b.pdf", 识出: null }], 待办卡: [] });
    态0.条 = 微信条;
    态0.图字 = [["a.png", "报价单"]];
    const 消息号 = `om_${草.id}`;
    await 存态(草.id, { ...态0, 消息号 });
    const 写 = async (_u: unknown, c: Proposal) => {
      const f = await prisma.followUp.create({ data: { type: "WECHAT", title: "", content: String((c as { content?: string }).content), status: "已完成", customerId: 客户, ownerId: 我 } });
      return { ok: true as const, message: "ok", 撤销: { kind: "add_followup" as const, customerId: 客户, id: f.id } };
    };
    await 跑(点(消息号, "pick", { i: 0 }), 依赖({ 写卡: 写, 挂依赖: async () => ({ 认权: async () => null, 已有: async () => 0, 存: async (x: { name: string }) => ({ id: `att_${x.name}` }) }) as never }));
    const 后 = await 读态(草.id);
    expect(后.模式).toBe("已写入");
    // 暂存里没有真文件：把附件补成已挂上的样子再测去文字
    await 存态(草.id, { ...后, 附: [{ 序号: 0, 类: "图片", 名: "a.png", 识出: "报价单", 附件id: "att1" }, { 序号: 1, 类: "文件", 名: "b.pdf", 识出: null, 附件id: "att2" }], 勾: ["text", "img-0", "file-1"] });
    const 问们: { 客户?: { id: string; 名: string } }[] = [];
    await 跑(点(消息号, "update", { 表单: { text: false, "img-0": true, "file-1": true } }), 依赖({
      能删附件: async () => null, 能改内容: async () => null,
      出卡: async (问) => { 问们.push(问); return { 卡们: 问.客户?.id === 客户 ? [提案("只剩图片的要点")] : [] }; },
    }));
    expect(问们[0].客户).toEqual({ id: 客户, 名: "星河贸易有限公司" });
    const 行 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 草.id } });
    expect(await 正文(行.followUpId!)).toBe("只剩图片的要点");
  });
  it("AI 没出任何跟进卡：明说更新不了、什么都不改", async () => {
    const { f, 消息号 } = await 已写入行();
    await 跑(点(消息号, "update", { 表单: 去文字表单 }), 依赖({ 能删附件: async () => null, 能改内容: async () => null, 出卡: async () => ({ 卡们: [] }) }));
    expect(await 正文(f.id)).toBe("聊了报价");
    expect(JSON.stringify(更新们.at(-1)?.卡)).toContain("更新不了");
  });
});

describe("必改 6、建议 a：不是这位 / 选人写入失败后卡上有搜索链接，选人卡显示 AI 要点", () => {
  const 草稿 = async () => {
    const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `e${++seq}`, senderExternalId: 号我, rawContent: "{}", status: "draft", customerId: 客户, draftJson: JSON.stringify({ 文: "原文", 卡: 提案("聊了报价的要点"), 候选: [客户], 原因: "x" }) } });
    const 态 = 初始态({ 模式: "写前确认", 客户名: "星河", 要点: "聊了报价的要点", 附: [], 待办卡: [] });
    const 消息号 = `om_${行.id}`;
    await 存态(行.id, { ...态, 消息号 });
    return { 行, 消息号 };
  };
  it("不是这位：重画的选人卡有「到系统里搜客户」链接和 AI 要点", async () => {
    vi.stubEnv("ENT_PUBLIC_URL", "https://crm.example.test");
    const { 消息号 } = await 草稿();
    await 跑(点(消息号, "notthis"), 依赖({ 搜昵称: async () => [] }));
    const 卡 = JSON.stringify(更新们.at(-1)?.卡);
    expect(卡).toContain("https://crm.example.test");
    expect(卡).toContain("AI 要点：聊了报价的要点");
  });
  it("不是这位后：按钮带「聊天那天新建·」时理由句还在", async () => {
    const { 行, 消息号 } = await 草稿();
    const 乙 = await prisma.customer.create({ data: { name: "示例乙", phone: "", salesOwnerId: (await prisma.user.findFirstOrThrow()).id } });
    const 现 = JSON.parse((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } })).draftJson!);
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { draftJson: JSON.stringify({ ...现, 候选: [客户, 乙.id], 建档候选: [乙.id] }) } });
    await 跑(点(消息号, "notthis"), 依赖({ 搜昵称: async () => [] }));
    const 后 = JSON.parse((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } })).draftJson!);
    expect(后.候选).toEqual([乙.id]);
    const 卡 = JSON.stringify(更新们.at(-1)?.卡);
    expect(卡).toContain("聊天那天新建·");
    expect(卡).toContain("带「聊天那天新建」的是");
  });
  it("272-6 不是这位：算候选这会儿别处写进草稿的总结不被整份盖掉", async () => {
    const { 行, 消息号 } = await 草稿();
    await 存态(行.id, { ...(await 读态(行.id)), 条: [{ 谁: "王小明", 时间: "", 类: "文字", 文: "在吗" }] as never });
    await 跑(点(消息号, "notthis"), 依赖({ 搜昵称: async () => { const 现 = JSON.parse((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } })).draftJson!); await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { draftJson: JSON.stringify({ ...现, 总结: "别处刚写的总结" }) } }); return []; } }));
    const 后 = JSON.parse((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } })).draftJson!);
    expect(后.总结).toBe("别处刚写的总结");
  });
  it("选人时写入失败：回到选人卡，仍有搜索链接", async () => {
    vi.stubEnv("ENT_PUBLIC_URL", "https://crm.example.test");
    const { 行, 消息号 } = await 草稿();
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { customerId: null } });
    await 存态(行.id, { ...(await 读态(行.id)), 模式: "选人", 消息号 });
    await 跑(点(消息号, "pick", { i: 0 }), 依赖({ 写卡: async () => ({ ok: false as const, error: "不能写" }) }));
    const 卡 = JSON.stringify(更新们.at(-1)?.卡);
    expect(卡).toContain("没有成功");
    expect(卡).toContain("https://crm.example.test");
  });
});

describe("建议 c：待办逐条记已写，部分失败后只补没写的", () => {
  it("第二条失败：按钮还在，再点只补第二条", async () => {
    const 卡们 = [{ id: "t", kind: "add_plan", customerId: "", customerName: "x", subject: "回访", plannedAt: 北京日(T0 + 3 * 86_400_000) }, { id: "t", kind: "add_plan", customerId: "", customerName: "x", subject: "回访", plannedAt: 北京日(T0 + 3 * 86_400_000) }] as unknown as Proposal[];
    const { 行, 消息号 } = await 已写入行({ 待办卡: 卡们 });
    const 写们: number[] = [];
    let 次 = 0;
    const 写 = async () => { 次++; 写们.push(次); return 次 === 2 ? { ok: false as const, error: "写不了" } : { ok: true as const, message: "ok" }; };
    const t1 = await 跑(点(消息号, "todo"), 依赖({ 写卡: 写 }));
    expect(t1.type).toBe("info");
    const 态1 = await 读态(行.id);
    expect(态1.已写待办).toEqual(["0"]);
    expect(态1.已记待办).toBeUndefined();
    expect(JSON.stringify(更新们.at(-1)?.卡)).toContain('"act":"todo"');
    await 跑(点(消息号, "todo"), 依赖({ 写卡: 写 }));
    expect(写们).toEqual([1, 2, 3]); // 第 3 次才是补第二条，第一条没重写
    const 态2 = await 读态(行.id);
    expect(态2.已记待办).toBe(true);
    expect(JSON.stringify(更新们.at(-1)?.卡)).not.toContain('"act":"todo"');
  });
});

describe("T-0563 必改1：补写时同批已占客户从已写的卡里恢复", () => {
  it("两张 add_plan，第二张第一次失败；补写时第二张拿到已占客户（退回写客户计划，不覆盖项目）", async () => {
    const 卡们 = [{ id: "t", kind: "add_plan", customerId: "", customerName: "x", subject: "回访" }, { id: "t", kind: "add_plan", customerId: "", customerName: "x", subject: "回访" }] as unknown as Proposal[];
    const { 消息号 } = await 已写入行({ 待办卡: 卡们 });
    const 占们: (string[] | undefined)[] = [];
    let 次 = 0;
    const 写 = async (_我: unknown, _卡: unknown, _凭: unknown, 选项?: { 同批已占客户?: string[] }) => {
      次++;
      占们.push(选项?.同批已占客户);
      if (次 === 1) return { ok: true as const, message: "已写入；写到了项目「甲」的下一步", 项目: "pj1", 项目话: "写到了项目「甲」的下一步" };
      if (次 === 2) return { ok: false as const, error: "写不了" };
      return { ok: true as const, message: "ok", 退回: true as const };
    };
    await 跑(点(消息号, "todo"), 依赖({ 写卡: 写 as never }));
    await 跑(点(消息号, "todo"), 依赖({ 写卡: 写 as never }));
    expect(占们[1]).toEqual([客户]); // 第一次点内：第一张写进项目后第二张就带上已占
    expect(占们[2]).toEqual([客户]); // 补写：第一张已写，保守当作已占
  });
});

describe("T-1364 一次记几条待办：按日期从近到远写", () => {
  it("远的排在前面、还有一条没日期：实际先写近的，带上「同批多张」", async () => {
    const 一 = (subject: string, plannedAt: string) => ({ id: "t", kind: "add_plan", customerId: "", customerName: "x", subject, plannedAt });
    const { 行, 消息号 } = await 已写入行({ 待办卡: [一("远", 北京日(T0 + 9 * 86_400_000)), 一("没日期", ""), 一("近", 北京日(T0 + 86_400_000))] as unknown as Proposal[] });
    const 序们: unknown[] = [];
    const 写 = async (_我: unknown, 卡: { subject: string }, _凭: unknown, 选项?: { 同批多张?: boolean }) => { 序们.push([卡.subject, 选项?.同批多张]); return { ok: true as const, message: "ok" }; };
    await 跑(点(消息号, "todo"), 依赖({ 写卡: 写 as never }));
    expect(序们).toEqual([["近", true], ["远", true], ["没日期", true]]);
    expect((await 读态(行.id)).已记待办).toBe(true);
  });
});

describe("T-1364 一次记几条待办：同批沿用项目、认不准点名", () => {
  it("第二条拿到第一条写进的项目；退回那条的点名进回执，写「其中」", async () => {
    const 一 = (subject: string) => ({ id: "t", kind: "add_plan", customerId: "", customerName: "x", subject, plannedAt: "" });
    const { 消息号 } = await 已写入行({ 待办卡: [一("甲事"), 一("乙事")] as unknown as Proposal[] });
    const 项目们: unknown[] = [];
    const 写 = async (_我: unknown, _卡: unknown, _凭: unknown, 选项?: { 同批项目?: string }) => {
      项目们.push(选项?.同批项目);
      return 项目们.length === 1 ? { ok: true as const, message: "ok", 项目: "pj1" } : { ok: true as const, message: "ok", 退回: true as const, 点名: "现有那件「寄合同」" };
    };
    await 跑(点(消息号, "todo"), 依赖({ 写卡: 写 as never }));
    expect(项目们).toEqual([undefined, "pj1"]);
    expect(JSON.stringify(更新们.at(-1))).toContain("其中 1 条不比项目下一步更近");
    expect(JSON.stringify(更新们.at(-1))).toContain("现有那件「寄合同」");
  });
});

describe("勾选项最多 30 个附件，其余合成一行并跟随更新规矩", () => {
  it("35 个附件：卡上 31 行（30 + 其余 5 个）；去掉「其余」→ 删掉那 5 个，其余留着", async () => {
    const { 行, 消息号 } = await 已写入行({ 附数: 35 });
    const 态 = await 读态(行.id);
    const 项 = 项们of(态);
    expect(项.filter((x) => x.键 !== "text")).toHaveLength(31);
    expect(项.at(-1)).toMatchObject({ 键: "rest", 文: "其余 5 个附件一起保存" });
    const 表单 = Object.fromEntries(项.map((x) => [x.键, true]));
    // 全勾：没有改动
    expect((await 跑(点(消息号, "update", { 表单 }), 依赖())).content).toBe("没有改动");
    const 删了: string[] = [];
    await 跑(点(消息号, "update", { 表单: { ...表单, rest: false } }), 依赖({ 能删附件: async () => null, 撤附件: async (id) => { 删了.push(id); return null; } }));
    expect(删了.sort()).toEqual(["att30", "att31", "att32", "att33", "att34"]);
    expect((await 读态(行.id)).附).toHaveLength(30);
  });
  it("200 个附件 + 200 条没存 + 超长要点：整张卡都 < 28 KB（飞书上限 30 KB），先截要点", async () => {
    const 附 = Array.from({ length: 200 }, (_, i) => ({ 序号: i, 类: "文件" as const, 名: `很长很长的文件名${"字".repeat(60)}${i}.pdf`, 识出: null, 附件id: `a${i}` }));
    const 态: 卡片态 = { ...初始态({ 模式: "已写入", 客户名: "星河", 要点: "要".repeat(5000), 附, 待办卡: [], 写入内容: "x" }), 没存: Array.from({ length: 200 }, (_, i) => ({ 名: `${"没".repeat(60)}${i}`, 原因: "原".repeat(80) })) };
    for (const 模式 of ["已写入", "写前确认", "选人"] as const) {
      const 卡 = JSON.stringify(画卡({ ...态, 模式, AI要点: "点".repeat(5000), 要点: "要".repeat(5000) }, ["甲".repeat(50), "乙", "丙", "丁", "戊", "己"], "https://crm.example.test/x"));
      expect(Buffer.byteLength(卡), 模式).toBeLessThan(28 * 1024);
    }
  });
});

describe("真链：真改内容、真撤销、真删附件", () => {
  it("真改内容：走 saveFollowUp 写进库，卡态跟上（写后刷新失败不算失败）", async () => {
    const { 行, f, 消息号 } = await 已写入行();
    await 跑(点(消息号, "update", { 表单: 去文字表单 }), 依赖({ 能删附件: async () => null, 出卡: async () => ({ 卡们: [提案("真改后的要点")] }) }));
    expect(await 正文(f.id)).toBe("真改后的要点");
    const 态 = await 读态(行.id);
    expect(态).toMatchObject({ 要点: "真改后的要点", 写入内容: "真改后的要点", 去文字: true });
    expect(JSON.stringify(更新们.at(-1)?.卡)).not.toContain("没有成功");
  });
  it("真撤销：走 undoProposal，跟进软删、入站行已忽略、卡落已撤销", async () => {
    const { 行, f, 消息号 } = await 已写入行();
    const t = await 跑(点(消息号, "undo"), 依赖());
    expect(t.type).toBe("info");
    expect(await prisma.followUp.findUnique({ where: { id: f.id } })).toBeNull(); // 真撤销是真删，带范围的 prisma 读不到
    expect((await 读态(行.id)).终).toBe("撤销");
    expect((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } })).status).toBe("discarded");
  });
  it("真删附件：走 撤附件（认附件父记录），库里的附件行没了，卡态跟上", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await prisma.entMember.create({ data: { userId: 我, bizRole: "sales" } });
    const { 行, f } = await 已写入行({ 附数: 2, 附件id们: ["x", "y"] });
    const 项目 = await prisma.project.create({ data: { customerId: 客户, ownerId: 我, creatorId: 我, name: "编造项目", phase: "线索", node: "潜客培育" } });
    const 节点 = await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: 项目.id, node: "潜客培育" } });
    void 节点;
    const 附 = await Promise.all(["p0.png", "p1.png"].map((name) => prisma.attachment.create({ data: { followUpId: f.id, name, mime: "image/png", size: 8, sha256: "0".repeat(64), userId: 我 } })));
    const 态 = await 读态(行.id);
    await 存态(行.id, { ...态, 附: 态.附.map((a, i) => ({ ...a, 名: i === 0 ? "a.png" : "p1.png", 附件id: 附[i].id })) });
    const 消息号 = `om_${行.id}`;
    await 跑(点(消息号, "update", { 表单: { text: true, "img-0": true, "img-1": false } }));
    expect(await prisma.attachment.findUnique({ where: { id: 附[1].id } })).toBeNull();
    expect(await prisma.attachment.findUnique({ where: { id: 附[0].id } })).not.toBeNull();
    expect((await 读态(行.id)).附.map((a) => a.序号)).toEqual([0]);
  });
});

describe("没存清单：写前确认卡和选客户卡点之前就能看到，不进勾选", () => {
  it("写前确认 / 选人：卡上有「没存进附件」和原因；勾选里没有没存的", () => {
    const 基 = 初始态({ 模式: "写前确认", 客户名: "星河", 要点: "要点", 附: [{ 序号: 0, 类: "图片", 名: "在的.png", 识出: null }], 待办卡: [] });
    const 态: 卡片态 = { ...基, 没存: [{ 名: "丢了.png", 原因: "文件已经不在了" }] };
    for (const 模式 of ["写前确认", "选人"] as const) {
      const 卡 = JSON.stringify(画卡({ ...态, 模式 }, ["甲"], null));
      expect(卡, 模式).toContain("没存进附件：《丢了.png》文件已经不在了");
    }
    const 项 = 项们of({ ...态, 模式: "写前确认" });
    expect(项.map((x) => x.文).join("")).not.toContain("丢了");
    expect(JSON.stringify(画卡({ ...态, 模式: "写前确认" }))).not.toContain('"name":"img-1"');
  });
});

describe("1220A T-0513 277-2 / 277-4：不是这位的重试按新草稿重算 AI 要点；撞满 4 次不盖别人的", () => {
  const 草稿 = async (要点: string) => {
    const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `e${++seq}`, senderExternalId: 号我, rawContent: "{}", status: "draft", customerId: 客户, draftJson: JSON.stringify({ 文: "原文", 卡: 提案(要点), 候选: [客户], 原因: "x" }) } });
    const 态 = 初始态({ 模式: "写前确认", 客户名: "星河", 要点, 附: [], 待办卡: [] });
    const 消息号 = `om_${行.id}`;
    await 存态(行.id, { ...态, 条: [{ 谁: "王小明", 时间: "", 类: "文字", 文: "在吗" }] as never, 消息号 });
    return { 行, 消息号 };
  };
  const 改草稿 = async (id: string, 改: Record<string, unknown>) => {
    const 现 = JSON.parse((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } })).draftJson!);
    await prisma.inboundCommunicationIngest.update({ where: { id }, data: { draftJson: JSON.stringify({ ...现, ...改 }) } });
  };
  it("算候选这会儿别处把草稿里的 AI 卡换成新要点：重试后选人卡的 AI 要点是新的，不是读到的旧的", async () => {
    const { 行, 消息号 } = await 草稿("旧要点");
    await 跑(点(消息号, "notthis"), 依赖({ 搜昵称: async () => { await 改草稿(行.id, { 卡: 提案("新要点") }); return []; } }));
    const 态 = await 读态(行.id);
    expect(态.模式).toBe("选人");
    expect(态.AI要点, "期望新要点（重试按新草稿重算）").toBe("新要点");
  });
  it("连着 4 次都撞上别处在改草稿：不写、回「页面上正在处理」，别处写的东西留着，卡不变", async () => {
    const { 行, 消息号 } = await 草稿("要点甲");
    const 目标 = prisma.inboundCommunicationIngest;
    const 原 = 目标.updateMany.bind(目标);
    let 撞 = 0;
    const 监 = vi.spyOn(目标, "updateMany").mockImplementation(((args: { where?: { draftJson?: unknown }; data?: { draftJson?: unknown } }) => {
      if (args?.where?.draftJson !== undefined && typeof args?.data?.draftJson === "string" && args.data.draftJson.includes("\"候选全\"") && 撞 < 4) {
        撞++;
        return 改草稿(行.id, { 总结: `别处第 ${撞} 次写的` }).then(() => 原(args as never));
      }
      return 原(args as never);
    }) as never);
    await 跑(点(消息号, "notthis"), 依赖({ 搜昵称: async () => [] }));
    监.mockRestore();
    expect(撞).toBe(4);
    expect(JSON.stringify(更新们), "撞满后卡上要提示页面在处理").toContain("页面上正在处理");
    const 草 = JSON.parse((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } })).draftJson!) as { 总结?: string; 否认?: string[] };
    expect(草.总结).toBe("别处第 4 次写的");
    expect(草.否认).toBeUndefined();
    expect((await 读态(行.id)).模式).toBe("写前确认");
  });
});
