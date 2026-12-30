/**
 * 128 飞书复审后修（接 125）：必改 1 走到底查库 + 必改 2 选人卡别线公海 + 建议 3–7。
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

const 见到事件号: string[] = [];
vi.mock("@/packs/feishu/lib/feishu-card-action", async (原) => {
  const m = await 原<typeof import("@/packs/feishu/lib/feishu-card-action")>();
  return { ...m, 处理卡片回调: (事件: Record<string, unknown>, ...余: unknown[]) => { 见到事件号.push(String((事件.header as { event_id?: string } | undefined)?.event_id ?? "")); return (m.处理卡片回调 as (...a: unknown[]) => ReturnType<typeof m.处理卡片回调>)(事件, ...余); } };
});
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

import { 按昵称定客户, 规整昵称, 严格键 } from "@/packs/feishu/lib/feishu-who";
import { 候选按钮文们 } from "../src/lib/enterprise/customer-candidate-label";
import { 以谁的身份 } from "../src/lib/enterprise/visibility";
const 定 = (名们: string[], 号 = "", 我名 = "becky") => 以谁的身份(我, () => 按昵称定客户({ 条: 名们.map((x) => ({ 谁: x, 时间: "", 类: "文字", 文: "x" })) as never, 我: { id: 我, name: 我名 }, 发送人号: 号 }));
const 裸 = (name: string, x: object = {}) => prisma.customer.create({ data: { name, phone: "", salesOwnerId: 我, ...x } });

describe("必改 1：同名只差写法的两位，不许直写到其中一位（走到底查库）", () => {
  const 组: [string, string, string, string][] = [
    ["俄文大小写", "Ольга", "ольга", "Ольга"],
    ["带重音大小写", "Élodie", "élodie", "Élodie"],
    ["全角半角", "ＡＢＣ示例", "ABC示例", "ＡＢＣ示例"],
    ["空格不同", "李\u3000示例", "李 示例", "李\u3000示例"],
  ];
  for (const [名, 甲名, 乙名, 昵称] of 组) {
    it(`${名}：库里两位（${名}），对方昵称等于其中一位 → 谁都不写，出确认卡，0 条`, async () => {
      const a = await 客(甲名);
      const b = await 客(乙名);
      const { 行id } = await 收一条(昵称, a.id);
      expect(await 跟进数(a.id)).toBe(0);
      expect(await 跟进数(b.id)).toBe(0);
      expect(await 跟进数()).toBe(0);
      const 草 = 读草稿((await 行(行id)).draftJson);
      expect(new Set(草?.候选 ?? [])).toEqual(new Set([a.id, b.id]));
    });
  }
  it("只有一位带重音的客户：昵称重音字母大小写不同（é / É，非英文大小写）→ 只出确认卡 0 条，候选就是这位；只差英文字母大小写 → 直写到这位 1 条", async () => {
    const a = await 客("Élodie Marchand");
    const { 行id } = await 收一条("élodie marchand", a.id);
    expect(await 跟进数()).toBe(0);
    expect(读草稿((await 行(行id)).draftJson)?.候选).toEqual([a.id]);
    await 收一条("ÉLODIE MARCHAND", a.id);
    expect(await 跟进数(a.id)).toBe(1);
  });
  it("只差英文大小写、表情、首尾空白：照旧直写 1 条", async () => {
    const a = await 客("Dario Quinn");
    await 收一条("  dario QUINN🌸 ", a.id);
    expect(await 跟进数(a.id)).toBe(1);
  });
  it("定客户一步：昵称俄文大写、库里只有小写那位 → 候选里有这位、不是唯一", async () => {
    const a = await 裸("ольга");
    const r = await 定(["ОЛЬГА", "becky"]);
    expect(r.种).toBe("候选");
    expect(r.种 === "候选" && r.候选).toEqual([a.id]);
  });
  it("严格键：只放过表情 / 零宽 / 肤色 / 国旗 / 首尾空白 / 英文大小写", () => {
    expect(严格键("  Mira🌸 Volkov👍🏻🇨🇳\u200B ")).toBe("mira volkov");
    expect(严格键("Élodie")).not.toBe(严格键("élodie"));
    expect(严格键("ＡＢＣ")).not.toBe(严格键("ABC"));
    expect(严格键("a  b")).not.toBe(严格键("a b"));
    expect(规整昵称("张\u200B伟👍🏻🇨🇳")).toBe("张伟");
  });
});

describe("建议 4/5/6", () => {
  it("4 对方人数按昵称原样数：「张伟」和「张伟🌸」算两个人，不直写", async () => {
    const a = await 裸("张伟");
    const r = await 定(["张伟", "张伟🌸", "becky"]);
    expect(r.种).toBe("候选");
    expect(r.种 === "候选" && r.候选).toEqual([a.id]);
    const 一人 = await 定(["张伟🌸", "张伟🌸", "becky"]);
    expect(一人.种).toBe("唯一");
  });
  it("5 对方昵称近似我的系统姓名、另一昵称撞上客户联系人：两个都可能是我，不给唯一", async () => {
    const c = await 裸("远山示例公司", { contacts: { create: [{ name: "小林同学" }] } });
    const r = await 定(["Becky🌸", "小林同学"]);
    expect(r.种).toBe("候选");
    expect(r.种 === "候选" && r.候选).toEqual([c.id]);
    // 昵称与系统姓名完全相同（没有近似）：仍当我，另一位照旧可定
    expect((await 定(["becky", "小林同学"])).种).toBe("唯一");
  });
  it("6 昵称带号码：去掉号码的名字也拿去查，只作候选，不当唯一", async () => {
    const a = await 裸("贺南舟");
    const r = await 定(["贺南舟 13900008888", "becky"]);
    expect(r.种).toBe("候选");
    expect(r.种 === "候选" && r.候选).toEqual([a.id]);
  });
});

describe("建议 3：旧版点击去重号用小写签名", () => {
  it("大写签名重放：不产生新的去重号（事件们只有一个），库里仍 1 条", async () => {
    开关.set(飞书写前确认键, true);
    const c = await 客("贺南舟");
    const { 行id, 消息号 } = await 收一条("贺南舟", c.id);
    const v = await 钮值(行id, "write");
    const 甲 = 旧版请求(消息号, v);
    const 文 = await 甲.clone().text();
    const 大 = new Headers(甲.headers);
    大.set("x-lark-signature", 大.get("x-lark-signature")!.toUpperCase());
    expect((await POST(甲)).status).toBe(200);
    await 等通知推完();
    expect((await POST(new NextRequest(甲.url, { method: "POST", headers: 大, body: 文 }))).status).toBe(200);
    await 等通知推完();
    const 号们 = 见到事件号.filter((x) => x.startsWith("legacy-"));
    expect(号们.length).toBe(2);
    expect(号们[1]).toBe(号们[0]);
    expect(await 跟进数(c.id)).toBe(1);
  });
});

describe("必改 2：选人卡按钮不露别线公海客户的编号 / 负责人 / 跟进日", () => {
  it("公海按线开着：别线公海 → 只回客户名；本线 / 不在公海 → 照旧带编号", async () => {
    const { 公海按线开关key } = await import("../src/lib/enterprise/pool-by-line-switch");
    await setSetting(公海按线开关key, true);
    await setSetting("business", { projectMode: true });
    await setSetting((await import("../src/lib/enterprise/rules")).规则.按组织看客户.key, true);
    invalidateSettingsCache();
    await prisma.entMember.updateMany({ where: { userId: 我 }, data: { line: "内贸" } });
    await prisma.entMember.updateMany({ where: { userId: 同事 }, data: { line: "外贸" } });
    忘掉企业版范围();
    const 别 = await 裸("岚川示例公司", { salesOwnerId: 同事, bizLine: "外贸", customerNo: 41 });
    await prisma.followUp.create({ data: { customerId: 别.id, ownerId: 同事, type: "WECHAT", title: "", content: "x" } as never });
    await prisma.customerPool.create({ data: { customerId: 别.id } });
    const 本 = await 裸("岚川示例本线", { customerNo: 42 });
    const 长别 = await 裸("岚川示例国际贸易集团有限责任公司华东区域总部第二分公司筹备办公室联络处临时工作组", { salesOwnerId: 同事, bizLine: "外贸", customerNo: 43 });
    await prisma.customerPool.create({ data: { customerId: 长别.id } });
    const 长文 = (await 以谁的身份(我, () => 候选按钮文们([长别.id], { id: 我, role: "SALES" })))[0];
    expect([...长文].length).toBeLessThanOrEqual(34);
    expect(长文, 长文).toMatch(/…$/);
    expect(长文).not.toContain("NO.");
    const 文们 = await 以谁的身份(我, () => 候选按钮文们([别.id, 本.id], { id: 我, role: "SALES" }));
    expect(文们[0]).toBe("岚川示例公司");
    expect(文们[1]).toContain("NO.00042");
    // me 现在必填（类型检查保证）；不再有「没给 me」的旧路径
  });
});

describe("131：疑我只看严格键", () => {
  it("昵称只和系统姓名差英文大小写：仍认作我方，对方唯一的客户直写（唯一）", async () => {
    await 裸("张伟明");
    expect((await 定(["张伟明", "becky"], "", "Becky")).种).toBe("唯一");
    expect((await 定(["张伟明", "BECKY"], "", "becky")).种).toBe("唯一");
  });
  it("昵称和系统姓名差的不只是大小写（多一个字）：不当成我方，不给唯一", async () => {
    await 裸("张伟明");
    expect((await 定(["张伟明", "becky 王"], "", "becky")).种).not.toBe("唯一");
  });
});
