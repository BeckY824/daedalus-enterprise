/**
 * T-0389 接线层（feishu-direct 出卡分支 + feishu-card-flow 新函数）：微信压缩包进来 → 认客户 → 出卡 / 退回文字回执。
 * 模型、飞书接口、发卡 / 更新卡 / 挂附件全是注入替身，不连网、不连真飞书；编造的客户名与聊天内容；暂存根是临时目录；时钟注入。
 * 钉住：多候选草稿存 add_followup；挑客户写到人挑的那位而不是卡里原来的；待办卡不丢并在回执提到；跟进写成后收尾失败落 failed 记 followUpId；
 *       发卡失败退回文字回执；昵称补候选只作候选；夜扫清暂存；抢忙 / 放忙 / 发卡并记 / 更新卡。
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { zipSync, strToU8 } from "fflate";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => 开关.get("feishu-inbound") === true }));
vi.mock("next/headers", () => ({ cookies: async () => { throw new Error("请求已结束"); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));
vi.mock("@/lib/agent/paste-autofill", async (原) => ({ ...(await 原<object>()), 粘贴直写后续: async () => ({}) }));

import { 处理入站消息, 读草稿 } from "@/packs/feishu/lib/feishu-direct";
import { 挑客户写入 } from "@/packs/feishu/lib/feishu-inbox";
import { 页上挑客户写入 } from "@/packs/feishu/lib/feishu-page-flow";
import { 清回执记录 } from "@/packs/feishu/lib/feishu-receipt";
import { 初始态, 存态, 读卡片态, 抢忙, 放忙, 发卡并记, 更新卡, 昵称候选, 每天清飞书暂存, 画卡, 忙超时毫秒 } from "@/packs/feishu/lib/feishu-card-flow";
import { 暂存附件们, 读暂存清单, 暂存保留毫秒, 挂附件们 } from "@/packs/feishu/lib/feishu-attach";
import { 直写功能键 } from "@/lib/agent/direct-write";
import type { 飞书接口 } from "@/packs/feishu/lib/feishu-extract";
import type { Proposal } from "@/lib/agent/proposals";
import type { ApplyResult } from "@/app/(app)/dashboard/apply";
import type { SessionUser } from "@/lib/auth";

const 根 = fs.mkdtempSync(path.join(os.tmpdir(), "crm-cardflow-"));
afterAll(async () => {
  fs.rmSync(根, { recursive: true, force: true });
  await prisma.$disconnect();
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 9, 9, 9]);
/** 编造的微信聊天记录包：对方昵称、发送人昵称、一张图、一句含客户名的话 */
const 微包 = (对方: string, 正文: string) =>
  zipSync({
    "聊天记录.txt": strToU8([`·${对方}`, "2000年3月5日 09:05", 正文, "", "·becky", "2000年3月5日 09:06", "[图片] a.png"].join("\n")),
    "res/a.png": PNG,
  });
const 包事件 = JSON.stringify({ event: { message: { message_id: "om_zip", message_type: "file", content: JSON.stringify({ file_key: "k", file_name: "聊天.zip" }) } } });
const 接 = (数据: Uint8Array): 飞书接口 => ({ 取消息: async () => [], 取资源: async () => 数据 });

const 号我 = "ou_me";
let 我 = "";
let seq = 0;
const 落 = (raw = 包事件) => prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `cf${++seq}`, senderExternalId: 号我, rawContent: raw, status: "pending" } });
const 跟进卡 = (customerId: string): Proposal => ({ id: "c1", kind: "add_followup", customerId, customerName: "x", type: "WECHAT", title: "", content: "AI 要点：聊了报价", occurredAt: "", reason: "r" }) as unknown as Proposal;
const 待办卡 = (customerId: string): Proposal => ({ id: "p1", kind: "add_plan", customerId, customerName: "x", subject: "回访", plannedAt: "", method: "电话", reason: "r" }) as unknown as Proposal;
const 建客户 = (name: string) => prisma.customer.create({ data: { name, phone: "", salesOwnerId: 我 } });
const 写成功 = (写们: Proposal[]) => async (_我: unknown, c: Proposal): Promise<ApplyResult> => {
  写们.push(c);
  return { ok: true, message: "已记", 撤销: { kind: "add_followup", customerId: (c as { customerId: string }).customerId, id: "fu_1" } };
};
const 收发 = () => {
  const 话: string[] = [];
  return { 话, 发: async (_o: string, m: { 正文: string }) => void 话.push(m.正文) };
};
const 等发出 = () => new Promise((r) => setTimeout(r, 0));
const 发们: Record<string, unknown>[] = [];
const 卡依赖 = (改: { 发卡?: (o: string, 卡: Record<string, unknown>, u: string) => Promise<string> } = {}) => ({
  暂存根: 根,
  发卡: 改.发卡 ?? (async (_o: string, 卡: Record<string, unknown>) => (发们.push(卡), `om_card_${发们.length}`)),
  更新卡: async () => {},
  挂依赖: async () => ({ 认权: async () => null, 已有: async () => 0, 存: async (x: { name: string }) => ({ id: `att_${x.name}` }) }),
});
const 行of = (id: string) => prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } });

beforeEach(async () => {
  清回执记录();
  await resetDb();
  开关.clear();
  开关.set("feishu-inbound", true);
  开关.set(直写功能键, true);
  发们.length = 0;
  fs.rmSync(根, { recursive: true, force: true });
  fs.mkdirSync(根, { recursive: true });
  我 = (await prisma.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: 号我 } })).id;
});

describe("出卡分支", () => {
  it("微信包：给 AI 的原话带「围栏」标记，认客户用的原话不带围栏词", async () => {
    const a = await 建客户("同名公司");
    const 行 = await 落();
    const 见: { 文: string; 围?: boolean }[] = [];
    await 处理入站消息(行.id, { 接口: 接(微包("示例甲", "同名公司报价")), 识图: async () => null, 出卡: async (问: { 文: string; 围?: boolean }) => (见.push(问), { 卡们: [跟进卡(a.id)] }), 写卡: 写成功([]), 回执发: async () => {}, 卡: 卡依赖() });
    expect(见[0].围).toBe(true);
    expect(见[0].文).not.toContain("聊天记录>");
    expect(见[0].文).toContain("同名公司报价");
  });
  it("多候选（重名）：草稿存着 add_followup 卡，卡片是选人模式带全部候选名、待办卡和附件清单都不丢，暂存了附件", async () => {
    const a = await 建客户("同名公司");
    const b = await 建客户("同名公司");
    const 行 = await 落();
    const { 话, 发 } = 收发();
    const r = await 处理入站消息(行.id, { 接口: 接(微包("示例甲", "同名公司报价")), 识图: async () => "图上编造的字", 出卡: async () => ({ 卡们: [跟进卡(a.id), 待办卡(a.id)] }), 写卡: 写成功([]), 回执发: 发, 卡: 卡依赖() });
    await 等发出();
    expect(r.结果).toBe("待挑");
    const 后 = await 行of(行.id);
    expect(读草稿(后.draftJson)).toMatchObject({ 卡: { kind: "add_followup" } });
    expect([...(读草稿(后.draftJson)?.候选 ?? [])].sort()).toEqual([a.id, b.id].sort());
    const 态 = 读卡片态(后.draftJson)!;
    expect(态).toMatchObject({ 模式: "选人", 消息号: "om_card_1" });
    expect(态.待办卡.length).toBe(1);
    expect(态.附.map((x) => x.名)).toEqual(["a.png"]);
    expect(读暂存清单(行.id, 根).length).toBe(1);
    expect(发们.length).toBe(1);
    expect(JSON.stringify(发们[0])).toContain("待办");
    expect(话).toEqual([]); // 出卡成功就不再发文字回执
  });

  it("挑客户写到人挑的那位，不是卡里原来的那位；附件跟着挂到那条跟进", async () => {
    const a = await 建客户("同名公司");
    const b = await 建客户("同名公司");
    const 行 = await 落();
    await 处理入站消息(行.id, { 接口: 接(微包("示例甲", "同名公司报价")), 识图: async () => null, 出卡: async () => ({ 卡们: [跟进卡(a.id)] }), 写卡: 写成功([]), 回执发: async () => {}, 卡: 卡依赖() });
    const 写们: Proposal[] = [];
    const me = { id: 我, name: "becky", email: "me", role: "SALES", title: "销售", avatar: null } as SessionUser;
    const r = await 页上挑客户写入(me, 行.id, b.id, { 写卡: async (c) => await 写成功(写们)(null, c), 卡: 卡依赖() });
    expect(r.ok).toBe(true);
    expect((写们[0] as { customerId: string }).customerId).toBe(b.id);
    const 后 = await 行of(行.id);
    expect(后).toMatchObject({ status: "confirmed", customerId: b.id, followUpId: "fu_1" });
    expect(读卡片态(后.draftJson)).toMatchObject({ 模式: "已写入", 客户名: "同名公司" });
    expect(读草稿(后.draftJson)?.文).toContain("同名公司报价"); // 写成后正文还在，「刚记过」靠它比（T-1431）
  });

  it("唯一直写 + 待办卡：卡片出了就不发文字；发卡失败退回文字回执，且回执提到待办卡没写", async () => {
    const c = await 建客户("星河贸易有限公司");
    const 行 = await 落();
    const { 话, 发 } = 收发();
    const 写们: Proposal[] = [];
    const r = await 处理入站消息(行.id, {
      接口: 接(微包("示例甲", "星河贸易有限公司报价")),
      识图: async () => null,
      出卡: async () => ({ 卡们: [跟进卡(c.id), 待办卡(c.id)] }),
      定客户: async () => ({ 种: "唯一" as const, 客户id: c.id, 客户名: "x", 依据: "昵称" as const, 闸料: { 命中名: [], 我方昵称们: [] } }), 写卡: 写成功(写们),
      回执发: 发,
      卡: 卡依赖({ 发卡: async () => { throw new Error("飞书不通"); } }),
    });
    await 等发出();
    expect(r.结果).toBe("已写入");
    expect(写们.length).toBe(1); // 待办卡不写
    expect(话.length).toBe(1);
    expect(话[0]).toContain("另有 1 张待办卡没有自动写入");
    // 发卡失败时状态里仍记着卡片态（消息号为空），暂存的附件已按「已写入」挂过
    expect(读卡片态((await 行of(行.id)).draftJson)).toMatchObject({ 模式: "已写入", 消息号: null });
    expect(读草稿((await 行of(行.id)).draftJson)?.文).toContain("星河贸易有限公司报价"); // 直写写成后正文也还在（T-1431）
  });

  it("发卡成功：已写入卡带客户名、待办按钮，状态记消息号；只发这一张卡", async () => {
    const c = await 建客户("星河贸易有限公司");
    const 行 = await 落();
    const { 话, 发 } = 收发();
    await 处理入站消息(行.id, { 接口: 接(微包("示例甲", "星河贸易有限公司报价")), 识图: async () => null, 出卡: async () => ({ 卡们: [跟进卡(c.id), 待办卡(c.id)] }), 定客户: async () => ({ 种: "唯一" as const, 客户id: c.id, 客户名: "x", 依据: "昵称" as const, 闸料: { 命中名: [], 我方昵称们: [] } }), 写卡: 写成功([]), 回执发: 发, 卡: 卡依赖() });
    await 等发出();
    expect(话).toEqual([]);
    expect(发们.length).toBe(1);
    expect(JSON.stringify(发们[0])).toContain("星河贸易有限公司");
    const 态 = 读卡片态((await 行of(行.id)).draftJson)!;
    expect(态).toMatchObject({ 模式: "已写入", 消息号: "om_card_1" });
    expect(态.附[0]?.附件id).toBe("att_a.png");
  });

  it("跟进写成后收尾失败：落不可再挑的 failed 并记 followUpId，不退回待挑", async () => {
    const c = await 建客户("星河贸易有限公司");
    const 行 = await 落();
    // 标已写入现在是带令号的条件更新（updateMany），收尾失败也从这里炸
    const 原 = prisma.inboundCommunicationIngest.updateMany.bind(prisma.inboundCommunicationIngest);
    const 炸 = vi.spyOn(prisma.inboundCommunicationIngest, "updateMany").mockImplementation(((a: { data?: { status?: string } }) => {
      if (a?.data?.status === "confirmed") return Promise.reject(new Error("库忙"));
      return 原(a as never);
    }) as never);
    const 错 = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await 处理入站消息(行.id, { 接口: 接(微包("示例甲", "星河贸易有限公司报价")), 识图: async () => null, 出卡: async () => ({ 卡们: [跟进卡(c.id)] }), 定客户: async () => ({ 种: "唯一" as const, 客户id: c.id, 客户名: "x", 依据: "昵称" as const, 闸料: { 命中名: [], 我方昵称们: [] } }), 写卡: 写成功([]), 回执发: async () => {}, 卡: 卡依赖() });
    炸.mockRestore();
    错.mockRestore();
    expect(r.结果).toBe("已写入");
    expect(await 行of(行.id)).toMatchObject({ status: "failed", followUpId: "fu_1" });
    // failed 不能再被挑客户写入再写一遍
    expect((await 挑客户写入({ id: 我 }, 行.id, c.id, async (k) => 写成功([])(null, k))).ok).toBe(false);
  });

  it("昵称补候选：聊天里认不出客户时，拿对方昵称搜，只作候选，不直写；发送人自己的昵称不搜", async () => {
    const c = await 建客户("星海数码有限公司");
    const 行 = await 落();
    const 搜到: string[] = [];
    const 写们: Proposal[] = [];
    const r = await 处理入站消息(行.id, {
      接口: 接(微包("诸葛 测试🙂", "今天聊了交期")),
      识图: async () => null,
      出卡: async () => ({ 卡们: [跟进卡(c.id)] }),
      写卡: 写成功(写们),
      回执发: async () => {},
      搜昵称: async (名) => (搜到.push(名), [c.id]),
      卡: 卡依赖(),
    });
    expect(r.结果).toBe("待挑");
    expect(写们).toEqual([]);
    expect(搜到).toEqual(["诸葛测试"]); // 去表情和空格；becky（发送人）没搜
    const 后 = await 行of(行.id);
    expect(后.status).toBe("draft");
    expect(读草稿(后.draftJson)?.候选).toEqual([c.id]);
    expect(读卡片态(后.draftJson)?.模式).toBe("选人");
  });
});

describe("昵称候选（单测）", () => {
  const 条 = (谁: string) => ({ 谁, 时间: "t", 类: "文字" as const, 文: "x" });
  it("去表情和空格、过滤发送人和过短的名字、去重、候选最多 5 个", async () => {
    const 搜到: string[] = [];
    const 出 = await 昵称候选([条("甲 乙🙂"), 条("甲乙"), 条("我"), 条("becky"), 条("丙丁")], new Set(["becky"]), "u1", async (名) => (搜到.push(名), 名 === "甲乙" ? ["1", "2", "3"] : ["3", "4", "5", "6"]));
    expect(搜到).toEqual(["甲乙", "丙丁"]);
    expect(出).toEqual(["1", "2", "3", "4", "5"]);
  });
  it("没有聊天结构 / 搜索抛错：空候选，不抛", async () => {
    expect(await 昵称候选(null, new Set(), "u1")).toEqual([]);
    expect(await 昵称候选([条("甲乙")], new Set(), "u1", async () => { throw new Error("x"); })).toEqual([]);
  });
});

describe("卡片态：抢忙 / 放忙 / 发卡并记 / 更新卡", () => {
  const 建行 = async () => {
    const 行 = await 落();
    await 存态(行.id, 初始态({ 模式: "已写入", 客户名: "甲", 要点: "要点", 附: [] }));
    return 行.id;
  };
  it("两次同时抢忙只有一次拿到；放忙后可再抢；忙超时后别人能接手；终态不可抢", async () => {
    const id = await 建行();
    const 基 = 1_000_000;
    const [x, y] = await Promise.all([抢忙(id, 基), 抢忙(id, 基)]);
    expect([x, y].filter(Boolean).length).toBe(1);
    expect(await 抢忙(id, 基 + 1000)).toBeNull();
    expect(await 抢忙(id, 基 + 忙超时毫秒 + 1)).not.toBeNull();
    await 放忙(id, { ...读卡片态((await 行of(id)).draftJson)! });
    expect(读卡片态((await 行of(id)).draftJson)?.忙).toBeUndefined();
    const 态 = 读卡片态((await 行of(id)).draftJson)!;
    await 存态(id, { ...态, 终: "撤销" });
    expect(await 抢忙(id, 基 + 10 * 忙超时毫秒)).toBeNull();
  });
  it("发卡并记：成功记消息号；失败返回 false 且卡片态还在（消息号空）；uuid 带入站 id", async () => {
    const id = await 建行();
    const 态 = 读卡片态((await 行of(id)).draftJson)!;
    const uuids: string[] = [];
    expect(await 发卡并记(id, "ou_x", 态, 画卡(态), { 发卡: async (_o, _c, u) => (uuids.push(u), "om_9") })).toBe(true);
    expect(uuids).toEqual([`card-${id}`]);
    expect(读卡片态((await 行of(id)).draftJson)?.消息号).toBe("om_9");
    const id2 = await 建行();
    const 警 = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await 发卡并记(id2, "ou_x", 态, 画卡(态), { 发卡: async () => { throw new Error("不通"); } })).toBe(false);
    警.mockRestore();
    expect(读卡片态((await 行of(id2)).draftJson)).toMatchObject({ 消息号: null });
  });
  it("更新卡：没消息号返回 false 不调接口；接口抛错返回 false；成功 true", async () => {
    const 态 = 初始态({ 模式: "已写入", 客户名: "甲", 要点: "要点", 附: [] });
    const 调 = vi.fn(async () => {});
    expect(await 更新卡(态, 画卡(态), { 更新卡: 调 })).toBe(false);
    expect(调).not.toHaveBeenCalled();
    expect(await 更新卡({ ...态, 消息号: "om_1" }, 画卡(态), { 更新卡: 调 })).toBe(true);
    const 警 = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await 更新卡({ ...态, 消息号: "om_1" }, 画卡(态), { 更新卡: async () => { throw new Error("x"); } })).toBe(false);
    警.mockRestore();
  });
  it("画卡：撤销 / 忽略 / 不是这位 三种结果卡文案不同，都没有按钮", () => {
    const 态 = 初始态({ 模式: "已写入", 客户名: "甲", 要点: "要点", 附: [] });
    const 字 = (终: "撤销" | "忽略" | "不是这位") => JSON.stringify(画卡({ ...态, 终 }));
    expect(字("撤销")).toContain("已撤销这条跟进");
    expect(字("忽略")).toContain("已忽略这条消息");
    expect(字("不是这位")).toContain("好的，没有写入");
    for (const k of ["撤销", "忽略", "不是这位"] as const) expect(字(k)).not.toContain('"tag":"button"');
  });
  it("画卡：点过「记下这条待办」再撤销跟进，卡上说待办还留着；没点过、或是忽略的不说（T-1530）", () => {
    const 态 = 初始态({ 模式: "已写入", 客户名: "甲", 要点: "要点", 附: [] });
    const 句 = "前面记下的待办还留着";
    expect(JSON.stringify(画卡({ ...态, 终: "撤销", 已记话: "已记下 1 条待办", 已写待办: ["0"] }))).toContain(句);
    expect(JSON.stringify(画卡({ ...态, 终: "撤销" }))).not.toContain(句);
    expect(JSON.stringify(画卡({ ...态, 终: "忽略", 已记话: "已记下 1 条待办", 已写待办: ["0"] }))).not.toContain(句);
  });
  it("取字时已按聊天顺序落暂存；暂存没成的进态里的 没存", async () => {
    const { 事件取文字 } = await import("@/packs/feishu/lib/feishu-extract");
    const r = await 事件取文字(包事件, { 接口: 接(微包("示例甲", "你好")), 识图: async () => "字", 谁: async () => "x", 暂存: { 入站id: "abcdefgh2", 根 } });
    if (!r.ok) throw new Error("应取到");
    expect(r.微信?.附).toEqual([{ 序号: 0, 类: "图片", 名: "a.png", 识出: "字", 大小: 7 }]);
    expect(读暂存清单("abcdefgh2", 根).length).toBe(1);
    const 态 = 初始态({ 模式: "选人", 客户名: "", 要点: "x", 微: { ...r.微信!, 没存: [{ 名: "b.png", 原因: "存盘失败" }] }, 附: r.微信!.附 });
    expect(态.没存).toEqual([{ 名: "b.png", 原因: "存盘失败" }]);
  });
});

describe("夜扫清暂存", () => {
  const 基 = new Date(1_700_000_000_000); // 固定注入的时钟，不看真实今天
  const 造 = async (状态: string, 收到: Date) => {
    const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `ns${++seq}`, senderExternalId: 号我, rawContent: "{}", status: 状态, receivedAt: 收到 } });
    暂存附件们(行.id, [{ 类: "文件", 名: "a.pdf", 字节: PNG }], 根);
    return 行.id;
  };
  it("忽略 / 已写入 / 行没了 / 满 7 天的清掉，没满 7 天还在待挑的留；同一天只扫一次", async () => {
    const 新待挑 = await 造("draft", new Date(基.getTime() - 暂存保留毫秒 + 3600_000));
    const 满七天 = await 造("draft", new Date(基.getTime() - 暂存保留毫秒));
    const 已忽略 = await 造("discarded", 基);
    const 已写入 = await 造("confirmed", new Date(基.getTime() - 86_400_000)); // 入站先标 confirmed 再挂附件：满 1 天才清
    await 挂附件们("fu1", [0], 已写入, { 认权: async () => null, 已有: async () => 0, 存: async () => ({ id: "a1" }) }, 根, () => 基.getTime() - 86_400_000); // 1 天从开始挂附件算
    暂存附件们("zzzzzzzz9", [{ 类: "文件", 名: "b.pdf", 字节: PNG }], 根); // 库里没有这行
    expect(await 每天清飞书暂存(基, 根)).toBe(4);
    expect(读暂存清单(新待挑, 根).length).toBe(1);
    for (const id of [满七天, 已忽略, 已写入, "zzzzzzzz9"]) expect(读暂存清单(id, 根)).toEqual([]);
    expect(await 每天清飞书暂存(基, 根)).toBeNull(); // 同一天不重复扫
    expect(await 每天清飞书暂存(new Date(基.getTime() + 86_400_000 + 7 * 86_400_000), 根)).toBe(1); // 隔天再扫：剩下那条也满 7 天了
    expect(读暂存清单(新待挑, 根)).toEqual([]);
  });
  it("挂在现有夜扫上（源码守卫）", () => {
    const 表 = fs.readFileSync(path.resolve(__dirname, "../src/packs/assembly.ts"), "utf8");
    expect(表).toContain("每天清飞书暂存(现在)");
  });
});

describe("单发图片读出要点，卡上不写「没识出字」（T-1511）", () => {
  const 图事件 = JSON.stringify({ event: { message: { message_id: "om_img", message_type: "image", content: JSON.stringify({ image_key: "k1" }) } } });
  const 发图 = async (识图: () => Promise<string | null>) => {
    const a = await 建客户("示例公司甲");
    const 行 = await 落(图事件);
    await 处理入站消息(行.id, { 接口: 接(PNG), 识图, 出卡: async () => ({ 卡们: [跟进卡(a.id)] }), 写卡: 写成功([]), 回执发: async () => {}, 卡: 卡依赖() });
    await 等发出();
    const 态 = 读卡片态((await 行of(行.id)).draftJson)!;
    return { 行, 卡文: JSON.stringify(画卡({ ...态, 模式: "写前确认" }, [])) };
  };
  it("读出字：图那一项写读到的字", async () => {
    const { 卡文 } = await 发图(async () => "报价单 合计三万");
    expect(卡文).toContain("图片 1：报价单 合计三万（原图存附件）");
    expect(卡文).not.toContain("没识出字");
  });
  for (const [名, 识图] of [["没读出", async () => null], ["识别报错", async () => { throw new Error("超时"); }]] as const) {
    it(`${名}：照旧写没识出字，原图仍暂存`, async () => {
      const { 行, 卡文 } = await 发图(识图);
      expect(卡文).toContain("图片 1（没识出字，原图存附件）");
      expect(读暂存清单(行.id, 根).length).toBe(1);
    });
  }
});
