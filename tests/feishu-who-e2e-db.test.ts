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
/** 撤销只认写入后 10 分钟内：把假钟拨到这条跟进写入后 1 秒（取自库里的写入时刻，不读真实今天） */
const 拨到写后 = async (customerId: string) => {
  const f = await prisma.followUp.findFirstOrThrow({ where: { customerId }, orderBy: { createdAt: "desc" } });
  vi.setSystemTime(new Date(f.createdAt.getTime() + 1000));
};
const 旧版签名 = (ts: string, nonce: string, body: string) => createHash("sha1").update(ts + nonce + VT + body).digest("hex");
const 旧版请求 = (消息号: string, 值: string | Record<string, unknown>) => {
  const body = JSON.stringify({ open_id: 号我, open_message_id: 消息号, open_chat_id: "oc_x", tenant_key: "tk", token: "c-card-update-token", action: { value: typeof 值 === "string" ? { act: 值 } : 值, tag: "button" } });
  const ts = String(Math.floor(Date.now() / 1000));
  const nonce = `n${++序}`;
  return new NextRequest("https://crm.example.test/api/feishu/events", {
    method: "POST",
    headers: new Headers({ "content-type": "application/json", "x-lark-request-timestamp": ts, "x-lark-request-nonce": nonce, "x-lark-signature": 旧版签名(ts, nonce, body) }),
    body,
  });
};

describe("查库：系统定出直写", () => {
  it("系统定出、本人负责、不在公海：直写 1 条，行转已写入、记着是哪条跟进", async () => {
    const c = await 客("贺南舟");
    const { 行id } = await 收一条("贺南舟", c.id);
    expect(await 跟进数()).toBe(1);
    expect(await 跟进数(c.id)).toBe(1);
    const r = await 行(行id);
    expect(r.status).toBe("confirmed");
    expect(r.customerId).toBe(c.id);
    expect(r.followUpId).toBeTruthy();
  });
  it("撤销后：跟进不在了（或标删除），行不再是已写入态；再点撤销不报错也不多删", async () => {
    const c = await 客("贺南舟");
    const { 行id, 消息号 } = await 收一条("贺南舟", c.id);
    expect(await 跟进数(c.id)).toBe(1);
    const 前 = await 行(行id);
    expect(读卡片态(前.draftJson)?.模式).toBe("已写入");
    expect(前.status).toBe("confirmed");
    await 拨到写后(c.id);
    await 跑点击(点(消息号, "undo", "ev_undo_1"));
    const 剩 = await prisma.followUp.findMany({ where: { customerId: c.id } });
    expect(剩.filter((f) => !(f as { deletedAt?: Date | null }).deletedAt)).toHaveLength(0);
    const 后 = await 行(行id);
    expect(后.status).toBe("discarded");
    await 跑点击(点(消息号, "undo", "ev_undo_2"));
    expect((await prisma.followUp.findMany({ where: { customerId: c.id } })).filter((f) => !(f as { deletedAt?: Date | null }).deletedAt)).toHaveLength(0);
  });
});

describe("查库：确认卡点击", () => {
  it("写前确认开着出确认卡，没点之前 0 条；点一下 1 条；再点（重投）仍 1 条", async () => {
    开关.set(飞书写前确认键, true);
    const c = await 客("贺南舟");
    const { 行id, 消息号 } = await 收一条("贺南舟", c.id);
    expect(await 跟进数()).toBe(0);
    const 态 = 读卡片态((await 行(行id)).draftJson);
    expect(态?.模式).toBe("写前确认");
    expect(态?.消息号).toBe(消息号);
    const 写值 = await 钮值(行id, "write");
    await 跑点击(点(消息号, 写值, "ev_w_1"));
    expect(await 跟进数(c.id)).toBe(1);
    expect((await 行(行id)).status).toBe("confirmed");
    await 跑点击(点(消息号, 写值, "ev_w_1")); // 同一事件重投
    await 跑点击(点(消息号, 写值, "ev_w_2")); // 再点一次
    expect(await 跟进数(c.id)).toBe(1);
  });
  it("称呼型昵称（王总）：不直写，出选人卡且候选就是这位；点这位才写 1 条", async () => {
    const c = await 客("远山示例公司", { contacts: { create: [{ name: "王总" }] } });
    const { 行id, 消息号 } = await 收一条("王总", c.id);
    expect(await 跟进数()).toBe(0);
    expect(读草稿((await 行(行id)).draftJson)?.候选).toEqual([c.id]);
    await 跑点击(点(消息号, await 钮值(行id, "pick0"), "ev_p_1"));
    expect(await 跟进数(c.id)).toBe(1);
  });
  it("点之前客户被转给同事：点了不写，0 条", async () => {
    开关.set(飞书写前确认键, true);
    const c = await 客("贺南舟");
    const { 行id, 消息号 } = await 收一条("贺南舟", c.id);
    expect(await 跟进数()).toBe(0);
    const 写值 = await 钮值(行id, "write");
    // 企业版「按组织看客户」开着（现场都开）：转走之后这位销售看不到、也写不了这位客户
    await setSetting((await import("@/lib/enterprise/rules")).规则.按组织看客户.key, true);
    invalidateSettingsCache();
    await prisma.customer.update({ where: { id: c.id }, data: { salesOwnerId: 同事 } });
    忘掉企业版范围();
    await 跑点击(点(消息号, 写值, "ev_w_9"));
    expect(await 跟进数()).toBe(0);
  });
});

describe("查库：旧版 40 位签名点击（走真路由）", () => {
  it("旧版点击写入 1 条；整份重投（同签名同 body）仍 1 条；点后撤销成功", async () => {
    开关.set(飞书写前确认键, true);
    const c = await 客("贺南舟");
    const { 行id, 消息号 } = await 收一条("贺南舟", c.id);
    expect(await 跟进数()).toBe(0);
    const 请求 = 旧版请求(消息号, await 钮值(行id, "write"));
    const 重投 = new NextRequest(请求.url, { method: "POST", headers: 请求.headers, body: await 请求.clone().text() });
    const r1 = await POST(请求);
    expect(r1.status).toBe(200);
    await 等通知推完();
    expect(await 跟进数(c.id)).toBe(1);
    const r2 = await POST(重投);
    expect(r2.status).toBe(200);
    await 等通知推完();
    expect(await 跟进数(c.id)).toBe(1);
    await 拨到写后(c.id);
    const r3 = await POST(旧版请求(消息号, "undo"));
    expect(r3.status).toBe(200);
    await 等通知推完();
    expect((await prisma.followUp.findMany({ where: { customerId: c.id } })).filter((f) => !(f as { deletedAt?: Date | null }).deletedAt)).toHaveLength(0);
  });
});

describe("不是这位 / 人太多的卡面", () => {
  it("「不是这位」：带空格的外文名走同一套候选，刚否掉的这位不再出现，名字相近的另一位出现", async () => {
    const a = await 客("Mira Volkov");
    const b = await 客("Mira Volkova");
    开关.set(飞书写前确认键, true);
    const { 行id, 消息号 } = await 收一条("Mira Volkov", a.id);
    expect(读草稿((await 行(行id)).draftJson)?.候选).toEqual([a.id]);
    await 跑点击(点(消息号, "notthis", "ev_nt_1"));
    const 候 = 读草稿((await 行(行id)).draftJson)?.候选 ?? [];
    expect(候).toContain(b.id);
    expect(候).not.toContain(a.id);
    expect(await 跟进数()).toBe(0);
  });
  it("聊天里超过 5 个昵称：不查库、不直写，卡面说清是人太多、请自己搜索挑", async () => {
    const 名们 = ["群友一号", "群友二号", "群友三号", "群友四号", "群友五号", "群友六号"];
    const c = await 客("群友一号");
    const 文 = 名们.flatMap((n, i) => [`·${n}`, `2000年3月5日 09:0${i}`, "好的", ""]).concat(["·becky", "2000年3月5日 09:09", "周三碰一下", ""]).join("\n");
    const 行0 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `e2e${++序}`, senderExternalId: 号我, rawContent: 包事件, status: "pending" } });
    const 发们: { body?: { elements?: unknown[] } }[] = [];
    await 处理入站消息(行0.id, {
      接口: { 取消息: async () => [], 取资源: async () => zipSync({ "聊天记录.txt": strToU8(文) }) },
      识图: async () => null,
      出卡: async () => ({ 卡们: 卡们(c.id) }),
      回执发: async () => {},
      卡: { 发卡: async (_o, 卡) => { 发们.push(卡 as never); return "om_many"; }, 更新卡: async () => {}, 暂存根: (await import("node:os")).tmpdir() + "/feishu-e2e-stage" },
    });
    expect(await 跟进数()).toBe(0);
    const 草 = 读草稿((await 行(行0.id)).draftJson);
    expect((草?.候选 ?? []).length).toBeLessThanOrEqual(1);
    expect(草?.原因).toContain("人太多");
    expect(草?.原因).toContain("自己");
    expect(JSON.stringify(发们)).toContain("人太多");
  });
});

/** 131：昵称和甲原样相等、乙只差写法：粗筛查不到乙也不许把甲当唯一直写（直写前按宽松键数本人名下的客户） */
describe("查库：写法只差一点的两位，两个方向都不直写", () => {
  const 重 = "Andrés";
  const 组: [string, string, string][] = [
    ["俄文 小写 / 大写", "ольга", "Ольга"],
    ["俄文 首字母大写 / 全大写", "Ольга", "ОЛЬГА"],
    ["重音 小写 / 大写", "élodie", "Élodie"],
    ["半角 / 全角", "ABC示例", "ＡＢＣ示例"],
    ["半角空格 / 全角空格", "李 示例", "李　示例"],
    ["单空格 / 双空格", "Mira Volkov", "Mira  Volkov"],
    ["NFC / NFD", 重, 重.normalize("NFD")],
    ["有无零宽字符", "张伟明", "张​伟明"],
    ["中间带表情", "张伟明", "张🌸伟明"],
    ["有无重音", "Andres", 重],
    ["有无空格", "李示例", "李 示例"],
  ];
  for (const [名, 甲写法, 乙写法] of 组) {
    for (const [向, 昵称] of [["昵称 = 甲", 甲写法], ["昵称 = 乙", 乙写法]] as const) {
      it(`${名}｜${向}：跟进 0 条，候选含两位`, async () => {
        const 甲 = await 客(甲写法);
        const 乙 = await 客(乙写法);
        const { 行id } = await 收一条(昵称, 甲.id);
        expect(await 跟进数()).toBe(0);
        const 候选 = 读草稿((await 行(行id)).draftJson)?.候选 ?? [];
        expect(候选).toContain(甲.id);
        expect(候选).toContain(乙.id);
      });
    }
  }
  it("对照：只有一位、写法完全相同：照旧直写", async () => {
    const 甲 = await 客("Ольга");
    await 收一条("Ольга", 甲.id);
    expect(await 跟进数(甲.id)).toBe(1);
  });
  it("对照：同一位客户的客户名和联系人名都命中：照旧直写 1 条", async () => {
    const 甲 = await 客("Ольга");
    await prisma.contact.create({ data: { customerId: 甲.id, name: "ольга" } });
    await 收一条("Ольга", 甲.id);
    expect(await 跟进数(甲.id)).toBe(1);
  });
  it("对照：另一位近似写法的是同事的客户：照旧直写本人这位（现状）", async () => {
    const 甲 = await 客("Ольга");
    await prisma.customer.create({ data: { name: "ОЛЬГА", phone: "", salesOwnerId: 同事 } });
    await 收一条("Ольга", 甲.id);
    expect(await 跟进数(甲.id)).toBe(1);
  });
  it("对照：另一位近似写法的在公海：照旧直写本人这位（现状）", async () => {
    const 甲 = await 客("Ольга");
    const 海 = await 客("ОЛЬГА");
    await prisma.customerPool.create({ data: { customerId: 海.id } });
    await 收一条("Ольга", 甲.id);
    expect(await 跟进数(甲.id)).toBe(1);
  });
});
