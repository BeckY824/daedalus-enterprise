/**
 * 125 走到底查库：飞书按昵称定客户之后，真 applyProposal 写跟进（不替身写卡），数库里的跟进行。
 *  - 系统定出直写：1 条；确认卡点击后：1 条；旧版 40 位签名点击：1 条、重投仍 1 条；点之前客户被转走：0 条；撤销后的状态。
 * 假的只有：飞书取文件、识图、发卡 / 更新卡 / 回执（只记下），模型出卡（固定一张跟进卡）。
 * 签名在测试里按官方写法从零算（node:crypto）。名字、号码、聊天全部编造；时间只用相对当前时钟的差，不写日历日期。
 */
import { createHash } from "node:crypto";
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";
import { NextRequest } from "next/server";
import { zipSync, strToU8 } from "fflate";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { encryptSecret, invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 连接键 } from "@/lib/enterprise-import/adapter";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/lib/enterprise/switch", async (原) => ({ ...(await 原<object>()), 企业版: () => true }));
vi.mock("next/headers", () => ({ cookies: async () => { throw new Error("请求已结束"); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));
vi.mock("@/lib/agent/paste-autofill", async (原) => ({ ...(await 原<object>()), 粘贴直写后续: async () => ({}) }));

import { 处理入站消息, 读草稿, 飞书写前确认键 } from "@/packs/feishu/lib/feishu-direct";
import { 处理卡片回调 } from "@/packs/feishu/lib/feishu-card-action";
import { 读卡片态, 画卡 } from "@/packs/feishu/lib/feishu-card-flow";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 直写功能键 } from "@/lib/agent/direct-write";
import { 注入授权读取, 注入开关读取 } from "@/lib/capability";
import { POST } from "../src/app/api/feishu/events/route";
import type { Proposal } from "@/lib/agent/proposals";

/** 固定时钟（只换 Date）：签名时间戳按它算，不读真实今天 */
const T0 = 1_800_000_000_000;
const VT = "vt_fake_e2e_token";
const EK = "fake-encrypt-key-for-e2e";
const 号我 = "ou_e2e_me";
const 包事件 = JSON.stringify({ event: { message: { message_id: "om_zip", message_type: "file", content: JSON.stringify({ file_key: "k", file_name: "聊天.zip" }) } } });
let 我 = "";
let 同事 = "";
let 序 = 0;
const 发出: string[] = [];
let 还原: Array<() => void> = [];

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  await resetDb();
  invalidateSettingsCache();
  开关.clear();
  发出.length = 0;
  开关.set("feishu-inbound", true);
  开关.set(直写功能键, true);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.stubEnv("MULTI_TENANT", "");
  vi.stubEnv("ENT_FEISHU_ENCRYPT_KEY", "");
  vi.stubEnv("ENT_FEISHU_VERIFICATION_TOKEN", "");
  还原 = [
    注入授权读取(() => ({ 状态: "有效", 授权: { 版本: 1, 客户: "x", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: ["feishu-inbound"], 签发时间: "x" } })),
    注入开关读取((k: string) => 开关.get(k)),
  ];
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("禁止外网"); }));
  await setSetting(连接键("feishu"), { encryptKey: encryptSecret(EK), verificationToken: encryptSecret(VT) });
  我 = (await prisma.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: 号我 } })).id;
  await prisma.entMember.create({ data: { userId: 我, bizRole: "sales" } });
  同事 = (await prisma.user.create({ data: { email: "co", name: "同事一", title: "销售", role: "SALES", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: 同事, bizRole: "sales" } });
  忘掉企业版范围();
});
afterEach(() => {
  vi.useRealTimers();
  for (const f of 还原.splice(0)) f();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  invalidateSettingsCache();
});
afterAll(() => prisma.$disconnect());

/** 企业版沟通要挂项目：每位客户建一个在推项目（只有一个 = 自动挂） */
const 客 = async (name: string, x: object = {}) => {
  const c = await prisma.customer.create({ data: { name, phone: "", salesOwnerId: 我, ...x } });
  await prisma.project.create({ data: { name: `${name}项目`, customerId: c.id, ownerId: 我, creatorId: 我 } });
  return c;
};
/** 照库里现在的卡片态画一遍卡，取按钮自己带的回调值（序号 / 版本 / 项目标识）：就是真人点那一下发来的东西 */
const 钮值们 = (x: unknown, 出: Record<string, Record<string, unknown>> = {}): Record<string, Record<string, unknown>> => {
  if (Array.isArray(x)) x.forEach((y) => 钮值们(y, 出));
  else if (x && typeof x === "object") {
    const o = x as { tag?: string; name?: string; behaviors?: { type?: string; value?: Record<string, unknown> }[] };
    if (o.tag === "button" && (o.name || o.behaviors)) 出[o.name ?? `${o.behaviors?.[0]?.value?.act}${o.behaviors?.[0]?.value?.i ?? ""}`] = o.behaviors?.find((b) => b.type === "callback")?.value ?? {};
    Object.values(o).forEach((y) => 钮值们(y, 出));
  }
  return 出;
};
const 钮值 = async (行id: string, 名: string): Promise<Record<string, unknown>> => {
  const 值 = 钮值们(画卡(读卡片态((await 行(行id)).draftJson)!, ["候选甲"], null))[名];
  if (!值) throw new Error(`卡上没有按钮 ${名}`);
  return 值;
};
const 聊 = (对方: string) => zipSync({ "聊天记录.txt": strToU8([`·${对方}`, "2000年3月5日 09:05", "报价单看了，六座的多少钱", "", "·becky", "2000年3月5日 09:06", "六座九万八含安装", ""].join("\n")) });
const 卡们 = (customerId: string): Proposal[] => [{ id: "c1", kind: "add_followup", customerId, customerName: "x", type: "WECHAT", title: "", content: "对方问六座报价，我报九万八含安装", occurredAt: "", reason: "r" } as unknown as Proposal];

/** 走 处理入站消息：假的只有取文件、识图、发卡 / 更新卡 / 回执、模型出卡；写卡走真 applyProposal */
async function 收一条(对方: string, 出给: string) {
  const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `e2e${++序}`, senderExternalId: 号我, rawContent: 包事件, status: "pending" } });
  const 消息号 = `om_card_${序}`;
  await 处理入站消息(行.id, {
    接口: { 取消息: async () => [], 取资源: async () => 聊(对方) },
    识图: async () => null,
    出卡: async () => ({ 卡们: 卡们(出给) }),
    回执发: async () => {},
    卡: { 发卡: async () => { 发出.push(消息号); return 消息号; }, 更新卡: async () => {}, 暂存根: (await import("node:os")).tmpdir() + "/feishu-e2e-stage" },
  });
  return { 行id: 行.id, 消息号 };
}
const 行 = (id: string) => prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } });
const 跟进数 = (customerId?: string) => prisma.followUp.count({ where: customerId ? { customerId } : {} });
const 点 = (消息号: string, 值: string | Record<string, unknown>, 事件id: string) => ({
  header: { event_id: 事件id, event_type: "card.action.trigger" },
  event: { operator: { open_id: 号我 }, action: { value: typeof 值 === "string" ? { act: 值 } : 值, tag: "button" }, context: { open_message_id: 消息号 } },
});
const 跑点击 = async (事件: Record<string, unknown>) => {
  const r = await 处理卡片回调(事件, { 更新卡: async () => {} });
  await r.后台;
  return r.响应.toast;
};

import { 按昵称定客户, 宽松键 } from "@/packs/feishu/lib/feishu-who";
import { 以谁的身份 } from "@/lib/enterprise/visibility";
const 定 = (谁们: string[], 名 = "becky") => 以谁的身份(我, () => 按昵称定客户({ 条: 谁们.map((谁) => ({ 谁, 时: "", 文: "x" })) as never, 我: { id: 我, name: 名 }, 发送人号: 号我 }));
const 收文字 = async (text: string, 出给: string) => {
  const raw = JSON.stringify({ event: { message: { message_id: "om_t", message_type: "text", content: JSON.stringify({ text }) } } });
  const r = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `t${++序}`, senderExternalId: 号我, rawContent: raw, status: "pending" } });
  await 处理入站消息(r.id, { 接口: { 取消息: async () => [], 取资源: async () => 聊("x") }, 识图: async () => null, 出卡: async () => ({ 卡们: 卡们(出给) }), 回执发: async () => {}, 卡: { 发卡: async () => "om_x", 更新卡: async () => {}, 暂存根: (await import("node:os")).tmpdir() + "/feishu-e2e-stage" } });
  return r.id;
};
/** 挡住：全库跟进 0 条、状态 draft、候选最前两位就是这两位 */
const 挡住 = async (行id: string, 甲: string, 乙: string) => {
  expect(await 跟进数()).toBe(0);
  const r = await 行(行id);
  expect(r.status).toBe("draft");
  const 候 = 读草稿(r.draftJson)!.候选;
  expect(new Set(候.slice(0, 2))).toEqual(new Set([甲, 乙]));
};

describe("飞书总闸（T-1216 who）", () => {
  describe("必改 1：不可见字符六种 × 尾 / 中", () => {
    for (const [n, c] of [["LRM", "‎"], ["LRE", "‪"], ["SHY", "­"], ["WJ2", "⁣"], ["LRI", "⁦"], ["HF", "ㅤ"]] as const)
      for (const 位 of ["尾", "中"]) it(`${n} ${位}：微信包不直写，候选含两位且最前`, async () => {
        const 甲 = await 客("张伟明"); const 乙 = await 客(位 === "尾" ? "张伟明" + c : "张" + c + "伟明");
        const { 行id } = await 收一条("张伟明", 甲.id);
        await 挡住(行id, 甲.id, 乙.id);
      });
    it("宽松键对这几种和普通写法一样", () => {
      for (const c of ["‎", "‪", "­", "⁣", "⁦", "ㅤ"]) expect(宽松键("张" + c + "伟明")).toBe(宽松键("张伟明"));
    });
  });

  describe("必改 2：纯文字走同一道闸", () => {
    for (const [a, b] of [["Andres", "Andrés"], ["Andrés", "Andres"], ["李示例公司", "李 示例公司"], ["李 示例公司", "李示例公司"]])
      it(`纯文字 ${a} / ${b}`, async () => {
        const 甲 = await 客(a); const 乙 = await 客(b);
        const id = await 收文字(`今天和 ${a} 聊了，六座报价九万八含安装`, 甲.id);
        await 挡住(id, 甲.id, 乙.id);
      });
  });

  describe("必改 3：疑我（系统姓名 becky）", () => {
    for (const 我昵称 of ["BECKY", "becky"])
      it(`本人名下有客户「${我昵称}」和「小贝示例」，包里两个昵称就是这两位 → 不直写`, async () => {
        const 真 = await 客(我昵称); const 另 = await 客("小贝示例");
        const 行0 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `bk${++序}`, senderExternalId: 号我, rawContent: 包事件, status: "pending" } });
        const z = zipSync({ "聊天记录.txt": strToU8([`·${我昵称}`, "2000年3月5日 09:05", "报价单看了，六座的多少钱", "", "·小贝示例", "2000年3月5日 09:06", "六座九万八含安装", ""].join("\n")) });
        await 处理入站消息(行0.id, { 接口: { 取消息: async () => [], 取资源: async () => z }, 识图: async () => null, 出卡: async () => ({ 卡们: 卡们(另.id) }), 回执发: async () => {}, 卡: { 发卡: async () => "om_y", 更新卡: async () => {}, 暂存根: (await import("node:os")).tmpdir() + "/feishu-e2e-stage" } });
        await 挡住(行0.id, 真.id, 另.id);
      });
  });

  describe("建议 4：写法混淆时宽松键命中的几位排最前", () => {
    it("系统候选：甲乙在 5 位「包含」类之前", async () => {
      const 甲 = await 客("Ольга"); for (let i = 0; i < 5; i++) await 客("Ольга фирма" + i); const 乙 = await 客("ОЛЬГА");
      const r = await 定(["Ольга", "becky"]);
      expect(r.种).toBe("候选");
      expect(new Set((r as { 候选: string[] }).候选.slice(0, 2))).toEqual(new Set([甲.id, 乙.id]));
    });
    it("微信包：AI 认乙，草稿候选最前也是甲乙", async () => {
      const 甲 = await 客("Ольга"); for (let i = 0; i < 5; i++) await 客("Ольга фирма" + i); const 乙 = await 客("ОЛЬГА");
      const { 行id } = await 收一条("Ольга", 乙.id);
      await 挡住(行id, 甲.id, 乙.id);
    });
  });

  describe("建议 5：联系人超 50 个", () => {
    it("乙的同名联系人排第 55 位，甲不直写", async () => {
      const 甲 = await 客("Ольга"); const 乙 = await 客("某公司");
      for (let i = 0; i < 55; i++) await prisma.contact.create({ data: { customerId: 乙.id, name: i === 54 ? "ОЛЬГА" : "人" + i } });
      const { 行id } = await 收一条("Ольга", 甲.id);
      await 挡住(行id, 甲.id, 乙.id);
    });
  });

  describe("对照：只有一位且写法相同照旧直写；点卡写入不受影响", () => {
    it("微信包只有一位 → 直写 1 条", async () => {
      const 甲 = await 客("Ольга"); await 客("别的客户");
      const { 行id } = await 收一条("Ольга", 甲.id);
      expect(await 跟进数(甲.id)).toBe(1);
      expect((await 行(行id)).status).toBe("confirmed");
    });
    it("纯文字只有一位 → 直写 1 条", async () => {
      const 甲 = await 客("李示例公司"); await 客("别的客户");
      const id = await 收文字("今天和 李示例公司 聊了，六座报价九万八含安装", 甲.id);
      expect(await 跟进数(甲.id)).toBe(1);
      expect((await 行(id)).status).toBe("confirmed");
    });
    it("被挡后人点候选第一位 → 写 1 条", async () => {
      const 甲 = await 客("Ольга"); const 乙 = await 客("ОЛЬГА");
      const { 行id, 消息号 } = await 收一条("Ольга", 甲.id);
      expect(await 跟进数()).toBe(0);
      const 第一 = 读草稿((await 行(行id)).draftJson)!.候选[0];
      await 跑点击(点(消息号, await 钮值(行id, "pick0"), "ev1"));
      expect(await 跟进数(第一)).toBe(1);
      expect(await 跟进数(第一 === 甲.id ? 乙.id : 甲.id)).toBe(0);
    });
  });
});
