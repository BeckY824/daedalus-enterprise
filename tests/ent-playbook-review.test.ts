/**
 * 打法回归：真数据拦截、改过稿的人不能审、按问题挑打法、查记录的话不带打法。
 * 走真「加上限定」的 prisma + 真会话票；不依赖日期：时刻都取库里读回的值或固定值。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const 罐 = vi.hoisted(() => ({ 票: new Map<string, string>() }));
const 假头 = vi.hoisted(() => () => ({
  cookies: async () => ({
    get: (n: string) => (罐.票.has(n) ? { name: n, value: 罐.票.get(n)! } : undefined),
    set: (n: string, v: string) => void 罐.票.set(n, v),
    delete: (n: string) => void 罐.票.delete(n),
  }),
  headers: async () => new Headers(),
}));
vi.mock("next/headers", 假头);
vi.mock("next/headers.js", 假头);
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { SignJWT } from "jose";
import { defaultClient as raw, prisma } from "@/lib/prisma";
import { readSecret } from "@/lib/secret";
import { resetDb } from "./reset";
import { 补两边分 } from "./playbook-scores";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 能力表, 注入授权读取 } from "@/lib/capability";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 视图票, 签视图票 } from "@/lib/enterprise/view-as";
import { 打法写 } from "@/lib/playbook-write-scope";
import { 备打法 } from "@/lib/agent/playbook-prompt";
import { agent端口 } from "@/packs/agent-ports";
import { 把关人键, 能审打法 } from "@/packs/coach/lib/playbook-gate";
import * as 动作 from "@/packs/coach/ui/playbook-actions";

type 人 = { id: string; role: string; name: string };
const 人们: Record<string, 人> = {};
let 还原: (() => void) | null = null;
const 固定时刻 = new Date(1_000_000_000_000);
const 没开 = { ok: false, error: "这个版本没有开通打法" };
const 问句 = "客户嫌贵怎么回";

const 签会话 = (sub: string) => new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(sub).setIssuedAt().setExpirationTime("1h").sign(new TextEncoder().encode(readSecret()));
/** 以 k 登录着调 f */
async function 作为<T>(k: string, f: () => Promise<T>): Promise<T> {
  罐.票.clear();
  罐.票.set("crm_session", await 签会话(人们[k].id));
  忘掉企业版范围();
  return 以谁的身份(人们[k].id, f);
}
/** 总管理登录着，切到 k 的视角 */
async function 切到(k: string) {
  罐.票.clear();
  罐.票.set("crm_session", await 签会话(人们.director.id));
  罐.票.set(视图票, await 签视图票(人们.director.id, 人们[k].id));
  忘掉企业版范围();
}

const 审过打法 = async (...参: Parameters<typeof 动作.审过打法>) => {
  await 补两边分(参[0]);
  return 动作.审过打法(...参);
};

beforeEach(async () => {
  await resetDb();
  罐.票.clear();
  invalidateSettingsCache();
  忘掉企业版范围();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  还原 = 注入授权读取(() => ({ 状态: "缺失", 原因: "无" }));
  for (const r of ["director", "coach", "coach2", "sales", "gate"] as const) {
    const u = await raw.user.create({ data: { email: `pb-${r}`, name: `名-${r}`, role: r === "director" ? "ADMIN" : "SALES", password: "x" } });
    await raw.entMember.create({ data: { userId: u.id, bizRole: r === "director" ? "director" : r.startsWith("coach") ? "coach" : "sales" } });
    人们[r] = { id: u.id, role: u.role, name: u.name };
  }
  await 把关([人们.gate.id]);
  await 写能力开关(能力表.打法, true);
});
afterEach(() => {
  还原?.();
  罐.票.clear();
  vi.unstubAllEnvs();
  清能力缓存();
  忘掉企业版范围();
});

async function 把关(ids: string[]) {
  await raw.setting.upsert({ where: { key: 把关人键 }, update: { value: JSON.stringify(ids) }, create: { key: 把关人键, value: JSON.stringify(ids) } });
  invalidateSettingsCache();
}
const 稿 = (层: "行业" | "教练", 标题 = "嫌价格高") => ({ 层, 标题, 业务线: null, 阶段: null, 信号: "客户说贵", 怎么判断: "先分清原因", 怎么说: `${标题}的说法`, 不许说: "不许直接降价" });
const 版 = (id: string) => raw.entPlaybookVersion.findUniqueOrThrow({ where: { id } });

async function 存送(作者: string, 层: "行业" | "教练", 标题?: string) {
  const r = await 作为(作者, () => 动作.存打法草稿(稿(层, 标题)));
  if (!r.ok) throw new Error(r.error);
  expect(await 作为(作者, () => 动作.送审打法(r.versionId))).toEqual({ ok: true });
  return { ...r, 送审于: (await 版(r.versionId)).submittedAt! };
}
async function 上线(作者: string, 层: "行业" | "教练", 标题?: string) {
  const r = await 存送(作者, 层, 标题);
  expect(await 作为("gate", () => 审过打法(r.versionId, r.送审于))).toEqual({ ok: true });
  return r;
}
const 取 = (k: string) => 作为(k, () => 备打法(agent端口(() => true).取打法, 人们[k].id, 问句));
const 标题们 = (段: string) => [...段.matchAll(/【(.+?)】(\S+)/g)].map((m) => `${m[1]}:${m[2]}`);

const 八个 = (): (() => Promise<unknown>)[] => [
  () => 动作.存打法草稿(稿("教练")),
  () => 动作.送审打法("x"),
  () => 动作.撤回打法("x"),
  () => 审过打法("x", 固定时刻),
  () => 动作.退回打法("x", 固定时刻, "改一下"),
  () => 动作.打法退回到某版("x", 1),
  () => 动作.列打法(),
  () => 动作.选教练打法(""),
];

import { 是问怎么回 } from "@/lib/agent/playbook-prompt";
describe("打法回归", () => {
  it("阶段里带手机号、客户全名要拒", async () => {
    await raw.customer.create({ data: { name: "测试甲乙丙公司", phone: "13800000000", salesOwnerId: 人们.sales.id } as never });
    const r1 = await 作为("coach", () => 动作.存打法草稿({ ...稿("教练"), 阶段: "13800000000" }));
    const r2 = await 作为("coach", () => 动作.存打法草稿({ ...稿("教练"), 阶段: "测试甲乙丙公司" }));
    expect([r1.ok, r2.ok]).toEqual([false, false]);
  });
  it("行业层：甲写、乙只改一字再送，改过的人都不能审", async () => {
    await raw.entMember.update({ where: { userId: 人们.sales.id }, data: { bizRole: "director" } });
    const r = await 作为("director", () => 动作.存打法草稿(稿("行业")));
    if (!r.ok) throw new Error(r.error);
    const r2 = await 作为("sales", () => 动作.存打法草稿({ ...稿("行业"), id: r.id, 不许说: "不许直接降价。" }));
    expect(r2.ok).toBe(true);
    expect(await 作为("sales", () => 动作.送审打法(r.versionId))).toEqual({ ok: true });
    const 审 = await 作为("director", async () => 审过打法(r.versionId, (await 版(r.versionId)).submittedAt!));
    expect(审.ok).toBe(false);
    const 送审于 = (await 版(r.versionId)).submittedAt!;
    for (const k of ["director", "sales"]) {
      expect((await 作为(k, () => 审过打法(r.versionId, 送审于))).ok).toBe(false);
      expect((await 作为(k, () => 动作.退回打法(r.versionId, 送审于, "再改改"))).ok).toBe(false);
    }
  });
  it("退回后别人改一个标点出新版，原来写的人仍不能审", async () => {
    await raw.entMember.update({ where: { userId: 人们.sales.id }, data: { bizRole: "director" } });
    const r = await 存送("director", "行业");
    expect(await 作为("gate", () => 动作.退回打法(r.versionId, r.送审于, "改一下"))).toEqual({ ok: true });
    const r2 = await 作为("sales", () => 动作.存打法草稿({ ...稿("行业"), id: r.id, 不许说: "不许直接降价。" }));
    if (!r2.ok) throw new Error(r2.error);
    expect(r2.versionId).not.toBe(r.versionId);
    expect(await 作为("sales", () => 动作.送审打法(r2.versionId))).toEqual({ ok: true });
    const 送审于 = (await 版(r2.versionId)).submittedAt!;
    expect((await 作为("director", () => 审过打法(r2.versionId, 送审于))).ok).toBe(false);
  });
  it("能用的全带给模型，对不对得上由模型判", async () => {
    await 上线("director", "行业", "催样品");
    expect(await 作为("sales", () => 备打法(agent端口(() => true).取打法, 人们.sales.id, "他说再考虑考虑我该怎么说"))).toEqual({ 段: expect.stringContaining("催样品"), 名单: ["催样品"] });
    await 上线("director", "行业", "嫌贵");
    const { 段 } = await 取("sales");
    expect(标题们(段).sort()).toEqual(["行业:催样品", "行业:嫌贵"]);
    expect(段).toContain("什么情况用：客户说贵");
    expect(段).toContain("最多用 3 条；对不上就不用");
  });
  it("平常的数字、阶段名不误拦", async () => {
    await raw.customer.create({ data: { name: "Testco Trading Ltd", phone: "13800000000", salesOwnerId: 人们.sales.id } as never });
    for (const 怎么说 of ["3 个月 15 天内交货", "2026 款有现货", "价格 1.5-1.8 万（含税），满 100 件减 10", "型号 A-200，起订 500 个"]) {
      expect((await 作为("coach", () => 动作.存打法草稿({ ...稿("教练"), 阶段: "报价", 怎么说 }))).ok, 怎么说).toBe(true);
    }
    expect((await 作为("coach", () => 动作.存打法草稿({ ...稿("教练"), 怎么说: "像 testco  trading ltd 那样谈" }))).ok).toBe(false);
  });
  it("问嫌贵时，对得上的打法要进提示", async () => {
    await 上线("director", "行业", "客户嫌贵");
    for (let i = 0; i < 6; i++) await 上线("director", "行业", `催样品${i}`);
    const { 段 } = await 取("sales");
    expect(标题们(段)).toContain("行业:客户嫌贵");
  });
  it.each(["上次跟他们怎么谈的", "上回他们怎么说", "上次客户怎么说的", "客户问过几次价，上次怎么谈的", "客户说的预算是多少，之前怎么谈的", "他要的报价单总金额是多少，合同怎么谈的"])("查记录不带打法：%s", (q) => { expect(是问怎么回(q)).toBe(false); });
  it("英文客户名换大小写也拦", async () => {
    await raw.customer.create({ data: { name: "Testco Trading Ltd", phone: "13800000000", salesOwnerId: 人们.sales.id } as never });
    expect((await 作为("coach", () => 动作.存打法草稿({ ...稿("教练"), 怎么说: "像 Testco Trading Ltd 那样谈" }))).ok).toBe(false);
    expect((await 作为("coach", () => 动作.存打法草稿({ ...稿("教练"), 怎么说: "像 TESTCO TRADING LTD 那样谈" }))).ok).toBe(false);
  });
  it.each(["02100000000", "(021)00000000", "138.0000.0000"])("号码的各种写法都拦：%s", async (n) => {
    expect((await 作为("coach", () => 动作.存打法草稿({ ...稿("教练"), 怎么说: n }))).ok).toBe(false);
  });
});

describe("打法回归：平常问法、多人改过", () => {
  const 带 = (q: string) => 作为("sales", () => 备打法(agent端口(() => true).取打法, 人们.sales.id, q));
  const 上 = async (标题: string, 信号: string) => {
    const r = await 作为("director", () => 动作.存打法草稿({ ...稿("行业", 标题), 信号 }));
    if (!r.ok) throw new Error(r.error);
    expect(await 作为("director", () => 动作.送审打法(r.versionId))).toEqual({ ok: true });
    const 送审于 = (await 版(r.versionId)).submittedAt!;
    expect(await 作为("gate", () => 审过打法(r.versionId, 送审于))).toEqual({ ok: true });
  };
  it.each([
    ["客户嫌贵怎么回", "嫌价格高", "客户说贵"],
    ["客户说太贵了怎么回", "客户嫌贵", "客户嫌贵"],
    ["他说再考虑考虑怎么回", "客户拖着不定", "客户说再考虑一下"],
  ])("换个说法也带给模型：%s", async (q, 标题, 信号) => {
    await 上(标题, 信号);
    expect(标题们((await 带(q)).段)).toEqual([`行业:${标题}`]);
  });
  const 两位 = async () => {
    await raw.entMember.update({ where: { userId: 人们.sales.id }, data: { bizRole: "director" } });
  };
  it("甲写乙改：甲看列表，自己写的 应为真（否则出审过钮）", async () => {
    await 两位();
    const r = await 作为("director", () => 动作.存打法草稿(稿("行业")));
    if (!r.ok) throw new Error(r.error);
    await 作为("sales", () => 动作.存打法草稿({ ...稿("行业"), id: r.id, 不许说: "不许直接降价。" }));
    expect(await 作为("sales", () => 动作.送审打法(r.versionId))).toEqual({ ok: true });
    const l = await 作为("director", () => 动作.列打法());
    if (!l.ok) throw new Error("x");
    expect(l.打法[0].版本[0].自己写的).toBe(true);
  });
  it("行业层：第 2 版被换回第 1 版后，写第 2 版的人不能自己换回第 2 版", async () => {
    const r = await 上线("director", "行业");
    const r2 = await 作为("director", () => 动作.存打法草稿({ ...稿("行业"), id: r.id, 怎么说: "第二版" }));
    if (!r2.ok) throw new Error(r2.error);
    await 作为("director", () => 动作.送审打法(r2.versionId));
    const 送审于 = (await 版(r2.versionId)).submittedAt!;
    expect(await 作为("gate", () => 审过打法(r2.versionId, 送审于))).toEqual({ ok: true });
    expect(await 作为("gate", () => 动作.打法退回到某版(r.id, 1))).toEqual({ ok: true });
    expect((await 作为("director", () => 动作.打法退回到某版(r.id, 2))).ok).toBe(false);
  });
  it("普通销售列打法：没有草稿、退回原因、未生效版审人", async () => {
    const r = await 上线("director", "行业");
    const r2 = await 作为("director", () => 动作.存打法草稿({ ...稿("行业"), id: r.id, 怎么说: "第二版" }));
    if (!r2.ok) throw new Error(r2.error);
    await 作为("director", () => 动作.送审打法(r2.versionId));
    const 送审于 = (await 版(r2.versionId)).submittedAt!;
    await 作为("gate", () => 动作.退回打法(r2.versionId, 送审于, "原因字"));
    const l = JSON.stringify(await 作为("sales", () => 动作.列打法()));
    expect(l).not.toContain("第二版"); expect(l).not.toContain("原因字"); expect(l).not.toContain("退回意见"); expect(l).not.toContain("送审于");
  });
});
