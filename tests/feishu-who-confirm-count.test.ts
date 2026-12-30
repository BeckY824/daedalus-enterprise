/**
 * 飞书直写总闸「写入前确认」开 / 关两种状态：同名数人、文字里另一位强名、称呼不计数、候选并前、我方昵称有历史（真写库，数跟进行与卡上按钮 / 候选）。
 * 假的只有：飞书取文件、识图、发卡 / 更新卡 / 回执（只记下），模型出卡（固定一张跟进卡）。
 * 名字、号码、聊天全部编造；时间用固定注入的时钟，不写日历日期。
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";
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
const 坏 = vi.hoisted(() => ({ 开: false, 次: 0 }));
vi.mock("@/lib/prisma", async (原) => { const m = await 原<{ prisma: Record<string | symbol, unknown> }>(); const p = new Proxy(m.prisma, { get(t, k) { const v = Reflect.get(t, k); if (k !== "customer") return v; return new Proxy(v as object, { get(c, f) { const g = Reflect.get(c, f) as unknown; if (f !== "findMany") return g; return (a: { take?: number }) => { if (坏.开 && a?.take === 2000) { 坏.次++; return Promise.reject(new Error("坏")); } return (g as (x: unknown) => unknown).call(c, a); }; } }); } }); return { ...m, prisma: p }; });
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));
vi.mock("@/lib/agent/paste-autofill", async (原) => ({ ...(await 原<object>()), 粘贴直写后续: async () => ({}) }));

import { 处理入站消息, 读草稿, 飞书写前确认键 } from "@/packs/feishu/lib/feishu-direct";
import { 读卡片态, 画卡 } from "@/packs/feishu/lib/feishu-card-flow";
import { 直写功能键 } from "@/lib/agent/direct-write";
import { 注入授权读取, 注入开关读取 } from "@/lib/capability";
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
/** 任意包内容（单条转发 / 多条聊天）：出卡指给 出给 */
async function 收包(包文: string, 出给: string) {
  const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `p${++序}`, senderExternalId: 号我, rawContent: 包事件, status: "pending" } });
  await 处理入站消息(行.id, {
    接口: { 取消息: async () => [], 取资源: async () => zipSync({ "聊天记录.txt": strToU8(包文) }) },
    识图: async () => null,
    出卡: async () => ({ 卡们: 卡们(出给) }),
    回执发: async () => {},
    卡: { 发卡: async () => "om_p", 更新卡: async () => {}, 暂存根: (await import("node:os")).tmpdir() + "/feishu-e2e-stage" },
  });
  return 行.id;
}
const 行 = (id: string) => prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } });
const 跟进数 = (customerId?: string) => prisma.followUp.count({ where: customerId ? { customerId } : {} });
const 收文字 = async (text: string, 出给: string) => {
  const raw = JSON.stringify({ event: { message: { message_id: "om_t", message_type: "text", content: JSON.stringify({ text }) } } });
  const r = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `t${++序}`, senderExternalId: 号我, rawContent: raw, status: "pending" } });
  await 处理入站消息(r.id, { 接口: { 取消息: async () => [], 取资源: async () => 聊("x") }, 识图: async () => null, 出卡: async () => ({ 卡们: 卡们(出给) }), 回执发: async () => {}, 卡: { 发卡: async () => "om_x", 更新卡: async () => {}, 暂存根: (await import("node:os")).tmpdir() + "/feishu-e2e-stage" } });
  return r.id;
};



import { 按昵称定客户 } from "@/packs/feishu/lib/feishu-who";
import { 以谁的身份 } from "@/lib/enterprise/visibility";

type 看果 = { 模式: string; 候选: string[]; 钮: string[]; 写: Record<string, number>; 状态: string };
/** 数库里各客户的跟进条数、卡的模式、卡上的按钮名（选人卡按候选个数出钮）、候选（按客户名回读） */
const 看 = async (行id: string, 们: Record<string, string>): Promise<看果> => {
  const r = await 行(行id);
  const 名 = (id: string) => Object.entries(们).find(([, v]) => v === id)?.[0] ?? "其他";
  const 写: Record<string, number> = {};
  for (const [k, v] of Object.entries(们)) 写[k] = await 跟进数(v);
  const d = 读草稿(r.draftJson);
  const 态 = 读卡片态(r.draftJson);
  const 候选 = (d?.候选 ?? []).map(名);
  const 钮 = 态 ? Object.keys(钮值们(画卡(态, 候选, null))) : [];
  return { 模式: 态?.模式 ?? "", 候选, 钮, 写, 状态: r.status };
};
const 人 = (customerId: string, name: string, phone: string | null = null) => prisma.contact.create({ data: { customerId, name, phone } });
const 确认们: [string, boolean][] = [["确认关", false], ["确认开", true]];
/** 候选卡：没写、出选人卡、候选最前是这几位（按顺序） */
const 要候选 = (r: 看果, 前: string[], 全: string[]) => {
  for (const k of 全) expect(r.写[k], "跟进数 " + k).toBe(0);
  expect(r.模式).toBe("选人");
  expect(r.候选.slice(0, 前.length)).toEqual(前);
  expect(r.钮.length).toBeGreaterThanOrEqual(前.length);
};
/** 确认卡：没写、出写前确认卡、候选只这一位 */
const 要确认卡 = (r: 看果, 谁: string, 全: string[]) => {
  for (const k of 全) expect(r.写[k], "跟进数 " + k).toBe(0);
  expect(r.模式).toBe("写前确认");
  expect(r.候选).toEqual([谁]);
  expect(r.钮.length).toBeGreaterThan(0);
};
/** 直写：只这一位 1 条、卡是已写入 */
const 要直写 = (r: 看果, 谁: string, 全: string[]) => {
  for (const k of 全) expect(r.写[k], "跟进数 " + k).toBe(k === 谁 ? 1 : 0);
  expect(r.状态).toBe("confirmed");
};

describe("飞书直写总闸：写入前确认开 / 关", () => {
  for (const [标, 开] of 确认们) {
    describe(标, () => {
      beforeEach(() => { 开关.set(飞书写前确认键, 开); });
      for (const [a, b, 乙也认] of [["Andres", "Andrés", false], ["李示例公司", "李 示例公司", true], ["Ольга", "ОЛЬГА", true]] as const) {
        it(`1 同名两位 ${a}/${b}：纯文字、微信包都出候选卡，两位最前`, async () => {
          const 甲 = await 客(a); const 乙 = await 客(b); const 们 = { 甲: 甲.id, 乙: 乙.id };
          要候选(await 看(await 收文字(`今天和 ${a} 聊了，六座报价九万八含安装`, 甲.id), 们), ["甲", "乙"], ["甲", "乙"]);
          要候选(await 看((await 收一条(a, 甲.id)).行id, 们), ["甲", "乙"], ["甲", "乙"]);
          if (乙也认) 要候选(await 看(await 收文字(`今天和 ${a} 聊了，六座报价九万八含安装`, 乙.id), 们), ["乙", "甲"], ["甲", "乙"]);
        });
      }
      it("1 昵称和两位都不全同：微信包出候选卡", async () => {
        const 甲 = await 客("李示例公司"); const 乙 = await 客("李 示例公司");
        要候选(await 看((await 收一条("李  示例 公司", 甲.id)).行id, { 甲: 甲.id, 乙: 乙.id }), ["甲", "乙"], ["甲", "乙"]);
      });
      it("1 对照：只有一位且写法相同，微信包和纯文字：开 = 确认卡，关 = 直写 1 条", async () => {
        const 甲 = await 客("李示例公司"); const 乙 = await 客("赵样本工厂"); const 们 = { 甲: 甲.id, 乙: 乙.id };
        for (const r of [await 看(await 收文字("今天和李示例公司聊了，六座报价九万八", 甲.id), 们), await 看((await 收一条("李示例公司", 甲.id)).行id, 们)]) {
          if (开) 要确认卡(r, "甲", ["甲", "乙"]);
          else { expect(r.写.乙).toBe(0); expect(r.状态).toBe("confirmed"); }
        }
        if (!开) expect(await 跟进数(甲.id)).toBe(2);
      });
      it("1 对照：同事名下、公海客户的确认卡照旧", async () => {
        const 同客 = await 客("同事某司", { salesOwnerId: 同事 }); const 海 = await 客("公海某司");
        await prisma.customerPool.create({ data: { customerId: 海.id, reason: "手动" } });
        const 们 = { 同: 同客.id, 海: 海.id };
        const 同文 = await 看(await 收文字("今天和同事某司聊了，六座报价九万八", 同客.id), 们);
        const 海文 = await 看(await 收文字("今天和公海某司聊了，六座报价九万八", 海.id), 们);
        const 海包 = await 看((await 收一条("公海某司", 海.id)).行id, 们);
        for (const r of [海文, 海包]) 要确认卡(r, "海", ["同", "海"]);
        expect(同文.写).toEqual({ 同: 0, 海: 0 });
        要确认卡(同文, "同", ["同", "海"]);
      });
      it("2 公司名 + 王经理（另一位也有王经理）：关 = 直写甲，开 = 甲的确认卡", async () => {
        const 甲 = await 客("李示例公司"); await 人(甲.id, "王经理"); const 乙 = await 客("赵样本工厂"); await 人(乙.id, "王经理");
        const r = await 看(await 收文字("今天和李示例公司王经理聊了，六座报价九万八", 甲.id), { 甲: 甲.id, 乙: 乙.id });
        if (开) 要确认卡(r, "甲", ["甲", "乙"]); else 要直写(r, "甲", ["甲", "乙"]);
      });
      for (const 称 of ["王先生", "王女士", "王小姐", "王厂长", "采购部"]) {
        it("2 公司名 + " + 称 + "（本人另一位客户的联系人）：关 = 直写甲，开 = 甲的确认卡", async () => {
          const 甲 = await 客("李示例公司"); const 乙 = await 客("赵样本工厂"); await 人(乙.id, 称);
          const r = await 看(await 收文字("今天和李示例公司" + 称 + "聊了，六座报价九万八", 甲.id), { 甲: 甲.id, 乙: 乙.id });
          if (开) 要确认卡(r, "甲", ["甲", "乙"]); else 要直写(r, "甲", ["甲", "乙"]);
        });
      }
      it("2 对照：联系人是三个字的真名，原文点了，仍算强名出候选", async () => {
        const 甲 = await 客("李示例公司"); const 乙 = await 客("赵样本工厂"); await 人(乙.id, "王建国");
        const r = await 看(await 收文字("今天和李示例公司王建国聊了，六座报价九万八", 甲.id), { 甲: 甲.id, 乙: 乙.id });
        要候选(r, ["甲", "乙"], ["甲", "乙"]);
      });
      it("3 纯文字里同时出现另一位本人客户的强名：出候选，AI 指的在前", async () => {
        const 甲 = await 客("李示例公司"); const 乙 = await 客("赵样本工厂"); const 们 = { 甲: 甲.id, 乙: 乙.id };
        const 文 = "李示例公司介绍了赵样本工厂，六座报价九万八给赵样本工厂";
        要候选(await 看(await 收文字(文, 甲.id), 们), ["甲", "乙"], ["甲", "乙"]);
        要候选(await 看(await 收文字(文, 乙.id), 们), ["乙", "甲"], ["甲", "乙"]);
      });
      it("6 单条转发包：AI 指乙、原文写甲公司名：出候选，乙在前、甲也列", async () => {
        const 甲 = await 客("李示例公司"); const 乙 = await 客("赵样本工厂"); await 人(乙.id, "王先生");
        要候选(await 看(await 收包("·今天和李示例公司王先生聊了，六座报价九万八含安装\n", 乙.id), { 甲: 甲.id, 乙: 乙.id }), ["乙", "甲"], ["甲", "乙"]);
      });
      it("6 多条包昵称不认识、正文点了另一家公司名：两位都列，AI 指的在前", async () => {
        const 甲 = await 客("李示例公司"); const 乙 = await 客("赵样本工厂"); await 人(乙.id, "王建国");
        const 文 = ["·路人甲", "2000年3月5日 09:05", "王建国说李示例公司也在看六座", "", "·becky", "2000年3月5日 09:06", "报价九万八含安装", ""].join("\n");
        要候选(await 看(await 收包(文, 乙.id), { 甲: 甲.id, 乙: 乙.id }), ["乙", "甲"], ["甲", "乙"]);
      });
      it("6 单条包只点一家：照旧那位的确认卡", async () => {
        const 甲 = await 客("李示例公司"); const 乙 = await 客("赵样本工厂"); await 人(乙.id, "王先生");
        const r = await 看(await 收包("·今天和李示例公司王先生聊了，六座报价九万八含安装\n", 甲.id), { 甲: 甲.id, 乙: 乙.id });
        要确认卡(r, "甲", ["甲", "乙"]); // 微信包里 AI 认的一律只出确认卡（开关无关）
      });
      it("6 系统按昵称定准的多条包里顺口提到另一家：照旧（开 = 确认卡，关 = 直写）", async () => {
        const 甲 = await 客("李示例公司"); const 乙 = await 客("赵样本工厂");
        const 文 = ["·李示例公司", "2000年3月5日 09:05", "上次赵样本工厂也问过六座", "", "·becky", "2000年3月5日 09:06", "报价九万八含安装", ""].join("\n");
        const r = await 看(await 收包(文, 甲.id), { 甲: 甲.id, 乙: 乙.id });
        if (开) 要确认卡(r, "甲", ["甲", "乙"]); else 要直写(r, "甲", ["甲", "乙"]);
      });
      it("3 名字互相包含按最长匹配：原文写长名、AI 认长名，不算两位", async () => {
        const 短 = await 客("张伟明"); const 长 = await 客("张伟明辉"); const 们 = { 短: 短.id, 长: 长.id };
        const r = await 看(await 收文字("今天和张伟明辉聊了，六座报价九万八", 长.id), 们);
        if (开) 要确认卡(r, "长", ["短", "长"]); else 要直写(r, "长", ["短", "长"]);
      });
      it("4 认客户自己返回多候选：宽松键同名的几位并到最前，不被包含类挤掉", async () => {
        const 甲 = await 客("Ольга"); const 们: Record<string, string> = { 甲: 甲.id };
        for (let i = 0; i < 5; i++) 们["含" + i] = (await 客("Ольга фирма" + i)).id;
        const 乙 = await 客("ОЛЬГА"); 们.乙 = 乙.id;
        const 全 = Object.keys(们);
        要候选(await 看(await 收文字("今天和 Ольга 聊了，六座报价九万八含安装", 甲.id), 们), ["甲", "乙"], 全);
        要候选(await 看((await 收一条("Ольга", 甲.id)).行id, 们), ["甲", "乙"], 全);
        要候选(await 看(await 收文字("今天和 Ольга 聊了，六座报价九万八含安装", 乙.id), 们), ["乙", "甲"], 全);
        要候选(await 看((await 收一条("Ольга", 乙.id)).行id, 们), ["乙", "甲"], 全);
      });
      it("5 有历史时靠系统姓名认出的我方昵称也查本人名下同名客户", async () => {
        const 甲 = await 客("泽德样例公司"); const 己名客 = await 客("BECKY"); const 丙 = await 客("历史样例一"); const 丁 = await 客("历史样例二");
        const 旧 = (客id: string, 对方: string) => prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `old${++序}`, senderExternalId: 号我, rawContent: "{}", status: "confirmed", customerId: 客id, followUpId: `fu${序}`, draftJson: JSON.stringify({ 卡片态: { 附: [], 条: [{ 谁: 对方, 时间: "", 类: "文字", 文: "a" }, { 谁: "becky", 时间: "", 类: "文字", 文: "b" }] } }) } });
        await 旧(丙.id, "历史样例一"); await 旧(丁.id, "历史样例二");
        const 们 = { 甲: 甲.id, 己: 己名客.id };
        const 定 = await 以谁的身份(我, () => 按昵称定客户({ 条: [{ 谁: "泽德样例公司", 时: "", 文: "x" }, { 谁: "becky", 时: "", 文: "y" }] as never, 我: { id: 我, name: "becky" }, 发送人号: 号我 }));
        expect(定.种).toBe("候选");
        要候选(await 看((await 收一条("泽德样例公司", 甲.id)).行id, 们), ["甲", "己"], ["甲", "己"]);
      });
    });
  }
});
