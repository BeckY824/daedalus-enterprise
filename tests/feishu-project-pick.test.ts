/**
 * T-0398 飞书卡片选项目：判项目（一个 / 几个 / 没有）、选客户后出项目按钮、点项目按钮服务端重核、页上挑客户带回项目们。
 * 真测试库 + 注入替身；固定注入时钟，数据全是编造的。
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
import * as 项目沟通模块 from "@/lib/biz-core/follow-needs-project";
import { 判项目, 认点的项目, 项目选择有效毫秒, 请点项目话 } from "@/packs/feishu/lib/feishu-project-pick";
import * as 提醒模块 from "@/lib/biz-core/reclaim-day";
import * as 记号模块 from "@/packs/feishu/lib/feishu-write-mark";
import { 挑客户写入 } from "@/packs/feishu/lib/feishu-inbox";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 沟通要选项目话 } from "@/lib/biz-core/follow-needs-project";
import { 处理入站消息 } from "@/packs/feishu/lib/feishu-direct";
import { 直写功能键 } from "@/lib/agent/direct-write";
import type { Proposal } from "@/lib/agent/proposals";
import type { SessionUser } from "@/lib/auth";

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
  写卡: async (_u, c) => {
    写过.push(c);
    const f = await prisma.followUp.create({ data: { type: "WECHAT", title: "", content: String((c as { content?: string }).content ?? ""), status: "已完成", customerId: (c as { customerId: string }).customerId, ownerId: 我 } });
    const 项 = (c as { projectId?: string }).projectId;
    if (项) await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: 项, node: "潜客培育" } });
    return { ok: true as const, message: "已记", 撤销: { kind: "add_followup" as const, customerId: f.customerId, id: f.id } };
  },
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
  const 行 = await prisma.inboundCommunicationIngest.findFirstOrThrow({ where: { draftJson: { contains: JSON.stringify(消息号) } } });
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
const 建项目 = (n: string, 额外: Record<string, unknown> = {}) => prisma.project.create({ data: { name: n, customerId: 客户, ownerId: 我, creatorId: 我, ...额外 } });
const 当前人 = () => ({ id: 我, name: "becky", role: "SALES" }) as unknown as SessionUser;
const 判 = (客?: string) => 以谁的身份(我, () => 判项目(当前人(), 客 ?? 客户, T0));

async function 选人行() {
  const 草 = { 文: "聊了报价", 卡: { id: "c1", kind: "add_followup", customerId: "", customerName: "x", type: "WECHAT", title: "", content: "聊了报价", occurredAt: "", reason: "r" }, 候选: [客户], 原因: "认出多位" };
  const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `e${++seq}`, senderExternalId: 号我, rawContent: "{}", status: "draft", draftJson: JSON.stringify(草) } });
  const 态 = 初始态({ 模式: "选人", 客户名: "", 要点: "选", 附: [] });
  await 存态(行.id, { ...态, 消息号: `om_${行.id}` });
  return { 行, 消息号: `om_${行.id}` };
}
const 读 = async (id: string) => prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } });

beforeEach(async () => {
  await resetDb();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  开关.clear();
  更新们.length = 0;
  写过.length = 0;
  开关.set("feishu-inbound", true);
  const u = await prisma.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: 号我 } });
  我 = u.id;
  await prisma.entMember.create({ data: { userId: 我, bizRole: "sales" } });
  invalidateSettingsCache();
  await setSetting("enterprise.rule.org_scope", true);
  忘掉企业版范围();
  客户 = (await prisma.customer.create({ data: { contacts: { create: { name: "王经理", isPrimary: true } }, name: "星河贸易有限公司", phone: "", salesOwnerId: 我 } })).id;
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("判项目", () => {
  it("没有项目：不能，用现有函数的原话", async () => {
    const r = await 判();
    expect(r?.种).toBe("不能");
    expect(r && r.种 === "不能" && r.话).toContain("先建一个项目");
  });
  it("一个：单个，写明名字", async () => {
    const 甲 = await 建项目("项目甲");
    expect(await 判()).toEqual({ 种: "单个", 项目名: "项目甲", 项目id: 甲.id, 出卡于: T0 });
  });
  it("几个：多个，带阶段；超过 5 个只列 5 个并记下还有几个", async () => {
    for (let i = 0; i < 7; i++) await 建项目(`项目${i}`);
    const r = await 判();
    expect(r?.种).toBe("多个");
    if (r?.种 !== "多个") return;
    expect(r.选.项们).toHaveLength(5);
    expect(r.选.更多).toBe(2);
    expect(r.选.项们[0].辅).toContain("线索");
  });
  it("已结束的项目不算", async () => {
    await 建项目("在推");
    await 建项目("丢了", { result: "丢单" });
    expect((await 判())?.种).toBe("单个");
  });
});

describe("认点的项目（纯函数，服务端重核）", () => {
  const 选 = { 客户id: "c", 项们: [{ id: "p0", 名: "a", 辅: "" }, { id: "p1", 名: "b", 辅: "" }], 更多: 0, 出卡于: T0 };
  it("正常 / 序号越界 / 客户换了 / 过期", () => {
    expect(认点的项目(选, 1, "c", T0 + 1)).toEqual({ 项目id: "p1" });
    expect(认点的项目(选, 5, "c", T0)).toEqual({ 错: 请点项目话 });
    expect(认点的项目(选, null, "c", T0)).toEqual({ 错: 请点项目话 });
    expect("错" in 认点的项目(选, 0, "别人", T0)).toBe(true);
    expect("错" in 认点的项目(选, 0, "c", T0 + 项目选择有效毫秒 + 1)).toBe(true);
  });
});

describe("选客户卡：选定客户后有几个项目", () => {
  it("几个项目：先不写，卡改成写前确认并出项目按钮；点第二个项目 → 按它写、卡上写明记到哪", async () => {
    await 建项目("项目甲");
    const 乙 = await 建项目("项目乙");
    const { 行, 消息号 } = await 选人行();
    const t = await 跑(点(消息号, "pick", 0));
    expect(t.type).toBe("info");
    expect(写过).toHaveLength(0);
    let 态 = 读卡片态((await 读(行.id)).draftJson)!;
    expect(态.模式).toBe("写前确认");
    expect(态.项目?.种).toBe("多个");
    expect((await 读(行.id)).status).toBe("draft");
    expect((await 读(行.id)).customerId).toBe(客户);
    const 钮 = JSON.stringify(画卡(态, [], null));
    expect(钮).toContain("项目甲");
    expect(钮).toContain("项目乙");
    const idx = (态.项目 as { 选: { 项们: { id: string }[] } }).选.项们.findIndex((p) => p.id === 乙.id);
    await 跑(await 点写(消息号, idx));
    expect((写过[0] as { projectId?: string }).projectId).toBe(乙.id);
    态 = 读卡片态((await 读(行.id)).draftJson)!;
    expect(态.模式).toBe("已写入");
    expect(态.记到项目).toBe("项目乙");
    expect((await 读(行.id)).status).toBe("confirmed");
  });

  it("重复点 / 同时点两次只写一次", async () => {
    await 建项目("项目甲");
    await 建项目("项目乙");
    const { 消息号 } = await 选人行();
    await 跑(点(消息号, "pick", 0));
    const [a, b] = await Promise.all([跑(await 点写(消息号, 0)), 跑(await 点写(消息号, 0))]);
    expect(写过).toHaveLength(1);
    expect([a.type, b.type].sort()).not.toEqual(["info", "info"].sort().map(() => "error"));
  });

  it("点的人不是发消息本人：拒，不写", async () => {
    await 建项目("项目甲");
    await 建项目("项目乙");
    const { 消息号 } = await 选人行();
    await 跑(点(消息号, "pick", 0));
    const t = await 跑(await 点写(消息号, 0, "ou_other"));
    expect(t.type).toBe("error");
    expect(写过).toHaveLength(0);
  });

  it("卡过期（出卡超过有效期）：不写，卡留着", async () => {
    await 建项目("项目甲");
    await 建项目("项目乙");
    const { 行, 消息号 } = await 选人行();
    await 跑(点(消息号, "pick", 0));
    await 跑(await 点写(消息号, 0), 依赖({ 现在: () => T0 + 项目选择有效毫秒 + 1000 }));
    expect(写过).toHaveLength(0);
    expect((await 读(行.id)).status).toBe("draft");
    expect(读卡片态((await 读(行.id)).draftJson)?.模式).toBe("写前确认");
  });

  it("点的项目已不属于这位客户（库里被改走）：写入链拒绝，不写", async () => {
    await 建项目("项目甲");
    const 乙 = await 建项目("项目乙");
    const 别客户 = await prisma.customer.create({ data: { contacts: { create: { name: "王经理", isPrimary: true } }, name: "晨光贸易", phone: "", salesOwnerId: 我 } });
    const { 行, 消息号 } = await 选人行();
    await 跑(点(消息号, "pick", 0));
    await defaultClient.project.update({ where: { id: 乙.id }, data: { customerId: 别客户.id } });
    // 不注入写卡：走真 applyProposal → saveFollowUp → 核沟通项目
    const 态 = 读卡片态((await 读(行.id)).draftJson)!;
    const idx = (态.项目 as { 选: { 项们: { id: string }[] } }).选.项们.findIndex((p) => p.id === 乙.id);
    const t = await 跑(await 点写(消息号, idx), { 现在: () => T0, 更新卡: async () => {} });
    expect(t.type).toBe("info");
    expect(await prisma.followUp.count()).toBe(0);
    expect((await 读(行.id)).status).toBe("draft");
  });

  it("不是这位：项目选择作废，换客户后不沿用", async () => {
    await 建项目("项目甲");
    await 建项目("项目乙");
    const { 行, 消息号 } = await 选人行();
    await 跑(点(消息号, "pick", 0));
    await 跑(点(消息号, "notthis"), 依赖({ 搜昵称: async () => [] }));
    const 态 = 读卡片态((await 读(行.id)).draftJson)!;
    expect(态.模式).toBe("选人");
    expect(态.项目).toBeUndefined();
  });

  it("超过 5 个：只出 5 个按钮，写明「在系统里选」并给链接", async () => {
    for (let i = 0; i < 7; i++) await 建项目(`项目${i}`);
    const { 行, 消息号 } = await 选人行();
    await 跑(点(消息号, "pick", 0));
    const 态 = 读卡片态((await 读(行.id)).draftJson)!;
    const 有链接 = JSON.stringify(画卡(态, [], "https://x.test/feishu-inbox"));
    expect(有链接).toContain("在系统里选");
    expect(有链接).toContain("https://x.test/feishu-inbox");
    expect((有链接.match(/"act":"write"/g) ?? []).length).toBe(5);
    expect(JSON.stringify(画卡(态, [], null))).toContain("请在系统里选");
    expect(JSON.stringify(画卡(态, [], null))).not.toContain("open_url");
  });

  it("只有一个项目：照旧直接写，不多一步，卡上写明记到哪", async () => {
    await 建项目("项目甲");
    const { 行, 消息号 } = await 选人行();
    const 真写依赖 = 依赖();
    await 跑(点(消息号, "pick", 0), 真写依赖);
    expect(写过).toHaveLength(1);
    expect(读卡片态((await 读(行.id)).draftJson)?.模式).toBe("已写入");
  });
});

describe("飞书消息页挑客户写入（挑客户写入）", () => {
  it("几个项目没选：失败并带回项目们；选了项目：卡里 projectId 就是选的那个", async () => {
    const 甲 = await 建项目("项目甲");
    await 建项目("项目乙");
    const { 行 } = await 选人行();
    const 拒 = await 以谁的身份(我, () => 挑客户写入({ id: 我 }, 行.id, 客户, async () => ({ ok: false as const, error: 沟通要选项目话 })));
    expect(拒.ok).toBe(false);
    expect(!拒.ok && 拒.项目们?.map((p) => p.name).sort()).toEqual(["项目乙", "项目甲"]);
    expect((await 读(行.id)).status).toBe("draft");
    const 好 = await 以谁的身份(我, () => 挑客户写入({ id: 我 }, 行.id, 客户, async (c) => {
      写过.push(c);
      const f = await prisma.followUp.create({ data: { type: "WECHAT", title: "", content: "x", status: "已完成", customerId: 客户, ownerId: 我 } });
      return { ok: true as const, message: "ok", 撤销: { kind: "add_followup" as const, customerId: 客户, id: f.id } };
    }, 甲.id));
    expect(好.ok).toBe(true);
    expect((写过[0] as { projectId?: string }).projectId).toBe(甲.id);
  });
});

describe("直写开着（写入前确认关着）：几个项目不许瞎挂", () => {
  const 事件文 = JSON.stringify({ event: { message: { message_id: "om_t", message_type: "text", content: JSON.stringify({ text: "星河贸易有限公司报价" }) } } });
  const 跑直写 = async () => {
    开关.set(直写功能键, true);
    const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `d${++seq}`, senderExternalId: 号我, rawContent: 事件文, status: "pending" } });
    const 发们: Record<string, unknown>[] = [];
    const 卡: Proposal = { id: "c1", kind: "add_followup", customerId: 客户, customerName: "x", type: "WECHAT", title: "", content: "聊了报价", occurredAt: "", reason: "r" } as unknown as Proposal;
    const r = await 处理入站消息(行.id, {
      接口: { 取消息: async () => null, 下载: async () => null } as never,
      识图: async () => null,
      出卡: async () => ({ 卡们: [卡] }),
      写卡: async (_u, c) => { 写过.push(c); return { ok: false as const, error: "不该写" }; },
      回执发: async () => {},
      卡: { 暂存根: "/tmp/never-used", 现在: () => T0, 发卡: async (_o, c) => (发们.push(c), "om_x"), 更新卡: async () => {} },
    });
    return { r, 行, 发们 };
  };
  it("两个项目：不写，出带项目按钮的写前确认卡，行留在待挑", async () => {
    await 建项目("项目甲");
    await 建项目("项目乙");
    const { r, 行, 发们 } = await 跑直写();
    expect(r.结果).toBe("待挑");
    expect(写过).toHaveLength(0);
    expect((await 读(行.id)).status).toBe("draft");
    const 态 = 读卡片态((await 读(行.id)).draftJson)!;
    expect(态.模式).toBe("写前确认");
    expect(态.项目?.种).toBe("多个");
    expect(JSON.stringify(发们[0])).toContain("项目乙");
  });
});

describe("1216 审后改：单个项目点时重核 / 过期重出 / 转选项目留候选 / 按钮名", () => {
  /** 写前确认卡，卡上写「将记到项目：甲」（存了甲的 id），行上已定客户 */
  async function 单个卡行(甲: { id: string; name: string }) {
    const { 行, 消息号 } = await 选人行();
    const 态 = 读卡片态((await 读(行.id)).draftJson)!;
    await 存态(行.id, { ...态, 模式: "写前确认", 客户名: "x", 项目: { 种: "单个", 项目名: 甲.name, 项目id: 甲.id, 出卡于: T0 } });
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { customerId: 客户 } });
    return { 行, 消息号 };
  }
  const 真写 = { 现在: () => T0, 更新卡: async () => {} } as Partial<回调依赖>;

  it("卡上写甲、点之前甲结束了又新建乙：不写，换成写明乙的新卡让人再点（走真写入链）", async () => {
    const 甲 = await 建项目("项目甲");
    const { 行, 消息号 } = await 单个卡行(甲);
    await defaultClient.project.update({ where: { id: 甲.id }, data: { result: "丢单" } });
    const 乙 = await 建项目("项目乙");
    await 跑(await 点写(消息号), 真写);
    expect(await defaultClient.followUp.count()).toBe(0);
    const 态 = 读卡片态((await 读(行.id)).draftJson)!;
    expect(态.模式).toBe("写前确认");
    expect(态.项目).toMatchObject({ 种: "单个", 项目名: "项目乙", 项目id: 乙.id });
    // 再点一次（这回卡上写的就是乙）：真写入，记到乙
    await 跑(await 点写(消息号), 真写);
    expect(await defaultClient.followUpProject.count({ where: { projectId: 乙.id } })).toBe(1);
    expect(await defaultClient.followUpProject.count({ where: { projectId: 甲.id } })).toBe(0);
  });

  it("点之前又多了一个项目：不写，换成带按钮的新卡", async () => {
    const 甲 = await 建项目("项目甲");
    const { 行, 消息号 } = await 单个卡行(甲);
    await 建项目("项目丙");
    await 跑(await 点写(消息号), 真写);
    expect(await defaultClient.followUp.count()).toBe(0);
    expect(读卡片态((await 读(行.id)).draftJson)!.项目?.种).toBe("多个");
  });

  it("没变：照写，记到卡上写的那个项目", async () => {
    const 甲 = await 建项目("项目甲");
    const { 消息号 } = await 单个卡行(甲);
    await 跑(await 点写(消息号), 真写);
        expect(await defaultClient.followUpProject.count({ where: { projectId: 甲.id } })).toBe(1);
  });

  it("项目选择过 24 小时再点：不写，当场重出一份新清单（出卡时刻是现在）", async () => {
    await 建项目("项目甲");
    await 建项目("项目乙");
    const { 行, 消息号 } = await 选人行();
    await 跑(点(消息号, "pick", 0));
    const 晚 = T0 + 项目选择有效毫秒 + 1000;
    await 跑(await 点写(消息号, 0), 依赖({ 现在: () => 晚 }));
    expect(写过).toHaveLength(0);
    const 态 = 读卡片态((await 读(行.id)).draftJson)!;
    expect(态.项目?.种).toBe("多个");
    expect(态.项目?.种 === "多个" && 态.项目.选.出卡于).toBe(晚);
    // 新清单点得动
    await 跑(await 点写(消息号, 0), 依赖({ 现在: () => 晚 + 1000 }));
    expect(写过).toHaveLength(1);
  });

  it("选了客户转选项目后点「不是这位」：原来的候选并回来，不只剩昵称搜出的", async () => {
    await 建项目("项目甲");
    await 建项目("项目乙");
    const 另 = await prisma.customer.create({ data: { contacts: { create: { name: "王经理", isPrimary: true } }, name: "星河贸易有限公司二", phone: "", salesOwnerId: 我 } });
    const { 行, 消息号 } = await 选人行();
    const 旧 = JSON.parse((await 读(行.id)).draftJson!) as Record<string, unknown>;
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { draftJson: JSON.stringify({ ...旧, 候选: [客户, 另.id] }) } });
    await 跑(点(消息号, "pick", 0));
    await 跑(点(消息号, "notthis"), 依赖({ 搜昵称: async () => [] }));
    const 草 = JSON.parse((await 读(行.id)).draftJson!) as { 候选: string[] };
    expect(草.候选).toContain(另.id);
    expect(草.候选).not.toContain(客户);
  });

  it("选甲 → 不是这位 → 选乙 → 不是这位：甲仍在候选里（只去掉当前这位）", async () => {
    await 建项目("项目甲");
    await 建项目("项目乙");
    const 另 = await prisma.customer.create({ data: { contacts: { create: { name: "王经理", isPrimary: true } }, name: "星河贸易有限公司二", phone: "", salesOwnerId: 我 } });
    for (const n of ["另项目一", "另项目二"]) await prisma.project.create({ data: { name: n, customerId: 另.id, ownerId: 我, creatorId: 我 } });
    const { 行, 消息号 } = await 选人行();
    const 旧 = JSON.parse((await 读(行.id)).draftJson!) as Record<string, unknown>;
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { draftJson: JSON.stringify({ ...旧, 候选: [客户, 另.id] }) } });
    await 跑(点(消息号, "pick", 0)); // 选甲（客户）
    await 跑(点(消息号, "notthis"), 依赖({ 搜昵称: async () => [] }));
    let 草 = JSON.parse((await 读(行.id)).draftJson!) as { 候选: string[] };
    expect(草.候选).toEqual([另.id]);
    await 跑(带值(消息号, { act: "pick", i: 0, v: 读卡片态((await 读(行.id)).draftJson)!.选版 })); // 选乙（另），点的是换过候选的新卡
    expect(读卡片态((await 读(行.id)).draftJson)!.模式).toBe("写前确认");
    await 跑(点(消息号, "notthis"), 依赖({ 搜昵称: async () => [] }));
    草 = JSON.parse((await 读(行.id)).draftJson!) as { 候选: string[] };
    expect(草.候选).toContain(客户);
    expect(草.候选).not.toContain(另.id);
  });

  it("项目按钮字：太长只截项目名、阶段保留；同名同阶段加项目编号", () => {
    const 长 = { id: "p_long1234", 名: "某某超长智能装备制造有限公司华东区二期扩产改造项目名字特别特别长", 辅: "商机 · 方案报价" };
    const 字 = 项目钮字(长, [长]);
    expect([...字].length).toBeLessThanOrEqual(40);
    expect(字).toContain("（商机 · 方案报价）");
    expect(字).toContain("…");
    // 北京时间：UTC 12-02 17:00 = 北京 12-03 01:00（跨天，防「按 UTC 取日」）；年份取纪元年（不写死日历年）
    const 基年 = new Date(0).getUTCFullYear();
    const 毫 = (月: number, 日: number, 时: number, 分: number) => Date.UTC(基年, 月 - 1, 日, 时, 分);
    const 甲 = { id: "p_aaaa1111", 名: "同名项目", 辅: "线索 · 潜客培育", 建: 毫(12, 2, 17, 0) };
    const 乙 = { id: "p_bbbb2222", 名: "同名项目", 辅: "线索 · 潜客培育", 建: 毫(12, 5, 2, 30) };
    const 丙 = { id: "p_cccc3333", 名: "同名项目", 辅: "商机 · 方案报价", 建: 毫(12, 5, 2, 30) };
    expect(项目钮字(甲, [甲, 乙, 丙])).toContain("12-03 建");
    expect(项目钮字(甲, [甲, 乙, 丙])).not.toContain("#");
    expect(项目钮字(乙, [甲, 乙, 丙])).toContain("12-05 建");
    expect(项目钮字(丙, [甲, 乙, 丙])).not.toContain("建");
    // 同名同阶段同一天建：再加时分（北京时间）
    const 丁 = { id: "p_dddd4444", 名: "同名项目", 辅: "线索 · 潜客培育", 建: 毫(12, 5, 8, 9) };
    expect(项目钮字(乙, [乙, 丁])).toContain("12-05 10:30 建");
    expect(项目钮字(丁, [乙, 丁])).toContain("12-05 16:09 建");
    // 没有建项时间（旧卡片态）：退回项目编号，不报错
    const 旧甲 = { id: "p_aaaa1111", 名: "同名项目", 辅: "线索 · 潜客培育" };
    const 旧乙 = { id: "p_bbbb2222", 名: "同名项目", 辅: "线索 · 潜客培育" };
    expect(项目钮字(旧甲, [旧甲, 旧乙])).toContain("#1111");
  });
});

describe("T-0408 点的项目已不在推：不写，按现在的清单换新卡 / 换下拉", () => {
  const 真写 = { 现在: () => T0, 更新卡: async (号: string, 卡: unknown) => { 更新们.push({ 号, 卡 }); } } as Partial<回调依赖>;
  const 序 = (态: NonNullable<ReturnType<typeof 读卡片态>>, id: string) => (态.项目 as { 选: { 项们: { id: string }[] } }).选.项们.findIndex((p) => p.id === id);
  /** 出带项目按钮的卡，再让某个项目结束（或进公海），返回它在卡上的序号 */
  async function 出卡后结束(数: number, 结束: "result" | "pool" = "result") {
    const 们: { id: string; name: string }[] = [];
    for (let i = 0; i < 数; i++) 们.push(await 建项目(`项目${i + 1}`));
    const { 行, 消息号 } = await 选人行();
    await 跑(点(消息号, "pick", 0));
    const 态0 = 读卡片态((await 读(行.id)).draftJson)!;
    const 乙 = 们[1];
    const 要 = 序(态0, 乙.id);
    await defaultClient.project.update({ where: { id: 乙.id }, data: 结束 === "result" ? { result: "丢单" } : { pooledAt: new Date(T0) } });
    return { 行, 消息号, 乙, 要, 们 };
  }

  it("3 选 1：点的已结束 → 不写，原卡换成剩下 2 个的新按钮，话写清重新选", async () => {
    const { 行, 消息号, 乙, 要 } = await 出卡后结束(3);
    const t = await 跑(await 点写(消息号, 要), 真写);
    expect(t.type).toBe("info");
    expect(JSON.stringify(更新们)).toContain("刚才选的项目已经结束，请重新选");
    expect(await defaultClient.followUp.count()).toBe(0);
    const 行后 = await 读(行.id);
    expect(行后.status).toBe("draft");
    const 态 = 读卡片态(行后.draftJson)!;
    expect(态.模式).toBe("写前确认");
    expect(态.项目?.种).toBe("多个");
    const 名们 = 态.项目?.种 === "多个" ? 态.项目.选.项们.map((p) => p.名).sort() : [];
    expect(名们).toEqual(["项目1", "项目3"]);
    expect(JSON.stringify(画卡(态, [], null))).not.toContain("项目2");
    // 新清单点得动，记到新清单里的项目
    const 新序 = 态.项目?.种 === "多个" ? 态.项目.选.项们.findIndex((p) => p.名 === "项目3") : -1;
    await 跑(await 点写(消息号, 新序), 真写);
    expect(await defaultClient.followUp.count()).toBe(1);
    expect(await defaultClient.followUpProject.count({ where: { projectId: 乙.id } })).toBe(0);
  });

  it("进公海同样处理（3 选 1 进公海）", async () => {
    const { 行, 消息号, 要 } = await 出卡后结束(3, "pool");
    await 跑(await 点写(消息号, 要), 真写);
    expect(await defaultClient.followUp.count()).toBe(0);
    expect(读卡片态((await 读(行.id)).draftJson)!.项目?.种).toBe("多个");
  });

  it("只剩 1 个：换成「将记到项目」待确认，这次不写；再点才写", async () => {
    const { 行, 消息号, 要 } = await 出卡后结束(2);
    await 跑(await 点写(消息号, 要), 真写);
    expect(await defaultClient.followUp.count()).toBe(0);
    const 态 = 读卡片态((await 读(行.id)).draftJson)!;
    expect(态.项目).toMatchObject({ 种: "单个", 项目名: "项目1" });
    expect(JSON.stringify(画卡(态, [], null))).toContain("将记到项目：项目1");
    await 跑(await 点写(消息号), 真写);
    expect(await defaultClient.followUp.count()).toBe(1);
  });

  it("剩 0 个：原卡换成说明要先建项目的，旧按钮没了，不写；建了项目回头还能点", async () => {
    const 甲 = await 建项目("项目甲");
    const 乙 = await 建项目("项目乙");
    const { 行, 消息号 } = await 选人行();
    await 跑(点(消息号, "pick", 0));
    const 要 = 序(读卡片态((await 读(行.id)).draftJson)!, 乙.id);
    await defaultClient.project.updateMany({ where: { id: { in: [甲.id, 乙.id] } }, data: { result: "丢单" } });
    await 跑(await 点写(消息号, 要), 真写);
    expect(JSON.stringify(更新们)).toContain("刚才选的项目已经结束，请重新选");
    expect(await defaultClient.followUp.count()).toBe(0);
    const 态 = 读卡片态((await 读(行.id)).draftJson)!;
    expect(态.项目?.种).toBe("不能");
    const 卡 = JSON.stringify(画卡(态, [], null));
    expect(卡).toContain("先建一个项目");
    expect(卡).not.toContain("项目甲");
    expect((await 读(行.id)).status).toBe("draft");
    await 建项目("项目丙");
    await 跑(await 点写(消息号), 真写);
    expect(await defaultClient.followUp.count()).toBe(0); // 第一下只换成「将记到项目」，不写
    expect(JSON.stringify(画卡(读卡片态((await 读(行.id)).draftJson)!, [], null))).toContain("将记到项目：项目丙");
    await 跑(await 点写(消息号), 真写);
    expect(await defaultClient.followUp.count()).toBe(1);
  });

  it("两人同点：别人点被拒、卡不变；本人并发连点两次都不写，卡只换成一份新清单", async () => {
    const { 行, 消息号, 要 } = await 出卡后结束(3);
    const 前 = (await 读(行.id)).draftJson;
    const 拒 = await 跑(await 点写(消息号, 要, "ou_other"), 真写);
    expect(拒.type).toBe("error");
    expect((await 读(行.id)).draftJson).toBe(前);
    await Promise.all([跑(await 点写(消息号, 要), 真写), 跑(await 点写(消息号, 要), 真写)]);
    expect(await defaultClient.followUp.count()).toBe(0);
    const 态 = 读卡片态((await 读(行.id)).draftJson)!;
    expect(态.项目?.种 === "多个" && 态.项目.选.项们.length).toBe(2);
  });

  it("飞书消息页：提交时选的项目已结束 → 不写，带回现在在推的清单；剩 0 个带回空清单", async () => {
    const 甲 = await 建项目("项目甲");
    const 乙 = await 建项目("项目乙");
    const { 行 } = await 选人行();
    await defaultClient.project.update({ where: { id: 乙.id }, data: { result: "丢单" } });
    const r = await 以谁的身份(我, () => 挑客户写入({ id: 我 }, 行.id, 客户, undefined, 乙.id));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.项目已变).toBe(true);
    expect(!r.ok && r.项目们?.map((p) => p.name)).toEqual(["项目甲"]);
    expect(!r.ok && r.error).toContain("刚才选的项目已经结束，请重新选");
    expect(await defaultClient.followUp.count()).toBe(0);
    expect((await 读(行.id)).status).toBe("draft");
    await defaultClient.project.update({ where: { id: 甲.id }, data: { result: "丢单" } });
    const r0 = await 以谁的身份(我, () => 挑客户写入({ id: 我 }, 行.id, 客户, undefined, 乙.id));
    expect(!r0.ok && r0.项目已变 && r0.项目们).toEqual([]);
    expect(await defaultClient.followUp.count()).toBe(0);
  });
});

describe("选项目卡审后改：按钮带清单版本和项目标识，旧卡不写", () => {
  const 真写 = { 现在: () => T0, 更新卡: async (号: string, 卡: unknown) => { 更新们.push({ 号, 卡 }); } } as Partial<回调依赖>;
  const 态of = async (id: string) => 读卡片态((await 读(id)).draftJson)!;
  const 建几个 = async (数: number) => {
    const 们: { id: string; name: string }[] = [];
    for (let i = 0; i < 数; i++) 们.push(await 建项目(`项目${i + 1}`));
    const { 行, 消息号 } = await 选人行();
    await 跑(await 点(消息号, "pick", 0));
    return { 行, 消息号, 们 };
  };
  const 序of = async (行id: string, 项id: string) => ((await 态of(行id)).项目 as { 选: { 项们: { id: string }[] } }).选.项们.findIndex((p) => p.id === 项id);

  it("按钮自己带版本（出卡时刻）和项目标识", async () => {
    const { 行, 消息号, 们 } = await 建几个(2);
    const 值 = 钮值们(画卡(await 态of(行.id), [], null));
    const 序 = await 序of(行.id, 们[1].id);
    expect(值[`write${序}`]).toMatchObject({ act: "write", i: 序, v: T0, p: 们[1].id });
    void 消息号;
  });

  it("剩 2 个时点旧按钮：不写；剩 1 个时再点旧按钮：仍不写（单个分支不再不看序号）", async () => {
    const { 行, 消息号, 们 } = await 建几个(3);
    const 旧们 = [await 点写(消息号, await 序of(行.id, 们[0].id)), await 点写(消息号, await 序of(行.id, 们[1].id)), await 点写(消息号, await 序of(行.id, 们[2].id))];
    await defaultClient.project.update({ where: { id: 们[1].id }, data: { result: "丢单" } });
    await 跑(旧们[1], 依赖({ ...真写, 现在: () => T0 + 1000 }));
    expect((await 态of(行.id)).项目?.种 === "多个" && (await 态of(行.id)).项目).toBeTruthy();
    expect(await defaultClient.followUp.count()).toBe(0);
    // 旧卡上还在推的项目 3 的按钮：清单已换过，仍不写
    await 跑(旧们[2], 依赖({ ...真写, 现在: () => T0 + 2000 }));
    expect(await defaultClient.followUp.count()).toBe(0);
    // 再结束一个：剩 1 个，换成单个；旧按钮 1 再点：不写
    await defaultClient.project.update({ where: { id: 们[2].id }, data: { result: "丢单" } });
    const 现 = await 点写(消息号, await 序of(行.id, 们[0].id));
    await 跑(现, 依赖({ ...真写, 现在: () => T0 + 3000 }));
    // 现卡是 3 个里剩的 [1,3] 清单，点项目 1 时项目 3 已结束但项目 1 在推：清单对得上版本、项目在推 → 写项目 1
    expect(await defaultClient.followUp.count()).toBe(1);
  });

  it("剩 1 个换成单个后，点旧的多选按钮：不写；点新卡的写入：才写", async () => {
    const { 行, 消息号, 们 } = await 建几个(2);
    const 旧1 = await 点写(消息号, await 序of(行.id, 们[0].id));
    const 旧2 = await 点写(消息号, await 序of(行.id, 们[1].id));
    await defaultClient.project.update({ where: { id: 们[1].id }, data: { result: "丢单" } });
    await 跑(旧2, 依赖({ ...真写, 现在: () => T0 + 1000 }));
    expect((await 态of(行.id)).项目).toMatchObject({ 种: "单个", 项目id: 们[0].id, 出卡于: T0 + 1000 });
    await 跑(旧1, 依赖({ ...真写, 现在: () => T0 + 2000 }));
    expect(await defaultClient.followUp.count()).toBe(0);
    expect(JSON.stringify(更新们)).toContain("卡已更新，请看最新的卡");
    await 跑(await 点写(消息号), 依赖({ ...真写, 现在: () => T0 + 3000 }));
    expect(await defaultClient.followUp.count()).toBe(1);
  });

  it("换卡请求失败（卡没刷出去）后再点旧按钮：不写", async () => {
    const { 行, 消息号, 们 } = await 建几个(3);
    const 旧 = await 点写(消息号, await 序of(行.id, 们[0].id));
    const 旧乙 = await 点写(消息号, await 序of(行.id, 们[1].id));
    await defaultClient.project.update({ where: { id: 们[1].id }, data: { result: "丢单" } });
    await 跑(旧乙, 依赖({ 现在: () => T0 + 1000, 更新卡: async () => { throw new Error("飞书没通"); } }));
    expect((await 态of(行.id)).项目?.种 === "多个" && (await 态of(行.id)).项目).toMatchObject({ 选: { 出卡于: T0 + 1000 } });
    await 跑(旧, 依赖({ ...真写, 现在: () => T0 + 2000 }));
    expect(await defaultClient.followUp.count()).toBe(0);
  });

  it("24 小时过期换卡后点旧按钮：不写", async () => {
    const { 行, 消息号 } = await 建几个(2);
    const 旧 = await 点写(消息号, 0);
    const 晚 = T0 + 项目选择有效毫秒 + 1000;
    await 跑(await 点写(消息号, 0), 依赖({ ...真写, 现在: () => 晚 }));
    expect((await 态of(行.id)).项目?.种 === "多个" && (await 态of(行.id)).项目).toMatchObject({ 选: { 出卡于: 晚 } });
    await 跑(旧, 依赖({ ...真写, 现在: () => 晚 + 1000 }));
    expect(await defaultClient.followUp.count()).toBe(0);
  });

  it("老卡（改版前发出的、按钮不带版本）：不写，换成新卡；多个和单个都一样", async () => {
    const { 行, 消息号, 们 } = await 建几个(2);
    await 跑(带值(消息号, { act: "write", i: 0 }), 依赖({ ...真写, 现在: () => T0 + 1000 }));
    expect(await defaultClient.followUp.count()).toBe(0);
    expect((await 态of(行.id)).项目).toMatchObject({ 选: { 出卡于: T0 + 1000 } });
    // 单个：库里是改版前存的态（没有出卡于），按钮也不带版本
    await 存态(行.id, { ...(await 态of(行.id)), 项目: { 种: "单个", 项目名: 们[0].name, 项目id: 们[0].id } });
    await 跑(带值(消息号, { act: "write" }), 依赖({ ...真写, 现在: () => T0 + 2000 }));
    expect(await defaultClient.followUp.count()).toBe(0);
    expect((await 态of(行.id)).项目).toMatchObject({ 种: "多个" });
  });

  it("点的项目交付结清（按项目状态判，不比文案）：不写，话说已经结束，换新清单", async () => {
    const { 行, 消息号, 们 } = await 建几个(3);
    const 旧 = await 点写(消息号, await 序of(行.id, 们[1].id));
    await defaultClient.project.update({ where: { id: 们[1].id }, data: { result: "交付结清" } });
    await 跑(旧, 依赖({ ...真写 }));
    expect(await defaultClient.followUp.count()).toBe(0);
    expect(JSON.stringify(更新们)).toContain("刚才选的项目已经结束，请重新选");
    const 现态 = (await 态of(行.id)).项目;
    expect(现态?.种 === "多个" && 现态.选.项们.map((p) => p.名).sort()).toEqual(["项目1", "项目3"]);
  });

  it("进公海 / 已不在这位客户名下：各说各的，不写", async () => {
    const { 行, 消息号, 们 } = await 建几个(3);
    await defaultClient.project.update({ where: { id: 们[1].id }, data: { pooledAt: new Date(T0) } });
    await 跑(await 点写(消息号, await 序of(行.id, 们[1].id)), 依赖({ ...真写 }));
    expect(JSON.stringify(更新们)).toContain("已进公海");
    更新们.length = 0;
    const 别客户 = await prisma.customer.create({ data: { contacts: { create: { name: "王经理", isPrimary: true } }, name: "别家贸易有限公司", phone: "", salesOwnerId: 我 } });
    await defaultClient.project.update({ where: { id: 们[2].id }, data: { customerId: 别客户.id } });
    await 跑(await 点写(消息号, await 序of(行.id, 们[2].id)), 依赖({ ...真写, 现在: () => T0 + 1000 }));
    expect(JSON.stringify(更新们)).toContain("已不在这位客户名下");
    expect(await defaultClient.followUp.count()).toBe(0);
  });

  it("空清单用 定沟通挂哪个项目 的原话（只有结清项目时不一律说先建项目）", async () => {
    const { 行, 消息号, 们 } = await 建几个(2);
    const 旧 = await 点写(消息号, await 序of(行.id, 们[1].id));
    await defaultClient.project.updateMany({ where: { id: { in: 们.map((p) => p.id) } }, data: { result: "丢单" } });
    await 跑(旧, 依赖({ ...真写 }));
    const 态 = await 态of(行.id);
    expect(态.项目?.种).toBe("不能");
    expect(态.项目?.种 === "不能" && 态.项目.话).toBeTruthy();
    expect(await defaultClient.followUp.count()).toBe(0);
  });

  it("查库失败：说暂时没取到、不写，卡仍是原来的", async () => {
    const { 行, 消息号, 们 } = await 建几个(2);
    const 前 = (await 读(行.id)).draftJson;
    const 钮 = await 点写(消息号, await 序of(行.id, 们[0].id));
    const 找 = vi.spyOn(选模块, "查项目在推").mockResolvedValueOnce("没取到");
    await 跑(钮, 依赖({ ...真写 }));
    找.mockRestore();
    expect(await defaultClient.followUp.count()).toBe(0);
    expect(JSON.stringify(更新们)).toContain("暂时没取到，请稍后再点");
    expect((await 态of(行.id)).项目).toEqual((读卡片态(前)!).项目);
  });

  it("单个：重核返回空（取不到）：说暂时没取到、不写", async () => {
    const 甲 = await 建项目("项目甲");
    const { 行, 消息号 } = await 选人行();
    await 存态(行.id, { ...(await 态of(行.id)), 模式: "写前确认", 客户名: "x", 项目: { 种: "单个", 项目名: 甲.name, 项目id: 甲.id, 出卡于: T0 } });
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { customerId: 客户 } });
    const 钮 = await 点写(消息号);
    const 找 = vi.spyOn(项目沟通模块, "可记沟通项目们").mockRejectedValueOnce(new Error("库断了"));
    await 跑(钮, 依赖({ ...真写 }));
    找.mockRestore();
    expect(await defaultClient.followUp.count()).toBe(0);
    expect(JSON.stringify(更新们)).toContain("暂时没取到，请稍后再点");
  });

  it("[T-0893] 客户在公海、同事有在推项目：卡上和写入都说到客户页领取，不说找负责人拉进组", async () => {
    const 同 = await prisma.user.create({ data: { email: "peer", name: "peer", title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: 同.id, bizRole: "sales" } });
    await 建项目("同事的", { ownerId: 同.id, creatorId: 同.id });
    await defaultClient.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 同.id } });
    await defaultClient.customerPool.create({ data: { customerId: 客户, reason: "手动", userId: 同.id } });
    const 话 = "这位客户在公海：先到客户页点「领取」，领取后再记沟通；名下没有你的项目时，先用「新建项目」建一个";
    expect(await 判()).toEqual({ 种: "不能", 话 });
    const { 行 } = await 选人行();
    expect(await 以谁的身份(我, () => 挑客户写入({ id: 我 }, 行.id, 客户))).toMatchObject({ ok: false, error: 话 });
    expect(await defaultClient.followUp.count()).toBe(0);
  });

  it("[T-0893] 公海按业务线开着、别线客户：卡上和写入都说由本线销售领取；教练、只读管理员说只能看，和保存同一句", async () => {
    const 同 = await prisma.user.create({ data: { email: "peer", name: "peer", title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: 同.id, bizRole: "sales" } });
    await 建项目("同事的", { ownerId: 同.id, creatorId: 同.id });
    await defaultClient.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 同.id, bizLine: "内贸" } });
    await defaultClient.customerPool.create({ data: { customerId: 客户, reason: "手动", userId: 同.id } });
    const 换 = async (data: { bizRole?: string; line?: string }) => { await prisma.entMember.update({ where: { userId: 我 }, data }); 忘掉企业版范围(); };
    const 写错 = async () => { const { 行 } = await 选人行(); return 以谁的身份(我, () => 挑客户写入({ id: 我 }, 行.id, 客户)).then((r) => (r.ok ? null : r.error), (e: Error) => e.message); }; // 只读的人在占位那步就被限定层抛出来，也是这句
    await 换({ line: "外贸" });
    await setSetting("enterprise.pool_by_line.on", true);
    const 话 = "这位客户在公海：不是你业务线的，由本线销售领取后记沟通";
    expect(await 判()).toEqual({ 种: "不能", 话 });
    expect(await 写错()).toBe(话);
    for (const [bizRole, 只读] of [["coach", "销售教练只能看，不能改任何数据"], ["admin", "管理员只能看，不能改任何数据"]] as const) {
      await 换({ bizRole });
      expect(await 判(), bizRole).toEqual({ 种: "不能", 话: 只读 });
      expect(await 写错(), bizRole).toBe(只读);
    }
    // 不在公海的也不叫只读的人去找负责人拉进组
    await defaultClient.customerPool.deleteMany({});
    expect(await 判()).toEqual({ 种: "不能", 话: "管理员只能看，不能改任何数据" });
    expect(await defaultClient.followUp.count()).toBe(0);
  });

  it.each([true, false])("[T-0893] 已看不到这位客户的原负责人点旧卡（公海按业务线开着 = %s）：在公海、已被领走、编号不存在回话完全一样，不写", async (按线) => {
    const 同 = await prisma.user.create({ data: { email: "peer", name: "peer", title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: 同.id, bizRole: "sales" } });
    await prisma.entMember.update({ where: { userId: 我 }, data: { line: "外贸" } });
    await setSetting("enterprise.pool_by_line.on", 按线);
    const 看得到 = () => { 忘掉企业版范围(); return 以谁的身份(我, async () => !!(await prisma.customer.findUnique({ where: { id: 客户 } }))); };
    const 真客户 = 客户;
    const 卡面 = new Set<string>();
    for (const 几个 of [1, 2]) for (const 后 of ["项目随客户进公海", "项目先丢单再进公海", "项目转给同事再进公海", "已被同事领走", "编号不存在"]) {
      const 名 = `${几个} 个项目，${后}`;
      客户 = (await defaultClient.customer.create({ data: { contacts: { create: { name: "王经理", isPrimary: true } }, name: "编造贸易", phone: "", salesOwnerId: 我, bizLine: "内贸" } })).id;
      for (let i = 0; i < 几个; i++) await 建项目(`项目${i}`);
      expect(await 看得到(), 名).toBe(true);
      const { 行, 消息号 } = await 选人行();
      await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { customerId: 客户 } });
      await 存态(行.id, { ...初始态({ 模式: "写前确认", 客户名: "编造贸易", 要点: "聊了报价", 附: [] }), 消息号, 项目: (await 判())! });
      if (后 === "编号不存在") {
        await defaultClient.project.deleteMany({ where: { customerId: 客户 } });
        await defaultClient.customer.delete({ where: { id: 客户 } });
        await defaultClient.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { customerId: 客户 } });
      } else {
        await defaultClient.project.updateMany({ where: { customerId: 客户 }, data: 后 === "项目随客户进公海" ? { pooledAt: new Date(T0) } : 后 === "项目先丢单再进公海" ? { result: "丢单" } : { ownerId: 同.id, creatorId: 同.id } });
        await defaultClient.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 同.id, poolPrevOwnerId: 我 } });
        if (后 !== "已被同事领走") await defaultClient.customerPool.create({ data: { customerId: 客户, reason: "手动", userId: 我 } });
      }
      expect(await 看得到(), 名).toBe(false);
      更新们.length = 0;
      // 点两下：第一下的回话、卡有没有换都一样，第二下也不多说
      for (const 次 of [1, 2]) {
        更新们.length = 0;
        const t = await 跑(await 点写(消息号, 几个 === 1 ? undefined : 0));
        const 面 = JSON.stringify([t, 更新们.map((x) => x.卡)]);
        expect(面, `${名}，第 ${次} 下`).toContain("找不到这位客户，或你没有权限");
        expect(面, 名).not.toMatch(/公海|业务线|已不在|已经结束|有变化/);
        // 整张卡逐字比（只抹掉每次都不同的编号和链接）
        卡面.add(`${几个}·${次}·${面.replaceAll(客户, "客").replaceAll(行.id, "行").replace(/c[a-z0-9]{24}/g, "号")}`);
      }
      expect(读卡片态((await 读(行.id)).draftJson)?.项目?.种, 名).toBe(几个 === 1 ? "单个" : "多个");
    }
    客户 = 真客户;
    expect([...卡面]).toHaveLength(4); // 1 / 2 个项目 × 第一 / 二下，五种情况各只有一个样子
    expect(写过).toEqual([]);
    expect(await defaultClient.followUp.count()).toBe(0);
  });

  it("飞书消息页：交付结清 / 进公海 / 不在名下各说各的；空清单带原话；查库失败不换下拉", async () => {
    const 甲 = await 建项目("项目甲");
    const 乙 = await 建项目("项目乙");
    const { 行 } = await 选人行();
    await defaultClient.project.update({ where: { id: 乙.id }, data: { result: "交付结清" } });
    const r = await 以谁的身份(我, () => 挑客户写入({ id: 我 }, 行.id, 客户, undefined, 乙.id));
    expect(!r.ok && r.项目已变).toBe(true);
    expect(!r.ok && r.error).toContain("已经结束");
    expect(!r.ok && r.项目们?.map((p) => p.name)).toEqual(["项目甲"]);
    await defaultClient.project.update({ where: { id: 乙.id }, data: { result: null, pooledAt: new Date(T0) } });
    const r2 = await 以谁的身份(我, () => 挑客户写入({ id: 我 }, 行.id, 客户, undefined, 乙.id));
    expect(!r2.ok && r2.error).toContain("已进公海");
    const 别 = await prisma.customer.create({ data: { contacts: { create: { name: "王经理", isPrimary: true } }, name: "别家贸易有限公司", phone: "", salesOwnerId: 我 } });
    await defaultClient.project.update({ where: { id: 乙.id }, data: { pooledAt: null, customerId: 别.id } });
    const r3 = await 以谁的身份(我, () => 挑客户写入({ id: 我 }, 行.id, 客户, undefined, 乙.id));
    expect(!r3.ok && r3.error).toContain("已不在这位客户名下");
    await defaultClient.project.update({ where: { id: 甲.id }, data: { result: "丢单" } });
    const r4 = await 以谁的身份(我, () => 挑客户写入({ id: 我 }, 行.id, 客户, undefined, 乙.id));
    expect(!r4.ok && r4.项目们).toEqual([]);
    expect(!r4.ok && r4.空话).toContain("先建一个项目");
    await defaultClient.project.update({ where: { id: 乙.id }, data: { customerId: 客户, result: "丢单" } });
    const 找 = vi.spyOn(选模块, "查项目在推").mockResolvedValue("没取到");
    const r5 = await 以谁的身份(我, () => 挑客户写入({ id: 我 }, 行.id, 客户, undefined, 乙.id));
    找.mockRestore();
    expect(!r5.ok && r5.error).toBe("暂时没取到，请稍后再点");
    expect(!r5.ok && r5.项目已变).toBeUndefined();
    expect(await defaultClient.followUp.count()).toBe(0);
    expect((await 读(行.id)).status).toBe("draft");
  });
});

describe("T-0408 复审：随机顺序测试查出的几处", () => {
  const 真写 = { 现在: () => T0, 更新卡: async (号: string, 卡: unknown) => { 更新们.push({ 号, 卡 }); } } as Partial<回调依赖>;

  it("卡已换成「先建项目」后新建了项目，再点旧卡上的项目按钮：不写进新项目，换成现在的卡", async () => {
    const 甲 = await 建项目("项目甲");
    const 乙 = await 建项目("项目乙");
    const { 行, 消息号 } = await 选人行();
    await 跑(点(消息号, "pick", 0));
    const 旧 = [await 点写(消息号, 0), await 点写(消息号, 1)];
    await defaultClient.project.updateMany({ where: { id: { in: [甲.id, 乙.id] } }, data: { result: "丢单" } });
    await 跑(旧[0], 依赖({ ...真写, 现在: () => T0 + 1000 }));
    expect(读卡片态((await 读(行.id)).draftJson)!.项目?.种).toBe("不能");
    const 丙 = await 建项目("项目丙");
    await 跑(旧[1], 依赖({ ...真写, 现在: () => T0 + 2000 }));
    expect(写过).toHaveLength(0);
    expect(await defaultClient.followUpProject.count({ where: { projectId: 丙.id } })).toBe(0);
    expect(读卡片态((await 读(行.id)).draftJson)!.项目).toMatchObject({ 种: "单个", 项目id: 丙.id });
  });

  it("写成了但换卡请求失败：在旧样子的卡上再点一次，不写第二条，卡刷成已写入", async () => {
    await 建项目("项目甲");
    await 建项目("项目乙");
    const { 消息号 } = await 选人行();
    await 跑(点(消息号, "pick", 0));
    const 钮 = await 点写(消息号, 0);
    const 再点 = await 点写(消息号, 0);
    await 跑(钮, 依赖({ 更新卡: async () => { throw new Error("飞书没通"); } }));
    expect(写过).toHaveLength(1);
    更新们.length = 0;
    await 跑(再点);
    expect(写过).toHaveLength(1);
    expect(JSON.stringify(更新们)).toContain("撤销这条跟进");
  });

  it("先建项目的卡：建了项目后点写入，先换成「将记到项目：某某」不写，再点一次才写", async () => {
    const { 行, 消息号 } = await 选人行();
    // 客户一个项目都没有时发出的「先建项目」写前确认卡
    const 判0 = await 判();
    expect(判0?.种).toBe("不能");
    const 草0 = JSON.parse((await 读(行.id)).draftJson!);
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { customerId: 客户 } });
    await 存态(行.id, { ...读卡片态(JSON.stringify(草0))!, 模式: "写前确认", 客户名: "x", ...(判0 ? { 项目: 判0 } : {}), 消息号 });
    const 旧钮 = await 点写(消息号);
    await 建项目("项目丁");
    await 跑(旧钮);
    expect(写过).toHaveLength(0);
    expect(读卡片态((await 读(行.id)).draftJson)!.项目).toMatchObject({ 种: "单个", 项目名: "项目丁" });
    expect(JSON.stringify(更新们)).toContain("将记到项目：项目丁");
    await 跑(await 点写(消息号));
    expect(写过).toHaveLength(1);
  });

  it("跟进写成了、收尾才出错：消息认走刚写成的那条，再点不写第二条", async () => {
    await 建项目("项目甲");
    await 建项目("项目乙");
    const { 行, 消息号 } = await 选人行();
    await 跑(点(消息号, "pick", 0));
    const 钮 = await 点写(消息号, 0);
    const 再点 = await 点写(消息号, 0);
    vi.spyOn(提醒模块, "客户跟进后勾掉将回收提醒").mockRejectedValueOnce(new Error("库没通"));
    const 真 = { 写卡: undefined } as unknown as Partial<回调依赖>;
    await 跑(钮, 依赖(真)).catch(() => {});
    expect(await defaultClient.followUp.count()).toBe(1);
    const 后 = await 读(行.id);
    expect(后.status).toBe("confirmed");
    expect(后.followUpId).toBeTruthy();
    await 跑(再点, 依赖(真));
    expect(await defaultClient.followUp.count()).toBe(1);
    vi.restoreAllMocks();
  });

  it("选了客户但换卡请求失败：再点一次，卡刷成选项目的样子", async () => {
    await 建项目("项目甲");
    await 建项目("项目乙");
    const { 消息号 } = await 选人行();
    await 跑(点(消息号, "pick", 0), 依赖({ 更新卡: async () => { throw new Error("飞书没通"); } }));
    更新们.length = 0;
    await 跑(点(消息号, "pick", 0));
    expect(写过).toHaveLength(0);
    expect(JSON.stringify(更新们)).toContain("项目乙");
  });

  it("选客户卡：选甲、点不是这位后，再点旧的选客户卡上的「甲」：不写给乙", async () => {
    await 建项目("项目甲一"); await 建项目("项目甲二");
    const 乙客 = (await prisma.customer.create({ data: { contacts: { create: { name: "王经理", isPrimary: true } }, name: "远山贸易有限公司", phone: "", salesOwnerId: 我 } })).id;
    await 建项目("项目乙", { customerId: 乙客 });
    const { 行, 消息号 } = await 选人行();
    const 旧 = JSON.parse((await 读(行.id)).draftJson!);
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { draftJson: JSON.stringify({ ...旧, 候选: [客户, 乙客] }) } });
    const 依 = 依赖({ 搜昵称: async () => [] });
    await 跑(点(消息号, "pick", 0), 依);
    await 跑(点(消息号, "notthis"), 依);
    await 跑(点(消息号, "pick", 0), 依);
    expect(写过.map((c) => ((c as { customerId: string }).customerId === 乙客 ? "写给了乙" : "写给了甲"))).toEqual([]);
  });
});

/** 草稿没有 AI 卡（走兜底卡）：选的项目不能丢（T-0408 今晚修） */
describe("没有 AI 卡的草稿：选的项目带进兜底卡", () => {
  async function 无卡选人行() {
    const { 行, 消息号 } = await 选人行();
    const 旧 = JSON.parse((await 读(行.id)).draftJson!);
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { draftJson: JSON.stringify({ ...旧, 卡: null }) } });
    return { 行, 消息号 };
  }

  it("飞书卡：两个在推项目、选乙 → 写进乙", async () => {
    await 建项目("项目甲");
    const 乙 = await 建项目("项目乙");
    const { 行, 消息号 } = await 无卡选人行();
    await 跑(点(消息号, "pick", 0));
    const 态 = 读卡片态((await 读(行.id)).draftJson)!;
    const idx = (态.项目 as { 选: { 项们: { id: string }[] } }).选.项们.findIndex((p) => p.id === 乙.id);
    await 跑(await 点写(消息号, idx));
    expect((写过[0] as { projectId?: string }).projectId).toBe(乙.id);
    expect((写过[0] as { id?: string }).id).toBe("feishu-fallback");
    expect((await 读(行.id)).status).toBe("confirmed");
    expect(await defaultClient.followUpProject.count({ where: { projectId: 乙.id } })).toBe(1);
  });

  it("消息页：两个在推项目、选乙 → 写进乙", async () => {
    await 建项目("项目甲");
    const 乙 = await 建项目("项目乙");
    const { 行 } = await 无卡选人行();
    const r = await 以谁的身份(我, () => 挑客户写入({ id: 我 }, 行.id, 客户, undefined, 乙.id));
    expect(r.ok).toBe(true);
    const f = await defaultClient.followUpProject.findFirstOrThrow({ where: { followUp: { customerId: 客户 } } });
    expect(f.projectId).toBe(乙.id);
  });

  it("没选项目：仍出项目清单、不写", async () => {
    await 建项目("项目甲");
    await 建项目("项目乙");
    const { 行 } = await 无卡选人行();
    const r = await 以谁的身份(我, () => 挑客户写入({ id: 我 }, 行.id, 客户));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toBe(沟通要选项目话);
    expect(!r.ok && r.项目们?.length).toBe(2);
    expect(await prisma.followUp.count()).toBe(0);
  });

  it("选的项目已结束：不写，换成现在在推的清单", async () => {
    await 建项目("项目甲");
    const 乙 = await 建项目("项目乙");
    await 建项目("项目丙");
    const { 行 } = await 无卡选人行();
    await defaultClient.project.update({ where: { id: 乙.id }, data: { result: "丢单" } });
    const r = await 以谁的身份(我, () => 挑客户写入({ id: 我 }, 行.id, 客户, undefined, 乙.id));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.项目已变).toBe(true);
    expect(await prisma.followUp.count()).toBe(0);
  });

  it("兜底卡传项目参数时带上，不传时没有 projectId", async () => {
    const { 兜底卡 } = await import("@/packs/feishu/lib/feishu-receipt-names");
    expect((兜底卡("文", "c", "n", "p1") as unknown as { projectId?: string }).projectId).toBe("p1");
    expect("projectId" in 兜底卡("文", "c", "n")).toBe(false);
  });
});

describe("T-0440 写成后出错：按入站行上的跟进编号认", () => {
  const 真写 = { 现在: () => T0, 更新卡: async (号: string, 卡: unknown) => { 更新们.push({ 号, 卡 }); } } as Partial<回调依赖>;
  const 裸 = (额: Partial<回调依赖> = {}) => ({ ...真写, ...额 }) as 回调依赖;
  const 坏 = () => vi.spyOn(提醒模块, "客户跟进后勾掉将回收提醒").mockRejectedValueOnce(new Error("库没通"));
  // 钟固定在 T0（只固定 Date，不动计时器）：下面「现在: () => Date.now()」读到的就是注入的固定时刻
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(固定钟); });
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });
  const 试 = async (草: unknown) => {
    await 建项目("项目甲");
    const { 行 } = await 选人行();
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { draftJson: JSON.stringify(草), receivedAt: new Date(固定钟 - 60_000) } }); // 收到时刻跟注入的钟走，不落到「未来」
    const 一 = () => 以谁的身份(我, () => 挑客户写入({ id: 我 } as never, 行.id, 客户).then((r) => r, (e: Error) => ({ 抛: e.message })));
    坏();
    const r1 = await 一(); const r2 = await 一();
    return { r1, r2, 条: await defaultClient.followUp.count(), 态: (await 读(行.id)).status };
  };
  const 基 = { 文: "聊了报价和交期", 候选: [] as string[], 原因: "x" };
  const 卡 = (content: string) => ({ id: "c1", kind: "add_followup", customerId: "", customerName: "x", type: "WECHAT", title: "", content, occurredAt: "", reason: "r" });
  it("P1 基准：正文无空白", async () => { const r = await 试({ ...基, 卡: 卡("聊了报价和交期") }); expect(r.条).toBe(1); });
  it("P2 AI 要点末尾有换行", async () => { const r = await 试({ ...基, 卡: 卡("聊了报价和交期\n") }); expect(r.条).toBe(1); });
  it("P3 没有 AI 卡、原文超 2000 字", async () => { const r = await 试({ ...基, 文: "客户问报价和交期，约好下周寄样。".repeat(200), 卡: null }); expect(r.条).toBe(1); });
  it("P4 没有 AI 卡、原文末尾换行", async () => { const r = await 试({ ...基, 文: "聊了报价和交期\n", 卡: null }); expect(r.条).toBe(1); });
  it("P5 认走以后点撤销（真撤销链）", async () => {
    await 建项目("项目甲"); const { 行, 消息号 } = await 选人行();
    坏();
    await 跑(点(消息号, "pick", 0), 裸({ 现在: () => Date.now() }));
    const 中 = await 读(行.id);
    await 跑(点(消息号, "undo"), 裸({ 现在: () => Date.now() }));
    const f = await defaultClient.followUp.findFirst({ where: { id: 中.followUpId! } });
    expect(!f || !!f.deletedAt).toBe(true);
  });
  it("P6 对照：没出错时撤销走得通", async () => {
    await 建项目("项目甲"); const { 行, 消息号 } = await 选人行();
    await 跑(点(消息号, "pick", 0), 裸({ 现在: () => Date.now() }));
    const 中 = await 读(行.id);
    const 话 = await 跑(点(消息号, "undo"), 裸({ 现在: () => Date.now() }));
    const f = await defaultClient.followUp.findFirst({ where: { id: 中.followUpId! } });
    expect(!f || !!f.deletedAt).toBe(true);
  });
  it("P7 写没写成就抛、同时本人手工另写了一模一样的一条到别的项目：会认走手工那条", async () => {
    const 甲 = await 建项目("项目甲"); const 乙 = await 建项目("项目乙"); const { 行 } = await 选人行();
    const r = await 以谁的身份(我, () => 挑客户写入({ id: 我 } as never, 行.id, 客户, (async () => {
      const f = await prisma.followUp.create({ data: { type: "WECHAT", title: "", content: "聊了报价", status: "已完成", customerId: 客户, ownerId: 我 } });
      await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: 乙.id, node: "潜客培育" } });
      throw new Error("没写成");
    }) as never, 甲.id).then((x) => x, (e: Error) => ({ 抛: e.message })));
    expect((await 读(行.id)).status).toBe("draft");
  });

  it("P8 手工那条被误认走后点撤销：会不会删掉手工那条", async () => {
    const 乙 = await 建项目("项目乙"); const { 行, 消息号 } = await 选人行(); let 手 = "";
    await 跑(点(消息号, "pick", 0), 裸({ 现在: () => Date.now(), 写卡: (async () => {
      const f = await prisma.followUp.create({ data: { type: "WECHAT", title: "", content: "聊了报价", status: "已完成", customerId: 客户, ownerId: 我 } }); 手 = f.id;
      await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: 乙.id, node: "潜客培育" } });
      throw new Error("没写成");
    }) as never }));
    const 话 = await 跑(点(消息号, "undo"), 裸({ 现在: () => Date.now() }));
    const f = await defaultClient.followUp.findFirst({ where: { id: 手 } });
    expect(!!f && !f.deletedAt).toBe(true);
  });

  it("P9 认的那次查库也失败：留在处理中、给再点一次核对；再点认到，只有一条、只补一次留痕", async () => {
    await 建项目("项目甲");
    const { 行 } = await 选人行();
    // 真查询抛错：跟进写成提交后、收尾出错的同时把跟进表改名，「按编号认」读那条跟进时数据库真的报错；测完改回来
    vi.spyOn(提醒模块, "客户跟进后勾掉将回收提醒").mockReset().mockImplementationOnce(async () => { await defaultClient.$executeRawUnsafe('ALTER TABLE "FollowUp" RENAME TO "FollowUp_断"'); throw new Error("库没通"); });
    const 一 = await 以谁的身份(我, () => 挑客户写入({ id: 我 } as never, 行.id, 客户)).finally(() => defaultClient.$executeRawUnsafe('ALTER TABLE "FollowUp_断" RENAME TO "FollowUp"'));
    expect(一).toMatchObject({ ok: false });
    expect(String((一 as { error?: string }).error)).toContain("再点一次核对");
    expect((await 读(行.id)).status).toBe("processing");
    const 二 = await 以谁的身份(我, () => 挑客户写入({ id: 我 } as never, 行.id, 客户));
    expect(二).toMatchObject({ ok: true });
    const 三 = await 以谁的身份(我, () => 挑客户写入({ id: 我 } as never, 行.id, 客户));
    expect(三).toMatchObject({ ok: false });
    expect(await defaultClient.followUp.count()).toBe(1);
    const 后 = await 读(行.id);
    expect(后.status).toBe("confirmed");
    expect(await defaultClient.auditLog.count({ where: { action: "ai_apply", detail: { contains: JSON.stringify(后.followUpId) } } })).toBe(1);
  });

  it("P10 返回失败（不是抛错）但跟进已在事务里写成：按编号认，不退回可写", async () => {
    await 建项目("项目甲");
    const { 行 } = await 选人行();
    const r = await 以谁的身份(我, () => 挑客户写入({ id: 我 } as never, 行.id, 客户, (async (c: { content?: string }) => {
      const f = await prisma.followUp.create({ data: { type: "WECHAT", title: "", content: String(c.content ?? ""), status: "已完成", customerId: 客户, ownerId: 我 } });
      await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { followUpId: f.id } });
      return { ok: false as const, error: "写完才报错" };
    }) as never));
    expect(r).toMatchObject({ ok: true });
    expect((await 读(行.id)).status).toBe("confirmed");
  });

  it("P11 处理中、没编号：刚占位的不动；闲置过久才放回待写（没写成才会没编号）", async () => {
    const { 行 } = await 选人行();
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { status: "processing" } });
    const 刚 = await 以谁的身份(我, () => 挑客户写入({ id: 我 } as never, 行.id, 客户));
    expect(刚).toMatchObject({ ok: false });
    expect((await 读(行.id)).status).toBe("processing");
    // 没令号的老行：第一次点先补发令号（占位时刻从这里算），再拨钟过 2 分钟才放回待写（不再靠改 updatedAt）
    expect((await 读(行.id)).draftJson ?? "").toContain("写令");
    const 真 = Date.now.bind(Date);
    const 钟 = vi.spyOn(Date, "now").mockImplementation(() => 真() + 3 * 60_000);
    await 以谁的身份(我, () => 挑客户写入({ id: 我 } as never, 行.id, 客户));
    钟.mockRestore();
    expect((await 读(行.id)).status).toBe("draft");
  });
});

describe("T-0440 二审探针", () => {
  const 门 = () => { let 开!: () => void; const 等 = new Promise<void>((r) => { 开 = r; }); return { 开, 等 }; };
  const 真写 = async (c: unknown) => (await import("@/app/(app)/dashboard/apply")).applyProposal(c as never);
  const 挑 = (id: string, 写: unknown = undefined, 谁客户 = 客户) => 以谁的身份(我, () => 挑客户写入({ id: 我 } as never, id, 谁客户, 写 as never).then((r) => r as unknown, (e: Error) => ({ 抛: e.message })));
  const 等到处理中 = (id: string) => vi.waitFor(async () => { expect((await 读(id)).status).toBe("processing"); });
  // 注入的钟往后拨 3 分钟（只拨 Date.now，不等真实时间）
  const 拨过两分钟 = () => { const 真 = Date.now.bind(Date); return vi.spyOn(Date, "now").mockImplementation(() => 真() + 3 * 60_000); };
  afterEach(() => vi.restoreAllMocks());

  it("Y0 对照：第一次不慢，只一条", async () => {
    await 建项目("项目甲"); const { 行 } = await 选人行();
    expect(await 挑(行.id)).toMatchObject({ ok: true });
    expect(await defaultClient.followUp.count()).toBe(1);
  });
  it("Y1 第一次慢过 2 分钟、第二次写成后第一次才提交：只能一条", async () => {
    await 建项目("项目甲"); const { 行 } = await 选人行(); const g = 门();
    const 一 = 挑(行.id, async (c: unknown) => { await g.等; return 真写(c); });
    await 等到处理中(行.id);
    const 钟 = 拨过两分钟(); await 挑(行.id); 钟.mockRestore();
    await 挑(行.id); g.开(); await 一;
    expect(await defaultClient.followUp.count()).toBe(1);
  });
  it("Y2 第二次已占位还没提交、第一次先提交：只能一条", async () => {
    await 建项目("项目甲"); const { 行 } = await 选人行(); const g = 门(), h = 门();
    const 一 = 挑(行.id, async (c: unknown) => { await g.等; return 真写(c); });
    await 等到处理中(行.id);
    const 钟 = 拨过两分钟(); await 挑(行.id); 钟.mockRestore();
    const 二 = 挑(行.id, async (c: unknown) => { await h.等; return 真写(c); });
    await 等到处理中(行.id);
    g.开(); await 一; h.开(); await 二;
    expect(await defaultClient.followUp.count()).toBe(1);
  });
  it("Y3 第二次已写成，迟到的第一次返回失败：不能把已写入退回待写", async () => {
    await 建项目("项目甲"); const { 行 } = await 选人行(); const g = 门(), h = 门();
    const 一 = 挑(行.id, async () => { await g.等; return { ok: false, error: "没写成" }; });
    await 等到处理中(行.id);
    const 钟 = 拨过两分钟(); await 挑(行.id); 钟.mockRestore();
    // 第一次的「认」读到没编号之后、退回待写之前，第二次写成
    const 原 = 记号模块.按编号认;
    vi.spyOn(记号模块, "按编号认").mockImplementationOnce(async (m, i) => { const r = await 原(m, i); h.开(); await 二写; return r; });
    const 二写 = (async () => { await h.等; return 挑(行.id); })();
    g.开(); await 一; const 态 = (await 读(行.id)).status; await 挑(行.id);
    expect(态).toBe("confirmed");
    expect(await defaultClient.followUp.count()).toBe(1);
  });
  it("Y4 没写成、认的那次查库也失败：过 2 分钟在卡上再点要能恢复", async () => {
    await 建项目("项目甲"); const { 行, 消息号 } = await 选人行();
    vi.spyOn(记号模块, "按编号认").mockImplementationOnce(async () => ({ 种: "查不了" as const }));
    await 跑(点(消息号, "pick", 0), 依赖({ 写卡: async () => { throw new Error("库没通"); } }));
    expect((await 读(行.id)).status).toBe("processing");
    拨过两分钟();
    await 跑(点(消息号, "pick", 0), 依赖({ 写卡: undefined })); await 跑(点(消息号, "pick", 0), 依赖({ 写卡: undefined }));
    expect((await 读(行.id)).status).toBe("confirmed");
  });
  it("Y5 两个请求同时补留痕：只一条", async () => {
    const 补 = () => 以谁的身份(我, () => 记号模块.补写入留痕({ id: 我 }, "f1", "客户"));
    await Promise.all([补(), 补()]);
    await 补();
    expect(await defaultClient.auditLog.count({ where: { action: "ai_apply" } })).toBe(1);
  });
  it("Y7 写成后客户转给了别人、收尾出错：不能当没写成清掉编号", async () => {
    await 建项目("项目甲"); const { 行 } = await 选人行();
    const 别 = await defaultClient.user.create({ data: { email: "o", name: "别人", title: "销售", role: "SALES", password: "x" } });
    await defaultClient.entMember.create({ data: { userId: 别.id, bizRole: "sales" } });
    await 挑(行.id, async (c: unknown) => { await 真写(c); await defaultClient.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 别.id } }); await defaultClient.project.updateMany({ data: { ownerId: 别.id } }); 忘掉企业版范围(); throw new Error("库没通"); });
    const 后 = await 读(行.id);
    expect(后.followUpId).toBeTruthy();
  });
  for (const [名, 同项目] of [["第二次选了另一个项目（同一进程）", false], ["第二次落在另一个进程（进程内的卡去重看不见）", true]] as const) for (const 先 of ["第二次写成后第一次才提交", "第二次已占位、第一次先提交"] as const)
    it(`Z ${名}；${先}：只能一条`, async () => {
      const 甲 = await 建项目("项目甲"); const 乙 = await 建项目("项目乙"); const { 行 } = await 选人行(); const g = 门(), h = 门();
      const 写 = (门们: Promise<void>, 进程: number) => async (c: object) => { await 门们; return 真写({ ...c, 进程 }); };
      const 点一 = (项: string, 写法: unknown) => 以谁的身份(我, () => 挑客户写入({ id: 我 } as never, 行.id, 客户, 写法 as never, 项).then((r) => r as unknown, (e: Error) => ({ 抛: e.message })));
      const 一 = 点一(甲.id, 写(g.等, 1)); await 等到处理中(行.id);
      const 钟 = 拨过两分钟(); await 点一(甲.id, undefined); 钟.mockRestore();
      const 二 = 点一(同项目 ? 甲.id : 乙.id, 写(h.等, 2)); await 等到处理中(行.id);
      if (先.startsWith("第二次写成")) { h.开(); await 二; g.开(); await 一; } else { g.开(); await 一; h.开(); await 二; }
      const 条 = await defaultClient.followUp.count();
      expect(条).toBe(1);
    });
  it("W 直写：跟进写成、收尾抛错，落到待挑后再挑：只能一条", async () => {
    await 建项目("项目甲"); 开关.set(直写功能键, true);
    const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `w${++seq}`, senderExternalId: 号我, rawContent: JSON.stringify({ event: { message: { message_id: "om_t", message_type: "text", content: JSON.stringify({ text: "星河贸易有限公司报价" }) } } }), status: "pending" } });
    const 卡 = { id: "c1", kind: "add_followup", customerId: 客户, customerName: "x", type: "WECHAT", title: "", content: "聊了报价", occurredAt: "", reason: "r" } as unknown as Proposal;
    vi.spyOn(提醒模块, "客户跟进后勾掉将回收提醒").mockRejectedValueOnce(new Error("库没通"));
    await 处理入站消息(行.id, { 接口: { 取消息: async () => null, 下载: async () => null } as never, 识图: async () => null, 出卡: async () => ({ 卡们: [卡] }), 写卡: (async (_u: unknown, c: unknown) => 真写(c)) as never, 回执发: async () => {}, 卡: { 不发卡: true } as never });
    const 先条 = await defaultClient.followUp.count();
    await 挑(行.id);
    expect(先条).toBe(1);
    expect(await defaultClient.followUp.count()).toBe(1);
    expect((await 读(行.id)).status).not.toBe("draft");
  });
});

describe("1220A T-0513 277-3：转选项目也用条件更新，别处刚写进草稿的东西不被整份盖掉", () => {
  it("选了客户转选项目的这会儿别处写进草稿的总结，转完还在；客户记上、卡改写前确认", async () => {
    await 建项目("项目甲");
    await 建项目("项目乙");
    const { 行, 消息号 } = await 选人行();
    const 真 = 选模块.判项目;
    let 注入 = false;
    vi.spyOn(选模块, "判项目").mockImplementation(async (...a: Parameters<typeof 真>) => {
      if (!注入) {
        注入 = true;
        const 现 = JSON.parse((await 读(行.id)).draftJson!) as Record<string, unknown>;
        await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { draftJson: JSON.stringify({ ...现, 总结: "别处刚写的总结" }) } });
      }
      return 真(...a);
    });
    await 跑(点(消息号, "pick", 0));
    const 后 = await 读(行.id);
    const 草 = JSON.parse(后.draftJson!) as { 总结?: string; 原因: string };
    expect(草.总结, "转选项目不能盖掉别处刚写的总结").toBe("别处刚写的总结");
    expect(后.customerId).toBe(客户);
    expect(草.原因).toBe("已认出客户，等你选项目");
    expect(读卡片态(后.draftJson)?.模式).toBe("写前确认");
  });
});
