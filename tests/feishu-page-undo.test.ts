/**
 * T-0520 甲：飞书消息页「写入后当场显示客户 + 10 分钟内撤销」。真库，写卡 / 撤销 / 卡更新用注入替身，时钟固定注入。
 * 钉住：写入后取单条带客户真名和剩余撤销毫秒；撤销走和飞书卡同一判定（过时 / 被改过 / 已撤 / 别人 / 视图模式都拒）；
 *       成功后行 = 已忽略、跟进撤掉、卡片态落「撤销」且卡改灰；页上两次、页与卡同时点只生效一次。
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => 开关.get("feishu-inbound") === true }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { 默认写卡 } from "@/packs/feishu/lib/feishu-direct";
import { 页上挑客户写入, 页上撤销 } from "@/packs/feishu/lib/feishu-page-flow";
import { 卡片撤销过时话 } from "@/lib/enterprise/follow-perm";
import { 已变动话 } from "@/packs/feishu/lib/feishu-card-action";
import { 待确认列表, 取单条, 挑客户写入 } from "@/packs/feishu/lib/feishu-inbox";
import { 初始态, 存态, 读卡片态, type 附项, type 发卡依赖 } from "@/packs/feishu/lib/feishu-card-flow";
import { 暂存附件们 } from "@/packs/feishu/lib/feishu-attach";
import type { 挂依赖 } from "@/packs/feishu/lib/feishu-attach";
import type { Proposal } from "@/lib/agent/proposals";
import type { SessionUser } from "@/lib/auth";

const 号我 = "ou_me";
const 根 = fs.mkdtempSync(path.join(os.tmpdir(), "crm-pageflow-"));
afterAll(async () => {
  fs.rmSync(根, { recursive: true, force: true });
  await prisma.$disconnect();
});

let 我: SessionUser;
let seq = 0;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const 附们: 附项[] = [
  { 序号: 0, 类: "图片", 名: "现场.png", 识出: "编造的一行字" },
  { 序号: 1, 类: "视频", 名: "演示.mp4", 识出: null },
  { 序号: 2, 类: "文件", 名: "方案.pdf", 识出: null },
];

const 卡们更新: Record<string, unknown>[] = [];
const 存了: string[] = [];
const 依赖 = (改?: Partial<挂依赖>): 发卡依赖 => ({
  暂存根: 根,
  更新卡: async (_号, 卡) => void 卡们更新.push(卡),
  挂依赖: async () => ({
    认权: async () => null,
    已有: async () => 0,
    存: async (x) => {
      存了.push(x.name);
      return { id: `att_${x.name}` };
    },
    ...改,
  }),
});
const 写卡 = (计: { n: number }) => async (c: Proposal) => {
  计.n++;
  await 新跟进内容(c);
  return { ok: true as const, message: "已记", 撤销: { kind: "add_followup" as const, customerId: (c as { customerId: string }).customerId, id: await 跟进id() } };
};
let 最近跟进 = "";
let 当前纪要 = "AI 要点：聊了报价";
const 新跟进内容 = async (c: Proposal) => {
  const f = await prisma.followUp.create({ data: { customerId: (c as { customerId: string }).customerId, ownerId: 我.id, type: "OTHER", title: "微信", content: 当前纪要 } });
  最近跟进 = f.id;
};
const 跟进id = async () => 最近跟进;

const 草稿卡 = (customerId: string) => ({ id: "c1", kind: "add_followup", customerId, customerName: "x", type: "WECHAT", title: "", content: "AI 要点：聊了报价", occurredAt: "", reason: "r" }) as unknown as Proposal;

async function 造行(模式: "选人" | "写前确认", 勾?: string[], 原文 = "聊天") {
  const c = await prisma.customer.create({ data: { name: `QA-客户${++seq}`, phone: "", salesOwnerId: 我.id } });
  const 行 = await prisma.inboundCommunicationIngest.create({
    data: {
      channel: "feishu",
      externalMessageId: `pf${++seq}`,
      senderExternalId: 号我,
      rawContent: "{}",
      status: "draft",
      draftJson: JSON.stringify({ 文: 原文, 卡: 草稿卡(c.id), 候选: [], 原因: "请挑一位", 总结: "总结文" }),
    },
  });
  暂存附件们(行.id, 附们.map((a) => ({ 类: a.类, 名: a.名, 字节: PNG })), 根);
  const 态 = 初始态({ 模式, 客户名: 模式 === "选人" ? "" : c.name, 要点: "AI 要点：聊了报价", 附: 附们 });
  await 存态(行.id, { ...态, 消息号: "om_card_1", ...(勾 ? { 勾 } : {}) });
  return { id: 行.id, 客户: c };
}

beforeEach(async () => {
  await resetDb();
  开关.clear();
  开关.set("feishu-inbound", true);
  卡们更新.length = 0;
  存了.length = 0;
  当前纪要 = "AI 要点：聊了报价";
  fs.rmSync(根, { recursive: true, force: true });
  fs.mkdirSync(根, { recursive: true });
  const u = await prisma.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: 号我 } });
  我 = { id: u.id, name: u.name, email: u.email, role: "SALES", title: "", avatar: null } as SessionUser;
});


const 十分钟 = 10 * 60_000;
async function 写好一条() {
  const { id, 客户 } = await 造行("选人");
  const r = await 页上挑客户写入(我, id, 客户.id, { 写卡: 写卡({ n: 0 }), 卡: 依赖() });
  expect(r.ok).toBe(true);
  const f = await prisma.followUp.findUniqueOrThrow({ where: { id: 最近跟进 } });
  卡们更新.length = 0;
  return { id, 客户, f, 起: f.createdAt.getTime() };
}
describe("隔天才挑客户：沟通日期用收到消息的时间（T-1409）", () => {
  const 天 = 24 * 60 * 60_000;
  const 某天 = 1_790_000_000_000; // 固定的过去某天，不读今天
  async function 挑(几天前: number, 卡上时间?: string, 最近?: Date) {
    const { id, 客户 } = await 造行("选人");
    const 收到 = new Date(某天 - 几天前 * 天);
    const 卡 = 卡上时间 ? { ...草稿卡(客户.id), occurredAt: 卡上时间 } : null;
    const 行 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } });
    await prisma.inboundCommunicationIngest.update({ where: { id }, data: { receivedAt: 收到, draftJson: JSON.stringify({ ...JSON.parse(行.draftJson!), 卡 }) } });
    if (最近) {
      await prisma.followUp.create({ data: { customerId: 客户.id, ownerId: 我.id, type: "OTHER", title: "早先", content: "早先", occurredAt: 最近 } });
      await prisma.customer.update({ where: { id: 客户.id }, data: { lastFollowAt: 最近 } });
    }
    expect(await 挑客户写入(我, id, 客户.id, (c) => 默认写卡(我, c, { 种: "人点" }))).toMatchObject({ ok: true });
    const f = await prisma.followUp.findFirstOrThrow({ where: { customerId: 客户.id, title: { not: "早先" } } });
    return { f, 收到, c: await prisma.customer.findUniqueOrThrow({ where: { id: 客户.id } }) };
  }
  it("隔三天挑、没出跟进卡：记收到那天", async () => {
    const { f, 收到 } = await 挑(3);
    expect(f.occurredAt.getTime()).toBe(收到.getTime());
  });
  it("当天挑：记收到的时间", async () => {
    const { f, 收到 } = await 挑(0);
    expect(f.occurredAt.getTime()).toBe(收到.getTime());
  });
  it("有跟进卡：仍用卡上的日期", async () => {
    const 卡时 = new Date(某天 - 5 * 天).toISOString();
    expect((await 挑(3, 卡时)).f.occurredAt.toISOString()).toBe(卡时);
  });
  it("收到时间早于最近沟通：照记那天，不顶最近跟进", async () => {
    const 最近 = new Date(某天 - 天);
    const { f, 收到, c } = await 挑(3, undefined, 最近);
    expect(f.occurredAt.getTime()).toBe(收到.getTime());
    expect(c.lastFollowAt?.getTime()).toBe(最近.getTime());
  });
});

const 撤成 = (计: { n: number }) => async (_我: SessionUser, x: { customerId: string; id: string }) => {
  计.n++;
  await prisma.followUp.update({ where: { id: x.id }, data: { deletedAt: new Date(0) } });
  return { ok: true as const };
};

describe("页上写入后当场显示 + 撤销钮（T-0520 甲）", () => {
  it("取单条：已写入行带客户真名、剩余撤销毫秒；刷新（待确认列表）后 10 分钟内仍有，过了没有", async () => {
    const { id, 客户, 起 } = await 写好一条();
    const 行 = await 取单条(我, id, 起 + 60_000);
    expect(行).toMatchObject({ 状态: "confirmed", 客户: { id: 客户.id, name: 客户.name }, 剩毫秒: 十分钟 - 60_000 });
    expect((await 待确认列表(我, 起 + 60_000)).find((x) => x.id === id)?.剩毫秒).toBe(十分钟 - 60_000);
    expect((await 待确认列表(我, 起 + 十分钟 + 1)).find((x) => x.id === id)?.剩毫秒).toBeNull();
  });

  it("撤销成功：跟进撤掉、行 = 已忽略、卡片态落「撤销」、卡改灰、列表里不再有；撤了不能重新挑客户写", async () => {
    const { id, 客户, 起 } = await 写好一条();
    const 计 = { n: 0 };
    const r = await 页上撤销(我, id, { 现在: () => 起 + 5 * 60_000, 卡: 依赖(), 撤销: 撤成(计) });
    expect(r).toEqual({ ok: true, message: "已撤销这条跟进" });
    expect(计.n).toBe(1);
    const 行 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } });
    expect(行.status).toBe("discarded");
    expect(读卡片态(行.draftJson)).toMatchObject({ 终: "撤销" });
    expect(读卡片态(行.draftJson)?.忙).toBeUndefined();
    expect(卡们更新.length).toBe(1);
    expect(JSON.stringify(卡们更新[0])).toContain("已撤销这条跟进");
    expect((await 待确认列表(我, 起 + 6 * 60_000)).find((x) => x.id === id)).toBeUndefined();
    const 再挑 = await 页上挑客户写入(我, id, 客户.id, { 写卡: 写卡({ n: 0 }), 卡: 依赖() });
    expect(再挑.ok).toBe(false);
  });

  it("过了 10 分钟：服务端拒并给一句话，什么都不动、不落终态", async () => {
    const { id, 起 } = await 写好一条();
    const 计 = { n: 0 };
    const r = await 页上撤销(我, id, { 现在: () => 起 + 十分钟 + 1000, 卡: 依赖(), 撤销: 撤成(计) });
    expect(r).toMatchObject({ ok: false, error: `${卡片撤销过时话}。记错客户的，请销售管理删除后重记`, 不可再撤: true });
    expect(计.n).toBe(0);
    const 行 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } });
    expect(行.status).toBe("confirmed");
    expect(读卡片态(行.draftJson)?.终).toBeUndefined();
    expect(读卡片态(行.draftJson)?.忙).toBeUndefined();
  });

  it("跟进正文被人改过：不撤，卡片改成已变动", async () => {
    const { id, f, 起 } = await 写好一条();
    await prisma.followUp.update({ where: { id: f.id }, data: { content: "同事后来改的" } });
    const 计 = { n: 0 };
    const r = await 页上撤销(我, id, { 现在: () => 起 + 60_000, 卡: 依赖(), 撤销: 撤成(计) });
    expect(r).toMatchObject({ ok: false, error: 已变动话, 不可再撤: true });
    expect(计.n).toBe(0);
    expect(读卡片态((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } })).draftJson)?.终).toBe("已变动");
    expect((await 待确认列表(我, 起 + 60_000)).find((x) => x.id === id)?.剩毫秒).toBeNull();
  });

  it("别人 / 视图模式：不能撤，也看不到钮", async () => {
    const { id, 起 } = await 写好一条();
    const 他 = await prisma.user.create({ data: { email: "other", name: "他", title: "销售", role: "SALES", password: "x", feishuOpenId: "ou_other" } });
    const 他人 = { id: 他.id, name: 他.name, email: 他.email, role: "SALES", title: "", avatar: null } as SessionUser;
    const 计 = { n: 0 };
    expect((await 页上撤销(他人, id, { 现在: () => 起 + 1000, 撤销: 撤成(计) })).ok).toBe(false);
    expect((await 页上撤销({ ...我, 视图由: { id: "x" } } as unknown as SessionUser, id, { 现在: () => 起 + 1000, 撤销: 撤成(计) })).ok).toBe(false);
    expect(计.n).toBe(0);
    expect(await 取单条(他人, id, 起 + 1000)).toBeNull();
    expect((await 待确认列表(他人, 起 + 1000)).length).toBe(0);
  });

  it("系统管理员看得到这一行但不是本人：没有撤销钮、点不动", async () => {
    const { id, 起 } = await 写好一条();
    await prisma.user.update({ where: { id: 我.id }, data: { role: "ADMIN" } });
    const 管 = await prisma.user.create({ data: { email: "adm", name: "管", title: "管理员", role: "ADMIN", password: "x" } });
    const 管理 = { id: 管.id, name: 管.name, email: 管.email, role: "ADMIN", title: "", avatar: null } as SessionUser;
    const 计 = { n: 0 };
    expect((await 页上撤销(管理, id, { 现在: () => 起 + 1000, 撤销: 撤成(计) })).ok).toBe(false);
    expect(计.n).toBe(0);
  });

  it("页上连点两次 / 卡上正在撤：只撤一次，另一边拿到「正在处理」或「已处理」", async () => {
    const { id, 起 } = await 写好一条();
    const 计 = { n: 0 };
    const 慢 = async (我2: SessionUser, x: { customerId: string; id: string }) => {
      await new Promise((r) => setTimeout(r, 30));
      return 撤成(计)(我2, x);
    };
    const [甲, 乙] = await Promise.all([
      页上撤销(我, id, { 现在: () => 起 + 1000, 卡: 依赖(), 撤销: 慢 }),
      页上撤销(我, id, { 现在: () => 起 + 1000, 卡: 依赖(), 撤销: 慢 }),
    ]);
    expect([甲.ok, 乙.ok].filter(Boolean).length).toBe(1);
    expect(计.n).toBe(1);
    // 卡上先点了（忙锁在手）：页上点拿到「正在处理」，什么都不动
    const { id: id2, 起: 起2 } = await 写好一条();
    const 行 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: id2 } });
    await 存态(id2, { ...读卡片态(行.draftJson)!, 忙: 起2, 忙主: "card-click" });
    const r = await 页上撤销(我, id2, { 现在: () => 起2 + 1000, 卡: 依赖(), 撤销: 撤成(计) });
    expect(r.ok).toBe(false);
    expect(计.n).toBe(1);
    // 卡上已经撤过：页上再点 = 已处理过
    const 终 = await 页上撤销(我, id, { 现在: () => 起 + 2000, 卡: 依赖(), 撤销: 撤成(计) });
    expect(终).toMatchObject({ ok: false, 不可再撤: true });
    expect(计.n).toBe(1);
  });

  it("撤销函数失败（跟进还在）：放回、可再点", async () => {
    const { id, 起 } = await 写好一条();
    const r = await 页上撤销(我, id, { 现在: () => 起 + 1000, 卡: 依赖(), 撤销: async () => ({ ok: false, error: "没撤成：库忙" }) });
    expect(r).toEqual({ ok: false, error: "没撤成：库忙" });
    const 行 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } });
    expect(行.status).toBe("confirmed");
    expect(读卡片态(行.draftJson)?.忙).toBeUndefined();
  });
});
