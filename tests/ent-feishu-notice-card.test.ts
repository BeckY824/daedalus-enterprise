/**
 * T-0468 飞书提醒带按钮：跟进计划到期 / 逾期的提醒发成卡片，点「完成 / 撤销 / 顺延」走网页同一份动作。
 * 钉的是：开关关 / 不在名单时请求体一字不差；汇总混类文字不丢；回调验签、认人、按点击那刻判权限；重复点和网页先改过不重复写；发卡失败退回文字。
 * 假 fetch、假凭据，不连真飞书；时钟固定（工作日北京 10 点），日期都由它推。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { createHash } from "node:crypto";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 种消息, 读了 } from "./helpers/notice-wiring";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 设公司自定日, 公司自定日key, 是工作日, 下一天, 节假日表 } from "@/lib/biz-core/cn-workday";
import { 北京时刻 } from "./helpers/beijing-date";
import { 注入授权读取, 注入开关读取 } from "@/lib/capability";
import { calendarDay } from "@/lib/schedule-date";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 飞书推送开关键, 清飞书推送令牌, 换推送队列, 推通知们, 推汇总 } from "@/packs/feishu/lib/feishu-push";
import { 提醒按钮名单键, 解计划键 } from "@/packs/feishu/lib/feishu-notice-card";
import { 处理通知卡点击, 顺延日, 请到系统办话, 不能操作话 } from "@/packs/feishu/lib/feishu-notice-click";
import { 卡片字节上限 } from "@/packs/feishu/lib/feishu-card";
import { 加密飞书事件, 算飞书事件签名 } from "@/packs/feishu/lib/feishu-events";
import { completePlan } from "@/actions/task-actions";
import { 登记页面动作, type 页面动作表 } from "@/lib/biz-core/page-acts";
import { 真改内容 } from "@/packs/feishu/lib/feishu-card-action";
import { 代某人跑 } from "@/lib/auth";
import { 停用话 } from "@/lib/packs-off";
import { POST } from "../src/app/api/feishu/notice-card/route";
import { POST as 乙POST } from "../src/app/api/feishu/events/route";

const T0 = 1_700_013_600_000;
const 天 = 86_400_000;
const 今 = calendarDay(new Date(T0));
const 日 = (n: number) => calendarDay(new Date(T0 + n * 天));
const 甲钥 = "fake-jia-encrypt-key", 甲码 = "fake-jia-token", 甲号 = "cli_jia_fake";
const 回 = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "Content-Type": "application/json" } });

let fetchMock: ReturnType<typeof vi.fn>;
let 卡失败 = false, 开关 = true, 序 = 0;
let 还原: (() => void)[] = [];
const 人: Record<string, string> = {};
async function 造人(k: string, bizRole: string, 补: Record<string, unknown> = {}, 成员: Record<string, unknown> = {}) {
  人[k] = (await prisma.user.create({ data: { email: `${k}@t.test`, name: `名${k}`, title: "", role: "SALES", password: "x", feishuOpenId: `ou_${k}`, ...补 } })).id;
  await prisma.entMember.create({ data: { userId: 人[k], bizRole, managerId: null, ...(bizRole === "sales" ? { line: "内贸" } : {}), ...成员 } });
}
const 客 = async (owner: string) => (await prisma.customer.create({ data: { name: `客户${++序}号`, phone: "", salesOwnerId: 人[owner] } })).id;
async function 计划(owner: string, n = 0, 补: Record<string, unknown> = {}) {
  const customerId = (补.customerId as string) ?? (await 客(owner));
  return prisma.followPlan.create({ data: { subject: `主题${++序}`, method: "电话沟通", plannedAt: new Date(T0 + n * 天), plannedOn: 日(n), plannedHasTime: false, ownerId: 人[owner], ...补, customerId } });
}
async function 通知(收: string, 键: string, 补: Record<string, unknown> = {}) {
  序++;
  return prisma.entNotice.create({ data: { userId: 人[收], kind: "跟进逾期", title: `提醒标题${序}`, body: `客户「旧名${序}」· 电话沟通`, link: "/follow-ups/plans", dedupeKey: 键, ...补 } });
}
const 计划通知 = async (收: string, p: { id: string }, n = 0, 补: Record<string, unknown> = {}) => 通知(收, `dueitem:${n < 0 ? "overdue" : "due"}:plan:${p.id}:${日(n)}`, 补);
const 发出 = () => fetchMock.mock.calls.filter(([u]) => String(u).includes("/im/v1/messages")).map(([, i]) => JSON.parse((i as { body: string }).body) as { receive_id: string; msg_type: string; content: string; uuid: string });
const 点击 = (act: string, n: string, ns: string[] = [n], open = "ou_sales") => ({ schema: "2.0", header: { event_id: `e${++序}`, event_type: "card.action.trigger", token: 甲码, app_id: 甲号 }, event: { operator: { open_id: open }, action: { value: { act, n, ns } } } });
const 点 = (act: string, n: string, ns?: string[], open?: string) => 处理通知卡点击(点击(act, n, ns, open), { 现在: () => T0 });
const 读 = (id: string) => prisma.followPlan.findUniqueOrThrow({ where: { id } });
const 留痕数 = () => prisma.auditLog.count({ where: { entity: "FollowPlan" } });
const 按钮们 = (卡: unknown) => {
  const 出: { act: string; n: string; ns: string[] }[] = [];
  const 走 = (x: unknown): void => {
    if (Array.isArray(x)) return x.forEach(走);
    if (!x || typeof x !== "object") return;
    const o = x as Record<string, unknown>;
    if (o.type === "callback") 出.push(o.value as (typeof 出)[number]);
    Object.values(o).forEach(走);
  };
  走(卡);
  return 出;
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  清飞书推送令牌();
  换推送队列({ 每秒: 1000, 同人间隔毫秒: 0, 现在: () => performance.now() }); // Date 冻住了，排队用不停的钟
  for (const [k, v] of Object.entries({ CRM_ENTERPRISE: "1", MULTI_TENANT: "", ENT_FEISHU_APP_ID: 甲号, ENT_FEISHU_APP_SECRET: "fake", ENT_FEISHU_APP_ENCRYPT_KEY: 甲钥, ENT_FEISHU_APP_VERIFICATION_TOKEN: 甲码, ENT_FEISHU_BOT_APP_ID: "", ENT_PUBLIC_URL: "https://crm.example.test" })) vi.stubEnv(k, v);
  卡失败 = false;
  开关 = true;
  还原 = [注入授权读取(() => ({ 状态: "缺失", 原因: "x" })), 注入开关读取((k: string) => (k === "feishu-notice-card" ? 开关 : undefined))];
  fetchMock = vi.fn(async (u: string, i: { body: string }) => {
    if (String(u).includes("tenant_access_token")) return 回({ code: 0, tenant_access_token: "tok", expire: 7200 });
    return 回(卡失败 && JSON.parse(i.body).msg_type === "interactive" ? { code: 230099, msg: "bad card" } : { code: 0, data: { message_id: "om_1" } });
  });
  vi.stubGlobal("fetch", fetchMock);
  await 造人("sales", "sales");
  await 造人("other", "sales");
  await 造人("boss", "director");
  await setSetting(飞书推送开关键, true);
  await setSetting(提醒按钮名单键, ["sales@t.test", "BOSS@t.test"]);
});
afterEach(() => {
  vi.useRealTimers();
  for (const f of 还原.splice(0)) f();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  invalidateSettingsCache();
});
afterAll(() => prisma.$disconnect());

describe("关着和以前一字不差", () => {
  const 原文 = (收: string, 标题: string, 正文: string, uuid: string) => ({
    receive_id: 收, msg_type: "post", uuid,
    content: JSON.stringify({ zh_cn: { title: 标题, content: [[{ tag: "text", text: 正文 }], [{ tag: "a", text: "打开 CRM 查看", href: "https://crm.example.test/follow-ups/plans" }]] } }),
  });
  it.each(["开关关", "不在名单", "名单空", "回调凭据没配齐"])("%s：单条、汇总都照旧发文字", async (哪种) => {
    if (哪种 === "开关关") 开关 = false;
    if (哪种 === "不在名单") await setSetting(提醒按钮名单键, ["other@t.test"]);
    if (哪种 === "名单空") await setSetting(提醒按钮名单键, []);
    if (哪种 === "回调凭据没配齐") vi.stubEnv("ENT_FEISHU_APP_ENCRYPT_KEY", "");
    const a = await 计划通知("sales", await 计划("sales"));
    await 推通知们([a.id]);
    const b = await 计划通知("sales", await 计划("sales")), c = await 计划通知("sales", await 计划("sales"));
    await 推汇总(人.sales, [b.id, c.id], { 标题: "今天 2 条跟进到期", 正文: "汇总正文", 链接: "/follow-ups/plans" });
    const 出 = 发出();
    expect(出[0]).toEqual(原文("ou_sales", a.title, a.body, a.id));
    expect(出[1]).toEqual(原文("ou_sales", "今天 2 条跟进到期", "汇总正文", 出[1].uuid));
    expect(出).toHaveLength(2);
  });
});

describe("发卡", () => {
  it("单条：卡上有完成、两档顺延；回调值只有动作和通知 id", async () => {
    const p = await 计划("sales");
    const a = await 计划通知("sales", p);
    await 推通知们([a.id]);
    const [m] = 发出();
    expect(m.msg_type).toBe("interactive");
    const 钮 = 按钮们(JSON.parse(m.content));
    expect(钮).toEqual(["done", "next", "mon"].map((act) => ({ act, n: a.id, ns: [a.id] })));
    expect(m.content).toContain(a.title);
    expect(m.content).toContain("去处理");
    expect(m.content).not.toContain(p.id);
    expect(m.content).not.toContain(p.customerId);
    expect((await prisma.entNotice.findUniqueOrThrow({ where: { id: a.id } })).feishuStatus).toBe("已推");
  });
  it("混类汇总：原汇总文整段在；最多 5 条带按钮、余数写明；下属的、项目下一步、已完成的没有按钮", async () => {
    const 本 = [];
    for (let i = 0; i < 7; i++) 本.push(await 计划通知("sales", await 计划("sales", -1), -1));
    const 别 = [
      await 计划通知("sales", await 计划("other", -1), -1), await 计划通知("sales", await 计划("sales", -1, { done: true }), -1),
      await 通知("sales", `dueitem:due:next:proj1:${今}`), await 通知("sales", "assign:x", { kind: "分配" }),
    ];
    await 推汇总(人.sales, [...本, ...别].map((x) => x.id), { 标题: "11 条通知", 正文: "跟进到期 / 逾期 10 条\n分给你 1 条", 链接: "/dashboard" });
    const [m] = 发出();
    const 卡 = m.content;
    expect(JSON.parse(卡).body.elements[0].text.content).toBe("跟进到期 / 逾期 10 条\n分给你 1 条");
    const ids = new Set(按钮们(JSON.parse(卡)).map((x) => x.n));
    expect(ids.size).toBe(5);
    for (const x of 别) expect(ids.has(x.id)).toBe(false);
    expect(卡).toContain("其余 2 条到系统里看");
  });
  it("没有本人计划的（上级收下属的、项目下一步）照旧发文字", async () => {
    const a = await 计划通知("boss", await 计划("sales", -1), -1), b = await 通知("sales", `dueitem:due:next:p:${今}`);
    await 推通知们([a.id, b.id]);
    expect(发出().map((m) => m.msg_type)).toEqual(["post", "post"]);
  });
  it("发卡失败：退回文字，uuid 相同，只记一次已推，再推不重复", async () => {
    卡失败 = true;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const a = await 计划通知("sales", await 计划("sales"));
    await 推通知们([a.id]);
    await 推通知们([a.id]);
    expect(发出().map((m) => [m.msg_type, m.uuid])).toEqual([["interactive", a.id], ["post", a.id]]);
    expect(await prisma.entNotice.findUniqueOrThrow({ where: { id: a.id } })).toMatchObject({ feishuStatus: "已推", feishuError: null });
    expect(JSON.stringify(warn.mock.calls)).not.toContain(a.title);
  });
});

describe("点击", () => {
  it("完成 → 卡上变已完成、出撤销；再点不重复写；撤销改回；日志标来源", async () => {
    const p = await 计划("sales"), a = await 计划通知("sales", p);
    // 消息联动：飞书卡片走网页同一份动作，办成即标已读，别的计划的不动
    const 键 = [`due:plan:${p.id}:联动`, "due:plan:别的计划:联动"];
    await 种消息((await 读(p.id)).ownerId, ...键);
    const r = await 点("done", a.id);
    expect(await 读了(...键)).toEqual([true, false]);
    expect(r.toast).toEqual({ type: "success", content: "已完成" });
    expect(按钮们(r.card).map((x) => x.act)).toEqual(["undo"]);
    const 后 = await 读(p.id);
    expect(后.done).toBe(true);
    expect((await prisma.auditLog.findFirstOrThrow({ where: { entityId: p.id } })).summary).toContain("来自飞书卡片");
    expect((await 点("done", a.id)).toast.content).toBe("这条已经完成了");
    expect((await 读(p.id)).updatedAt).toEqual(后.updatedAt);
    expect(await 留痕数()).toBe(1);
    expect((await 点("undo", a.id)).toast.type).toBe("success");
    expect(await 读(p.id)).toMatchObject({ done: false, doneAt: null });
  });
  it.each(["next", "mon"] as const)("顺延 %s：只有日期的仍只有日期；带钟点的钟点不变；主题方式不动；第二次点落到已改期", async (act) => {
    const 新 = 顺延日(act, new Date(T0));
    const p = await 计划("sales", -1), q = await 计划("sales", -1, { plannedOn: null, plannedHasTime: true, plannedAt: new Date(T0 - 天 + 5.5 * 3_600_000) });
    for (const x of [p, q]) {
      const a = await 计划通知("sales", x, -1);
      expect((await 点(act, a.id)).toast).toEqual({ type: "success", content: `已顺延到 ${新}` });
      const r = await 点("next", a.id);
      expect(r.toast.content).toBe(`这条已改到 ${新}，没有再动`);
      expect(按钮们(r.card)).toEqual([]);
    }
    expect(await 读(p.id)).toMatchObject({ plannedOn: 新, plannedHasTime: false, subject: p.subject, method: p.method });
    const 后 = await 读(q.id);
    expect([calendarDay(后.plannedAt), 后.plannedHasTime, (后.plannedAt.getTime() - q.plannedAt.getTime()) % 天]).toEqual([新, true, 0]);
    expect(await 留痕数()).toBe(2);
  });
  it("下一工作日按点击那刻算、跳过周末；下周一是严格往后的周一", () => {
    const 周几 = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
    let 五 = T0;
    while (周几(calendarDay(new Date(五))) !== 5) 五 += 天;
    expect(周几(顺延日("next", new Date(五)))).toBe(1);
    expect(顺延日("next", new Date(T0))).toBe(日(1));
    expect(顺延日("mon", new Date(五 + 3 * 天))).toBe(calendarDay(new Date(五 + 10 * 天)));
  });
  it("两端同时点：完成只留一条痕；两次顺延只成一次", async () => {
    const p = await 计划("sales"), a = await 计划通知("sales", p);
    const me = await prisma.user.findUniqueOrThrow({ where: { id: 人.sales } });
    await Promise.all([点("done", a.id), 点("done", a.id), 代某人跑(me as never, () => completePlan(p.id, true))]);
    expect(await 留痕数()).toBe(1);
    const q = await 计划("sales"), b = await 计划通知("sales", q);
    const rs = await Promise.all([点("next", b.id), 点("mon", b.id)]);
    expect(rs.filter((r) => r.toast.type === "success")).toHaveLength(1);
    expect(await 留痕数()).toBe(2);
  });
  it("网页先改期 / 先删：什么都不动", async () => {
    const p = await 计划("sales"), a = await 计划通知("sales", p);
    await prisma.followPlan.update({ where: { id: p.id }, data: { plannedOn: 日(3), plannedAt: new Date(T0 + 3 * 天) } });
    expect((await 点("done", a.id)).toast.content).toBe(`这条已改到 ${日(3)}，没有再动`);
    expect((await 读(p.id)).done).toBe(false);
    await prisma.followPlan.delete({ where: { id: p.id } });
    expect((await 点("done", a.id)).toast.content).toBe("这条计划已经不在了");
  });
  it("计划转走 / 客户进公海：不归你，提示和卡上都没有客户名、现负责人、主题；没有写", async () => {
    for (const 怎么 of ["转走", "公海"]) {
      const p = await 计划("sales"), a = await 计划通知("sales", p);
      await prisma.customer.update({ where: { id: p.customerId }, data: { name: "改后现名" } });
      if (怎么 === "转走") await prisma.followPlan.update({ where: { id: p.id }, data: { ownerId: 人.other } });
      else await prisma.customerPool.create({ data: { customerId: p.customerId } });
      for (const act of ["done", "next"]) {
        const r = await 点(act, a.id);
        expect(r.toast.content).toBe("这条现在不归你");
        const 全 = JSON.stringify(r);
        for (const 字 of ["改后现名", "名other", a.title, a.body]) expect(全).not.toContain(字);
        expect(按钮们(r.card)).toEqual([]);
      }
      expect((await 读(p.id)).done).toBe(false);
    }
    expect(await 留痕数()).toBe(0);
  });
  it("客户给了别人、计划还是自己的：能完成；顺延按网页规矩拒", async () => {
    const p = await 计划("sales"), a = await 计划通知("sales", p);
    await prisma.customer.update({ where: { id: p.customerId }, data: { salesOwnerId: 人.other } });
    await 推通知们([a.id]);
    expect(按钮们(JSON.parse(发出()[0].content)).map((x) => x.act)).toEqual(["done"]);
    const r = await 点("next", a.id);
    expect(r.toast.type).toBe("warning");
    expect(按钮们(r.card).map((x) => x.act)).toEqual(["done"]);
    expect((await 读(p.id)).plannedOn).toBe(今);
    expect((await 点("done", a.id)).toast.type).toBe("success");
  });
  it("别人的通知、同事名下的计划（客户负责人、系统管理员）、乱填的 id：都不能操作", async () => {
    const p = await 计划("other", 0, { customerId: await 客("sales") }), a = await 计划通知("other", p);
    expect((await 点("done", a.id)).toast.content).toBe(不能操作话);
    expect((await 点("done", p.id)).toast.content).toBe(不能操作话);
    const b = await 计划通知("sales", p);
    expect((await 点("done", b.id)).toast.content).toBe("这条现在不归你");
    const c = await 计划通知("boss", p);
    expect((await 点("done", c.id, [c.id, a.id], "ou_boss")).toast.content).toBe("这条现在不归你");
    expect((await 读(p.id)).done).toBe(false);
  });
  it("ns 里塞别人的通知 id：重画不带出来", async () => {
    const a = await 计划通知("sales", await 计划("sales")), x = await 计划通知("other", await 计划("other"));
    const r = await 点("done", a.id, [a.id, x.id]);
    expect(JSON.stringify(r)).not.toContain(x.title);
    expect(JSON.stringify(r)).not.toContain(x.id);
  });
  it("停用、没绑、开关关了、移出名单：请到系统里办，不带卡、不写", async () => {
    const p = await 计划("sales"), a = await 计划通知("sales", p);
    expect(await 点("done", a.id, [a.id], "ou_nobody")).toEqual({ toast: { type: "warning", content: 请到系统办话 } });
    开关 = false;
    expect((await 点("done", a.id)).toast.content).toBe(请到系统办话);
    开关 = true;
    await setSetting(提醒按钮名单键, ["boss@t.test"]);
    expect((await 点("done", a.id)).toast.content).toBe(请到系统办话);
    await setSetting(提醒按钮名单键, ["*"]);
    await prisma.user.update({ where: { id: 人.sales }, data: { active: false } });
    expect((await 点("done", a.id)).toast.content).toBe(请到系统办话);
    expect((await 读(p.id)).done).toBe(false);
  });
  it("岗位账号：请到系统里办，不带卡、不写", async () => {
    const p = await 计划("sales"), a = await 计划通知("sales", p);
    await prisma.entMember.update({ where: { userId: 人.sales }, data: { bizRole: "" } });
    await setSetting("enterprise.cap.finance-mgmt", true);
    await setSetting("enterprise.cap.finance-board", true);
    await setSetting("enterprise.finance_people", { 生产: [人.sales] });
    忘掉企业版范围();
    expect(await 点("done", a.id)).toEqual({ toast: { type: "warning", content: 请到系统办话 } });
    expect((await 读(p.id)).done).toBe(false);
  });
  it("只读管理员：自己名下的也不能写；兼销售的按销售能写", async () => {
    await setSetting(提醒按钮名单键, ["*"]);
    await 造人("ro", "admin");
    await 造人("ros", "admin,sales", {}, { line: "内贸" });
    const p = await 计划("ro"), a = await 计划通知("ro", p);
    expect((await 点("done", a.id, [a.id], "ou_ro")).toast.type).toBe("warning");
    expect((await 读(p.id)).done).toBe(false);
    const q = await 计划("ros"), b = await 计划通知("ros", q);
    expect((await 点("done", b.id, [b.id], "ou_ros")).toast.type).toBe("success");
  });
  it("汇总卡点完重画：同一条消息里别的通知还在，别的行按钮还在", async () => {
    const p = await 计划("sales"), a = await 计划通知("sales", p), b = await 计划通知("sales", await 计划("sales")), c = await 通知("sales", "assign:y", { kind: "分配" });
    await 推汇总(人.sales, [a.id, b.id, c.id], { 标题: "3 条通知", 正文: "x", 链接: "/dashboard" });
    const r = await 点("done", a.id, [a.id, b.id]);
    const 全 = JSON.stringify(r.card);
    expect(全).toContain("分配 1 条");
    for (const 字 of [c.title, c.body]) expect(全).not.toContain(字);
    expect(全).toContain("共 3 条");
    expect(按钮们(r.card).map((x) => [x.act, x.n])).toEqual([["undo", a.id], ["done", b.id], ["next", b.id], ["mon", b.id]]);
  });
  it("客户给了别人、但他是这位客户下项目的负责人：网页能改期，两颗顺延还在", async () => {
    const p = await 计划("sales"), a = await 计划通知("sales", p);
    await prisma.customer.update({ where: { id: p.customerId }, data: { salesOwnerId: 人.other } });
    await prisma.project.create({ data: { name: "项目甲", customerId: p.customerId, ownerId: 人.sales, creatorId: 人.sales } });
    await 推通知们([a.id]);
    expect(按钮们(JSON.parse(发出()[0].content)).map((x) => x.act)).toEqual(["done", "next", "mon"]);
    expect((await 点("next", a.id)).toast.type).toBe("success");
  });
  it.each(["转走", "公海"])("重画：第 6 条发出后%s，不写它的标题正文，只算进其余", async (怎么) => {
    const 们 = [];
    for (let i = 0; i < 7; i++) { const p = await 计划("sales"); 们.push({ p, a: await 计划通知("sales", p) }); }
    await 推汇总(人.sales, 们.map((x) => x.a.id), { 标题: "7 条", 正文: "x", 链接: null });
    const ns = 们.slice(0, 5).map((x) => x.a.id), 六 = 们[5], 七 = 们[6];
    if (怎么 === "转走") await prisma.followPlan.update({ where: { id: 六.p.id }, data: { ownerId: 人.other } });
    else await prisma.customerPool.create({ data: { customerId: 六.p.customerId } });
    const 全 = JSON.stringify((await 点("done", ns[0], ns)).card);
    for (const 字 of [六.a.title, 六.a.body]) expect(全).not.toContain(字);
    for (const 字 of [七.a.title, 七.a.body, "其余 1 条到系统里看"]) expect(全).toContain(字);
  });
  it("重画：下属的只写条数，不写客户、负责人；转给不归他管的人就不算进下属", async () => {
    await prisma.entMember.update({ where: { userId: 人.sales }, data: { managerId: 人.boss } });
    const a = await 计划通知("boss", await 计划("boss")), 下 = await 计划("sales", -1);
    const 正文 = `客户「下属客户」· 电话沟通 · 到期日 ${日(-1)} · 负责人：名sales`;
    const b = await 计划通知("boss", 下, -1, { body: 正文 });
    const 项 = await prisma.project.create({ data: { name: "项目乙", customerId: 下.customerId, ownerId: 人.sales, creatorId: 人.sales, nextStepAt: new Date(T0 - 天) } });
    const c = await 通知("boss", `dueitem:overdue:next:${项.id}:${日(-1)}`);
    await 推汇总(人.boss, [a.id, b.id, c.id], { 标题: "3 条", 正文: "x", 链接: null });
    const 前 = JSON.stringify((await 点("done", a.id, [a.id], "ou_boss")).card);
    for (const 字 of [b.title, "下属客户", "名sales", c.title, c.body]) expect(前).not.toContain(字);
    expect(前).toContain("下属有 2 条待处理");
    await prisma.followPlan.update({ where: { id: 下.id }, data: { ownerId: 人.other } });
    await prisma.project.update({ where: { id: 项.id }, data: { ownerId: 人.other } });
    const 后 = JSON.stringify((await 点("undo", a.id, [a.id], "ou_boss")).card);
    for (const 字 of [b.title, "下属客户", c.title]) expect(后).not.toContain(字);
    expect(后).toContain("其余 2 条到系统里看");
    expect(后).not.toContain("下属");
  });
  it("重画超过卡片字节上限：少列几条，数对得上", async () => {
    const 长 = "\u0001".repeat(280), 们 = [];
    for (let i = 0; i < 15; i++) 们.push(await 计划通知("sales", await 计划("sales"), 0, { body: 长 }));
    await 推汇总(人.sales, 们.map((x) => x.id), { 标题: "15 条", 正文: "x", 链接: null });
    const ns = 们.slice(0, 5).map((x) => x.id);
    const 全 = JSON.stringify((await 点("done", ns[0], ns)).card!.data);
    expect(Buffer.byteLength(全)).toBeLessThanOrEqual(卡片字节上限);
    const 列了 = 们.slice(5).filter((x) => 全.includes(`${x.title}\\n`)).length;
    expect(列了).toBeGreaterThan(0);
    expect(列了).toBeLessThan(10);
    expect(全).toContain(`其余 ${10 - 列了} 条到系统里看`);
  });
  it("去重键只认跟进计划", () => {
    expect(解计划键(`overdue:plan:p1:${今}`)).toEqual({ 计划id: "p1", 日: 今 });
    for (const k of [`dueitem:due:next:p1:${今}`, `due-merged:${今}`, "assign:p1"]) expect(解计划键(k)).toBeNull();
  });
});

describe("重画按现状写（两种下一步都看）", () => {
  const 项目 = (补: Record<string, unknown> = {}) => 客("sales").then((customerId) => prisma.project.create({ data: { name: `项目${++序}`, customerId, ownerId: 人.sales, creatorId: 人.sales, nextStepAt: new Date(T0 - 天), ...补 } }));
  const 项目通知 = (p: { id: string; name: string }, 型 = "已逾期", n = -1) => 通知("sales", `dueitem:${型 === "已逾期" ? "overdue" : "due"}:next:${p.id}:${日(n)}`, { title: `项目下一步${型}：${p.name}`, body: `旧的下一步 · 到期日 ${日(n)}` });
  const 逾期计划 = async (主题: string) => {
    const p = await 计划("sales", -1, { subject: 主题 });
    return { p, a: await 计划通知("sales", p, -1, { title: `跟进计划已逾期：${主题}`, body: `客户「甲」· 电话沟通 · 到期日 ${日(-1)}` }) };
  };
  /** 发一条汇总（头一条是本人计划，点它的「完成」触发重画），中间按 改 动库 */
  async function 重画(别的: { id: string }[], 改: () => Promise<unknown>) {
    const a = await 计划通知("sales", await 计划("sales"));
    await 推汇总(人.sales, [a.id, ...别的.map((x) => x.id)], { 标题: "汇总", 正文: "x", 链接: null });
    await 改();
    return JSON.stringify((await 点("done", a.id)).card);
  }
  it.each([
    ["没动", {}, "项目下一步已逾期：NAME"],
    ["改期", { nextStepAt: new Date(T0 + 5 * 天) }, `项目下一步：NAME（已改到 ${日(5)}）`],
    ["清掉", { nextStepAt: null }, "项目下一步：NAME（下一步已清掉）"],
    ["丢单", { result: "丢单" }, "项目下一步：NAME（项目已结束：商机丢单）"],
    ["成交结清", { result: "成功交付" }, "项目下一步：NAME（项目已结束：交付结清）"],
    ["异常", { result: "异常状态" }, "项目下一步：NAME（项目已标成异常）"],
  ])("项目下一步 %s", async (哪种, data, 话) => {
    const p = await 项目(), b = await 项目通知(p);
    const 全 = await 重画([b], () => prisma.project.update({ where: { id: p.id }, data }));
    expect(全).toContain(话.replace("NAME", p.name));
    if (哪种 !== "没动") for (const 字 of ["已逾期", "旧的下一步", `到期日 ${日(-1)}`]) expect(全).not.toContain(字);
    expect(全).not.toContain("其余");
  });
  it.each([
    ["没动", "跟进计划已逾期：主题乙"], ["完成", "跟进计划：主题乙（已完成）"], ["改期", `跟进计划：主题乙（已改到 ${日(4)}）`], ["删掉", "跟进计划（这条计划已经不在了）"],
  ])("跟进计划 %s", async (哪种, 话) => {
    const { p, a } = await 逾期计划("主题乙"), where = { id: p.id };
    const 全 = await 重画([a], async () => {
      if (哪种 === "完成") await prisma.followPlan.update({ where, data: { done: true } });
      if (哪种 === "改期") await prisma.followPlan.update({ where, data: { plannedOn: 日(4), plannedAt: new Date(T0 + 4 * 天) } });
      if (哪种 === "删掉") await prisma.followPlan.delete({ where });
    });
    expect(全).toContain(话);
    if (哪种 !== "没动") for (const 字 of ["已逾期", `到期日 ${日(-1)}`]) expect(全).not.toContain(字);
  });
  it("带按钮的行：完成后不再写「已逾期」", async () => {
    const { a } = await 逾期计划("主题丙");
    const 全 = JSON.stringify((await 点("done", a.id)).card);
    expect(全).toContain("跟进计划：主题丙");
    expect(全).not.toContain("已逾期");
  });
  it("过了北京零点再点：昨天写的「今天到期」改写成「已逾期」", async () => {
    const p = await 项目({ nextStepAt: new Date(T0) }), b = await 项目通知(p, "今天到期", 0);
    const 全 = await 重画([b], async () => vi.setSystemTime(北京时刻(日(1))));
    expect(全).toContain(`项目下一步已逾期：${p.name}`);
    expect(全).not.toContain("今天到期");
  });
});

describe("重画：发给上级的下属提醒只写条数", () => {
  const 下属的 = async (谁 = "sales") => {
    const p = await 计划(谁, -1), 客户名 = `下属客户${序}`;
    return { p, 客户名, a: await 计划通知("boss", p, -1, { title: `跟进计划已逾期：${p.subject}`, body: `客户「${客户名}」· 电话沟通 · 到期日 ${日(-1)} · 负责人：名${谁}` }) };
  };
  const 发 = async (们: { id: string }[]) => {
    await 推汇总(人.boss, 们.map((x) => x.id), { 标题: "汇总", 正文: "x", 链接: "/follow-ups/plans" });
    expect(发出().at(-1)!.msg_type).toBe("interactive");
  };
  const 点本人 = async (act: string, a: { id: string }) => JSON.stringify((await 点(act, a.id, [a.id], "ou_boss")).card);
  beforeEach(async () => {
    await prisma.entMember.updateMany({ where: { userId: { in: [人.sales, 人.other] } }, data: { managerId: 人.boss } });
  });

  it("下属甲转给下属乙：不写原负责人、新负责人、客户名、主题，只写条数", async () => {
    const a = await 计划通知("boss", await 计划("boss")), x = await 下属的(), y = await 下属的();
    await 发([a, x.a, y.a]);
    await prisma.followPlan.update({ where: { id: x.p.id }, data: { ownerId: 人.other } });
    const 全 = await 点本人("done", a);
    expect(全).toContain("下属有 2 条待处理");
    for (const 字 of ["名sales", "名other", "负责人", x.客户名, y.客户名, x.p.subject, y.p.subject, "其余"]) expect(全).not.toContain(字);
  });
  it("上级本人的项目转给下属：算进下属条数，不写项目名和「负责人：上级」", async () => {
    const a = await 计划通知("boss", await 计划("boss"));
    const 项 = await prisma.project.create({ data: { name: "转走的项目", customerId: await 客("boss"), ownerId: 人.boss, creatorId: 人.boss, nextStepAt: new Date(T0 - 天) } });
    const b = await 通知("boss", `dueitem:overdue:next:${项.id}:${日(-1)}`, { title: `项目下一步已逾期：${项.name}`, body: `到期日 ${日(-1)} · 负责人：名boss` });
    await 发([a, b]);
    const 前 = await 点本人("done", a);
    for (const 字 of [b.title, `到期日 ${日(-1)}`]) expect(前).toContain(字); // 还是本人的：照旧，只是不写负责人
    expect(前).not.toContain("负责人");
    expect(前).not.toContain("下属");
    await prisma.project.update({ where: { id: 项.id }, data: { ownerId: 人.sales } });
    const 后 = await 点本人("undo", a);
    expect(后).toContain("下属有 1 条待处理");
    for (const 字 of [项.name, "名boss", "负责人"]) expect(后).not.toContain(字);
  });
  it("下属的转给上级本人：不写原负责人和客户名，也不算下属的，进其余", async () => {
    const a = await 计划通知("boss", await 计划("boss")), x = await 下属的();
    await 发([a, x.a]);
    await prisma.followPlan.update({ where: { id: x.p.id }, data: { ownerId: 人.boss } });
    const 全 = await 点本人("done", a);
    for (const 字 of ["名sales", x.客户名, x.p.subject, "下属"]) expect(全).not.toContain(字);
    expect(全).toContain("其余 1 条到系统里看");
  });
  it("条数按重画那一刻算：完成、改到以后、删掉、项目结束都不计；改到今天的、改期后又过期的仍计；都没了写都处理完了、去掉「去处理」", async () => {
    const a = await 计划通知("boss", await 计划("boss")), 们 = [await 下属的(), await 下属的(), await 下属的("other")];
    const 项 = await prisma.project.create({ data: { name: "下属项目", customerId: 们[0].p.customerId, ownerId: 人.sales, creatorId: 人.sales, nextStepAt: new Date(T0 - 天) } });
    const b = await 通知("boss", `dueitem:overdue:next:${项.id}:${日(-1)}`, { body: `到期日 ${日(-1)} · 负责人：名sales` });
    await 发([a, ...们.map((x) => x.a), b]);
    const 改 = (i: number, data: Record<string, unknown>) => prisma.followPlan.update({ where: { id: 们[i].p.id }, data });
    expect(await 点本人("done", a)).toContain("下属有 4 条待处理");
    await 改(0, { done: true });
    expect(await 点本人("undo", a)).toContain("下属有 3 条待处理");
    await 改(1, { plannedOn: 日(4), plannedAt: new Date(T0 + 4 * 天) });
    await prisma.project.update({ where: { id: 项.id }, data: { result: "丢单" } });
    expect(await 点本人("done", a)).toContain("下属有 1 条待处理");
    await 改(1, { plannedOn: 今, plannedAt: new Date(T0) });
    await 改(2, { plannedOn: 日(-3), plannedAt: new Date(T0 - 3 * 天) });
    expect(await 点本人("undo", a)).toContain("下属有 2 条待处理");
    await 改(1, { done: true });
    await prisma.followPlan.delete({ where: { id: 们[2].p.id } });
    const 本人没办 = await 点本人("undo", a);
    expect(本人没办).toContain("下属的都处理完了");
    expect(本人没办).toContain("去处理"); // 他自己的还没办
    const r = await 点("done", a.id, [a.id], "ou_boss"), 完 = JSON.stringify(r.card);
    expect(完).toContain("下属的都处理完了");
    for (const 字 of ["去处理", "其余", "条待处理"]) expect(完).not.toContain(字);
    expect(按钮们(r.card).map((x) => x.act)).toEqual(["undo"]); // 他自己那条的撤销照旧
  });
  it("按收卡的上级判：换了上级，原上级的卡上不再算下属的", async () => {
    await 造人("boss2", "director");
    const a = await 计划通知("boss", await 计划("boss")), x = await 下属的();
    await 发([a, x.a]);
    await prisma.entMember.update({ where: { userId: 人.sales }, data: { managerId: 人.boss2 } });
    忘掉企业版范围();
    const 全 = await 点本人("done", a);
    for (const 字 of ["下属", "名sales", x.客户名]) expect(全).not.toContain(字);
    expect(全).toContain("其余 1 条到系统里看");
  });

  // —— 审查探针 P1–P8（选 A 第 4 轮）和「N 的算法」表 ——
  const 改名 = (k: string, name: string) => prisma.user.update({ where: { id: 人[k] }, data: { name } });
  const 转给 = (x: { id: string }, k: string) => prisma.followPlan.update({ where: { id: x.id }, data: { ownerId: 人[k] } });
  const 办完 = (x: { id: string }) => prisma.followPlan.update({ where: { id: x.id }, data: { done: true } });
  const 首卡钮 = () => 按钮们(JSON.parse(发出().at(-1)!.content))[0];
  const 含 = (全: string, 有: string[], 无: string[]) => {
    for (const 字 of 有) expect(全).toContain(字);
    for (const 字 of 无) expect(全).not.toContain(字);
  };

  it("P1 推之前转给上级本人：带按钮的行留客户名和主题、按钮照旧，不写原负责人", async () => {
    const a = await 计划通知("boss", await 计划("boss")), x = await 下属的();
    await 转给(x.p, "boss");
    await 发([a, x.a]);
    const { ns } = 首卡钮();
    expect(ns).toContain(x.a.id);
    const r = await 点("done", a.id, ns, "ou_boss");
    含(JSON.stringify(r.card), [x.客户名, x.p.subject], ["负责人", "名sales", "下属的", "下属有", "其余"]);
    expect(按钮们(r.card).filter((b) => b.n === x.a.id).map((b) => b.act)).toEqual(["done", "next", "mon"]);
  });
  it("P2 下属停用：停用前的直属上级照样计入", async () => {
    const a = await 计划通知("boss", await 计划("boss")), x = await 下属的();
    await 发([a, x.a]);
    await prisma.user.update({ where: { id: 人.sales }, data: { active: false } });
    忘掉企业版范围();
    含(await 点本人("done", a), ["下属有 1 条待处理", "去处理"], [x.客户名, "名sales", "其余"]);
  });
  it.each(["同名", "正文没写负责人"])("P3 / P4 %s：转给外人的不说都处理完了；转给本人的不写负责人", async (哪种) => {
    if (哪种 === "同名") { await 改名("boss", "同名"); await 改名("sales", "同名"); }
    await 造人("外", "sales");
    const a = await 计划通知("boss", await 计划("boss")), p = await 计划("sales", -1), y = await 下属的("other");
    const x = await 计划通知("boss", p, -1, { body: `客户「某客户」· 电话沟通 · 到期日 ${日(-1)}${哪种 === "同名" ? " · 负责人：同名" : ""}` });
    await 发([a, x, y.a]);
    含(await 点本人("done", a), ["下属有 2 条待处理"], ["某客户", "负责人"]);
    await 转给(p, "外");
    await 办完(y.p);
    含(await 点本人("done", a), ["其余 1 条到系统里看", "去处理"], ["都处理完了", "某客户", "负责人"]);
    await 转给(p, "boss");
    含(await 点本人("done", a), ["某客户", "去处理"], ["负责人", "其余"]);
    // 下属当时也收到同一条提醒：不靠名字也认得出原是下属的
    await 计划通知("sales", p, -1);
    含(await 点本人("done", a), ["其余 1 条到系统里看", "去处理"], ["某客户", "负责人", "都处理完了"]);
  });
  it("P5 没有下属的销售改过名：自己的条目照写；计划都删了也不说下属", async () => {
    const a = await 计划通知("sales", await 计划("sales")), p = await 计划("sales", -1), q = await 计划("sales", -1);
    const 正文 = (名: string) => ({ body: `客户「${名}」· 电话沟通 · 到期日 ${日(-1)} · 负责人：名sales` });
    const b = await 计划通知("sales", p, -1, 正文("自己客户一")), c = await 计划通知("sales", q, -1, 正文("自己客户二"));
    await 推汇总(人.sales, [a.id, b.id, c.id], { 标题: "汇总", 正文: "x", 链接: "/follow-ups/plans" });
    await 改名("sales", "改后名");
    含(JSON.stringify((await 点("done", a.id)).card), ["自己客户一", "自己客户二"], ["其余", "下属", "负责人"]);
    await prisma.followPlan.deleteMany({ where: { id: { in: [p.id, q.id] } } });
    含(JSON.stringify((await 点("done", a.id)).card), ["这条计划已经不在了"], ["下属", "其余"]);
  });
  it("P6 进公海（计划、项目）：不计，进其余，不说都处理完了", async () => {
    const a = await 计划通知("boss", await 计划("boss")), x = await 下属的(), y = await 下属的();
    const 项 = await prisma.project.create({ data: { name: "下属项目", customerId: y.p.customerId, ownerId: 人.sales, creatorId: 人.sales, nextStepAt: new Date(T0 - 天) } });
    const b = await 通知("boss", `dueitem:overdue:next:${项.id}:${日(-1)}`, { body: `到期日 ${日(-1)} · 负责人：名sales` });
    await 发([a, x.a, y.a, b]);
    await prisma.customerPool.create({ data: { customerId: x.p.customerId } });
    含(await 点本人("done", a), ["下属有 2 条待处理", "其余 1 条到系统里看"], [x.客户名, "负责人"]);
    await prisma.project.update({ where: { id: 项.id }, data: { pooledAt: new Date(T0) } });
    await 办完(y.p);
    含(await 点本人("done", a), ["其余 2 条到系统里看", "去处理"], ["下属有", "都处理完了", "负责人"]);
  });
  it("P7 真的到期扫描、发卡、再点：下属的名字全程不出现，三种转手后也没有", async () => {
    const { 到期提醒扫一遍 } = await import("@/lib/enterprise/due-notice");
    const { 等推送队列空 } = await import("@/packs/feishu/lib/feishu-push");
    const 自 = await 计划("boss"), 自逾 = await 计划("boss", -1), 下 = await 计划("sales", -1);
    const 建 = (name: string, owner: string, customerId: string, nextStepText: string) => prisma.project.create({ data: { name, customerId, ownerId: 人[owner], creatorId: 人[owner], nextStepAt: new Date(T0 - 天), nextStepText } });
    const 项 = await 建("下属项目名", "other", 下.customerId, "约 · 到期日 见面 · 负责人：某"), 自项 = await 建("自己项目名", "boss", 自.customerId, "寄样");
    await 到期提醒扫一遍(new Date(T0));
    await 等推送队列空();
    const 卡 = 发出().find((m) => m.receive_id === "ou_boss" && m.msg_type === "interactive")!;
    const 钮 = 按钮们(JSON.parse(卡.content))[0];
    const 下客 = (await prisma.customer.findUniqueOrThrow({ where: { id: 下.customerId } })).name;
    const 不该有 = [下客, 下.subject, "下属项目名", "名sales", "名other", "负责人"];
    含(JSON.stringify((await 点("done", 钮.n, 钮.ns, "ou_boss")).card), ["下属有 2 条待处理", "自己项目名", 自.subject, 自逾.subject], 不该有);
    await 转给(下, "other");
    await prisma.project.update({ where: { id: 自项.id }, data: { ownerId: 人.sales } });
    await prisma.project.update({ where: { id: 项.id }, data: { ownerId: 人.boss } });
    含(JSON.stringify((await 点("undo", 钮.n, 钮.ns, "ou_boss")).card), ["下属有 2 条待处理", "其余 1 条到系统里看"], [...不该有, "自己项目名"]);
  });
  it.each([false, true])("P8 带按钮的本人计划转给下属（原有那条下属的办完=%s）：算进下属条数，不说都处理完了，去处理还在", async (完) => {
    const a = await 计划通知("boss", await 计划("boss")), q = await 计划("boss"), b = await 计划通知("boss", q), x = await 下属的();
    await 发([a, b, x.a]);
    const { ns } = 首卡钮();
    await 转给(q, "sales");
    if (完) await 办完(x.p);
    const r = await 点("done", a.id, ns, "ou_boss");
    含(JSON.stringify(r.card), [`下属有 ${完 ? 1 : 2} 条待处理`, "这条现在不归你", "去处理"], ["都处理完了", b.title, "名sales", "其余"]);
    expect(按钮们(r.card).map((k) => [k.act, k.n])).toEqual([["undo", a.id]]);
    await 办完(q);
    await 办完(x.p);
    含(JSON.stringify((await 点("done", a.id, ns, "ou_boss")).card), ["下属的都处理完了", "这条现在不归你"], ["条待处理", "去处理"]);
  });
  it("带按钮的本人计划转给不归他管的人：只进其余，不单列；转回来按钮还在", async () => {
    await 造人("外", "sales");
    const a = await 计划通知("boss", await 计划("boss")), q = await 计划("boss"), b = await 计划通知("boss", q), y = await 下属的();
    await 发([a, b, y.a]);
    const { ns } = 首卡钮();
    await 转给(q, "外");
    await 办完(y.p);
    const r = await 点("done", a.id, ns, "ou_boss");
    含(JSON.stringify(r.card), ["其余 1 条到系统里看", "去处理"], ["这条现在不归你", "下属", b.title]);
    await 转给(q, "boss");
    const 后 = await 点("done", a.id, 按钮们(r.card)[0].ns, "ou_boss");
    expect(按钮们(后.card).filter((k) => k.n === b.id).map((k) => k.act)).toEqual(["done", "next", "mon"]);
  });
  it("下属项目的下一步清掉：不计", async () => {
    const a = await 计划通知("boss", await 计划("boss")), x = await 下属的();
    const 项 = await prisma.project.create({ data: { name: "下属项目", customerId: x.p.customerId, ownerId: 人.sales, creatorId: 人.sales, nextStepAt: new Date(T0 - 天) } });
    const b = await 通知("boss", `dueitem:overdue:next:${项.id}:${日(-1)}`, { body: `到期日 ${日(-1)} · 负责人：名sales` });
    await 发([a, x.a, b]);
    await prisma.project.update({ where: { id: 项.id }, data: { nextStepAt: null } });
    含(await 点本人("done", a), ["下属有 1 条待处理"], ["其余", "下属项目"]);
  });
});

describe("顺延：北京零点、公司放假、调休上班", () => {
  const 周几 = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
  const 下个周 = (n: number) => { let d = 今; while (周几(d) !== n) d = 下一天(d); return d; };
  const 自定 = (...x: [string, "放假" | "补班"][]) => x.map(([d, 类型]) => ({ 日: d, 类型, 说明: "" }));
  beforeEach(() => { vi.setSystemTime(T0 - 60_000); 设公司自定日([]); vi.setSystemTime(T0); }); // 进程里那份是一分钟前读的
  afterEach(() => 设公司自定日([]));

  it("库里刚录的公司放假，进程里还是旧的：下一工作日、下周一都顺过放假", async () => {
    const 一 = 下个周(1), 二 = 下一天(一);
    await setSetting(公司自定日key, 自定([日(1), "放假"], [一, "放假"]));
    for (const [act, 到] of [["next", 日(2)], ["mon", 二]] as const) {
      vi.setSystemTime(T0 - 60_000); 设公司自定日([]); vi.setSystemTime(T0);
      const p = await 计划("sales"), a = await 计划通知("sales", p);
      expect((await 点(act, a.id)).toast.content).toBe(`已顺延到 ${到}`);
      expect((await 读(p.id)).plannedOn).toBe(到);
    }
  });
  it("按钮写明下周一遇放假往后顺", async () => {
    const a = await 计划通知("sales", await 计划("sales"));
    await 推通知们([a.id]);
    expect(发出()[0].content).toContain("顺延到下周一（放假则往后顺）");
  });
  it("周末补班算工作日；下周一不受它影响", () => {
    const 五 = 下个周(5), 六 = 下一天(五), 现在 = 北京时刻(`${五} 10:00`);
    设公司自定日(自定([六, "补班"]));
    expect(顺延日("next", 现在)).toBe(六);
    expect(顺延日("mon", 现在)).toBe(下个周(1));
  });
  it("国家放假、调休表：调休上班日接得住；下周一放假落到其后第一个工作日", () => {
    for (const 表 of Object.values(节假日表)) {
      for (const 班 of 表.上班) expect(顺延日("next", new Date(北京时刻(班).getTime() - 1))).toBe(班);
      for (const [起, 止] of 表.放假) {
        let 一 = 起;
        while (一 < 止 && 周几(一) !== 1) 一 = 下一天(一);
        if (周几(一) !== 1) continue;
        const 到 = 顺延日("mon", new Date(北京时刻(一).getTime() - 1));
        expect(到 > 止 && 是工作日(到)).toBe(true);
        for (let d = 一; d < 到; d = 下一天(d)) expect(是工作日(d)).toBe(false);
      }
    }
  });
  it("跨北京零点：前一毫秒算前一天，整点算当天", async () => {
    const 零 = 北京时刻(日(1)).getTime(), 一零 = 北京时刻(下个周(1)).getTime();
    expect([顺延日("next", new Date(零 - 1)), 顺延日("next", new Date(零))]).toEqual([日(1), 日(2)]);
    expect([顺延日("mon", new Date(一零 - 1)), 顺延日("mon", new Date(一零))]).toEqual([下个周(1), calendarDay(new Date(一零 + 7 * 天))]);
    for (const [刻, 到] of [[零 - 1, 日(1)], [零, 日(2)]] as const) {
      vi.setSystemTime(刻);
      const a = await 计划通知("sales", await 计划("sales"));
      expect((await 处理通知卡点击(点击("next", a.id), { 现在: () => 刻 })).toast.content).toBe(`已顺延到 ${到}`);
    }
  });
});

describe("回调路由", () => {
  type 选 = { 钥?: string; 秒?: number; 签?: string | null; 明文?: boolean; 旧版?: boolean };
  const 请求 = (事件: unknown, o: 选 = {}) => {
    const 钥 = o.钥 ?? 甲钥;
    const raw = o.明文 ? JSON.stringify(事件) : JSON.stringify({ encrypt: 加密飞书事件(JSON.stringify(事件), 钥) });
    const ts = String(o.秒 ?? Math.floor(T0 / 1000));
    const headers = new Headers({ "content-type": "application/json" });
    if (o.签 !== null) {
      headers.set("x-lark-request-timestamp", ts);
      headers.set("x-lark-request-nonce", "n");
      headers.set("x-lark-signature", o.签 ?? (o.旧版 ? createHash("sha1").update(`${ts}n${甲码}${raw}`).digest("hex") : 算飞书事件签名(ts, "n", 钥, raw)));
    }
    return new NextRequest("https://crm.example.test/api/feishu/notice-card", { method: "POST", headers, body: raw });
  };
  it("对的点击：200 + 提示 + 新卡，真写了；链接校验回 challenge（开关关着也行）", async () => {
    const p = await 计划("sales"), a = await 计划通知("sales", p);
    const r = await POST(请求(点击("done", a.id)));
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ toast: { type: "success" }, card: { type: "raw", data: { schema: "2.0" } } });
    expect((await 读(p.id)).done).toBe(true);
    开关 = false;
    const u = await POST(请求({ type: "url_verification", token: 甲码, challenge: "c1" }, { 签: null }));
    expect(await u.json()).toEqual({ challenge: "c1" });
  });

  it("停付费停了飞书：停用前发出去的卡点了回停用原话，计划不动；握手照回（T-1813）", async () => {
    const p = await 计划("sales"), a = await 计划通知("sales", p), 前 = await 读(p.id);
    vi.stubEnv("CRM_PACKS_PAUSED", "飞书");
    const r = await POST(请求(点击("done", a.id)));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ toast: { type: "error", content: 停用话("飞书") } });
    expect(await 读(p.id)).toEqual(前);
    const u = await POST(请求({ type: "url_verification", token: 甲码, challenge: "c1" }, { 签: null }));
    expect(await u.json()).toEqual({ challenge: "c1" });
  });
  it("签名错、没签名、过期、校验码错、应用号错 / 没带、旧版签名、乙的密钥：401，不写，日志不带正文", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const p = await 计划("sales"), a = await 计划通知("sales", p), 事 = 点击("done", a.id);
    const 坏: [unknown, 选][] = [
      [事, { 签: "0".repeat(64) }], [{ open_id: "ou_sales", open_message_id: "om_1", token: "c-card", action: { tag: "button", value: 事.event.action.value } }, { 旧版: true, 明文: true }], [事, { 签: null }], [事, { 签: null, 明文: true }], [事, { 秒: T0 / 1000 - 301 }], [事, { 钥: "fake-yi-key" }],
      [{ ...事, header: { ...事.header, token: "bad" } }, {}], [{ ...事, header: { ...事.header, app_id: "cli_yi" } }, {}], [{ ...事, header: { ...事.header, app_id: undefined } }, {}],
    ];
    for (const [i, [e, o]] of 坏.entries()) expect((await POST(请求(e, o))).status, String(i)).toBe(401);
    expect((await 读(p.id)).done).toBe(false);
    const 日志 = JSON.stringify(err.mock.calls);
    for (const 字 of [a.id, "ou_sales", 甲钥, 甲码]) expect(日志).not.toContain(字);
  });
  it("甲的密钥打乙的路由：401", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    for (const [k, v] of Object.entries({ APP_ID: "cli_yi", APP_SECRET: "fake", ENCRYPT_KEY: "fake-yi-key", VERIFICATION_TOKEN: "fake-yi-token" })) vi.stubEnv(`ENT_FEISHU_BOT_${k}`, v);
    expect((await 乙POST(请求(点击("done", "x")))).status).toBe(401);
  });
  it.each(["ENT_FEISHU_APP_ENCRYPT_KEY", "ENT_FEISHU_APP_VERIFICATION_TOKEN", "ENT_FEISHU_APP_ID"])("缺 %s：503", async (k) => {
    vi.stubEnv(k, "");
    expect((await POST(请求(点击("done", "x")))).status).toBe(503);
  });
  it("不是企业版 404；体太大 413；收消息事件回 200 但不落库", async () => {
    const 大 = new NextRequest("https://crm.example.test/api/feishu/notice-card", { method: "POST", body: "x".repeat(1024 * 1024 + 1) });
    expect((await POST(大)).status).toBe(413);
    const r = await POST(请求({ schema: "2.0", header: { event_id: "m", event_type: "im.message.receive_v1", token: 甲码, app_id: 甲号 }, event: { message: { message_id: "om" } } }));
    expect(r.status).toBe(200);
    expect(await prisma.inboundCommunicationIngest.count()).toBe(0);
    vi.stubEnv("CRM_ENTERPRISE", "");
    expect((await POST(请求(点击("done", "x")))).status).toBe(404);
  });
});

import { 钟上见面提醒, 见面提醒起点key } from "@/lib/enterprise/prebrief-push";
import { 到期提醒扫一遍明细 } from "@/lib/enterprise/due-notice";
import { 在一轮里 } from "@/lib/enterprise/digest-round";
import { 等通知推完 } from "@/lib/enterprise/notify";

describe("到期和见面合成一张带按钮的卡（T-0738）", () => {
  const 见面行 = "11:00 和测试甲厂的上门拜访";
  beforeEach(() => { 还原.push(注入开关读取((k: string) => (k === "feishu-notice-card" || k === "prebrief" || k === "prebrief-push" ? true : undefined))); });
  /** 重画后「同一条提醒里的其他通知」那一块；见面那条计划自己当天的到期行另算 */
  const 其他块 = (卡: string) => /同一条提醒里的其他(?:[^"\\]|\\.)*/.exec(卡)![0];
  async function 发合卡() {
    const c = await prisma.customer.create({ data: { name: "测试甲厂", phone: "", salesOwnerId: 人.sales } });
    const 项目 = await prisma.project.create({ data: { customerId: c.id, name: `项${++序}`, phase: "线索", node: "潜客培育", ownerId: 人.sales, creatorId: 人.sales } });
    const 会 = await prisma.followPlan.create({ data: { subject: "谈样品", method: "上门拜访", plannedAt: new Date(T0 + 3_600_000), plannedHasTime: true, ownerId: 人.sales, customerId: c.id } });
    const p = await 计划("sales");
    await setSetting(见面提醒起点key, new Date(T0 - 7_200_000).toISOString());
    await 在一轮里(async () => { await 到期提醒扫一遍明细(new Date(T0)); await 钟上见面提醒(new Date(T0)); });
    await 等通知推完();
    const 出 = 发出();
    expect(出).toHaveLength(1);
    expect(出[0].content).toContain(见面行);
    const 行 = await prisma.entNotice.findFirstOrThrow({ where: { userId: 人.sales, dedupeKey: { contains: p.id } } });
    const ns = 按钮们(JSON.parse(出[0].content))[0].ns;
    return { c, 项目, 会, 首发: 出[0].content, 办: async () => JSON.stringify(await 点("done", 行.id, ns)) };
  }

  it("首发标题带见面钟点、不带客户名；点完成重画后见面那行还在", async () => {
    const { 首发, 办 } = await 发合卡();
    const 题 = JSON.stringify((JSON.parse(首发) as { header: unknown }).header);
    expect(题).toContain("11:00 有见面，另有 2 条通知");
    expect(题).not.toContain("测试甲厂");
    const 卡 = await 办();
    expect(其他块(卡)).toContain(`见面提醒 1 条：1. ${见面行}`);
    expect(卡).not.toContain("小时后");
  });

  const 变了: [string, (x: Awaited<ReturnType<typeof 发合卡>>) => Promise<unknown>][] = [
    ["客户连计划转给了别人", async ({ c, 项目, 会 }) => {
      await prisma.customer.update({ where: { id: c.id }, data: { salesOwnerId: 人.other } });
      await prisma.project.update({ where: { id: 项目.id }, data: { ownerId: 人.other, creatorId: 人.other } });
      await prisma.followPlan.update({ where: { id: 会.id }, data: { ownerId: 人.other } });
    }],
    ["改了期", ({ 会 }) => prisma.followPlan.update({ where: { id: 会.id }, data: { plannedAt: new Date(T0 + 7_200_000) } })],
    ["删了", ({ 会 }) => prisma.followPlan.delete({ where: { id: 会.id } })],
    ["勾了完成", ({ 会 }) => prisma.followPlan.update({ where: { id: 会.id }, data: { done: true } })],
  ];
  it("客户连计划转走后，整张卡都不出这位客户的见面钟点和名字（到期行写「不归你」）", async () => {
    const x = await 发合卡();
    await 变了[0][1](x);
    忘掉企业版范围();
    const 卡 = await x.办();
    expect(卡).not.toContain("测试甲厂");
    expect(卡).not.toContain("11:00");
  });
  it.each(变了)("点之前见面那条%s：重画只写条数、不出客户名", async (_, 改) => {
    const x = await 发合卡();
    await 改(x);
    忘掉企业版范围();
    const 块 = 其他块(await x.办());
    expect(块).toContain("见面提醒 1 条");
    expect(块).not.toContain("测试甲厂");
  });
});

describe("页面动作没登记（T-1798）：回没办成，库里不动", () => {
  let 原表: 页面动作表 | undefined;
  beforeEach(() => {
    原表 = (globalThis as unknown as { __agentPageActs?: 页面动作表 }).__agentPageActs;
    登记页面动作(null);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => 登记页面动作(原表 ?? null));

  it.each(["done", "next"])("提醒卡按钮 %s：不说成功，计划和日志都不动", async (act) => {
    const p = await 计划("sales"), a = await 计划通知("sales", p);
    const 前 = await 读(p.id);
    expect((await 点(act, a.id)).toast).toEqual({ type: "error", content: "没有办成，请到系统里办" });
    expect(await 读(p.id)).toEqual(前);
    expect(await 留痕数()).toBe(0);
  });

  it("改飞书记进项目的沟通内容：回没接上的话，原文不动", async () => {
    const f = await prisma.followUp.create({ data: { customerId: await 客("sales"), ownerId: 人.sales, type: "跟进", method: "电话沟通", title: "原来的标题", content: "原来的内容", occurredAt: new Date(T0) } });
    const 我 = await prisma.user.findUniqueOrThrow({ where: { id: 人.sales } });
    expect(await 真改内容(我, f.id, "改后的内容")).toContain("页面动作「saveFollowUp」没接上");
    expect(await prisma.followUp.findUniqueOrThrow({ where: { id: f.id } })).toEqual(f);
  });
});
