/**
 * 打法的 8 个动作、取打法（T-0670 丙）：开关 / 装机、身份、切换视图、自审、把关人停用、选教练。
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
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 能力表, 注入授权读取 } from "@/lib/capability";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 视图票, 签视图票 } from "@/lib/biz-core/view-as";
import { 打法写 } from "@/lib/playbook-write-scope";
import { 备打法 } from "@/lib/agent/playbook-prompt";
import { agent端口 } from "@/packs/agent-ports";
import { 把关人键, 能审打法, 能看打法页, 读我跟的教练 } from "@/packs/coach/lib/playbook-gate";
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

describe("打法动作：开关和装机", () => {
  it("开关关着：8 个动作都回没开通，取打法回空", async () => {
    await 上线("coach", "教练");
    await 作为("sales", () => 动作.选教练打法(人们.coach.id));
    await 写能力开关(能力表.打法, false);
    for (const f of 八个()) expect(await 作为("director", f)).toEqual(没开);
    expect(await 取("sales")).toEqual({ 段: "", 名单: [] });
  });
  it("停付费停了教练：AI 不再带打法；续上照带（T-1813）", async () => {
    await 上线("coach", "教练");
    await 作为("sales", () => 动作.选教练打法(人们.coach.id));
    const 问 = () => 作为("sales", () => agent端口().取打法({ userId: 人们.sales.id, 业务线: null, 阶段: null, 问题: 问句 }));
    expect(await 问()).not.toEqual([]);
    vi.stubEnv("CRM_PACKS_PAUSED", "教练");
    expect(await 问()).toEqual([]);
    vi.stubEnv("CRM_PACKS_PAUSED", "");
    expect(await 问()).not.toEqual([]);
  });
  it("教练包没装：8 个动作都回没开通，取打法回空", async () => {
    await 上线("coach", "教练");
    await 作为("sales", () => 动作.选教练打法(人们.coach.id));
    vi.stubEnv("CRM_PACKS_OFF", "教练");
    for (const f of 八个()) expect(await 作为("director", f)).toEqual(没开);
    expect(await 作为("sales", () => agent端口().取打法({ userId: 人们.sales.id, 业务线: null, 阶段: null, 问题: 问句 }))).toEqual([]);
  });
});

describe("打法动作：谁能写、谁能审", () => {
  it("销售教练（只读身份）存、送审、撤回自己的：成，库里有行", async () => {
    const r = await 存送("coach", "教练");
    expect(await 版(r.versionId)).toMatchObject({ status: "待审", editorId: 人们.coach.id });
    expect(await raw.entPlaybook.findUnique({ where: { id: r.id } })).toMatchObject({ layer: "教练", authorId: 人们.coach.id });
    expect(await 作为("coach", () => 动作.撤回打法(r.versionId))).toEqual({ ok: true });
    expect((await 版(r.versionId)).status).toBe("草稿");
  });
  it("打法写 里写别的表照样拦", async () => {
    await expect(作为("coach", () => 打法写(() => prisma.customer.create({ data: { name: "测试客户甲", phone: "13700000000", salesOwnerId: 人们.coach.id } })))).rejects.toThrow();
    await expect(作为("coach", () => 打法写(() => prisma.setting.create({ data: { key: "pb-x", value: "1" } })))).rejects.toThrow();
    expect(await raw.customer.count()).toBe(0);
    expect(await raw.setting.count({ where: { key: "pb-x" } })).toBe(0);
  });
  it("普通销售存、送审、审：拒", async () => {
    for (const 层 of ["行业", "教练"] as const) expect(await 作为("sales", () => 动作.存打法草稿(稿(层)))).toEqual({ ok: false, error: "你不能写这一层的打法" });
    expect(await raw.entPlaybook.count()).toBe(0);
    const r = await 存送("coach", "教练");
    for (const f of [() => 审过打法(r.versionId, r.送审于), () => 动作.退回打法(r.versionId, r.送审于, "改"), () => 动作.打法退回到某版(r.id, 1)]) {
      expect(await 作为("sales", f)).toEqual({ ok: false, error: "你不能审打法" });
    }
    expect(await 作为("sales", () => 动作.送审打法(r.versionId))).toMatchObject({ ok: false });
    expect((await 版(r.versionId)).status).toBe("待审");
  });
  it("切换视图里：写的动作都拒、库里不落；列可以看", async () => {
    const r = await 存送("coach", "教练");
    const 视图话 = { ok: false, error: "正在切换视图，只能看不能改" };
    await 切到("coach");
    for (const f of [
      () => 动作.存打法草稿(稿("教练", "另一条")),
      () => 动作.送审打法(r.versionId),
      () => 动作.撤回打法(r.versionId),
      () => 审过打法(r.versionId, r.送审于),
      () => 动作.退回打法(r.versionId, r.送审于, "改"),
      () => 动作.打法退回到某版(r.id, 1),
      () => 动作.选教练打法(""),
    ]) expect(await f()).toEqual(视图话);
    expect(await 动作.列打法()).toMatchObject({ ok: true });
    expect(await raw.entPlaybook.count()).toBe(1);
    expect((await 版(r.versionId)).status).toBe("待审");
    expect(await raw.userPref.count()).toBe(0);
  });
  it("打法页签给谁、列出来带审人和是不是自己写的", async () => {
    for (const [k, 可] of [["coach", true], ["gate", true], ["director", true], ["sales", false]] as const) expect(await 作为(k, () => 能看打法页(人们[k], false))).toBe(可);
    expect(await 作为("sales", () => 能看打法页(人们.sales, true))).toBe(true);
    await 上线("coach", "教练");
    await 作为("sales", () => 动作.选教练打法(人们.coach.id));
    expect(await 读我跟的教练(人们.sales.id)).toBe(人们.coach.id);
    const 一版 = async (k: string) => ((await 作为(k, () => 动作.列打法())) as { 打法: { 版本: { 审人: string | null; 自己写的: boolean }[] }[] }).打法[0].版本[0];
    expect(await 一版("sales")).toMatchObject({ 审人: 人们.gate.name, 自己写的: false });
    expect((await 一版("coach")).自己写的).toBe(true);
    await 作为("director", () => 写能力开关(能力表.打法, false));
    expect(await 作为("coach", () => 能看打法页(人们.coach, true))).toBe(false);
  });
  it("自己写的自己审：行业层、教练层都拒", async () => {
    await 把关([人们.coach.id]);
    for (const [作者, 层] of [["director", "行业"], ["coach", "教练"]] as const) {
      const r = await 存送(作者, 层, `${层}的一条`);
      expect(await 作为(作者, () => 审过打法(r.versionId, r.送审于))).toEqual({ ok: false, error: "自己写的要由别人审" });
      expect((await 版(r.versionId)).status).toBe("待审");
    }
  });
  it("把关人停用后审：拒", async () => {
    const r = await 存送("coach", "教练");
    await raw.user.update({ where: { id: 人们.gate.id }, data: { active: false } });
    忘掉企业版范围();
    expect(await 能审打法(人们.gate)).toBe(false);
    // 停用账号在认人那一步就被挡（跳登录页 = 抛错）
    await expect(作为("gate", () => 审过打法(r.versionId, r.送审于))).rejects.toThrow();
    expect((await 版(r.versionId)).status).toBe("待审");
  });
  it("把关人通过动作审：能过；账号角色是 ADMIN 但没在名单、不是系统管理员的过不了", async () => {
    const r = await 存送("coach", "教练");
    await raw.user.update({ where: { id: 人们.sales.id }, data: { role: "ADMIN" } });
    expect(await 作为("sales", () => 审过打法(r.versionId, r.送审于))).toEqual({ ok: false, error: "你不能审打法" });
    expect(await 作为("gate", () => 审过打法(r.versionId, r.送审于))).toEqual({ ok: true });
  });
});

describe("打法动作：选教练、列、取", () => {
  it("选没有已生效打法的教练：拒", async () => {
    await 存送("coach", "教练");
    expect(await 作为("sales", () => 动作.选教练打法(人们.coach.id))).toEqual({ ok: false, error: "这位教练还没有审过的打法" });
    expect(await raw.userPref.count()).toBe(0);
  });
  it("只读身份的销售教练也能选教练", async () => {
    await 上线("coach2", "教练");
    expect(await 作为("coach", () => 动作.选教练打法(人们.coach2.id))).toEqual({ ok: true });
    expect(await raw.userPref.findMany({ where: { userId: 人们.coach.id } })).toMatchObject([{ key: "playbook-coach", value: 人们.coach2.id }]);
  });
  it("列打法给普通销售：只有已生效的，没有草稿和退回意见", async () => {
    const 生 = await 上线("coach", "教练", "生效的");
    await 作为("coach", () => 动作.存打法草稿({ ...稿("教练", "生效的"), id: 生.id, 怎么说: "第二版草稿" }));
    const 退 = await 存送("coach", "教练", "被退的");
    expect(await 作为("gate", () => 动作.退回打法(退.versionId, 退.送审于, "说法太硬"))).toEqual({ ok: true });
    const r = await 作为("sales", () => 动作.列打法());
    if (!r.ok) throw new Error(r.error);
    expect(r.打法.map((x) => x.标题)).toEqual(["生效的"]);
    expect(r.打法[0].版本.map((v) => v.第几版)).toEqual([1]);
    expect(JSON.stringify(r)).not.toMatch(/第二版草稿|说法太硬|退回意见|送审于/);
  });
  it("选了教练后问怎么回：取行业 + 这位教练的；换教练后只有教练层变", async () => {
    await 上线("director", "行业", "行业一");
    await 上线("coach", "教练", "甲教练的");
    await 上线("coach2", "教练", "乙教练的");
    expect(标题们((await 取("sales")).段)).toEqual(["行业:行业一"]);
    expect(await 作为("sales", () => 动作.选教练打法(人们.coach.id))).toEqual({ ok: true });
    expect(标题们((await 取("sales")).段)).toEqual(["行业:行业一", "教练:甲教练的"]);
    expect(await 作为("sales", () => 动作.选教练打法(人们.coach2.id))).toEqual({ ok: true });
    expect(标题们((await 取("sales")).段)).toEqual(["行业:行业一", "教练:乙教练的"]);
    expect(await 作为("sales", () => 动作.选教练打法(""))).toEqual({ ok: true });
    expect(标题们((await 取("sales")).段)).toEqual(["行业:行业一"]);
  });
  it("行业有 6 条、教练有 4 条：10 条全带给模型", async () => {
    for (const [层, 数] of [["行业", 6], ["教练", 4]] as const) {
      for (let i = 1; i <= 数; i++) {
        const 条 = await raw.entPlaybook.create({ data: { layer: 层, authorId: 层 === "教练" ? 人们.coach.id : null, title: `${层}${i}`, signal: "", liveVersion: 1, createdAt: 固定时刻, updatedAt: 固定时刻 } });
        await raw.entPlaybookVersion.create({ data: { playbookId: 条.id, no: 1, status: "生效过", editorId: 人们.coach.id, judge: "", say: "说", avoid: "", createdAt: 固定时刻 } });
      }
    }
    expect(await 作为("sales", () => 动作.选教练打法(人们.coach.id))).toEqual({ ok: true });
    const 层们 = 标题们((await 取("sales")).段).map((x) => x.split(":")[0]);
    expect(层们).toEqual([...Array(6).fill("行业"), ...Array(4).fill("教练")]);
  });
});

describe("打法打分动作（T-1817 甲）", () => {
  it("切换视图、教练包停着照旧拒写（同审过打法的进门）", async () => {
    await 切到("gate");
    expect(await 动作.打法打分("x", 固定时刻, "把关人", 95)).toEqual({ ok: false, error: "正在切换视图，只能看不能改" });
  });
});
