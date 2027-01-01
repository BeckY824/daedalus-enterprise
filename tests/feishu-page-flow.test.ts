/**
 * 飞书消息页上的挑客户 / 忽略与飞书卡、暂存附件的联动（T-0389 第三段乙）。真库（跟进写入、挂载用注入替身），固定注入时钟、临时暂存根。
 * 钉住：待挑行显示附件个数；页上挑客户写成后挂暂存附件、卡改成已写入；写前确认只挂勾着的；忽略清暂存、卡改成已忽略；
 *       页上两次同时挑 / 挑与忽略同时点，只生效一次；收尾出错不影响已写成的跟进。
 */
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

import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 二期起键, 整词起键, 首条起键, AI看意思提示, 短沟通话 } from "@/lib/biz-core/tri-state-quota";
import { 未计入话of } from "@/packs/feishu/lib/feishu-short-raw";
import { 页上挑客户写入, 页上处理入站 } from "@/packs/feishu/lib/feishu-page-flow";
import { 待确认列表 } from "@/packs/feishu/lib/feishu-inbox";
import { 初始态, 存态, 读卡片态, type 附项, type 发卡依赖 } from "@/packs/feishu/lib/feishu-card-flow";
import { 暂存附件们, 读暂存清单 } from "@/packs/feishu/lib/feishu-attach";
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

describe("飞书消息页：附件个数", () => {
  it("待挑行带附件个数和文件名；没卡片态的行是 0", async () => {
    const { id } = await 造行("选人");
    const 无 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: "pf-none", senderExternalId: 号我, rawContent: "{}", status: "draft" } });
    const 列 = await 待确认列表(我);
    expect(列.find((x) => x.id === id)).toMatchObject({ 附件数: 3, 附名们: ["现场.png", "演示.mp4", "方案.pdf"] });
    expect(列.find((x) => x.id === 无.id)).toMatchObject({ 附件数: 0, 附名们: [] });
  });
});

describe("页上挑客户写入", () => {
  it("选人：写成后挂全部暂存附件到那条跟进，卡片改成已写入（客户名是人挑的那位），暂存清空", async () => {
    const { id, 客户 } = await 造行("选人");
    const 计 = { n: 0 };
    const r = await 页上挑客户写入(我, id, 客户.id, { 写卡: 写卡(计), 卡: 依赖() });
    expect(r.ok).toBe(true);
    // E-1374：默认再挂一个「聊天原文.txt」（不算进卡上的附件个数）
    expect(存了.sort()).toEqual(["方案.pdf", "演示.mp4", "现场.png", "聊天原文.txt"].sort());
    const 行 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } });
    expect(行.status).toBe("confirmed");
    const 态 = 读卡片态(行.draftJson)!;
    expect(态).toMatchObject({ 模式: "已写入", 客户名: 客户.name, 消息号: "om_card_1" });
    expect(态.附.map((a) => a.附件id).sort()).toEqual(["att_方案.pdf", "att_演示.mp4", "att_现场.png"]);
    expect(读暂存清单(id, 根)).toEqual([]);
    expect(卡们更新.length).toBe(1);
    expect(JSON.stringify(卡们更新[0])).toContain(客户.name);
    expect(JSON.stringify(卡们更新[0])).toContain("撤销");
  });

  it("卡上的客户名走回执同一套打码：公海里整串是号码的名字不露", async () => {
    const { id, 客户 } = await 造行("选人");
    await prisma.customer.update({ where: { id: 客户.id }, data: { name: "13800138000" } });
    await prisma.customerPool.create({ data: { customerId: 客户.id } });
    await 页上挑客户写入(我, id, 客户.id, { 写卡: 写卡({ n: 0 }), 卡: 依赖() });
    const 卡 = JSON.stringify(卡们更新.at(-1));
    expect(卡).toContain("客户：");
    expect(卡).not.toContain("13800138000");
  });
  it("写前确认：只挂卡上勾着的", async () => {
    const { id, 客户 } = await 造行("写前确认", ["img-0", "file-2"]);
    const r = await 页上挑客户写入(我, id, 客户.id, { 写卡: 写卡({ n: 0 }), 卡: 依赖() });
    expect(r.ok).toBe(true);
    expect(存了.sort()).toEqual(["方案.pdf", "现场.png", "聊天原文.txt"].sort());
  });

  it("单个附件挂失败：跟进照写成，卡上写明没存哪个", async () => {
    const { id, 客户 } = await 造行("选人");
    const r = await 页上挑客户写入(我, id, 客户.id, {
      写卡: 写卡({ n: 0 }),
      卡: 依赖({
        存: async (x) => {
          if (x.name === "演示.mp4") throw new Error("盘满了");
          存了.push(x.name);
          return { id: `att_${x.name}` };
        },
      }),
    });
    expect(r.ok).toBe(true);
    const 态 = 读卡片态((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } })).draftJson)!;
    expect(态.没存.map((x) => x.名)).toEqual(["演示.mp4"]);
    expect(态.附.length).toBe(2);
  });

  it("收尾整段出错（卡依赖抛）也只记日志：返回成功、入站行已写入", async () => {
    const { id, 客户 } = await 造行("选人");
    const 警 = vi.spyOn(console, "warn").mockImplementation(() => {});
    const r = await 页上挑客户写入(我, id, 客户.id, { 写卡: 写卡({ n: 0 }), 卡: { 暂存根: 根, 挂依赖: async () => { throw new Error("炸"); } } });
    警.mockRestore();
    expect(r.ok).toBe(true);
    expect((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } })).status).toBe("confirmed");
  });

  it("写成后收尾出错、认的时候看不到那条跟进（已转给别人）：不改成已写入卡，只回「已经记过了」", async () => {
    const { id, 客户 } = await 造行("选人");
    const 别 = await prisma.user.create({ data: { email: "other", name: "别人", title: "销售", role: "SALES", password: "x" } });
    const r = await 页上挑客户写入(我, id, 客户.id, {
      写卡: async (c: Proposal) => {
        const f = await prisma.followUp.create({ data: { customerId: (c as { customerId: string }).customerId, ownerId: 别.id, type: "OTHER", title: "微信", content: "x" } });
        await prisma.inboundCommunicationIngest.update({ where: { id }, data: { followUpId: f.id } });
        return { ok: false as const, error: "写完才报错" };
      },
      卡: 依赖(),
    });
    expect(r).toMatchObject({ ok: true, message: "这条消息已经记过了" });
    expect(卡们更新.length).toBe(0);
    expect(存了.length).toBe(0);
    expect(读卡片态((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } })).draftJson)?.模式).toBe("选人");
  });
  it("没有卡片态的行（卡没发成过）：照常写，不挂附件不改卡", async () => {
    const { id, 客户 } = await 造行("选人");
    await prisma.inboundCommunicationIngest.update({ where: { id }, data: { draftJson: JSON.stringify({ 文: "聊天", 卡: 草稿卡(客户.id), 候选: [], 原因: "x" }) } });
    const r = await 页上挑客户写入(我, id, 客户.id, { 写卡: 写卡({ n: 0 }), 卡: 依赖() });
    expect(r.ok).toBe(true);
    expect(存了).toEqual([]);
    expect(卡们更新).toEqual([]);
  });
});

describe("页上挑客户写入：卡上的项目名按实际记到的取", () => {
  it("卡片态里是旧项目：写完后清掉旧项目，卡上写实际记到的项目", async () => {
    const { id, 客户 } = await 造行("写前确认");
    const 实际 = await prisma.project.create({ data: { name: "实际项目乙", customerId: 客户.id, ownerId: 我.id, creatorId: 我.id } });
    const 行 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } });
    const 旧态 = 读卡片态(行.draftJson)!;
    await 存态(id, { ...旧态, 项目: { 种: "单个", 项目名: "旧项目甲", 项目id: "old" }, 记到项目: "旧项目甲" });
    const 写 = async (c: Proposal) => {
      await 新跟进内容(c);
      await prisma.followUpProject.create({ data: { followUpId: 最近跟进, projectId: 实际.id, node: "潜客培育" } });
      return { ok: true as const, message: "已记", 撤销: { kind: "add_followup" as const, customerId: 客户.id, id: 最近跟进 } };
    };
    const r = await 页上挑客户写入(我, id, 客户.id, { 写卡: 写, 卡: 依赖() });
    expect(r.ok).toBe(true);
    const 态 = 读卡片态((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } })).draftJson)!;
    expect(态.记到项目).toBe("实际项目乙");
    expect(态.项目).toBeUndefined();
    const 卡 = JSON.stringify(卡们更新[0]);
    expect(卡).toContain("实际项目乙");
    expect(卡).not.toContain("旧项目甲");
  });
});

describe("页上忽略", () => {
  it("忽略：状态 discarded、暂存清空、卡改成已忽略；再点一次不再生效", async () => {
    const { id } = await 造行("选人");
    expect(读暂存清单(id, 根).length).toBe(3);
    const r = await 页上处理入站(我, id, "忽略", { 卡: 依赖() });
    expect(r.ok).toBe(true);
    expect(读暂存清单(id, 根)).toEqual([]);
    const 行 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } });
    expect(行.status).toBe("discarded");
    expect(读卡片态(行.draftJson)?.终).toBe("忽略");
    expect(JSON.stringify(卡们更新[0])).toContain("已忽略");
    expect((await 页上处理入站(我, id, "忽略", { 卡: 依赖() })).ok).toBe(false);
    expect(卡们更新.length).toBe(1);
  });

  it("标为已看不清暂存、不改卡", async () => {
    const { id } = await 造行("选人");
    expect((await 页上处理入站(我, id, "已看", { 卡: 依赖() })).ok).toBe(true);
    expect(读暂存清单(id, 根).length).toBe(3);
    expect(卡们更新).toEqual([]);
  });
});

describe("页上同时操作只生效一次", () => {
  it("两次同时挑：只写一条跟进、只挂一份附件", async () => {
    const { id, 客户 } = await 造行("选人");
    const 计 = { n: 0 };
    const 二 = await Promise.all([1, 2].map(() => 页上挑客户写入(我, id, 客户.id, { 写卡: 写卡(计), 卡: 依赖() })));
    expect(二.filter((x) => x.ok).length).toBe(1);
    expect(计.n).toBe(1);
    expect(存了.length).toBe(4); // 3 个附件 + 聊天原文.txt
    expect(await prisma.followUp.count()).toBe(1);
  });

  it("挑与忽略同时点：只有一边生效，不会又写又忽略", async () => {
    const { id, 客户 } = await 造行("选人");
    const 计 = { n: 0 };
    const [a, b] = await Promise.all([页上挑客户写入(我, id, 客户.id, { 写卡: 写卡(计), 卡: 依赖() }), 页上处理入站(我, id, "忽略", { 卡: 依赖() })]);
    expect([a.ok, b.ok].filter(Boolean).length).toBe(1);
    const 行 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } });
    if (a.ok) {
      expect([行.status, 计.n, 存了.length]).toEqual(["confirmed", 1, 4]); // 3 个附件 + 聊天原文.txt
    } else {
      expect([行.status, 计.n, 存了.length]).toEqual(["discarded", 0, 0]);
      expect(读暂存清单(id, 根)).toEqual([]);
    }
  });
});

describe("266 页上挑客户写入：按聊天原文判有效，走真实写入路径", () => {
  const 长纪要 = "谈了什么：客户问候，销售回应并确认有什么可以帮忙。\n下一步：等客户说明需求，销售整理方案后再约时间。";
  beforeEach(async () => { await setSetting(二期起键, new Date(0).toISOString()); invalidateSettingsCache(); });
  const 长原文 = "客户：想要三台设备，预算十万以内\n我：好的，我下周三带方案过来";
  it("原文只有凑字寒暄 + 纪要长：返回「未计入」，页面收到后调 提醒未计入 弹窗", async () => {
    当前纪要 = 长纪要;
    const { id, 客户 } = await 造行("选人", undefined, "客户：啊啊啊啊啊啊啊啊");
    const r = await 页上挑客户写入(我, id, 客户.id, { 写卡: 写卡({ n: 0 }), 卡: 依赖() });
    expect(r.ok).toBe(true);
    expect((r as { 未计入?: string }).未计入).toBeTruthy();
    const { 提醒未计入 } = await import("@/components/NotCountedTag");
    expect(提醒未计入(r)).toBe(true);
  });
  it("原文长 + 纪要短：不返回「未计入」，页面不弹", async () => {
    当前纪要 = "报价";
    const { id, 客户 } = await 造行("选人", undefined, 长原文);
    const r = await 页上挑客户写入(我, id, 客户.id, { 写卡: 写卡({ n: 0 }), 卡: 依赖() });
    expect(r.ok).toBe(true);
    expect((r as { 未计入?: string }).未计入).toBeUndefined();
    const { 提醒未计入 } = await import("@/components/NotCountedTag");
    expect(提醒未计入(r)).toBe(false);
  });
});

describe("271-5 聊天原文太短也弹", () => {
  const 长纪要 = "谈了什么：客户问候，销售回应并确认有什么可以帮忙。\n下一步：等客户说明需求，销售整理方案后再约时间。";
  const 长原文 = "客户：想要三台设备，预算十万以内\n我：好的，我下周三带方案过来";
  beforeEach(async () => { await setSetting(首条起键, new Date(0).toISOString()); invalidateSettingsCache(); });
  it("「客户：在吗」+ 长纪要、设了启用时刻：弹，写「聊天原文不足 10 个字」，跟进已存", async () => {
    当前纪要 = 长纪要;
    const { id, 客户 } = await 造行("选人", undefined, "客户：在吗");
    const r = await 页上挑客户写入(我, id, 客户.id, { 写卡: 写卡({ n: 0 }), 卡: 依赖() });
    expect(r.ok).toBe(true);
    expect(r).toMatchObject({ 未计入: "太短", 原文不足: 10 });
    expect(await prisma.followUp.count()).toBe(1);
    expect((await 未计入话of(最近跟进)).未计入话).toBe("这条已保存，但不算有效沟通（聊天原文不足 10 个字），不会重置超时计时");
  });
  it.each([
    ["三态", AI看意思提示.三态],
    ["超时", AI看意思提示.超时],
  ])("T-1384 原文不足 + 返回话带 AI 看意思（%s）：去掉那句，前后别的话留着", async (_名, 新话) => {
    当前纪要 = "报价";
    const { id, 客户 } = await 造行("选人", undefined, "客户：在吗");
    const 句 = 新话.replace(/^已保存。/u, "");
    const 写 = async (c: Proposal) => ({ ...(await 写卡({ n: 0 })(c)), message: `已记；${句}；后面的话` });
    const r = await 页上挑客户写入(我, id, 客户.id, { 写卡: 写, 卡: 依赖() });
    expect(r).toMatchObject({ ok: true, 原文不足: 10, message: "已记；后面的话" });
  });
  it("T-1384 原文不足但没排 AI（开关关着的旧话）：message 一个字不变", async () => {
    当前纪要 = "报价";
    const { id, 客户 } = await 造行("选人", undefined, "客户：在吗");
    const 话 = `已记；${短沟通话.太短.replace(/^已保存。/u, "")}`;
    const 写 = async (c: Proposal) => ({ ...(await 写卡({ n: 0 })(c)), message: 话 });
    const r = await 页上挑客户写入(我, id, 客户.id, { 写卡: 写, 卡: 依赖() });
    expect(r).toMatchObject({ ok: true, 原文不足: 10, message: 话 });
  });
  // T-1384：挂着聊天原文就不说「AI 正在看意思」，不看判成哪种原因
  const 带AI话写 = (句: string) => async (c: Proposal) => ({ ...(await 写卡({ n: 0 })(c)), message: `已记；${句}` });
  const 看意思句 = [AI看意思提示.三态, AI看意思提示.超时].map((v) => v.replace(/^已保存。/u, ""));
  it.each([
    ["凑字", "客户：哈哈哈哈哈哈哈哈哈哈哈哈", { 未计入: "凑字" }],
    ["整词重复", "客户：测试测试测试测试测试", { 未计入: "整词重复" }],
    ["没读出文字的占位句", "19:03 甲：[图片]\n19:04 乙：[图片] 图片没读出文字", { 原文不足: 10 }],
  ])("T-1384 挂着聊天原文（%s）+ 返回话带 AI 看意思：去掉那句", async (_名, 原文, 期望) => {
    for (const k of [二期起键, 整词起键]) await setSetting(k, new Date(0).toISOString());
    invalidateSettingsCache();
    for (const 句 of 看意思句) {
      当前纪要 = "报价";
      const { id, 客户 } = await 造行("选人", undefined, 原文);
      const r = await 页上挑客户写入(我, id, 客户.id, { 写卡: 带AI话写(句), 卡: 依赖() });
      expect(r).toMatchObject({ ok: true, message: "已记", ...期望 });
      await prisma.followUp.deleteMany();
    }
  });
  it("T-1384 聊天原文是正常话 + 返回话带 AI 看意思：算有效，去掉那句、不补别的", async () => {
    当前纪要 = "报价";
    const { id, 客户 } = await 造行("选人", undefined, 长原文);
    const r = await 页上挑客户写入(我, id, 客户.id, { 写卡: 带AI话写(看意思句[0]!), 卡: 依赖() });
    expect(r).toMatchObject({ ok: true, message: "已记" });
    expect(r).not.toHaveProperty("未计入");
  });
  it("T-1384 聊天原文只有链接 + 返回话带 AI 看意思：改说只有链接不计入", async () => {
    for (const 句 of 看意思句) {
      当前纪要 = "报价";
      const { id, 客户 } = await 造行("选人", undefined, "客户：https://example.com/a");
      const r = await 页上挑客户写入(我, id, 客户.id, { 写卡: 带AI话写(句), 卡: 依赖() });
      expect(r).toMatchObject({ ok: true, message: "已记；聊天原文只有链接，不计入有效沟通" });
      await prisma.followUp.deleteMany();
    }
  });
  it("T-1384 聊天原文全是占位词、够 10 个字（不弹窗）：另说一句不计入", async () => {
    当前纪要 = "报价";
    const { id, 客户 } = await 造行("选人", undefined, "客户：跟进跟进跟进跟进跟进");
    const r = await 页上挑客户写入(我, id, 客户.id, { 写卡: 带AI话写(看意思句[0]!), 卡: 依赖() });
    expect(r).toMatchObject({ ok: true, message: "已记；聊天原文没写出具体内容，不计入有效沟通" });
  });
  it("T-1384 聊天原文只有链接 + 返回话只有 AI 看意思一句：换成整句", async () => {
    当前纪要 = "报价";
    const { id, 客户 } = await 造行("选人", undefined, "客户：https://example.com/a");
    const 写 = async (c: Proposal) => ({ ...(await 写卡({ n: 0 })(c)), message: 看意思句[0]! });
    const r = await 页上挑客户写入(我, id, 客户.id, { 写卡: 写, 卡: 依赖() });
    expect(r).toMatchObject({ ok: true, message: "已保存。聊天原文只有链接，不计入有效沟通" });
  });
  it("T-1384 聊天原文只有链接、没排 AI（开关关着的旧话）：message 一个字不变", async () => {
    当前纪要 = "报价";
    const { id, 客户 } = await 造行("选人", undefined, "客户：https://example.com/a");
    const 话 = `已记；${短沟通话.太短.replace(/^已保存。/u, "")}`;
    const 写 = async (c: Proposal) => ({ ...(await 写卡({ n: 0 })(c)), message: 话 });
    const r = await 页上挑客户写入(我, id, 客户.id, { 写卡: 写, 卡: 依赖() });
    expect(r).toMatchObject({ ok: true, message: 话 });
  });
  it("聊天里只有没读出字的图片 + 长纪要：也弹，写「聊天原文不足 10 个字」，跟进已存", async () => {
    当前纪要 = 长纪要;
    const { id, 客户 } = await 造行("选人", undefined, "19:03 甲：[图片]\n19:04 乙：[图片] 图片没读出文字");
    const r = await 页上挑客户写入(我, id, 客户.id, { 写卡: 写卡({ n: 0 }), 卡: 依赖() });
    expect(r.ok).toBe(true);
    expect(r).toMatchObject({ 未计入: "太短", 原文不足: 10 });
    expect(await prisma.followUp.count()).toBe(1);
    expect((await 未计入话of(最近跟进)).未计入话).toBe("这条已保存，但不算有效沟通（聊天原文不足 10 个字），不会重置超时计时");
  });
  it("三态关着、AI 来源（真有来源行）：照样弹", async () => {
    当前纪要 = 长纪要;
    const { id, 客户 } = await 造行("选人", undefined, "客户：在吗");
    const 写 = async (c: Proposal) => { const r = await 写卡({ n: 0 })(c); await prisma.followUpSource.create({ data: { followUpId: 最近跟进, text: "客户：在吗" } }); return r; };
    const r = await 页上挑客户写入(我, id, 客户.id, { 写卡: 写, 卡: 依赖() });
    expect(await prisma.followUpSource.count({ where: { followUpId: 最近跟进 } })).toBe(1);
    expect(r).toMatchObject({ 未计入: "太短", 原文不足: 10 });
  });
  it("网页表单记「在吗」（没有聊天原文）：照旧走轻提示判断，不被聊天原文判断插手", async () => {
    const { 短沟通提示 } = await import("@/lib/enterprise/tri-state-detail");
    const { 未计入判, 原文不足字数 } = await import("@/packs/feishu/lib/feishu-short-raw");
    const { 客户 } = await 造行("选人");
    const f = await prisma.followUp.create({ data: { customerId: 客户.id, ownerId: 我.id, type: "OTHER", title: "微信", content: "在吗" } });
    expect(await 原文不足字数(f.id)).toBeNull();
    const 因 = await 短沟通提示(f.id);
    // 期望写死（277-4）：网页表单没有聊天原文，这条「在吗」在这套设置下轻提示不判无效，所以两边都是 null；不再用同一套函数算期望
    expect(因).toBeNull();
    expect(await 未计入判(f.id)).toBeNull();
  });
  it("长原文 + 短纪要：不弹", async () => {
    当前纪要 = "报价";
    const { id, 客户 } = await 造行("选人", undefined, 长原文);
    const r = await 页上挑客户写入(我, id, 客户.id, { 写卡: 写卡({ n: 0 }), 卡: 依赖() });
    expect((r as { 未计入?: string }).未计入).toBeUndefined();
    expect((r as { 原文不足?: number }).原文不足).toBeUndefined();
  });
  it("页面：有 原文不足 时弹窗条写 原因话，对话框优先用它", async () => {
    const { 记未计入条, 看未计入, 知道了 } = await import("@/lib/not-counted-dialog");
    记未计入条({ 原因: "太短", 原因话: "聊天原文不足 10 个字" });
    expect(看未计入().at(-1)?.原因话).toBe("聊天原文不足 10 个字");
    知道了();
  });
});

describe("1220A T-0513 277-1：页上挑客户写成后，飞书卡补「不算有效沟通」一句", () => {
  beforeEach(async () => { await setSetting(二期起键, new Date(0).toISOString()); invalidateSettingsCache(); });
  const 长纪要 = "谈了什么：客户问候，销售回应并确认有什么可以帮忙。\n下一步：等客户说明需求，销售整理方案后再约时间。";
  const 句 = "这条已保存，但不算有效沟通（同一个字反复凑字数），不会重置超时计时";
  it("原文只有凑字寒暄 + 纪要长：卡片态带那一句、重画的卡上也有", async () => {
    当前纪要 = 长纪要;
    const { id, 客户 } = await 造行("选人", undefined, "客户：啊啊啊啊啊啊啊啊");
    await 页上挑客户写入(我, id, 客户.id, { 写卡: 写卡({ n: 0 }), 卡: 依赖() });
    const 态 = 读卡片态((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } })).draftJson);
    expect(态?.模式).toBe("已写入");
    expect(态?.未计入话).toBe(句);
    expect(JSON.stringify(卡们更新.at(-1))).toContain("不算有效沟通");
  });
  it("原文长：不带那一句", async () => {
    当前纪要 = 长纪要;
    const { id, 客户 } = await 造行("选人", undefined, "客户：想要三台设备，预算十万以内\n我：好的，我下周三带方案过来");
    await 页上挑客户写入(我, id, 客户.id, { 写卡: 写卡({ n: 0 }), 卡: 依赖() });
    const 态 = 读卡片态((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } })).draftJson);
    expect(态?.未计入话).toBeUndefined();
  });
});
