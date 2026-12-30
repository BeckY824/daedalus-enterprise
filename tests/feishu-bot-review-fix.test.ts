/**
 * T-0391 审后修：配了乙时页面和页上动作不外呼飞书（行上 draftJson 记成员id）、真查总时限与重试、合并转发人名、警告日志。
 * 假飞书、编造数据；时钟固定注入，不依赖今天。
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => 开关.get("feishu-inbound") === true }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));
vi.mock("@/lib/agent/paste-autofill", async (原) => ({ ...(await 原<object>()), 粘贴直写后续: async () => ({}) }));

import { 认发送人, 真查, 读行成员id, 读行甲号, 清认人缓存 } from "@/packs/feishu/lib/feishu-identity";
import { 清飞书推送令牌 } from "@/packs/feishu/lib/feishu-push";
import { 待确认列表, 处理入站, 挑客户写入 } from "@/packs/feishu/lib/feishu-inbox";
import { 处理入站消息 } from "@/packs/feishu/lib/feishu-direct";
import { 处理卡片回调 } from "@/packs/feishu/lib/feishu-card-action";
import { 抢忙详, 放忙, 存态, 初始态, 读卡片态, 挂附件并转已写入 } from "@/packs/feishu/lib/feishu-card-flow";
import { 清回执记录 } from "@/packs/feishu/lib/feishu-receipt";
import { 直写功能键 } from "@/lib/agent/direct-write";
import type { Proposal } from "@/lib/agent/proposals";
import type { SessionUser } from "@/lib/auth";
import type { 飞书子消息 } from "@/packs/feishu/lib/feishu-extract";

const T0 = 1_800_000_000_000;
const 乙号 = "ou_bot_side_1";
const 联 = "on_union_1";
const 甲号 = "ou_jia_1";
let seq = 0;
let 我: SessionUser;
let 我id = "";
let 联系次数 = 0; // 通讯录查询次数
let 令牌次数 = 0;

const 事件原文 = (text: string, union: string | null = 联, 乙open = 乙号, mid = `om_${++seq}`) =>
  JSON.stringify({ header: { app_id: "cli_bot" }, event: { sender: { sender_id: { open_id: 乙open, ...(union ? { union_id: union } : {}) } }, message: { message_id: mid, message_type: "text", content: JSON.stringify({ text }) } } });
const 合并转发事件 = (乙open = 乙号) =>
  JSON.stringify({ header: { app_id: "cli_bot" }, event: { sender: { sender_id: { open_id: 乙open, union_id: 联 } }, message: { message_id: "om_fwd", message_type: "merge_forward", content: "{}" } } });

const 假飞书 = () =>
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.includes("tenant_access_token")) {
      令牌次数++;
      return new Response(JSON.stringify({ code: 0, tenant_access_token: "t", expire: 7200 }), { status: 200 });
    }
    if (/contact\/v3\/users\//.test(url)) {
      联系次数++;
      return new Response(JSON.stringify({ code: 0, data: { user: { open_id: 甲号 } } }), { status: 200 });
    }
    throw new Error("禁止访问真实飞书");
  }));
const 配乙 = () => {
  vi.stubEnv("ENT_FEISHU_BOT_APP_ID", "cli_bot");
  vi.stubEnv("ENT_FEISHU_BOT_APP_SECRET", "bot_secret_fake");
  vi.stubEnv("ENT_FEISHU_BOT_ENCRYPT_KEY", "bot_key_fake_0123456789");
  vi.stubEnv("ENT_FEISHU_APP_ID", "cli_jia");
  vi.stubEnv("ENT_FEISHU_APP_SECRET", "jia_secret");
};
const 落 = (sender: string, rawContent: string, 成员id?: string, status = "draft", 额外: Record<string, unknown> = {}) =>
  prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `rf${++seq}`, senderExternalId: sender, rawContent, status, draftJson: JSON.stringify({ 文: "原文", 卡: null, 候选: [], 原因: "x", ...(成员id ? { 成员id, 成员甲号: 甲号 } : {}), ...额外 }) } });
const 建人 = (n: string, extra: Record<string, unknown> = {}) => prisma.user.create({ data: { email: n, name: n, title: "销售", role: "SALES", password: "x", ...extra } });
const 卡 = (customerId: string): Proposal => ({ id: "c1", kind: "add_followup", customerId, customerName: "x", type: "WECHAT", title: "", content: "聊了报价", occurredAt: "", reason: "r" }) as unknown as Proposal;

beforeEach(async () => {
  await resetDb();
  开关.clear();
  开关.set("feishu-inbound", true);
  开关.set(直写功能键, true);
  清认人缓存();
  清飞书推送令牌();
  清回执记录();
  联系次数 = 0;
  令牌次数 = 0;
  for (const k of ["APP_ID", "APP_SECRET", "ENCRYPT_KEY", "VERIFICATION_TOKEN"]) vi.stubEnv(`ENT_FEISHU_BOT_${k}`, "");
  vi.stubEnv("ENT_FEISHU_APP_ID", "");
  vi.stubEnv("ENT_FEISHU_APP_SECRET", "");
  const u = await prisma.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: 甲号 } });
  我id = u.id;
  我 = { id: u.id, name: u.name, email: u.email, role: "SALES", title: "", avatar: null } as SessionUser;
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
afterAll(() => prisma.$disconnect());

describe("必改 1：页面和页上动作不外呼飞书，按行上成员id判", () => {
  it("30 个发送号：开页、忽略、挑客户写入外呼 0 次", async () => {
    配乙(); 假飞书();
    const 客户 = await prisma.customer.create({ data: { name: "星河贸易有限公司", phone: "", salesOwnerId: 我id } });
    const 别人 = await 建人("别人", { feishuOpenId: "ou_jia_other" });
    const 我的 = [];
    for (let i = 0; i < 30; i++) 我的.push(await 落(`ou_bot_${i}`, 事件原文("x", `on_${i}`, `ou_bot_${i}`), i % 2 ? 我id : 别人.id));
    const 列 = await 待确认列表(我);
    expect(列.length).toBe(15);
    const 忽略 = 我的.find((r) => 读行成员id(r.draftJson) === 我id)!;
    expect(await 处理入站(我, 忽略.id, "忽略")).toEqual({ ok: true });
    const 挑 = 我的.filter((r) => 读行成员id(r.draftJson) === 我id)[1];
    const r = await 挑客户写入(我, 挑.id, 客户.id, async () => ({ ok: true, message: "已记", 撤销: { kind: "add_followup", customerId: 客户.id, id: "fu1" } }));
    expect(r).toMatchObject({ ok: true });
    // 别人的行：忽略 / 挑客户都拒
    const 别行 = 我的.find((x) => 读行成员id(x.draftJson) === 别人.id)!;
    expect(await 处理入站(我, 别行.id, "忽略")).toMatchObject({ ok: false });
    expect(await 挑客户写入(我, 别行.id, 客户.id)).toMatchObject({ ok: false });
    expect(联系次数).toBe(0);
    expect(令牌次数).toBe(0);
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
  });
  it("206 个发送号：别人的行再多（更新）也不挤掉本人的；本人最老的一行仍能被处理", async () => {
    配乙(); 假飞书();
    const 别人 = await 建人("别人2");
    const 旧 = new Date(1_700_000_000_000);
    const 新 = new Date(1_700_100_000_000);
    const 数据 = (标: string, 成员: string, i: number, t: Date) => ({ channel: "feishu", externalMessageId: `m${标}${i}`, senderExternalId: `ou_bot_${标}_${i}`, rawContent: "{}", status: "draft", receivedAt: t, draftJson: JSON.stringify({ 文: "原", 卡: null, 候选: [], 原因: "x", 成员id: 成员, 成员甲号: 成员 === 我id ? 甲号 : "ou_jia_other" }) });
    await prisma.inboundCommunicationIngest.createMany({ data: Array.from({ length: 206 }, (_, i) => 数据("o", 别人.id, i, 新)) });
    await prisma.inboundCommunicationIngest.createMany({ data: Array.from({ length: 206 }, (_, i) => 数据("m", 我id, i, new Date(旧.getTime() + i))) });
    const 列 = await 待确认列表(我);
    expect(列.length).toBe(200); // 列表上限，全是本人的
    const 最老 = await prisma.inboundCommunicationIngest.findFirstOrThrow({ where: { senderExternalId: "ou_bot_m_0" } });
    expect(await 处理入站(我, 最老.id, "忽略")).toEqual({ ok: true });
    expect(联系次数 + 令牌次数).toBe(0);
  });
  it("别人的消息正文里出现我的 id 或 @ 我：我看不到那行，也动不了", async () => {
    配乙(); 假飞书();
    const 别人 = await 建人("别人3");
    const 正文 = `@becky ${JSON.stringify({ 成员id: 我id })} "成员id":"${我id}" ${我id}`;
    const 行 = await 落("ou_bot_x", 事件原文(正文), 别人.id, "draft", { 备注: `"成员id":"${我id}"`, 文: 正文 });
    expect((await 待确认列表(我)).map((x) => x.id)).not.toContain(行.id);
    expect(await 处理入站(我, 行.id, "忽略")).toMatchObject({ ok: false });
    expect(联系次数).toBe(0);
  });
  it("没记成员id 的行：本人看不到、也不会被当成自己的", async () => {
    配乙(); 假飞书();
    const a = await 落("ou_bot_n1", 事件原文("x"));
    expect((await 待确认列表(我)).map((x) => x.id)).not.toContain(a.id);
  });
  it("draftJson 经出卡、更新、忙锁、转已写入、忽略之后成员id 仍在；卡片点击不外呼", async () => {
    配乙(); 假飞书();
    开关.set("home-paste-confirm-first", true);
    const 根 = fs.mkdtempSync(path.join(os.tmpdir(), "fbrf-"));
    await prisma.customer.create({ data: { name: "星河贸易有限公司", phone: "", salesOwnerId: 我id } });
    const 客户 = await prisma.customer.findFirstOrThrow();
    const 行 = await 落(乙号, 事件原文("星河贸易有限公司的王总聊了报价"), undefined, "pending");
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { draftJson: null } });
    const 更新们: string[] = [];
    const r = await 处理入站消息(行.id, { 出卡: async () => ({ 卡们: [卡(客户.id)] }), 卡: { 发卡: async () => "om_card_1", 更新卡: async (m) => void 更新们.push(m), 暂存根: 根, 现在: () => T0 } });
    expect(r.结果).toBe("待挑");
    const 读 = async () => (await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } })).draftJson;
    expect([读行成员id(await 读()), 读行甲号(await 读())]).toEqual([我id, 甲号]); // 出卡（发卡并记 / 存态）之后
    expect(读卡片态(await 读())?.消息号).toBe("om_card_1");
    联系次数 = 0; 令牌次数 = 0;
    // 更新：卡片点击「不是这位」走更新 draftJson
    const 回调 = { header: { event_id: "ev1", event_type: "card.action.trigger" }, event: { operator: { open_id: 乙号, union_id: 联 }, action: { value: { act: "notthis" }, tag: "button" }, context: { open_message_id: "om_card_1" } } };
    const c = await 处理卡片回调(回调, { 现在: () => T0, 更新卡: async () => {}, 搜昵称: async () => [] });
    await c.后台;
    expect([读行成员id(await 读()), 读行甲号(await 读())]).toEqual([我id, 甲号]);
    expect(联系次数 + 令牌次数).toBe(0);
    // 忙锁
    const 抢 = await 抢忙详(行.id, T0 + 1, "ev2");
    expect(抢.ok).toBe(true);
    expect([读行成员id(await 读()), 读行甲号(await 读())]).toEqual([我id, 甲号]);
    if (抢.ok) await 放忙(行.id, 抢.抢.态);
    expect([读行成员id(await 读()), 读行甲号(await 读())]).toEqual([我id, 甲号]);
    // 转已写入
    const 态 = 读卡片态(await 读())!;
    await 挂附件并转已写入(行.id, 我, { ...态, 附: [] }, "fu_x", null, { 暂存根: 根, 现在: () => T0 }).catch(() => undefined);
    await 存态(行.id, { ...初始态({ 模式: "已写入", 客户名: "x", 要点: "y", 附: [], 待办卡: [] }), 消息号: "om_card_1" });
    expect([读行成员id(await 读()), 读行甲号(await 读())]).toEqual([我id, 甲号]);
    // 忽略
    expect(await 处理入站(我, 行.id, "忽略")).toEqual({ ok: true });
    expect([读行成员id(await 读()), 读行甲号(await 读())]).toEqual([我id, 甲号]);
  });
  it("出错落草稿（fallback）也带着成员id", async () => {
    配乙(); 假飞书();
    const 行 = await 落(乙号, 事件原文("没客户名的话"), undefined, "pending");
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { draftJson: null } });
    await 处理入站消息(行.id, { 出卡: async () => { throw new Error("炸"); }, 卡: { 不发卡: true } });
    const 后 = await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } });
    expect(后.status).toBe("draft");
    expect([读行成员id(后.draftJson), 读行甲号(后.draftJson)]).toEqual([我id, 甲号]);
  });
});

describe("必改 1：卡片点击先比乙 open_id，再按行上成员id查库，不等飞书", () => {
  const 回调 = (消息号: string, 谁: string) => ({ header: { event_id: `ev${++seq}`, event_type: "card.action.trigger" }, event: { operator: { open_id: 谁, union_id: 联 }, action: { value: { act: "notthis" }, tag: "button" }, context: { open_message_id: 消息号 } } });
  async function 带卡行(成员: string | undefined) {
    const 行 = await 落(乙号, 事件原文("x"), 成员);
    const 消息号 = `om_c${行.id}`;
    await 存态(行.id, { ...初始态({ 模式: "写前确认", 客户名: "星河", 要点: "x", 附: [], 待办卡: [] }), 消息号 });
    return { 行, 消息号 };
  }
  it("在职且绑定还在：通过（0 次飞书请求）；解绑 / 停用：立刻不认；别人 open_id：不是你的", async () => {
    配乙(); 假飞书();
    const { 消息号 } = await 带卡行(我id);
    const 依 = { 现在: () => T0, 更新卡: async () => {}, 搜昵称: async () => [] };
    expect((await 处理卡片回调(回调(消息号, "ou_x"), 依)).响应.toast.content).toContain("不是你的");
    const ok = await 处理卡片回调(回调(消息号, 乙号), 依);
    await ok.后台;
    expect(ok.响应.toast.content).not.toContain("没有绑定");
    expect(ok.响应.toast.content).not.toContain("暂时没能确认");
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
    await prisma.user.update({ where: { id: 我id }, data: { feishuOpenId: null } });
    expect((await 处理卡片回调(回调(消息号, 乙号), { ...依, 现在: () => T0 + 1 })).响应.toast.content).toContain("没有绑定");
    await prisma.user.update({ where: { id: 我id }, data: { feishuOpenId: 甲号, active: false } });
    expect((await 处理卡片回调(回调(消息号, 乙号), { ...依, 现在: () => T0 + 2 })).响应.toast.content).toContain("没有绑定");
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
  });
});

describe("必改 2：真查总时限", () => {
  const 令牌挂住 = () => vi.stubGlobal("fetch", vi.fn((url: string) => (url.includes("tenant_access_token") ? new Promise<Response>(() => {}) : Promise.reject(new Error("不该走到")))));
  it("取令牌永不返回：时限内回「暂时查不到」，队列下一条照常", async () => {
    配乙(); 令牌挂住();
    const t0 = performance.now();
    const a = await 认发送人({ openId: 乙号, unionId: 联 }, { 总限毫秒: 80 });
    expect(a).toMatchObject({ ok: false, 原因: "暂时查不到" });
    expect(performance.now() - t0).toBeLessThan(1500);
    假飞书(); // 下一条：飞书恢复
    const b = await 认发送人({ openId: 乙号, unionId: 联 }, { 总限毫秒: 2000 });
    expect(b).toMatchObject({ ok: true });
  });
  it("卡片同步段 2 秒：3 秒内应答「暂时没能确认」且不执行", async () => {
    配乙(); 令牌挂住();
    const 行 = await 落(乙号, 事件原文("x"));
    await 存态(行.id, { ...初始态({ 模式: "写前确认", 客户名: "星河", 要点: "x", 附: [], 待办卡: [] }), 消息号: "om_slow" });
    const t0 = performance.now();
    const r = await 处理卡片回调({ header: { event_id: "evs", event_type: "card.action.trigger" }, event: { operator: { open_id: 乙号, union_id: 联 }, action: { value: { act: "notthis" }, tag: "button" }, context: { open_message_id: "om_slow" } } }, { 现在: () => T0, 更新卡: async () => {} });
    expect(performance.now() - t0).toBeLessThan(3000);
    expect(r.响应.toast.content).toContain("暂时没能确认");
    const 后 = 读卡片态((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } })).draftJson);
    expect(后?.模式).toBe("写前确认");
    expect(后?.忙).toBeUndefined();
  }, 8000);
});

describe("顺手：重试一次、警告日志", () => {
  beforeEach(() => { vi.stubEnv("ENT_FEISHU_APP_ID", "cli_jia"); vi.stubEnv("ENT_FEISHU_APP_SECRET", "jia_secret"); });
  const 通讯录序列 = (...应: (Response | Error)[]) => {
    let i = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.includes("tenant_access_token")) return new Response(JSON.stringify({ code: 0, tenant_access_token: "t", expire: 7200 }), { status: 200 });
      联系次数++;
      const x = 应[Math.min(i++, 应.length - 1)];
      if (x instanceof Error) throw x;
      return x.clone();
    }));
  };
  const 好 = () => new Response(JSON.stringify({ code: 0, data: { user: { open_id: 甲号 } } }), { status: 200 });
  it("网络错 / 5xx / 429 各重试一次就成；一直 5xx 只试两次", async () => {
    通讯录序列(new Error("断网"), 好());
    expect(await 真查("on_1")).toEqual({ ok: true, openId: 甲号 });
    expect(联系次数).toBe(2);
    联系次数 = 0;
    通讯录序列(new Response("{}", { status: 503 }), 好());
    expect((await 真查("on_1")).ok).toBe(true);
    expect(联系次数).toBe(2);
    联系次数 = 0;
    通讯录序列(new Response(JSON.stringify({ code: 99991400 }), { status: 429 }), 好());
    expect((await 真查("on_1")).ok).toBe(true);
    联系次数 = 0;
    通讯录序列(new Response(JSON.stringify({ code: 99991400 }), { status: 400 }), 好());
    const 等们: number[] = [];
    expect((await 真查("on_1", 10_000, async (ms) => void 等们.push(ms))).ok).toBe(true); // HTTP 400 + 频控码也重试一次，重试前先等
    expect(等们).toEqual([300]);
    expect(联系次数).toBe(2);
    联系次数 = 0;
    通讯录序列(new Response("{}", { status: 500 }));
    expect(await 真查("on_1")).toEqual({ ok: false, 原因: "出错" });
    expect(联系次数).toBe(2);
  });
  it("没权限 / 甲凭据缺 / 41012：记一条不含编号的警告日志", async () => {
    const 警 = vi.spyOn(console, "warn").mockImplementation(() => {});
    通讯录序列(new Response(JSON.stringify({ code: 41050 }), { status: 400 }));
    expect(await 真查("on_secret_union")).toMatchObject({ ok: false, 原因: "没权限" });
    通讯录序列(new Response(JSON.stringify({ code: 41012 }), { status: 400 }));
    expect(await 真查("on_secret_union")).toMatchObject({ ok: false, 原因: "没找到" });
    vi.stubEnv("ENT_FEISHU_APP_ID", ""); vi.stubEnv("ENT_FEISHU_APP_SECRET", "");
    expect(await 真查("on_secret_union")).toMatchObject({ ok: false });
    const 全 = 警.mock.calls.map((c) => c.join(" "));
    expect(全.filter((x) => x.includes("[feishu-identity]")).length).toBeGreaterThanOrEqual(3);
    for (const x of 全) {
      expect(x).not.toContain("on_secret_union");
      expect(x).not.toContain(甲号);
    }
  });
});

describe("必改 3：合并转发里的人名（配乙）", () => {
  const 子 = (id: string, 发送人: string, text: string): 飞书子消息 => ({ id, 类型: "text", 内容: JSON.stringify({ text }), 发送人, 上级: "om_fwd" });
  it("本人显示姓名；给过机器人消息的同事显示姓名；没给过的「对方」；不拿乙的号查 feishuOpenId", async () => {
    配乙(); 假飞书();
    const 同事 = await 建人("同事甲", { feishuOpenId: "ou_bot_colleague" }); // 故意让库里 feishuOpenId 与乙的号相同：配乙时不能拿它认
    await prisma.user.update({ where: { id: 同事.id }, data: { feishuOpenId: "ou_jia_colleague" } });
    const 路人 = await 建人("路人", { feishuOpenId: "ou_bot_stranger" }); // 路人的甲号碰巧等于乙的号：不能当他
    void 路人;
    await 落("ou_bot_colleague", 事件原文("hi", "on_c", "ou_bot_colleague"), 同事.id, "draft", { 成员甲号: "ou_jia_colleague" });
    const 行 = await 落(乙号, 合并转发事件(), undefined, "pending");
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { draftJson: null } });
    let 文 = "";
    await 处理入站消息(行.id, {
      接口: { 取消息: async () => [{ id: "om_fwd", 类型: "merge_forward", 内容: "{}", 发送人: 乙号, 上级: null }, 子("s1", 乙号, "我说的"), 子("s2", "ou_bot_colleague", "同事说的"), 子("s3", "ou_bot_stranger", "路人说的")], 取资源: async () => null },
      出卡: async (问) => { 文 = 问.文; return { 卡们: [] }; },
      卡: { 不发卡: true },
      回执发: async () => {},
    });
    expect(文).toBe("becky：我说的\n同事甲：同事说的\n对方：路人说的");
  });
});

describe("归属修：行上同时记甲号，解绑 / 误绑改正 / 改绑后旧行不再按旧归属放行", () => {
  const 回调 = (消息号: string) => ({ header: { event_id: `ev${++seq}`, event_type: "card.action.trigger" }, event: { operator: { open_id: 乙号, union_id: 联 }, action: { value: { act: "write" }, tag: "button" }, context: { open_message_id: 消息号 } } });
  it("认发送人带出甲号；入站落行时两个键都记上", async () => {
    配乙(); 假飞书();
    const r = await 认发送人({ openId: 乙号, unionId: 联 });
    expect(r.ok && r.甲号).toBe(甲号);
    const 行 = await 落(乙号, 事件原文("没客户名的话"), undefined, "pending");
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { draftJson: null } });
    await 处理入站消息(行.id, { 出卡: async () => ({ 卡们: [] }), 卡: { 不发卡: true }, 回执发: async () => {} } as never);
    const j = (await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行.id } })).draftJson;
    expect([读行成员id(j), 读行甲号(j)]).toEqual([我id, 甲号]);
  });
  it("误绑改正：A 改绑自己的号、原号绑给 B，B 点旧卡被拒、写卡 0 次、外呼 0 次", async () => {
    配乙(); 假飞书();
    const 行 = await 落(乙号, 事件原文("x"), 我id, "draft");
    await 存态(行.id, { ...初始态({ 模式: "写前确认", 客户名: "星河", 要点: "x", 附: [], 待办卡: [] }), 消息号: "om_g1" });
    await prisma.user.update({ where: { id: 我id }, data: { feishuOpenId: "ou_jia_new" } });
    await 建人("B", { feishuOpenId: 甲号 });
    let 写次数 = 0;
    const r = await 处理卡片回调(回调("om_g1"), { 现在: () => T0, 更新卡: async () => {}, 写卡: async () => { 写次数++; return { ok: false, error: "x" }; } } as never);
    await r.后台;
    expect(r.响应.toast.content).toContain("没有绑定");
    expect(写次数).toBe(0);
    expect(联系次数 + 令牌次数).toBe(0);
  });
  it("卡片：行上没记甲号的旧行也不认", async () => {
    配乙(); 假飞书();
    const 行 = await 落(乙号, 事件原文("x"), 我id, "draft", { 成员甲号: undefined });
    await 存态(行.id, { ...初始态({ 模式: "写前确认", 客户名: "星河", 要点: "x", 附: [], 待办卡: [] }), 消息号: "om_g2" });
    expect((await 处理卡片回调(回调("om_g2"), { 现在: () => T0, 更新卡: async () => {} } as never)).响应.toast.content).toContain("没有绑定");
  });
  it("解绑后：列表 0 行、忽略和挑客户都拒、状态不变；绑回同号又能看到；外呼 0 次", async () => {
    配乙(); 假飞书();
    const 客 = await prisma.customer.create({ data: { name: "星河", phone: "", salesOwnerId: 我id } });
    const a = await 落(乙号, 事件原文("x"), 我id), b = await 落(乙号, 事件原文("x"), 我id);
    await prisma.user.update({ where: { id: 我id }, data: { feishuOpenId: null } });
    expect(await 待确认列表(我)).toHaveLength(0);
    expect(await 处理入站(我, a.id, "忽略")).toMatchObject({ ok: false });
    expect(await 挑客户写入(我, b.id, 客.id, async () => ({ ok: true, message: "已记", 撤销: { kind: "add_followup", customerId: 客.id, id: "f" } }) as never)).toMatchObject({ ok: false });
    expect((await prisma.inboundCommunicationIngest.findMany({ where: { id: { in: [a.id, b.id] } } })).map((x) => x.status)).toEqual(["draft", "draft"]);
    await prisma.user.update({ where: { id: 我id }, data: { feishuOpenId: 甲号 } });
    expect(await 待确认列表(我)).toHaveLength(2);
    expect(联系次数 + 令牌次数).toBe(0);
  });
  it("改绑另一号后：本人看不到旧行（管理员仍见姓名见 feishu-inbox.test）", async () => {
    配乙(); 假飞书();
    await 落(乙号, 事件原文("x"), 我id);
    await prisma.user.update({ where: { id: 我id }, data: { feishuOpenId: "ou_jia_other" } });
    expect(await 待确认列表(我)).toHaveLength(0);
    expect(联系次数 + 令牌次数).toBe(0);
  });
  it("合并转发：甲号与该成员当前绑定不一致的旧行不署名，一致的显示姓名；已停用没解绑的照旧显示姓名", async () => {
    配乙(); 假飞书();
    const C = await 建人("同事C", { feishuOpenId: "ou_jia_c" });
    await 落("ou_bot_c", 事件原文("x"), C.id, "draft", { 成员甲号: "ou_jia_c" });
    await 落("ou_bot_d", 事件原文("x"), 我id, "draft", { 成员甲号: "ou_jia_old" }); // 误绑改正前记的：如今不是 becky 的号
    const D = await 建人("同事D", { feishuOpenId: "ou_jia_dd", active: false });
    await 落("ou_bot_e", 事件原文("x"), D.id, "draft", { 成员甲号: "ou_jia_dd" });
    const 行 = await 落(乙号, 合并转发事件(), undefined, "pending");
    await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { draftJson: null } });
    let 文 = "";
    await 处理入站消息(行.id, {
      接口: { 取消息: async () => [{ id: "om_fwd", 类型: "merge_forward", 内容: "{}", 发送人: 乙号, 上级: null }, ...["ou_bot_c", "ou_bot_d", "ou_bot_e"].map((号, i) => ({ id: `s${i}`, 类型: "text", 内容: JSON.stringify({ text: `话${i}` }), 发送人: 号, 上级: "om_fwd" }) as 飞书子消息)], 取资源: async () => null },
      出卡: async (问) => { 文 = 问.文; return { 卡们: [] }; },
      卡: { 不发卡: true },
      回执发: async () => {},
    });
    expect(文).toBe("同事C：话0\n对方：话1\n同事D：话2");
  });
});
