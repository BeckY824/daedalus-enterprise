/** 266：没写入的卡（选人卡、写前确认卡）没总结出来时也给「再总结一次」；只认发送人本人。固定时钟 + 模型替身，不连真 AI */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => 开关.get("feishu-inbound") === true }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({ projectMode: true }) }));

import { 处理卡片回调 } from "@/packs/feishu/lib/feishu-card-action";
import { 存态, 读卡片态, 初始态, 画卡 } from "@/packs/feishu/lib/feishu-card-flow";
import { 没总结话 } from "@/packs/feishu/lib/feishu-summary";
import { 再总结一次 } from "@/packs/feishu/lib/feishu-resummary";
import type { SessionUser } from "@/lib/auth";

const T0 = 1_800_000_000_000;
let seq = 0;
const 更新们: unknown[] = [];
const 点 = (号: string, 消息号: string, act: string) => ({
  header: { event_id: `ev${++seq}`, event_type: "card.action.trigger" },
  event: { operator: { open_id: 号 }, action: { value: { act }, tag: "button" }, context: { open_message_id: 消息号 } },
});
const 好 = { 配了: async () => true, 模型: async () => ({ 总结: "谈了什么：报价" }) };
async function 造(模式: "选人" | "写前确认") {
  const u = await prisma.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: "ou_me" } });
  const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `u${++seq}`, senderExternalId: "ou_me", rawContent: "{}", status: "draft" } });
  const 态 = { ...初始态({ 模式, 客户名: 模式 === "选人" ? "" : "星河", 要点: 模式 === "选人" ? "没认出" : 没总结话, 附: [], AI要点: 没总结话 }), 消息号: `om_${行.id}` };
  await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { draftJson: JSON.stringify({ 文: "客户：报个价\n我：好的", 卡: null, 候选: [], 原因: "", 总结: 没总结话 }) } });
  await 存态(行.id, 态);
  return { u, id: 行.id, 消息号: 态.消息号! };
}
beforeEach(async () => { await resetDb(); 开关.clear(); 开关.set("feishu-inbound", true); 更新们.length = 0; });
afterAll(() => prisma.$disconnect());

describe("没写入的卡也给「再总结一次」", () => {
  for (const 模式 of ["选人", "写前确认"] as const) {
    it(`${模式}卡：没总结出来有钮，总结好的没有`, async () => {
      const { id } = await 造(模式);
      const 态 = 读卡片态((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } })).draftJson)!;
      expect(JSON.stringify(画卡(态))).toContain('"act":"resum"');
      expect(JSON.stringify(画卡({ ...态, 要点: "好的", AI要点: "好的" }))).not.toContain('"act":"resum"');
    });
    it(`${模式}卡：点钮 → 发送人本人重出总结、卡态跟着换；别人点不动`, async () => {
      const { id, 消息号 } = await 造(模式);
      const 依 = { 现在: () => T0, 更新卡: async (_: string, 卡: unknown) => { 更新们.push(卡); }, 总结: 好 };
      const 别人 = await 处理卡片回调(点("ou_other", 消息号, "resum"), 依);
      await 别人.后台;
      expect(JSON.parse((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } })).draftJson!).总结).toBe(没总结话);
      const r = await 处理卡片回调(点("ou_me", 消息号, "resum"), 依);
      await r.后台;
      const 行 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } });
      expect(JSON.parse(行.draftJson!).总结).toContain("谈了什么");
      expect(JSON.stringify(画卡(读卡片态(行.draftJson)!))).not.toContain('"act":"resum"');
    });
  }
});

describe("271-4 页面再总结：落卡态按模式写", () => {
  const 我 = (id: string) => ({ id, name: "becky", email: "me", role: "SALES", title: "", avatar: null }) as SessionUser;
  it("选人卡、不传 卡依赖：原因（要点）不变，AI要点 = 总结，没有 resum 钮", async () => {
    const { u, id } = await 造("选人");
    const r = await 再总结一次(我(u.id), id, { 总结: 好 });
    expect(r.ok).toBe(true);
    const 态 = 读卡片态((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } })).draftJson)!;
    expect(态.要点).toBe("没认出");
    expect(态.AI要点).toContain("谈了什么");
    expect(JSON.stringify(画卡(态))).not.toContain('"act":"resum"');
  });
  it("写前确认卡：要点 与 AI要点 都换成总结", async () => {
    const { u, id } = await 造("写前确认");
    await 再总结一次(我(u.id), id, { 总结: 好 });
    const 态 = 读卡片态((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } })).draftJson)!;
    expect(态.要点).toContain("谈了什么");
    expect(态.AI要点).toContain("谈了什么");
  });
});

describe("272-6 再总结落草稿：没写入的要求仍是 draft", () => {
  it("落草稿前这条被占成 processing：回「正在写入」，草稿不被盖", async () => {
    const { u, id } = await 造("写前确认");
    const 原 = prisma.inboundCommunicationIngest.findUnique.bind(prisma.inboundCommunicationIngest);
    let 只读草稿次 = 0;
    const 钩 = vi.spyOn(prisma.inboundCommunicationIngest, "findUnique").mockImplementation(((a: never) => {
      // select 只有 draftJson 的读：第 1 次是 占总结，第 2 次才是 落草稿 的读草稿：此时被别处占成处理中
      const p = (原 as (x: never) => Promise<unknown>)(a);
      return (Object.keys((a as { select?: object }).select ?? {}).join() === "draftJson" && ++只读草稿次 === 2 ? p.then(async (r) => { await prisma.inboundCommunicationIngest.update({ where: { id }, data: { status: "processing" } }); return r; }) : p) as never;
    }) as never);
    const r = await 再总结一次({ id: u.id, name: "becky", email: "me", role: "SALES", title: "", avatar: null } as SessionUser, id, { 总结: 好 });
    钩.mockRestore();
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).toContain("正在写入");
    expect(JSON.parse((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } })).draftJson!).总结).toBe(没总结话);
  });
});
