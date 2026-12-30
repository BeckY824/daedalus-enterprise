/**
 * T-1381：客户只有交付结清的项目能记时，飞书卡要人点项目，点了记成售后回访。
 * 帮手照 feishu-project-pick.test.ts；写入走真 applyProposal，固定注入时钟，数据全是编造的。
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";
import { prisma, defaultClient } from "@/lib/prisma";
import { resetDb } from "./reset";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => 开关.get("feishu-inbound") === true }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({ projectMode: true }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
// 真写入链（applyProposal → saveFollowUp）要认得当前人：身份取自测试里建的那位销售
vi.mock("@/lib/auth", async (原) => ({
  ...(await 原<object>()),
  requireUser: async () => ({ id: 我, name: "becky", email: "me", role: "SALES", title: "" }),
}));

import { 处理卡片回调, type 回调依赖 } from "@/packs/feishu/lib/feishu-card-action";
import { 存态, 读卡片态, 初始态, 画卡 } from "@/packs/feishu/lib/feishu-card-flow";
import { 项目钮字 } from "@/packs/feishu/lib/feishu-card";
import * as 选模块 from "@/packs/feishu/lib/feishu-project-pick";
import * as 项目沟通模块 from "@/lib/project/follow-needs-project";
import { 判项目, 认点的项目, 项目选择有效毫秒, 请点项目话 } from "@/packs/feishu/lib/feishu-project-pick";
import * as 提醒模块 from "@/lib/project/db";
import * as 记号模块 from "@/packs/feishu/lib/feishu-write-mark";
import { 挑客户写入 } from "@/packs/feishu/lib/feishu-inbox";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 沟通要选项目话 } from "@/lib/project/follow-needs-project";
import { 处理入站消息 } from "@/packs/feishu/lib/feishu-direct";
import { 直写功能键 } from "@/lib/agent/direct-write";
import type { Proposal } from "@/lib/agent/proposals";
import type { SessionUser } from "@/lib/auth";

// 固定时钟（某个周三北京 10:00；只假 Date，定时器照走）
vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(1_949_767_200_000);

const T0 = 1_800_000_000_000;
/** 注入的固定钟：取一个比任何库里时间戳都早的时刻，「现在 − 写入时刻」恒为负，撤销窗口 / 占位闲置这类相对时间判断不会因真实时间走动而变（不依赖真实今天） */
const 固定钟 = 1_700_000_000_000;
const 号我 = "ou_me";
let 我 = "";
let 客户 = "";
let seq = 0;
const 更新们: { 号: string; 卡: unknown }[] = [];
const 写过: Proposal[] = [];
const 依赖 = (额外: Partial<回调依赖> = {}): 回调依赖 => ({
  现在: () => T0,
  更新卡: async (号, 卡) => { 更新们.push({ 号, 卡 }); },
  ...额外,
});
const 点 = (消息号: string, act: string, i?: number, 谁 = 号我) => ({
  header: { event_id: `ev${++seq}`, event_type: "card.action.trigger" },
  event: { operator: { open_id: 谁 }, action: { value: { act, ...(i !== undefined ? { i } : {}) }, form_value: {}, tag: "button" }, context: { open_message_id: 消息号 } },
});
/** 照库里现在的卡片态画一遍卡，取写入钮自己带的回调值（序号 / 版本 / 项目标识），就是真人点那一下发来的东西 */
const 钮值们 = (x: unknown, 出: Record<string, Record<string, unknown>> = {}): Record<string, Record<string, unknown>> => {
  if (Array.isArray(x)) x.forEach((y) => 钮值们(y, 出));
  else if (x && typeof x === "object") {
    const o = x as { tag?: string; name?: string; behaviors?: { type?: string; value?: Record<string, unknown> }[] };
    if (o.tag === "button" && o.name) 出[o.name] = o.behaviors?.find((b) => b.type === "callback")?.value ?? {};
    Object.values(o).forEach((y) => 钮值们(y, 出));
  }
  return 出;
};
const 点写 = async (消息号: string, i?: number, 谁 = 号我) => {
  const 行 = await defaultClient.inboundCommunicationIngest.findFirstOrThrow({ where: { draftJson: { contains: JSON.stringify(消息号) } } });
  const 值 = 钮值们(画卡(读卡片态(行.draftJson)!, [], null))[i === undefined ? "write" : `write${i}`] ?? { act: "write", ...(i !== undefined ? { i } : {}) };
  return 带值(消息号, 值, 谁);
};
const 带值 = (消息号: string, 值: Record<string, unknown>, 谁 = 号我) => ({
  header: { event_id: `ev${++seq}`, event_type: "card.action.trigger" },
  event: { operator: { open_id: 谁 }, action: { value: 值, form_value: {}, tag: "button" }, context: { open_message_id: 消息号 } },
});
const 跑 = async (事件: Record<string, unknown>, 依 = 依赖()) => {
  const r = await 处理卡片回调(事件, 依);
  await r.后台;
  return r.响应.toast;
};
const 建项目 = (n: string, 额外: Record<string, unknown> = {}) => defaultClient.project.create({ data: { name: n, customerId: 客户, ownerId: 我, creatorId: 我, ...额外 } });
const 当前人 = () => ({ id: 我, name: "becky", role: "SALES" }) as unknown as SessionUser;
const 判 = (客?: string) => 以谁的身份(我, () => 判项目(当前人(), 客 ?? 客户, T0));

async function 选人行() {
  const 草 = { 文: "聊了报价", 卡: { id: "c1", kind: "add_followup", customerId: "", customerName: "x", type: "WECHAT", title: "", content: "聊了报价", occurredAt: "", reason: "r" }, 候选: [客户], 原因: "认出多位" };
  const 行 = await defaultClient.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `e${++seq}`, senderExternalId: 号我, rawContent: "{}", status: "draft", draftJson: JSON.stringify(草) } });
  const 态 = 初始态({ 模式: "选人", 客户名: "", 要点: "选", 附: [] });
  await 存态(行.id, { ...态, 消息号: `om_${行.id}` });
  return { 行, 消息号: `om_${行.id}` };
}
const 读 = async (id: string) => defaultClient.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } });

beforeEach(async () => {
  await resetDb();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  开关.clear();
  更新们.length = 0;
  写过.length = 0;
  开关.set("feishu-inbound", true);
  const u = await defaultClient.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: 号我 } });
  我 = u.id;
  await defaultClient.entMember.create({ data: { userId: 我, bizRole: "sales" } });
  invalidateSettingsCache();
  await setSetting("enterprise.rule.org_scope", true);
  忘掉企业版范围();
  客户 = (await defaultClient.customer.create({ data: { contacts: { create: { name: "王经理", isPrimary: true } }, name: "星河贸易有限公司", phone: "", salesOwnerId: 我 } })).id;
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await prisma.$disconnect(); });

const 交付 = (n: string, 额外: Record<string, unknown> = {}) => 建项目(n, { result: "交付结清", ...额外 });
const 同事 = async () => (await defaultClient.user.create({ data: { email: "t", name: "同事", title: "销售", role: "SALES", password: "x" } })).id;
const 出卡 = async () => {
  const { 行, 消息号 } = await 选人行();
  await 跑(点(消息号, "pick", 0));
  return { 行, 消息号, 态: 读卡片态((await 读(行.id)).draftJson)! };
};
const 沟通们 = () => defaultClient.followUp.findMany({ where: { customerId: 客户 }, include: { projectNode: true } });

describe("只有交付结清项目能记", () => {
  it("只有 1 个也判成要选", async () => {
    const 甲 = await 交付("甲");
    expect(await 判()).toEqual({ 种: "多个", 选: { 客户id: 客户, 项们: [{ id: 甲.id, 名: "甲", 辅: "", 建: 甲.createdAt.getTime() }], 更多: 0, 出卡于: T0, 售后: true } });
  });
  it("选客户卡上点客户：不直接写；点项目才写，挂到该项目、标售后回访，项目和客户状态不变", async () => {
    const 甲 = await 交付("甲");
    const 客前 = await defaultClient.customer.findUniqueOrThrow({ where: { id: 客户 } });
    const { 消息号, 态 } = await 出卡();
    expect(态.项目).toMatchObject({ 种: "多个", 选: { 售后: true } });
    expect(await 沟通们()).toEqual([]);
    await 跑(await 点写(消息号, 0));
    expect(await 沟通们()).toMatchObject([{ afterSale: true, projectNode: { projectId: 甲.id } }]);
    expect(await defaultClient.project.findUniqueOrThrow({ where: { id: 甲.id } })).toMatchObject({ result: "交付结清", node: 甲.node, phase: 甲.phase });
    expect((await defaultClient.customer.findUniqueOrThrow({ where: { id: 客户 } })).followStatus).toBe(客前.followStatus);
  });
  it("要选联系人时：点完项目再点联系人，仍挂该项目、标售后回访", async () => {
    const 甲 = await 交付("甲");
    await defaultClient.contact.updateMany({ where: { customerId: 客户 }, data: { isPrimary: false } });
    await defaultClient.contact.create({ data: { customerId: 客户, name: "李工" } });
    const { 行, 消息号 } = await 出卡();
    await 跑(await 点写(消息号, 0));
    expect(await 沟通们()).toEqual([]);
    expect(读卡片态((await 读(行.id)).draftJson)!.联系人?.项们.length).toBe(2);
    await 跑(点(消息号, "contact", 0));
    expect(await 沟通们()).toMatchObject([{ afterSale: true, projectNode: { projectId: 甲.id } }]);
  });
  // 点了售后项目、出了联系人钮以后情况变了（T-1381 审）：这一下不写，联系人钮撤掉、换成按现在判出的卡
  const 出到选人 = async () => {
    const 甲 = await 交付("甲");
    await defaultClient.contact.updateMany({ where: { customerId: 客户 }, data: { isPrimary: false } });
    await defaultClient.contact.create({ data: { customerId: 客户, name: "李工" } });
    const { 行, 消息号 } = await 出卡();
    await 跑(await 点写(消息号, 0));
    return { 甲, 行, 消息号, 现: async () => 读卡片态((await 读(行.id)).draftJson)! };
  };
  it("选联系人之前客户新建了在推项目：不写，换新卡", async () => {
    const { 消息号, 现 } = await 出到选人();
    const 乙 = await 建项目("乙");
    await 跑(点(消息号, "contact", 0));
    expect(await 沟通们()).toEqual([]);
    expect((await 现()).项目).toMatchObject({ 种: "单个", 项目id: 乙.id }); expect((await 现()).联系人).toBeUndefined();
  });
  it("选联系人之前项目撤回交付结清：不写，换新卡，走得下去", async () => {
    const { 甲, 消息号, 现 } = await 出到选人();
    await defaultClient.project.update({ where: { id: 甲.id }, data: { result: null } });
    await 跑(点(消息号, "contact", 0));
    expect(await 沟通们()).toEqual([]);
    expect((await 现()).项目).toMatchObject({ 种: "单个", 项目id: 甲.id }); expect((await 现()).联系人).toBeUndefined();
  });
  it("选联系人时已过 24 小时：不写，重出一份清单", async () => {
    const { 消息号, 现 } = await 出到选人();
    const 后 = T0 + 25 * 3600_000;
    await 跑(点(消息号, "contact", 0), { ...依赖(), 现在: () => 后 });
    expect(await 沟通们()).toEqual([]);
    expect((await 现()).项目).toMatchObject({ 种: "多个", 选: { 售后: true, 出卡于: 后 } }); expect((await 现()).联系人).toBeUndefined();
  });
  it("连点两下只记一次", async () => {
    await 交付("甲");
    const { 消息号 } = await 出卡();
    const 一下 = await 点写(消息号, 0);
    const 二下 = await 点写(消息号, 0);
    await Promise.all([跑(一下), 跑(二下)]);
    await 跑(二下);
    expect(await 沟通们()).toHaveLength(1);
  });
  it("我有能记的在推项目：照现在的走法，不带售后", async () => {
    await 交付("甲");
    const 乙 = await 建项目("乙");
    expect(await 判()).toEqual({ 种: "单个", 项目名: "乙", 项目id: 乙.id, 出卡于: T0 });
  });
  it("同事的在推项目我不能记、我另有交付结清项目：售后那组", async () => {
    await 建项目("同事的", { ownerId: await 同事() });
    const 甲 = await 交付("甲");
    expect(await 判()).toMatchObject({ 种: "多个", 选: { 项们: [{ id: 甲.id }], 售后: true } });
  });
  it("出卡后项目撤回交付结清：不写，换成按现在判出的卡", async () => {
    const 甲 = await 交付("甲");
    const { 行, 消息号 } = await 出卡();
    const 这下 = await 点写(消息号, 0);
    await defaultClient.project.update({ where: { id: 甲.id }, data: { result: null } });
    await 跑(这下);
    expect(await 沟通们()).toEqual([]);
    expect(读卡片态((await 读(行.id)).draftJson)!.项目).toMatchObject({ 种: "单个", 项目id: 甲.id });
  });
  it("出卡后客户新建了在推项目：不写，换成按现在判出的卡", async () => {
    await 交付("甲");
    const { 行, 消息号 } = await 出卡();
    const 这下 = await 点写(消息号, 0);
    const 乙 = await 建项目("乙");
    await 跑(这下);
    expect(await 沟通们()).toEqual([]);
    expect(读卡片态((await 读(行.id)).draftJson)!.项目).toMatchObject({ 种: "单个", 项目id: 乙.id });
  });
});

describe("售后卡面", () => {
  const 卡文 = async (id: string) => JSON.stringify(画卡(读卡片态((await 读(id)).draftJson)!, [], null));
  it("按钮写「记售后回访：项目名」，话说清只有已交付的项目，同名的带建项日期", async () => {
    await 交付("甲项目"); await 交付("甲项目");
    const 行 = await 出卡();
    const 文 = await 卡文(行.行.id);
    expect(文).toContain("记售后回访：甲项目");
    expect(文).toContain("这位客户只有已交付的项目");
    expect(文).not.toContain("在推项目");
    expect(文).toMatch(/甲项目 \d\d-\d\d[^"]*建/);
  });
  it("超过五个：出 5 个，写还有几个，给客户页链接", async () => {
    for (let i = 0; i < 7; i++) await 交付(`项目${i}`);
    const 行 = await 出卡();
    const 文 = await 卡文(行.行.id);
    expect(Object.keys(钮值们(JSON.parse(文))).filter((k) => k.startsWith("write"))).toHaveLength(5);
    expect(文).toContain("还有 2 个放不下");
    expect(文).not.toContain("在系统里选");
  });
  it("点了售后钮又要选联系人：不出「记为项目进程」", async () => {
    await 交付("甲项目");
    for (const name of ["张三", "李四"]) await defaultClient.contact.create({ data: { name, customerId: 客户 } });
    const 行 = await 出卡();
    await 跑(await 点写(行.消息号, 0));
    const 文 = await 卡文(行.行.id);
    expect(文).toContain("联系人：");
    expect(Object.keys(钮值们(JSON.parse(文))).filter((k) => k.startsWith("process"))).toEqual([]);
  });
  it("旧卡（先建项目）再点写入：换成带售后钮的卡，说清为什么", async () => {
    await 交付("甲项目");
    const 行 = await 出卡();
    const 态 = 读卡片态((await 读(行.行.id)).draftJson)!;
    await 存态(行.行.id, { ...态, 项目: { 种: "不能", 话: "请先建项目" } });
    await 跑(await 点写(行.消息号));
    expect(JSON.stringify(更新们.at(-1))).toContain("记成售后回访");
    expect(await 沟通们()).toHaveLength(0);
    expect(await 卡文(行.行.id)).toContain("记售后回访：甲项目");
  });
});

describe("没有能记的项目时的「去建项目」", () => {
  const 根 = "https://crm.example.test";
  beforeEach(() => { vi.stubEnv("ENT_PUBLIC_URL", 根); });
  /** 按现在判出的项目存一张写前确认卡，再从库里读回来画 */
  const 确认卡 = async () => {
    const { 行, 消息号 } = await 选人行();
    const 项目 = (await 判())!;
    await 存态(行.id, { ...初始态({ 模式: "写前确认", 客户名: "某客户", 要点: "聊了报价", 附: [], 项目 }), 消息号 });
    return { 项目, 文: JSON.stringify(画卡(读卡片态((await 读(行.id)).draftJson)!, [], null)) };
  };
  const 链接 = () => `${根}/customers/${客户}?建项目=1`;

  it("客户没有项目：话不变，带「去建项目」，链接指到这位客户的建项目", async () => {
    const { 项目, 文 } = await 确认卡();
    expect(项目).toMatchObject({ 种: "不能", 话: await 以谁的身份(我, () => 选模块.飞书记不了话(当前人(), 客户)), 建客户: 客户 });
    expect(文).toContain("去建项目");
    expect(文).toContain(链接());
  });
  it("只有丢单项目：同样带", async () => {
    await 建项目("丢了", { result: "丢单" });
    expect((await 确认卡()).文).toContain(链接());
  });
  it("站点地址没配：没有钮", async () => {
    vi.stubEnv("ENT_PUBLIC_URL", "");
    const { 文 } = await 确认卡();
    expect(文).not.toContain("去建项目");
    expect(文).not.toContain("open_url");
  });
  it("我没有业务角色、不能建项目：没有钮", async () => {
    await defaultClient.entMember.deleteMany({ where: { userId: 我 } });
    忘掉企业版范围();
    const { 项目, 文 } = await 确认卡();
    expect(项目).not.toHaveProperty("建客户");
    expect(文).not.toContain("去建项目");
  });
  it("同事的客户、我只读看得到：没有钮", async () => {
    const 他 = await 同事();
    await defaultClient.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 他 } });
    await 建项目("丢了", { ownerId: 他, creatorId: 他, result: "丢单", members: { create: { userId: 我, inviteStatus: "JOINED" } } });
    忘掉企业版范围();
    const { 项目, 文 } = await 确认卡();
    expect(项目).not.toHaveProperty("建客户");
    expect(文).not.toContain("去建项目");
  });
  it("客户在公海、我看不到：照原话，没有链接，不带客户名", async () => {
    await defaultClient.customer.update({ where: { id: 客户 }, data: { salesOwnerId: await 同事() } });
    await defaultClient.customerPool.create({ data: { customerId: 客户 } });
    忘掉企业版范围();
    const { 项目, 文 } = await 确认卡();
    expect(项目).not.toHaveProperty("建客户");
    expect(文).not.toContain("去建项目");
    expect(文).not.toContain("星河贸易");
  });
  it("有已交付项目：出售后钮，不出「去建项目」，也不出售后之外的链接", async () => {
    await 交付("甲");
    const { 文 } = await 确认卡();
    expect(文).toContain("记售后回访：甲");
    expect(文).not.toContain("去建项目");
  });
  it("有能记的在推项目：卡面一字不变", async () => {
    await 建项目("乙");
    const { 文 } = await 确认卡();
    const 字 = [...文.matchAll(/"content":"([^"]*)"/g)].map((m) => m[1]);
    expect(字).toEqual(["认出了客户，要写入吗", "认出是 某客户，要写入吗？", "将记到项目：乙", "AI 要点：聊了报价", "写入", "不是这位"]);
    expect(文).not.toContain("open_url");
  });
  it("已交付项目超过五个：「打开客户页」链接到这位客户", async () => {
    for (let i = 0; i < 6; i++) await 交付(`项目${i}`);
    const { 文 } = await 确认卡();
    expect(文).toContain("打开客户页");
    expect(文).toContain(`"default_url":"${根}/customers/${客户}"`);
  });
});

describe("记成售后回访后点「记下这条待办」（T-1381 二）", () => {
  const 天后 = (n: number) => new Date(Date.now() + n * 864e5).toISOString();
  /** 记成售后回访，再往已写入的卡上摆待办 */
  async function 已记回访(事们 = ["确认样品"]) {
    const 甲 = await 交付("甲");
    const { 行, 消息号 } = await 出卡();
    await 跑(await 点写(消息号, 0));
    const 态 = 读卡片态((await 读(行.id)).draftJson)!;
    expect(态.模式).toBe("已写入");
    await 存态(行.id, { ...态, 待办卡: 事们.map((subject, n) => ({ id: `p${n}`, kind: "add_plan", customerId: "", customerName: "星河贸易有限公司", subject, plannedAt: 天后(n + 1), method: "", reason: "约定" })) as unknown as Proposal[] });
    return { 甲, 行, 消息号 };
  }
  const 计划们 = () => defaultClient.followPlan.findMany({ where: { customerId: 客户 }, orderBy: { plannedAt: "asc" } });

  it("每条一份客户跟进计划：主题带「售后回访 · 项目名」、记下项目、没写方式按其他方式；再点不重复", async () => {
    const { 甲, 消息号 } = await 已记回访(["确认样品", "问使用情况"]);
    await 跑(点(消息号, "todo"));
    await 跑(点(消息号, "todo"));
    expect(await 计划们()).toMatchObject([
      { subject: "售后回访 · 甲 · 确认样品", afterSaleProjectId: 甲.id, tagProjectId: null, method: "其他方式", ownerId: 我 },
      { subject: "售后回访 · 甲 · 问使用情况", afterSaleProjectId: 甲.id },
    ]);
  });
  it("写完沟通后客户有了在推项目（我的、同事的）：仍进客户计划，不碰它们的下一步", async () => {
    const { 甲, 消息号 } = await 已记回访();
    const 乙 = await 建项目("乙", { nextStepText: "原来的事" }), 丙 = await 建项目("丙", { ownerId: await 同事(), nextStepText: "同事的事" });
    await 跑(点(消息号, "todo"));
    expect(await 计划们()).toMatchObject([{ subject: "售后回访 · 甲 · 确认样品", afterSaleProjectId: 甲.id }]);
    for (const [p, 事] of [[乙, "原来的事"], [丙, "同事的事"]] as const) expect((await defaultClient.project.findUniqueOrThrow({ where: { id: p.id } })).nextStepText).toBe(事);
  });
  it("我只是项目组员：能记回访，不能排计划，说原因（P-沟通-04）", async () => {
    const { 甲, 消息号 } = await 已记回访();
    const 他 = await 同事();
    await defaultClient.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 他 } });
    await defaultClient.project.update({ where: { id: 甲.id }, data: { ownerId: 他 } });
    await defaultClient.projectMember.create({ data: { projectId: 甲.id, userId: 我, inviteStatus: "JOINED" } });
    忘掉企业版范围();
    await 跑(点(消息号, "todo"));
    expect(await 计划们()).toEqual([]);
    expect(JSON.stringify(更新们.at(-1)?.卡)).toContain("待办没写成");
  });
  it("客户进了公海：不写，说原因，待办还能再点", async () => {
    const { 行, 消息号 } = await 已记回访();
    await defaultClient.customerPool.create({ data: { customerId: 客户 } });
    忘掉企业版范围();
    await 跑(点(消息号, "todo"));
    expect(JSON.stringify(更新们.at(-1)?.卡)).toContain("公海");
    expect(await defaultClient.auditLog.count({ where: { entity: "FollowPlan" } })).toBe(0);
    expect(await 计划们()).toEqual([]);
    expect(读卡片态((await 读(行.id)).draftJson)!.已记待办).toBeFalsy();
  });
});

it("两个在推项目、客户没有联系人：点了项目再点「写入」，记到点的那个（T-1381 顺修）", async () => {
  await defaultClient.contact.deleteMany({ where: { customerId: 客户 } });
  await 建项目("甲"); const 乙 = await 建项目("乙");
  const { 行, 消息号, 态 } = await 出卡();
  const 序 = 态.项目!.种 === "多个" ? 态.项目!.选.项们.findIndex((p) => p.id === 乙.id) : -1;
  await 跑(await 点写(消息号, 序));
  expect(await 沟通们()).toEqual([]);
  expect(读卡片态((await 读(行.id)).draftJson)!.联系人?.项目id).toBe(乙.id);
  await defaultClient.contact.create({ data: { customerId: 客户, name: "李工" } });
  await 跑(await 点写(消息号));
  if (!(await 沟通们()).length) await 跑(点(消息号, "contact", 0));
  expect(await 沟通们()).toMatchObject([{ projectNode: { projectId: 乙.id } }]);
});
