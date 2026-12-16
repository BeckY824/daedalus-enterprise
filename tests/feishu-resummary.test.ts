/** 253 末棒：「再总结一次」（版本闸门 / 连点 / 再失败）、回执与卡片不数聊天原文、原文判有效两种标法。固定模型替身，不连真 AI，不看真实今天 */
import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 再总结一次, 再失败话, 在总结话, 被改过话, 正在写入话 } from "@/lib/enterprise/feishu-resummary";
import { 没总结话 } from "@/lib/enterprise/feishu-summary";
import { 卡_已写入 } from "@/lib/enterprise/feishu-card";
import { 回执没办成话 } from "@/lib/enterprise/feishu-receipt-text";
import { 无效沟通原因of } from "@/lib/enterprise/tri-state-quota";
import type { SessionUser } from "@/lib/auth";

afterAll(() => prisma.$disconnect());
let 我: SessionUser;
const 好 = { 配了: async () => true, 模型: async () => ({ 总结: "谈了什么：报价\n下一步：周三发方案" }) };
const 坏 = { 配了: async () => true, 模型: async () => { throw new Error("超时"); } };
const 能改 = async () => null;
const 写内容 = async (id: string, 文: string) => { await prisma.followUp.update({ where: { id }, data: { content: 文 } }); return null; };

async function 造(状态: "confirmed" | "draft", 正文 = 没总结话) {
  const c = await prisma.customer.create({ data: { name: "QA-客户", phone: "", salesOwnerId: 我.id } });
  const f = await prisma.followUp.create({ data: { customerId: c.id, ownerId: 我.id, type: "OTHER", title: "微信", content: 正文 } });
  const 行 = await prisma.inboundCommunicationIngest.create({
    data: { channel: "feishu", externalMessageId: `rs-${Math.random()}`, senderExternalId: "ou_me", rawContent: "{}", status: 状态, ...(状态 === "confirmed" ? { followUpId: f.id, customerId: c.id } : {}),
      draftJson: JSON.stringify({ 文: "客户：报个价\n我：好的", 卡: null, 候选: [], 原因: "", 总结: 没总结话 }) },
  });
  return { id: 行.id, fid: f.id };
}
beforeEach(async () => {
  await resetDb();
  const u = await prisma.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: "ou_me" } });
  我 = { id: u.id, name: u.name, email: u.email, role: "SALES", title: "", avatar: null } as SessionUser;
});

describe("再总结一次", () => {
  it("已写入：重出后正文换成总结，草稿里的总结同步（页上不再有按钮）", async () => {
    const { id, fid } = await 造("confirmed");
    const r = await 再总结一次(我, id, { 总结: 好, 能改, 改内容: 写内容, 不改卡: true });
    expect(r.ok).toBe(true);
    expect((await prisma.followUp.findUniqueOrThrow({ where: { id: fid } })).content).toContain("谈了什么：报价");
    expect(JSON.parse((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } })).draftJson!).总结).toContain("谈了什么");
  });
  it("正文已被人改过：不盖，也不调 AI 之后覆盖", async () => {
    const { id, fid } = await 造("confirmed", "我自己改的正文");
    const r = await 再总结一次(我, id, { 总结: 好, 能改, 改内容: 写内容 });
    expect(r).toEqual({ ok: false, error: 被改过话 });
    expect((await prisma.followUp.findUniqueOrThrow({ where: { id: fid } })).content).toBe("我自己改的正文");
  });
  it("AI 跑的时候正文被改：写前再核，不盖", async () => {
    const { id, fid } = await 造("confirmed");
    const 慢 = { 配了: async () => true, 模型: async () => { await prisma.followUp.update({ where: { id: fid }, data: { content: "中途被改" } }); return { 总结: "新总结" }; } };
    const r = await 再总结一次(我, id, { 总结: 慢, 能改, 改内容: 写内容 });
    expect(r).toEqual({ ok: false, error: 被改过话 });
    expect((await prisma.followUp.findUniqueOrThrow({ where: { id: fid } })).content).toBe("中途被改");
  });
  it("再失败：说清楚、什么都不改", async () => {
    const { id, fid } = await 造("confirmed");
    expect(await 再总结一次(我, id, { 总结: 坏, 能改, 改内容: 写内容 })).toEqual({ ok: false, error: 再失败话 });
    expect((await prisma.followUp.findUniqueOrThrow({ where: { id: fid } })).content).toBe(没总结话);
  });
  it("连点只跑一次：第二下回「正在总结」，模型只被调一次", async () => {
    const { id } = await 造("confirmed");
    let 次 = 0;
    const 慢 = { 配了: async () => true, 模型: async () => { 次++; await new Promise((r) => setTimeout(r, 50)); return { 总结: "总结" }; } };
    const 二 = await Promise.all([1, 2].map(() => 再总结一次(我, id, { 总结: 慢, 能改, 改内容: 写内容, 不改卡: true })));
    expect(二.filter((x) => x.ok).length).toBe(1);
    expect(二.find((x) => !x.ok)).toEqual({ ok: false, error: 在总结话 });
    expect(次).toBe(1);
  });
  it("还没写入的待挑行：只换草稿里的总结", async () => {
    const { id } = await 造("draft");
    expect((await 再总结一次(我, id, { 总结: 好, 不改卡: true })).ok).toBe(true);
    expect(JSON.parse((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } })).draftJson!).总结).toContain("谈了什么");
  });
});

describe("261 审后修：只认发送人本人、AI 回来后重读状态、落草稿条件更新", () => {
  const 数模型 = () => { const n = { 次: 0 }; return { n, 总结: { 配了: async () => true, 模型: async () => { n.次++; return { 总结: "新总结" }; } } }; };
  for (const 状态 of ["confirmed", "draft"] as const) {
    it(`别的销售 / 非发送人的系统管理员点（${状态}）：回「没有这条消息」、模型 0 次、草稿不变`, async () => {
      const { id } = await 造(状态);
      const 前 = (await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } })).draftJson;
      const 别人 = await prisma.user.create({ data: { email: "other", name: "other", title: "销售", role: "SALES", password: "x" } });
      const 管理 = await prisma.user.create({ data: { email: "adm", name: "adm", title: "系统管理员", role: "ADMIN", password: "x" } });
      for (const u of [别人, 管理]) {
        const { n, 总结 } = 数模型();
        const r = await 再总结一次({ id: u.id, name: u.name, email: u.email, role: u.role, title: "", avatar: null } as SessionUser, id, { 总结, 能改, 改内容: 写内容, 不改卡: true });
        expect(r).toEqual({ ok: false, error: "没有这条消息" });
        expect(n.次).toBe(0);
      }
      expect((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } })).draftJson).toBe(前);
    });
  }
  it("待挑行挂起时被写成跟进（变 confirmed）：放行后走改正文，正文 = 总结", async () => {
    const { id } = await 造("draft");
    const c = await prisma.customer.create({ data: { name: "QA-客户2", phone: "", salesOwnerId: 我.id } });
    const f = await prisma.followUp.create({ data: { customerId: c.id, ownerId: 我.id, type: "OTHER", title: "微信", content: 没总结话 } });
    const 慢 = { 配了: async () => true, 模型: async () => { await prisma.inboundCommunicationIngest.update({ where: { id }, data: { status: "confirmed", followUpId: f.id, customerId: c.id } }); return { 总结: "新总结" }; } };
    const r = await 再总结一次(我, id, { 总结: 慢, 能改, 改内容: 写内容, 不改卡: true });
    expect(r.ok).toBe(true);
    expect((await prisma.followUp.findUniqueOrThrow({ where: { id: f.id } })).content).toBe("新总结");
  });
  it("待挑行挂起时变 processing（正在写入）：回「正在写入，请稍后再点」，草稿总结不动", async () => {
    const { id } = await 造("draft");
    const 慢 = { 配了: async () => true, 模型: async () => { await prisma.inboundCommunicationIngest.update({ where: { id }, data: { status: "processing" } }); return { 总结: "新总结" }; } };
    expect(await 再总结一次(我, id, { 总结: 慢, 能改, 不改卡: true })).toEqual({ ok: false, error: 正在写入话 });
    expect(JSON.parse((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } })).draftJson!).总结).toBe(没总结话);
  });
  it("挂起时别处往草稿里写了写令：放行后令还在、总结也落了", async () => {
    const { id } = await 造("draft");
    const 慢 = { 配了: async () => true, 模型: async () => {
      const 现 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } });
      await prisma.inboundCommunicationIngest.update({ where: { id }, data: { draftJson: JSON.stringify({ ...JSON.parse(现.draftJson!), 写令: { 令: "tok", 时: 1 } }) } });
      return { 总结: "新总结" };
    } };
    expect((await 再总结一次(我, id, { 总结: 慢, 不改卡: true })).ok).toBe(true);
    const j = JSON.parse((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } })).draftJson!);
    expect(j.写令).toEqual({ 令: "tok", 时: 1 });
    expect(j.总结).toBe("新总结");
  });
});

describe("卡片与回执不数聊天原文", () => {
  it("没总结出来的已写入卡有「再总结一次」钮，总结好的没有", () => {
    const 基 = { 客户名: "某客户", 要点: "x", 项们: [] };
    expect(JSON.stringify(卡_已写入({ ...基, 可再总结: true }))).toContain('"act":"resum"');
    expect(JSON.stringify(卡_已写入({ ...基 }))).not.toContain("resum");
  });
  it("聊天原文已存：另写一句，不进「N 个附件」", () => {
    expect(回执没办成话(0, 0, true)).toBe("聊天原文已存附件。");
    expect(回执没办成话(1, 0, true)).toBe("1 个附件没有挂上，请到系统里补。聊天原文已存附件。");
    expect(JSON.stringify(卡_已写入({ 客户名: "某客户", 要点: "x", 项们: [], 原文已存: true }))).toContain("聊天原文已存附件");
  });
});

describe("原文判有效：不管有没有「AI 起草」标", () => {
  const 短原文 = { 原文: "客户：在吗" };
  const 长原文 = { 原文: "客户：想要三台设备，预算十万以内\n我：好的，我下周三带方案过来" };
  for (const AI生成 of [true, false]) {
    it(`原文只有「在吗」+ 纪要长 → 不算有效（AI 起草标 = ${AI生成}）`, () => {
      expect(无效沟通原因of("谈了什么：客户问候，销售回应并确认有什么可以帮忙。\n下一步：等客户说明需求。", { AI生成, 附件: 短原文 })).not.toBeNull();
    });
    it(`原文长 + 纪要短 → 算有效（AI 起草标 = ${AI生成}）`, () => {
      expect(无效沟通原因of("报价", { AI生成, 附件: 长原文 })).toBeNull();
    });
  }
});

describe("266 连点：库里占位（跨进程）、带超时释放", () => {
  const T = new Date(1_800_000_000_000);
  const 占着 = async (id: string, 时: number) => {
    const 行 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } });
    await prisma.inboundCommunicationIngest.update({ where: { id }, data: { draftJson: JSON.stringify({ ...JSON.parse(行.draftJson!), 总结中: 时 }) } });
  };
  it("别的进程刚占着（库里有占位）：回「正在总结」，模型 0 次，不回「被改过」", async () => {
    for (const 状态 of ["confirmed", "draft"] as const) {
      const { id } = await 造(状态);
      await 占着(id, T.getTime() - 5_000);
      let n = 0;
      const r = await 再总结一次(我, id, { 总结: { 配了: async () => true, 模型: async () => { n++; return { 总结: "x" }; } }, 能改, 改内容: 写内容, 不改卡: true }, () => T);
      expect(r).toEqual({ ok: false, error: 在总结话 });
      expect(n).toBe(0);
    }
  });
  it("占位过了时限（那个进程死了）：放行，跑完把占位清掉", async () => {
    const { id } = await 造("draft");
    await 占着(id, T.getTime() - 10 * 60_000);
    const r = await 再总结一次(我, id, { 总结: 好, 不改卡: true }, () => T);
    expect(r.ok).toBe(true);
    const j = JSON.parse((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } })).draftJson!);
    expect(j.总结中).toBeUndefined();
    expect(j.总结).toContain("谈了什么");
  });
  it("跑的时候库里有占位，失败也释放", async () => {
    const { id } = await 造("draft");
    let 见 = false;
    const 看 = { 配了: async () => true, 模型: async () => { 见 = JSON.parse((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } })).draftJson!).总结中 === T.getTime(); throw new Error("x"); } };
    expect((await 再总结一次(我, id, { 总结: 看, 不改卡: true }, () => T)).ok).toBe(false);
    expect(见).toBe(true);
    expect(JSON.parse((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } })).draftJson!).总结中).toBeUndefined();
  });
});
