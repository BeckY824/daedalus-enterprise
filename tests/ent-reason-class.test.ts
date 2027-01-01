/**
 * T-1041 手填原因的 AI 归类：遮名、补跑抢占、停用后恢复、人改过不覆盖、改类别和确认「重复线索」的权限。
 * AI 全是注入的假判官；人名、公司名、号码都是编造的；时钟由测试注入。真接口验收见 tests/ai-eval/reason-class.eval.test.ts
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const 桩 = vi.hoisted(() => ({ 我: { id: "", name: "", role: "SALES" }, 开: true, 视图: false }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 桩.我, getCurrentUser: async () => 桩.我 }));
// 桩在开关那一层：桩 reason-text-db 会因循环引用让归类那边拿到没桩的那份
vi.mock("@/lib/capability", async (原) => {
  const m = await 原<typeof import("@/lib/capability")>();
  return { ...m, 新功能开着: (...a: Parameters<typeof m.新功能开着>) => (a[0] === m.能力表.原因填写 ? 桩.开 : m.新功能开着(...a)) };
});
vi.mock("@/lib/biz-core/view-as", async (原) => {
  const m = await 原<typeof import("@/lib/biz-core/view-as")>();
  return { ...m, 视图写拦: async (动作?: string) => { if (桩.视图 && 动作?.startsWith("EntReasonClass.")) throw new m.视图只读错误(); return m.视图写拦(动作); } };
});

import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 忘掉跨请求记住的 } from "@/lib/request-memo";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 权限组织 } from "@/lib/biz-core/org";
import { 重复线索id } from "@/lib/biz-core/cust-status-auto-db";
import { chatMessagesJSON } from "@/lib/llm";
import { 遮原文们 } from "@/lib/enterprise/reason-mask";
import { 归原因, 钟上归原因, 设归类调度, 占用毫秒, type 归类判官 } from "@/lib/enterprise/reason-class-run";
import { 请归原因, 记原因待归 } from "@/lib/biz-core/reason-enroll";
import { 能定类别, 读类别现状 } from "@/lib/enterprise/reason-class-edit";
import { 类别名单, 默认丢单类别 } from "@/lib/enterprise/reason-class";
import { 改原因类别, 确认重复线索 } from "@/actions/reason-class-actions";

type 人 = { id: string; name: string; role: string };
let 系管: 人, 上级: 人, 别的上级: 人, 销售: 人, 同事: 人, 管理员: 人, 教练: 人;
const T0 = new Date(992_570_400_000);
const 后 = (分: number) => new Date(T0.getTime() + 分 * 60_000);
const 句 = "客户那边说这个需求今年已经不做了";
const 答 = (名: string | null) => vi.fn<归类判官>(async () => 名);

async function 造人(email: string, name: string, role: string, bizRole: string, managerId?: string): Promise<人> {
  const u = await raw.user.create({ data: { email, name, title: "", role, password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole, managerId: managerId ?? null } });
  return { id: u.id, name, role };
}
let 序 = 0;
async function 判无效(原文 = 句, 写的人 = 销售) {
  const c = await raw.customer.create({ data: { name: `编造展具${++序}号店`, phone: "", salesOwnerId: 写的人.id } });
  const p = await raw.project.create({ data: { name: `编造项目${序}`, customerId: c.id, ownerId: 写的人.id, creatorId: 写的人.id } });
  await raw.entLeadVerify.create({ data: { projectId: p.id, invalidReason: 原文 } });
  const id = await raw.$transaction((tx) => 记原因待归(tx as never, { 来源: "判无效", sourceId: p.id, 原文, authorId: 写的人.id }));
  return { id, p: p.id };
}
const 行 = (id: string) => raw.entReasonClass.findUniqueOrThrow({ where: { id } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  忘掉跨请求记住的();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.stubEnv("LLM_API_KEY", "");
  桩.开 = true; 桩.视图 = false;
  系管 = await 造人("sa@x", "系管某某", "ADMIN", "director");
  上级 = await 造人("m1@x", "上级某某", "MANAGER", "sales_mgr", 系管.id);
  别的上级 = await 造人("m2@x", "旁组某某", "MANAGER", "sales_mgr", 系管.id);
  销售 = await 造人("s1@x", "销售某某", "SALES", "sales", 上级.id);
  同事 = await 造人("s2@x", "欧阳测试", "SALES", "sales", 上级.id);
  管理员 = await 造人("a@x", "只读某某", "ADMIN", "admin");
  教练 = await 造人("c@x", "教练某某", "SALES", "coach");
});
afterEach(() => { 设归类调度(null); vi.unstubAllEnvs(); vi.unstubAllGlobals(); 忘掉企业版范围(); });

describe("送出前遮掉（用例 21）", () => {
  it("号码、邮箱、别的客户的全名 / 去尾 / 简称 / 回收站里的、联系人、同事都不出去，翻页不漏", async () => {
    await raw.customer.createMany({ data: [
      { name: "深圳市蓝鲸编造科技有限公司", phone: "", salesOwnerId: 同事.id },
      { name: "北辰虚构集团", shortName: "北辰虚", phone: "", salesOwnerId: 同事.id },
      { name: "赤道假想公司", phone: "", salesOwnerId: 同事.id, deletedAt: T0 },
    ] });
    const c = await raw.customer.findFirstOrThrow({ where: { shortName: "北辰虚" } });
    await raw.contact.createMany({ data: [{ name: "诸葛假名", customerId: c.id }, { name: "Li", customerId: c.id }] });
    const 文 = "和蓝鲸编造科技重复，也叫 深圳市 蓝鲸编造科技（有限公司），北辰虚也是，赤道假想公司；找诸葛 假名、LI、欧阳测试，电话 138-0000-0001、１３８００００００02，a.b@x.com，微信 wxid_ab12，delivery 太慢";
    const [出, 另] = await 遮原文们([文, 句], 1);
    for (const x of ["蓝鲸", "北辰", "赤道", "诸葛", "假名", "LI", "欧阳", "138", "１３８", "0001", "x.com", "wxid"]) expect(出).not.toContain(x);
    expect(出).toContain("delivery 太慢");
    expect(出).toContain("重复");
    expect(另).toBe(句);
  });
  it("名字整个是通用词的客户不遮，带着通用词的全名照遮", async () => {
    await raw.customer.createMany({ data: [
      { name: "测试", phone: "", salesOwnerId: 销售.id }, { name: "重复", phone: "", salesOwnerId: 销售.id }, { name: "测试编造灯具厂", phone: "", salesOwnerId: 销售.id },
    ] });
    const [句] = await 遮原文们(["这个客户是重复的测试数据，和测试编造灯具厂不是一家"]);
    expect(句).toContain("这个客户是重复的测试数据");
    expect(句).not.toContain("编造灯具厂");
  });
  it("判官拿到的就是遮过的", async () => {
    await 判无效("和欧阳测试手上那家重复，电话 13800000001");
    const 判 = 答("其他");
    await 归原因(null, { 现在: T0, 判官: 判 });
    expect(判.mock.calls[0][0]).toBe("和[同事]手上那家重复，电话 [号码]");
  });
});

describe("归类和补跑（用例 16、17）", () => {
  it("归上：名单里的一类，同一原文三行只问一次", async () => {
    const 们 = [await 判无效(), await 判无效(), await 判无效()];
    const 判 = 答("需求不存在");
    expect(await 归原因(们.map((x) => x.id), { 现在: T0, 判官: 判 })).toEqual({ 问了: 1, 归了: 3 });
    expect(判).toHaveBeenCalledTimes(1);
    for (const x of 们) expect(await 行(x.id)).toMatchObject({ status: "已归", category: "需求不存在", aiCategory: "需求不存在", by: "AI" });
  });
  it("名单外、超时：各算一次，补跑能归上；满 3 次记归不出、不再问", async () => {
    const a = await 判无效();
    await 归原因([a.id], { 现在: T0, 判官: 答("随便编的类") });
    expect(await 行(a.id)).toMatchObject({ status: "待归纳", tries: 1, category: null });
    await 归原因(null, { 现在: 后(2), 判官: () => new Promise(() => {}), 超时: 20 });
    expect(await 行(a.id)).toMatchObject({ status: "待归纳", tries: 2 });
    await 归原因(null, { 现在: 后(4), 判官: 答(null) });
    expect(await 行(a.id)).toMatchObject({ status: "归不出", tries: 3 });
    const b = await 判无效("另外写的一句完全不同的原因");
    const 判 = 答("其他");
    await 归原因(null, { 现在: 后(6), 判官: 答("随便编的类") });
    await 归原因(null, { 现在: 后(8), 判官: 判 });
    expect(判).toHaveBeenCalledTimes(1);
    expect(await 行(b.id)).toMatchObject({ status: "已归", category: "其他", tries: 1 });
  });
  it("AI 没配、额度不够、连不上很久：一次都不算，恢复后接着归上", async () => {
    const a = await 判无效();
    for (let i = 0; i < 5; i++) expect(await 钟上归原因({ 现在: 后(i * 2) })).toMatchObject({ 停因: "AI没开" });
    const 没额度 = async () => { throw Object.assign(new Error("x"), { status: 402 }); };
    const 断网 = async () => { throw new TypeError("fetch failed"); };
    for (let i = 5; i < 10; i++) expect(await 钟上归原因({ 现在: 后(i * 2), 判官: i % 2 ? 没额度 : 断网 })).toMatchObject({ 停因: "AI没问到" });
    expect(await 行(a.id)).toMatchObject({ status: "待归纳", tries: 0 });
    await 钟上归原因({ 现在: 后(60 * 24 * 90), 判官: 答("其他") });
    expect(await 行(a.id)).toMatchObject({ status: "已归", tries: 0 });
  });
  it("两遍同时补跑：每段原文只问一次、每行只归一次；没过占用时间不能再抢，过了可以", async () => {
    for (const x of [句, 句, "另外写的一句完全不同的原因"]) await 判无效(x);
    const 判 = vi.fn<归类判官>(async () => { await new Promise((r) => setTimeout(r, 30)); return "其他"; });
    const [x, y] = await Promise.all([归原因(null, { 现在: T0, 判官: 判 }), 归原因(null, { 现在: new Date(T0.getTime() + 5), 判官: 判 })]);
    expect(判).toHaveBeenCalledTimes(2);
    expect(x.归了 + y.归了).toBe(3);
    const c = await 判无效("第三句写的又是别的事情了");
    await raw.entReasonClass.update({ where: { id: c.id }, data: { triedAt: T0 } });
    const 再 = 答("其他");
    await 归原因(null, { 现在: new Date(T0.getTime() + 占用毫秒 - 1), 判官: 再 });
    expect(再).not.toHaveBeenCalled();
    await 归原因(null, { 现在: new Date(T0.getTime() + 占用毫秒 + 1), 判官: 再 });
    expect(再).toHaveBeenCalledTimes(1);
  });
  it("一次最多问 5 段，剩下的下一遍接着", async () => {
    for (let i = 0; i < 7; i++) await 判无效(`第${"甲乙丙丁戊己庚"[i]}句写的是互不相同的原因`);
    const 判 = 答("其他");
    await 归原因(null, { 现在: T0, 判官: 判 });
    expect(判).toHaveBeenCalledTimes(5);
    await 归原因(null, { 现在: 后(1), 判官: 判 });
    expect(判).toHaveBeenCalledTimes(7);
  });
  it("等 AI 时人改了类别 / 原因重写了 / 原处清空了：迟到的结果都不写", async () => {
    const a = await 判无效(), b = await 判无效("另外写的一句完全不同的原因"), c = await 判无效("第三句写的又是别的事情了");
    桩.我 = 上级;
    const 问过: string[] = [];
    await 归原因(null, { 现在: T0, 判官: async (文) => {
      问过.push(文);
      if (文 === 句) expect(await 改原因类别({ 来源: "判无效", sourceId: a.p, hash: (await 行(a.id)).hash }, "客户终止")).toEqual({ ok: true });
      else if (文.startsWith("另外")) await raw.$transaction((tx) => 记原因待归(tx as never, { 来源: "判无效", sourceId: b.p, 原文: "另外写的一句完全不同的原因", authorId: 销售.id }));
      else await raw.entLeadVerify.update({ where: { projectId: c.p }, data: { invalidReason: null } });
      return "其他";
    } });
    expect(问过.length).toBe(3);
    expect(await 行(a.id)).toMatchObject({ status: "已归", category: "客户终止", by: "人", editedById: 上级.id });
    expect(await 行(b.id)).toMatchObject({ status: "待归纳", category: null, triedAt: null });
    expect(await 行(c.id)).toMatchObject({ status: "待归纳", category: null });
    const 判 = 答("其他");
    await 归原因(null, { 现在: 后(2), 判官: 判 });
    expect(判).toHaveBeenCalledTimes(1); // 只问 b；c 对不上原处，作废不问
    expect(await 行(c.id)).toMatchObject({ status: "归不出", by: "系统" });
    expect((await 行(a.id)).category).toBe("客户终止");
  });
  it("开关关着：钟和提交后那次都不动；提交后那次出错不往外抛", async () => {
    const a = await 判无效();
    const 排 = vi.fn();
    设归类调度(排);
    桩.开 = false;
    请归原因([a.id]);
    expect(await 钟上归原因({ 现在: T0, 判官: 答("其他") })).toBeNull();
    expect(排).not.toHaveBeenCalled();
    expect((await 行(a.id)).status).toBe("待归纳");
    桩.开 = true;
    设归类调度(() => { throw new Error("坏了"); });
    expect(() => 请归原因([a.id])).not.toThrow();
  });
  it("丢单字典空着用六项，配了用字典", async () => {
    expect((await 类别名单("终止或丢单")).map((x) => x.名)).toEqual([...默认丢单类别]);
    await raw.entDictItem.create({ data: { id: "lost-x", kind: "lost", name: "编造丢单项", sort: 0 } });
    expect(await 类别名单("终止或丢单")).toEqual([{ 名: "编造丢单项", id: "lost-x" }]);
  });
});

describe("「重复线索」确认和改类别的权限", () => {
  const 待确认的 = async (写的人 = 销售) => {
    const a = await 判无效("重复线索；和另一位重复，之前已经在跟", 写的人);
    await 归原因([a.id], { 现在: T0, 判官: 答("重复线索") });
    const r = await 行(a.id);
    expect(r).toMatchObject({ status: "待确认", category: null, categoryId: null, aiCategory: "重复线索" });
    return { ...a, 入: { 来源: "判无效" as const, sourceId: a.p, hash: r.hash } };
  };
  const 以 = <T,>(u: 人, fn: () => Promise<T>) => { 桩.我 = u; return 以谁的身份(u.id, fn); };

  it("归成重复线索先待确认，只通知直属上级", async () => {
    await 待确认的();
    const 通 = await raw.entNotice.findMany({ where: { kind: "重复线索确认" } });
    expect(通.map((x) => x.userId)).toEqual([上级.id]);
    expect(通[0].title).toMatch(/^有一条无效原因可能是「重复线索」，待您确认：.+/); // 写明是哪条线索（T-1546）
  });
  it("逐角色：写的人、同事、旁组上级、只读管理员、教练都不能；直属上级、系统管理员能，并记操作日志", async () => {
    const a = await 待确认的();
    for (const u of [销售, 同事, 别的上级, 管理员, 教练]) {
      expect(await 以(u, () => 确认重复线索(a.入)), u.name).toMatchObject({ ok: false });
      expect(await 以(u, () => 改原因类别(a.入, "其他")), u.name).toMatchObject({ ok: false });
      const 见 = await 以(u, async () => 读类别现状(u, await 权限组织(), "判无效", [a.p]));
      expect(见.get(a.p), u.name).toMatchObject({ 能改: false, 名单: [] });
    }
    expect((await 行(a.id)).status).toBe("待确认");
    expect(await raw.auditLog.count({ where: { action: { startsWith: "reason-" } } })).toBe(0);
    expect(await 以(上级, () => 确认重复线索(a.入))).toEqual({ ok: true });
    expect(await 行(a.id)).toMatchObject({ status: "已归", category: "重复线索", categoryId: 重复线索id, by: "人", editedById: 上级.id });
    expect(await 以(上级, () => 确认重复线索(a.入))).toMatchObject({ ok: false }); // 已处理过
    expect(await 以(系管, () => 改原因类别(a.入, "其他"))).toEqual({ ok: true });
    expect(await 行(a.id)).toMatchObject({ category: "其他", aiCategory: "重复线索", editedById: 系管.id });
    expect((await raw.auditLog.findMany({ where: { action: { startsWith: "reason-" } } })).map((x) => x.action).sort()).toEqual(["reason-class-edit", "reason-dup-confirm"]);
  });
  it("写的人是系统管理员能确认自己的；是销售管理不能确认自己的；直属上级是教练的不能", async () => {
    const a = await 待确认的(系管), b = await 待确认的(上级);
    expect(await 以(系管, () => 确认重复线索(a.入))).toEqual({ ok: true });
    expect(await 以(上级, () => 确认重复线索(b.入))).toMatchObject({ ok: false });
    await raw.entMember.update({ where: { userId: 销售.id }, data: { managerId: 教练.id } });
    忘掉企业版范围();
    忘掉跨请求记住的();
    expect(能定类别(await 以(教练, () => 权限组织()), 教练, 销售.id)).toBe(false);
  });
  it("切换视角、开关关着、名单外、指纹不对、没接的来源：都拒，库不变", async () => {
    const a = await 待确认的();
    桩.视图 = true;
    for (const f of [() => 确认重复线索(a.入), () => 改原因类别(a.入, "其他")]) expect(await 以(系管, f).catch(() => ({ ok: false }))).toMatchObject({ ok: false });
    桩.视图 = false; 桩.开 = false;
    expect(await 以(系管, () => 确认重复线索(a.入))).toMatchObject({ ok: false });
    桩.开 = true;
    expect(await 以(上级, () => 改原因类别(a.入, "随便编的类"))).toMatchObject({ ok: false });
    expect(await 以(上级, () => 改原因类别({ ...a.入, hash: "旧的" }, "其他"))).toMatchObject({ ok: false });
    expect(await 以(系管, () => 改原因类别({ ...a.入, 来源: "转让" }, "其他"))).toMatchObject({ ok: false });
    expect(await 行(a.id)).toMatchObject({ status: "待确认", editedById: null });
  });
});

const 配AI = () => { vi.stubEnv("LLM_API_KEY", "fake"); vi.stubEnv("LLM_BASE_URL", "http://127.0.0.1:9/v1"); vi.stubEnv("LLM_MODEL", "fake"); invalidateSettingsCache(); };
const 打桩 = (f: () => Promise<Response>) => { const 发 = vi.fn(f); vi.stubGlobal("fetch", 发); return 发; };
const 回码 = (status: number, message = "x") => async () => new Response(JSON.stringify({ error: { message } }), { status, headers: { "Content-Type": "application/json" } });

describe("真判官：没问到的不算次数", () => {
  it("断网：补跑几遍都不算次数，一遍碰到就停", async () => {
    配AI();
    const 发 = 打桩(async () => { throw new TypeError("fetch failed"); });
    const a = await 判无效();
    await 判无效("另外写的一句完全不同的原因");
    for (let i = 0; i < 3; i++) expect(await 归原因(null, { 现在: 后(i * 2) })).toMatchObject({ 问了: 0, 停因: "AI没问到" });
    // 两段活，每遍只撞一段就停（chatMessagesJSON 自己会去掉 response_format 再发一次，所以一遍 2 个请求）
    expect(发).toHaveBeenCalledTimes(6);
    expect(await 行(a.id)).toMatchObject({ status: "待归纳", tries: 0 });
  });
});

const 试问句 = "客户暂时没有需求";
/** 请求里带着被拒那几个字的回错误码，别的（含试问那句）正常回 */
const 只拒 = (词: readonly string[], status = 400) => {
  const 发 = vi.fn(async (_: unknown, o: { body: string }) => 词.some((x) => o.body.includes(x))
    ? 回码(status, "Content Exists Risk")()
    : new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ 类别: "客户终止" }) }, finish_reason: "stop" }] }), { status: 200, headers: { "Content-Type": "application/json" } }));
  vi.stubGlobal("fetch", 发);
  return 发;
};
const 几句 = async (n: number, 前: string) => { const o: string[] = []; for (let i = 0; i < n; i++) o.push((await 判无效(`${前}第${"甲乙丙丁戊"[i]}句原因`)).id); return o; };
const 看 = async (ids: string[]) => { const o: string[] = []; for (const id of ids) { const r = await 行(id); o.push(`${r.status}/${r.tries}`); } return o; };
const 跑 = async (轮: number) => { for (let i = 0; i < 轮; i++) await 归原因(null, { 现在: 后(i * 2) }); };

describe("真判官：上游拒这句原文", () => {
  it("只拒原文：算一次、接着问下一段，满 3 次停在归不出、不再调", async () => {
    配AI();
    const 发 = 只拒([句, "另外写的"]);
    const a = await 判无效(), b = await 判无效("另外写的一句完全不同的原因");
    expect(await 归原因(null, { 现在: T0 })).toEqual({ 问了: 2, 归了: 0 });
    for (let i = 1; i < 3; i++) await 归原因(null, { 现在: 后(i * 2) });
    for (const x of [a, b]) expect(await 行(x.id)).toMatchObject({ status: "归不出", tries: 3 });
    const 次 = 发.mock.calls.length;
    await 归原因(null, { 现在: 后(60) });
    expect(发).toHaveBeenCalledTimes(次);
  });
  it.each([400, 413, 422])("型号填错一类（全回 %i），五段待归：试问也不成，一次都不算", async (码) => {
    配AI();
    打桩(回码(码));
    const a = await 几句(5, "型号错");
    expect(await 归原因(null, { 现在: T0 })).toEqual({ 问了: 0, 归了: 0, 停因: "AI没问到" });
    await 跑(3);
    expect(await 看(a)).toEqual(Array(5).fill("待归纳/0"));
  });
  it("试问回 200 但不是 JSON 算问成了：原文被拒照样算次数", async () => {
    配AI();
    vi.stubGlobal("fetch", vi.fn(async (_: unknown, o: { body: string }) => (o.body.includes(试问句) ? new Response("<html>登录</html>", { status: 200 }) : 回码(400, "Content Exists Risk")())));
    const a = await 几句(1, "坏回包");
    await 跑(3);
    expect(await 看(a)).toEqual(["归不出/3"]);
  });
  it("控制台只记状态码和错误类型，不带上游正文", async () => {
    配AI();
    const 记: string[] = [];
    const 盯 = vi.spyOn(console, "warn").mockImplementation((...x: unknown[]) => { 记.push(x.map(String).join(" ")); });
    const 问 = () => chatMessagesJSON([{ role: "user", content: "x" }], { 不重发: true }).catch(() => null);
    打桩(async () => new Response(JSON.stringify({ error: { message: "编造原文甲", type: "invalid_request_error" } }), { status: 400 }));
    await 问();
    expect(记.join("\n")).toContain("400");
    expect(记.join("\n")).toContain("invalid_request_error");
    打桩(async () => new Response("<html>编造原文乙</html>", { status: 200 }));
    await 问();
    expect(记.join("\n")).toContain("不是 JSON");
    expect(记.join("\n")).not.toContain("编造原文");
    盯.mockRestore();
  });
  it("抛出的错只带状态码和错误类型，不带上游正文", async () => {
    配AI();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    打桩(async () => new Response(JSON.stringify({ error: { message: "编造原文丙", type: "invalid_request_error" } }), { status: 400 }));
    const e = (await chatMessagesJSON([{ role: "user", content: "x" }], { 不重发: true }).catch((x: unknown) => x)) as Error & { status?: number };
    expect(e.message).toBe("接口返回 400（invalid_request_error）");
    expect(e.status).toBe(400);
    vi.mocked(console.warn).mockRestore();
  });
  it("型号填错、只有一段待归：也不算次数", async () => {
    配AI();
    打桩(回码(400, "Model Not Exist"));
    const a = await 几句(1, "型号错");
    await 跑(3);
    expect(await 看(a)).toEqual(["待归纳/0"]);
  });
  it("三段原文真被拒、没有别的待归：照样停在归不出，每轮只试问一次", async () => {
    配AI();
    const 发 = 只拒(["被拒"]);
    const a = await 几句(3, "被拒");
    await 归原因(null, { 现在: T0 });
    expect(发.mock.calls.filter(([, o]) => o.body.includes(试问句))).toHaveLength(1);
    await 跑(20);
    expect(await 看(a)).toEqual(Array(3).fill("归不出/3"));
  });
  it("五段里一段被拒：只有它归不出", async () => {
    配AI();
    只拒(["被拒"]);
    const a = await 几句(1, "被拒"), b = await 几句(4, "正常");
    await 跑(6);
    expect(await 看([...a, ...b])).toEqual(["归不出/3", ...Array(4).fill("已归/0")]);
  });
  it("401、402、429、5xx：不算次数，这一轮停下，不逐条撞", async () => {
    配AI();
    const a = await 判无效();
    await 判无效("另外写的一句完全不同的原因");
    for (const [i, 码] of [401, 402, 429, 500, 503].entries()) {
      const 发 = 打桩(回码(码));
      expect(await 归原因(null, { 现在: 后(i * 2) }), String(码)).toMatchObject({ 问了: 0, 停因: "AI没问到" });
      expect(发.mock.calls.length, String(码)).toBe(1);
    }
    expect(await 行(a.id)).toMatchObject({ status: "待归纳", tries: 0 });
  });
});

describe("「重复线索」通知发给确认得了的人", () => {
  const 收到的 = async (改: () => Promise<unknown>) => {
    await 改();
    忘掉企业版范围();
    忘掉跨请求记住的();
    await 判无效();
    await 归原因(null, { 现在: T0, 判官: 答("重复线索") });
    return (await raw.entNotice.findMany({ where: { kind: "重复线索确认" } })).map((x) => x.userId);
  };
  const 换上级 = (id: string | null) => () => raw.entMember.update({ where: { userId: 销售.id }, data: { managerId: id } });
  it.each([
    ["销售教练", () => 换上级(教练.id)()],
    ["只读管理员", () => 换上级(管理员.id)()],
    ["停用了", () => raw.user.update({ where: { id: 上级.id }, data: { active: false } })],
    ["没设", () => 换上级(null)()],
  ] as const)("直属上级是%s：发系统管理员", async (_, 改) => {
    expect(await 收到的(改)).toEqual([系管.id]);
  });
});

describe("字典里改名 / 停用 / 新建同名后，重复线索仍要确认", () => {
  const 改固定项 = async (data: { name?: string; active?: boolean }) => {
    await 类别名单("判无效");
    await raw.entDictItem.update({ where: { id: 重复线索id }, data });
  };
  const 新建同名 = () => raw.entDictItem.create({ data: { id: "invalid-new", kind: "invalid", name: "重复线索", sort: 99 } });
  const 归成 = async (名: string) => {
    忘掉跨请求记住的();
    const a = await 判无效();
    await 归原因(null, { 现在: T0, 判官: 答(名) });
    return { ...a, 行: await 行(a.id) };
  };
  const 确认 = (a: { p: string; 行: { hash: string } }) => { 桩.我 = 上级; return 以谁的身份(上级.id, () => 确认重复线索({ 来源: "判无效", sourceId: a.p, hash: a.行.hash })); };
  it("改名：固定那一项照 id 认", async () => {
    await 改固定项({ name: "重复录入" });
    const a = await 归成("重复录入");
    expect(a.行.status).toBe("待确认");
    expect(await 确认(a)).toEqual({ ok: true });
    expect(await 行(a.id)).toMatchObject({ category: "重复录入", categoryId: 重复线索id });
  });
  it("新建同名：归到新项也先确认，确认后记新项", async () => {
    await 改固定项({ name: "重复录入" });
    await 新建同名();
    const a = await 归成("重复线索");
    expect(a.行).toMatchObject({ status: "待确认", category: null });
    expect(await 确认(a)).toEqual({ ok: true });
    expect(await 行(a.id)).toMatchObject({ status: "已归", category: "重复线索", categoryId: "invalid-new" });
  });
  it("停用：停了的不在名单里归不上；改名停用后新建同名的仍先确认", async () => {
    await 改固定项({ active: false });
    const a = await 归成("重复线索");
    expect(a.行).toMatchObject({ status: "待归纳", tries: 1 });
    await 改固定项({ name: "重复录入" });
    await 新建同名();
    忘掉跨请求记住的();
    await 归原因(null, { 现在: 后(2), 判官: 答("重复线索") });
    expect(await 行(a.id)).toMatchObject({ status: "待确认", category: null });
  });
});

describe("上级定过的类别，写的人再交一次", () => {
  const 定过 = async () => {
    const a = await 判无效();
    桩.我 = 上级;
    expect(await 以谁的身份(上级.id, async () => 改原因类别({ 来源: "判无效", sourceId: a.p, hash: (await 行(a.id)).hash }, "其他"))).toEqual({ ok: true });
    return a;
  };
  const 再交 = (p: string, 原文: string) => raw.$transaction((tx) => 记原因待归(tx as never, { 来源: "判无效", sourceId: p, 原文, authorId: 销售.id }));
  const 重归记录 = () => raw.auditLog.findMany({ where: { action: "reason-class-redo" } });
  it("原样：保留人定的，不重归", async () => {
    const a = await 定过();
    expect(await 再交(a.p, 句)).toBe(a.id);
    const 判 = 答("客户终止");
    await 归原因(null, { 现在: T0, 判官: 判 });
    expect(判).not.toHaveBeenCalled();
    expect(await 行(a.id)).toMatchObject({ status: "已归", category: "其他", by: "人", editedById: 上级.id });
    expect(await 重归记录()).toEqual([]);
  });
  it("改了字：重归，并记下原先谁定的", async () => {
    const a = await 定过();
    const 新 = "另外写的一句完全不同的原因";
    await raw.entLeadVerify.update({ where: { projectId: a.p }, data: { invalidReason: 新 } });
    await 再交(a.p, 新);
    await 归原因(null, { 现在: T0, 判官: 答("客户终止") });
    expect(await 行(a.id)).toMatchObject({ status: "已归", category: "客户终止", by: "AI", editedById: null });
    const [记] = await 重归记录();
    expect(记).toMatchObject({ userId: 销售.id, entity: "Project", entityId: a.p });
    expect(记.summary).toContain("上级某某");
    expect(记.summary).toContain("其他");
  });
  it("没带写的人：日志记「系统」，不记成定类别的上级改了字", async () => {
    const a = await 定过();
    await raw.$transaction((tx) => 记原因待归(tx as never, { 来源: "判无效", sourceId: a.p, 原文: "另外写的一句完全不同的原因", authorId: null }));
    const [记] = await 重归记录();
    expect(记).toMatchObject({ userId: "system", userName: "系统" });
    expect(记.summary).toContain("上级某某");
  });
});

describe("归类器没登记上（T-1798）", () => {
  it("请归原因不报错，类别行留着，每分钟那一遍补上", async () => {
    const { 登记归类器 } = await import("@/lib/biz-core/reason-enroll");
    const 存 = (globalThis as unknown as { __reasonClassifier?: (ids: readonly string[]) => void }).__reasonClassifier!;
    const { id } = await 判无效();
    登记归类器(null);
    try {
      expect(() => 请归原因([id])).not.toThrow();
      expect((await 行(id)).status).toBe("待归纳");
      await 归原因(null, { 现在: T0, 判官: 答((await 类别名单("判无效"))[0].名) });
      expect((await 行(id)).status).not.toBe("待归纳");
    } finally {
      登记归类器(存);
    }
  });
});
