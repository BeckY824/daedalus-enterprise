/**
 * T-1209 丁：纯教练看得到的四处出口（背调结果、首页待办标题、战前速览的待办 / 计划、通知正文），
 * 手写的手机号、座机、微信号打码；负责人、上级、兼教练的销售看自己客户照旧原文。只改读出口，库里不动。数据全是编的。
 */
import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null }, 词: [] as string[] }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", async (原) => ({
  ...(await 原<typeof import("@/lib/llm")>()),
  llmEnabled: async () => true,
  chatJSON: async (prompt: string) => {
    mocks.词.push(prompt);
    return { story: "经过", current: "现在 [1]", talkingPoints: ["谈一谈 [1]"], risks: [], message: "你好" };
  },
}));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 注入授权读取, 注入开关读取 } from "@/lib/capability";
import { 最近背调 } from "@/lib/research/actions";
import { 读最近背调 } from "@/lib/research/latest";
import { 背调标题前缀 } from "@/lib/research/report";
import { 取首页待办 } from "@/app/(app)/dashboard/todo-actions";
import { 生成战前速览 } from "@/lib/agent/prebrief";
import { 读我的通知 } from "@/app/(app)/notice-actions";
import { 正文号打码 } from "@/lib/enterprise/talk-mask";
import { saveFollowUp, savePlan, saveTask } from "@/app/(app)/customers/[id]/actions";
import { TOOL_MAP } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { setSetting } from "@/lib/settings";
import { loadWatchlistPage } from "@/lib/sentinel-data";
import { 取计划页属性 } from "@/app/(app)/follow-ups/plans/load";
import { 飞书推送开关键, 清飞书推送令牌, 换推送队列, 推通知们, 推汇总, 等推送队列空 } from "@/packs/feishu/lib/feishu-push";
import { 发前拼卡 } from "@/packs/feishu/lib/feishu-notice-card";
import { 北京日 } from "./helpers/beijing-date";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string, managerId?: string): Promise<人> => {
  const email = `${key}@x`;
  const u = await prisma.user.create({ data: { email, name: key, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(managerId ? { managerId } : {}) } });
  return { id: u.id, name: key, email, role: "SALES", title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };

const 时 = new Date(20000 * 86400e3);
const 号们 = ["13900001111", "87654321", "zz_wx99"];
const 好的 = ["https://example.com/c/abc123456", "58000元", "下周三"];
const 文 = `手机 13900001111，座机 021-87654321，微信号 zz_wx99，资料 ${好的[0]} 报价 ${好的[1]} ${好的[2]}`;
const 漏 = (x: unknown) => 号们.filter((n) => JSON.stringify(x).includes(n));
const 全在 = (x: unknown, 词们 = 号们) => 词们.filter((n) => !JSON.stringify(x).includes(n));

let 上级: 人, 甲: 人, 教练: 人, 兼: 人;
let 甲客: string, 兼客: string, 沟通id: string;

const 还原授权 = 注入授权读取(() => ({ 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 功能: [] } }) as never);
const 还原开关 = 注入开关读取((k) => (k === "prebrief" ? true : undefined));

const 造客户 = async (主: 人, name: string) => {
  const id = (await prisma.customer.create({ data: { name, phone: "", salesOwnerId: 主.id } })).id;
  await prisma.followUp.create({ data: { type: "OTHER", title: `${背调标题前缀}${文}`, content: 文, customerId: id, ownerId: 主.id, occurredAt: 时 } });
  return id;
};

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  上级 = await 造人("sup", "director");
  甲 = await 造人("sales_a", "sales", 上级.id);
  教练 = await 造人("coach", "coach");
  兼 = await 造人("both", "sales,coach", 上级.id);
  甲客 = await 造客户(甲, "编造单位甲");
  兼客 = await 造客户(兼, "编造单位兼");
  for (const [主, cid] of [[教练, 甲客], [甲, 甲客], [兼, 兼客]] as const) await prisma.task.create({ data: { title: 文, customerId: cid, ownerId: 主.id, dueAt: 时 } });
  await prisma.followPlan.create({ data: { subject: 文, method: "电话沟通", plannedAt: 时, customerId: 甲客, ownerId: 甲.id } });
  for (const u of [教练, 甲]) {
    await prisma.entNotice.create({ data: { userId: u.id, kind: "到期提醒", title: `待办：${文}`, body: `内容：${文}`, link: `/customers/${甲客}`, dedupeKey: "t1209d-1", feishuStatus: "没推" } });
    await prisma.entNotice.create({ data: { userId: u.id, kind: "评论", title: `提到了你：${文}`, body: 文, link: null, dedupeKey: "t1209d-2", feishuStatus: "没推" } });
  }
  沟通id = (await prisma.followUp.create({ data: { type: "PHONE", title: 文, content: 文, customerId: 甲客, ownerId: 甲.id, occurredAt: 时 } })).id;
  忘掉企业版范围();
}, 60_000);
afterAll(() => { 还原授权(); 还原开关(); vi.unstubAllEnvs(); });

describe("背调结果", () => {
  it("纯教练：打码，网址金额日期不坏", async () => {
    const r = await 以(教练, () => 最近背调(甲客));
    expect(r).not.toBeNull();
    expect(漏(r)).toEqual([]);
    expect(全在(r, 好的)).toEqual([]);
  });
  it("负责人、上级、兼教练的销售看自己客户：原文", async () => {
    for (const [u, c] of [[甲, 甲客], [上级, 甲客], [兼, 兼客]] as const) expect(全在(await 以(u, () => 读最近背调(u, c)))).toEqual([]);
  });
  it("没做过背调：不报错", async () => {
    const id = (await prisma.customer.create({ data: { name: "编造单位空", phone: "", salesOwnerId: 甲.id } })).id;
    expect(await 以(教练, () => 最近背调(id))).toBeNull();
  });
});

describe("首页待办标题", () => {
  it("纯教练：打码", async () => {
    const r = await 以(教练, () => 取首页待办());
    expect(r.项.length).toBeGreaterThan(0);
    expect(漏(r.项)).toEqual([]);
    expect(全在(r.项, 好的)).toEqual([]);
  });
  it("负责人、兼教练的销售：原文", async () => {
    for (const u of [甲, 兼]) expect(全在((await 以(u, () => 取首页待办())).项)).toEqual([]);
  });
});

describe("战前速览喂给模型的待办标题和计划主题", () => {
  it("纯教练：没有原号", async () => {
    mocks.词.length = 0;
    const r = await 以(教练, () => 生成战前速览({ customerId: 甲客 }, 教练.id, { 现在: 时 }));
    expect(r.ok ? "" : r.error).not.toMatch(/暂未开放|拒|看不到|没配置/);
    expect(mocks.词.length, r.ok ? "" : r.error).toBeGreaterThan(0);
    const 词 = mocks.词.join("\n");
    const 行 = 词.split("\n").filter((l) => l.includes("example.com"));
    expect(行.length).toBeGreaterThan(1);
    expect(漏(词)).toEqual([]);
  });
});

describe("通知", () => {
  it("纯教练：带链接、不带链接的标题和正文都打码", async () => {
    const r = await 以(教练, () => 读我的通知());
    expect(r.行们.length).toBe(2);
    expect(漏(r.行们)).toEqual([]);
    expect(全在(r.行们, 好的)).toEqual([]);
    expect(JSON.stringify(r.行们)).toContain(`/customers/${甲客}`);
  });
  it("负责人：原文", async () => {
    expect(全在((await 以(甲, () => 读我的通知())).行们)).toEqual([]);
  });
});

describe("教练改别人的沟通", () => {
  it("写不进，库里原文不被盖", async () => {
    const r = await 以(教练, () => saveFollowUp({ id: 沟通id, customerId: 甲客, type: "PHONE", title: "手机 139****1111", content: "手机 139****1111", status: "DONE", occurredAt: 时.toISOString() }));
    expect(r).toMatchObject({ ok: false });
    const f = await prisma.followUp.findUniqueOrThrow({ where: { id: 沟通id } });
    expect([f.title, f.content]).toEqual([文, 文]);
  });
});

/* T-1209 戊：标题收口后的其余出口 */
describe("接入 AI 工具", () => {
  const 问 = async (u: 人, 名: string, 参: Record<string, unknown>) => 以(u, () => TOOL_MAP.get(名)!.run(参, { userId: u.id, b: DEFAULT_BUSINESS, records: [], proposals: [] } as never));
  it("纯教练：get_customer、query_records、get_my_plans、get_watchlist 都没有原号", async () => {
    await prisma.followPlan.create({ data: { subject: 文, method: "电话沟通", plannedAt: 时, customerId: 甲客, ownerId: 教练.id } });
    for (const [名, 参] of [["get_customer", { id: 甲客 }], ["query_records", { table: "跟进计划" }], ["query_records", { table: "任务" }], ["get_my_plans", {}], ["get_watchlist", {}]] as const) {
      const r = await 问(教练, 名, 参);
      expect([名, 漏(r), JSON.stringify(r).split(/(?<=[}\]]),/).filter((x) => 漏(x).length).map((x) => x.slice(0, 160))]).toEqual([名, [], []]);
      expect([名, JSON.stringify(r).includes("example.com")]).toEqual([名, true]);
    }
  });
  it("销售看自己客户：原文", async () => {
    expect(全在(await 问(甲, "get_customer", { id: 甲客 }))).toEqual([]);
  });
});

describe("计划页与盯盘句", () => {
  it("纯教练：三个页签、盯盘原因句没有原号；销售原文", async () => {
    for (const tab of ["mine", "all", "done", "review"]) expect([tab, 漏(await 以(教练, () => 取计划页属性(教练 as never, { tab } as never)))]).toEqual([tab, []]);
    const 盯 = await 以(教练, () => loadWatchlistPage(undefined, { 看的人: 教练.id }));
    expect(盯.items.length).toBeGreaterThan(0);
    expect(漏(盯.items)).toEqual([]);
    expect(JSON.stringify(盯.items)).toContain("example.com");
    expect(全在((await 以(甲, () => loadWatchlistPage(undefined, { 看的人: 甲.id, ownerId: 甲.id }))).items)).toEqual([]);
  });
});

describe("飞书推送", () => {
  const 发出: string[] = [];
  const 回 = (b: object) => new Response(JSON.stringify(b), { headers: { "content-type": "application/json" } });
  const 备 = async () => {
    发出.length = 0;
    清飞书推送令牌();
    换推送队列({ 每秒: 1000, 同人间隔毫秒: 0 });
    for (const [k, v] of Object.entries({ ENT_FEISHU_APP_ID: "cli_fake", ENT_FEISHU_APP_SECRET: "fake", ENT_PUBLIC_URL: "https://crm.example.test" })) vi.stubEnv(k, v);
    vi.stubGlobal("fetch", async (u: string, i: { body: string }) => {
      if (String(u).includes("tenant_access_token")) return 回({ code: 0, tenant_access_token: "tok", expire: 7200 });
      发出.push(i.body);
      return 回({ code: 0, data: { message_id: "om_1" } });
    });
    await setSetting(飞书推送开关键, true);
    for (const u of [教练, 甲]) await prisma.user.update({ where: { id: u.id }, data: { feishuOpenId: `ou_${u.name}` } });
  };
  it("单条、汇总：纯教练打码，链接还在；销售原文", async () => {
    for (const [u, 打] of [[教练, true], [甲, false]] as const) {
      await 备();
      await prisma.entNotice.updateMany({ where: { userId: u.id }, data: { feishuStatus: "待推" } });
      const ids = (await prisma.entNotice.findMany({ where: { userId: u.id } })).map((r) => r.id);
      await 推通知们(ids);
      await 等推送队列空();
      await prisma.entNotice.updateMany({ where: { userId: u.id }, data: { feishuStatus: "待推" } });
      await 推汇总(u.id, ids, { 标题: `汇总 ${文}`, 正文: 文, 链接: "/follow-ups/plans" });
      await 等推送队列空();
      expect(发出.length).toBe(3);
      for (const b of 发出) {
        expect([u.name, 发出.indexOf(b), 打 ? 漏(b) : 全在(b, ["zz_wx99"])]).toEqual([u.name, 发出.indexOf(b), []]); // 手机、座机对所有收件人本来就打（通知文字打码）
        expect(b).toContain("example.com");
      }
    }
    vi.unstubAllGlobals();
  });
  it("提醒卡：纯教练打码", async () => {
    const 计 = await prisma.followPlan.create({ data: { subject: 文, method: "电话沟通", plannedAt: 时, customerId: 甲客, ownerId: 教练.id } });
    const n = await prisma.entNotice.create({ data: { userId: 教练.id, kind: "到期提醒", title: `跟进计划今天到期：${文}`, body: 文, link: `/customers/${甲客}`, dedupeKey: `due:plan:${计.id}:${北京日(时)}`, feishuStatus: "没推" } });
    for (const [k, v] of Object.entries({ ENT_FEISHU_APP_ENCRYPT_KEY: "k".repeat(16), ENT_FEISHU_APP_VERIFICATION_TOKEN: "t".repeat(16) })) vi.stubEnv(k, v);
    await setSetting("enterprise.feishu-notice-card.accounts", [教练.email]);
    const 还 = 注入开关读取((k) => (k === "feishu-notice-card" ? true : undefined));
    const 卡 = await 以(教练, () => 发前拼卡(教练.id, [n.id], { 标题: "跟进提醒", 正文: "", 链接: null }, false));
    还();
    expect(卡).not.toBeNull();
    expect(漏(卡)).toEqual([]);
  });
});

describe("编辑不盖原文", () => {
  // 打了微信号、座机的标题只有纯教练看得到，而纯教练只读；别人看到的号码打码由写库层认回（name-restore.ts 宽列）
  it("纯教练交回打码后的标题：拒，库里原文不变；销售改成新字照存", async () => {
    const 待 = await prisma.task.create({ data: { title: 文, customerId: 甲客, ownerId: 甲.id, dueAt: 时 } });
    const 计 = await prisma.followPlan.create({ data: { subject: 文, method: "电话沟通", plannedAt: 时, customerId: 甲客, ownerId: 甲.id } });
    const 打后 = 正文号打码(文);
    const 日 = 北京日(new Date(20010 * 86400e3));
    const 读 = async () => [(await prisma.task.findUniqueOrThrow({ where: { id: 待.id } })).title, (await prisma.followPlan.findUniqueOrThrow({ where: { id: 计.id } })).subject];
    expect(await 以(教练, () => saveTask({ id: 待.id, customerId: 甲客, title: 打后, dueAt: 日 }))).toMatchObject({ ok: false });
    expect(await 以(教练, () => savePlan({ id: 计.id, customerId: 甲客, subject: 打后, plannedAt: 日, method: "电话沟通" }))).toMatchObject({ ok: false });
    expect(await 读()).toEqual([文, 文]);
    expect(await 以(甲, () => saveTask({ id: 待.id, customerId: 甲客, title: "新标题", dueAt: 日 }))).not.toHaveProperty("error");
    expect(await 以(甲, () => savePlan({ id: 计.id, customerId: 甲客, subject: "新主题", plannedAt: 日, method: "电话沟通" }))).not.toHaveProperty("error");
    expect(await 读()).toEqual(["新标题", "新主题"]);
  });
});
