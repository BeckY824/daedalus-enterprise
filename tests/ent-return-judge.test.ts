/**
 * T-0853（E-1545 第 2 题，Even 12-23 选 A）：整位客户退回公海前先问一次线索判断。
 *   - 开关「退回前判断」默认关：关着时不问、不记、不拦，和原来一样
 *   - 开着：这次退的客户里有会跟着进公海的线索，没带判断就整批拒（服务端判，不靠弹框）；一次退多位只要一个判断，只落到线索上
 *   - 名下没线索的不问；判断记一行线索验证记录（EntLeadVerifyLog），节点不动；8 秒内撤销一起撤掉
 *   - 超每日限额挂审批的：判断跟着申请走，批准时照记；系统自动收回不问
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "boss@local", role: "ADMIN", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则, 默认开的规则 } from "@/lib/enterprise/rules";
import { 每日上限设置键 } from "@/lib/enterprise/release-cap";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 放进公海, 撤销公海, 批准放回, 退回原因选项, 放回额度预告, 重复咨询收回公海 } from "@/app/(app)/customers/pool-actions";
import { 重复咨询转令牌 } from "@/lib/enterprise/scheduled-assign-token";
import { 退回判断步 } from "@/lib/enterprise/return-judge-core";
import { 默认组织规则 } from "@/lib/project/org-rules";
import { saveBusiness, getBusiness } from "@/lib/business";

type 人 = { id: string; name: string; role: string };
let 总管: 人, 上级: 人, 乙: 人, 丙: 人;

async function 造人(email: string, name: string, role: string, bizRole: string, managerId?: string): Promise<人> {
  const u = await raw.user.create({ data: { email, name, title: "", role, password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole, managerId: managerId ?? null } });
  return { id: u.id, name, role };
}
const 当 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name, role: u.role }; };
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { 当(u); return 以谁的身份(u.id, fn); };
let 序号 = 0;
const 客户 = async (ownerId: string, name: string) => (await raw.customer.create({ data: { name, phone: "", salesOwnerId: ownerId, contacts: { create: { name: `${name}联系人`, phone: `139${String(10000000 + ++序号)}`, isPrimary: true } } } })).id;
const 项目 = async (ownerId: string, customerId: string, name: string, 位: { phase: string; node: string; result?: string } = { phase: "线索", node: "线索验证" }) =>
  (await raw.project.create({ data: { name, customerId, ownerId, creatorId: ownerId, ...位 } })).id;
const 商机 = { phase: "商机", node: "需求确认" };
const 判断们 = (projectId?: string) => raw.entLeadVerifyLog.findMany({ where: { step: 退回判断步, ...(projectId ? { projectId } : {}) }, select: { projectId: true, verdict: true, userId: true } });
const 在公海 = async (id: string) => !!(await raw.customerPool.findUnique({ where: { customerId: id } }));
const 原因 = async () => (await 退回原因选项())[0];
const 退回线索判断预告 = async (ids: string[]) => (await 放回额度预告(ids.length, ids)).线索判断 ?? null;
const 开 = async (v = true) => { await setSetting(规则.退回前判断.key, v); invalidateSettingsCache(); };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  总管 = await 造人("dir@x", "总管某", "ADMIN", "director");
  上级 = await 造人("mgr@x", "上级某", "MANAGER", "sales_mgr");
  乙 = await 造人("yi@x", "销售乙", "SALES", "sales", 上级.id);
  丙 = await 造人("bing@x", "销售丙", "SALES", "sales", 上级.id);
  await raw.user.create({ data: { email: "no-owner@placeholder.local", name: "无负责人", role: "SALES", password: "x", active: false } });
  当(总管);
  await saveBusiness({ ...(await getBusiness()), projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(async () => {
  await 等通知推完();
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

describe("开关关着（默认）：和原来一样", () => {
  it("默认关；有线索也不问、不拦、不记，传了判断也不记", async () => {
    expect(默认开的规则).not.toContain("退回前判断");
    const c = await 客户(乙.id, "甲客户");
    await 项目(乙.id, c, "甲线索");
    expect(await 以(乙, () => 退回线索判断预告([c]))).toBeNull();
    expect(await 以(乙, async () => 放进公海([c], await 原因(), "需培育"))).toMatchObject({ ok: true, updated: 1 });
    expect(await 判断们()).toEqual([]);
    const 志 = await raw.auditLog.findFirst({ where: { action: "pool", entityId: c } });
    expect(志!.detail).not.toContain("线索判断");
    expect((await raw.entReleaseCap.findFirst({ where: { targetId: c } }))!.opts).toBeNull();
  });
});

describe("开关开着", () => {
  beforeEach(() => 开());

  it("有线索没带判断 / 带了不认识的值：拒，说清几条线索、怎么办，什么都没动", async () => {
    const c = await 客户(乙.id, "甲客户");
    const p = await 项目(乙.id, c, "甲线索");
    for (const 判 of [undefined, null, "", "无效", 7]) {
      const r = await 以(乙, async () => 放进公海([c], await 原因(), 判));
      expect(r.ok, String(判)).toBe(false);
      if (!r.ok) expect(r.error).toMatch(/1 条线索.*有效但不想跟.*需培育/);
    }
    expect(await 在公海(c)).toBe(false);
    expect((await raw.project.findUnique({ where: { id: p } }))!.pooledAt).toBeNull();
    expect(await raw.entReleaseCap.count()).toBe(0);
  });

  it("带了判断：每条一起进公海的线索记一行、节点不动；商机和已结束的线索不记；操作日志写着判断", async () => {
    const c = await 客户(乙.id, "甲客户");
    const p1 = await 项目(乙.id, c, "甲线索一");
    const p2 = await 项目(乙.id, c, "甲线索二", { phase: "线索", node: "线索推进" });
    await 项目(乙.id, c, "甲商机", 商机);
    await 项目(乙.id, c, "旧线索", { phase: "线索", node: "线索验证", result: "线索流失" });
    expect(await 以(乙, async () => 放进公海([c], await 原因(), "需培育"))).toMatchObject({ ok: true, updated: 1 });
    const 行 = await 判断们();
    expect(行.map((x) => x.projectId).sort()).toEqual([p1, p2].sort());
    expect(行.every((x) => x.verdict === "还需培育" && x.userId === 乙.id)).toBe(true);
    expect((await raw.project.findUnique({ where: { id: p1 } }))!.node).toBe("线索验证");
    expect(await raw.followPlan.count({ where: { projectId: p1 } })).toBe(0);
    expect((await raw.auditLog.findFirst({ where: { action: "pool", entityId: c } }))!.detail).toContain("需培育");
  });

  it("名下没线索（没项目 / 只有商机 / 只有已结束的线索）的不问，也不拦", async () => {
    const a = await 客户(乙.id, "空客户");
    const b = await 客户(乙.id, "商机客户");
    await 项目(乙.id, b, "乙商机", 商机);
    const d = await 客户(乙.id, "旧线索客户");
    await 项目(乙.id, d, "旧线索", { phase: "线索", node: "线索验证", result: "线索流失" });
    expect(await 以(乙, () => 退回线索判断预告([a, b, d]))).toBeNull();
    expect(await 以(乙, async () => 放进公海([a, b, d], await 原因()))).toMatchObject({ ok: true, updated: 3 });
    expect(await 判断们()).toEqual([]);
  });

  it("多位混着：问一次；没带判断整批都不退；带了只落到有线索的", async () => {
    const a = await 客户(乙.id, "有线索一"), b = await 客户(乙.id, "没线索"), d = await 客户(乙.id, "有线索二");
    const pa = await 项目(乙.id, a, "一号线索"), pd = await 项目(乙.id, d, "二号线索");
    expect(await 以(乙, () => 退回线索判断预告([a, b, d]))).toEqual({ 线索: 2, 选项: ["有效但不想跟", "需培育"] });
    expect((await 以(乙, async () => 放进公海([a, b, d], await 原因()))).ok).toBe(false);
    expect([await 在公海(a), await 在公海(b), await 在公海(d)]).toEqual([false, false, false]);
    expect(await 以(乙, async () => 放进公海([a, b, d], await 原因(), "有效但不想跟"))).toMatchObject({ ok: true, updated: 3 });
    expect((await 判断们()).map((x) => [x.projectId, x.verdict]).sort()).toEqual([[pa, "有效但不想跟"], [pd, "有效但不想跟"]].sort());
  });

  it("这批里被别的原因拦下的客户，名下线索不算、不因它要判断", async () => {
    const a = await 客户(乙.id, "没线索"), b = await 客户(乙.id, "有同事在推");
    await 项目(乙.id, b, "自己的线索");
    await 项目(丙.id, b, "同事的线索");
    expect(await 以(乙, async () => 放进公海([a, b], await 原因()))).toMatchObject({ ok: true, updated: 1, 同事在推: 1 });
  });

  it("框开着时线索变了，以提交那一刻为准：多出线索的拒、线索没了的照退不记", async () => {
    const a = await 客户(乙.id, "后来有线索"), b = await 客户(乙.id, "后来没线索");
    const pb = await 项目(乙.id, b, "会结束的线索");
    expect(await 以(乙, () => 退回线索判断预告([a]))).toBeNull();
    await 项目(乙.id, a, "刚建的线索");
    const r = await 以(乙, async () => 放进公海([a], await 原因()));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("重新点");
    await raw.project.update({ where: { id: pb }, data: { result: "线索流失" } });
    expect(await 以(乙, async () => 放进公海([b], await 原因(), "需培育"))).toMatchObject({ ok: true, updated: 1 });
    expect(await 判断们()).toEqual([]);
  });

  it("两人同时退同一位：只进一次公海、判断只记一份", async () => {
    const c = await 客户(乙.id, "抢着退");
    const p = await 项目(乙.id, c, "抢着退线索");
    const 因 = await 原因();
    await Promise.allSettled([以(乙, () => 放进公海([c], 因, "需培育")), 以(总管, () => 放进公海([c], 因, "有效但不想跟"))]);
    expect(await 在公海(c)).toBe(true);
    expect(await 判断们(p)).toHaveLength(1);
  });

  it("上级、管理员代退也一样问；看不到、退不了的客户，预告里不透露有没有线索", async () => {
    const c = await 客户(乙.id, "代退客户");
    const p = await 项目(乙.id, c, "代退线索");
    expect(await 以(丙, () => 退回线索判断预告([c]))).toBeNull();
    expect(await 以(总管, () => 退回线索判断预告([c])), "系统管理员不受限额，也要问").toMatchObject({ 线索: 1 });
    expect((await 以(总管, async () => 放进公海([c], await 原因()))).ok).toBe(false);
    expect(await 以(总管, async () => 放进公海([c], await 原因(), "有效但不想跟"))).toMatchObject({ ok: true, updated: 1 });
    expect(await 判断们(p)).toEqual([{ projectId: p, verdict: "有效但不想跟", userId: 总管.id }]);
  });

  it("撤销放进公海：这次记的判断一起撤掉，以前的验证记录留着", async () => {
    const c = await 客户(乙.id, "撤销客户");
    const p = await 项目(乙.id, c, "撤销线索");
    await raw.entLeadVerifyLog.create({ data: { projectId: p, step: "销售初判", verdict: "有效", userId: 乙.id } });
    const r = await 以(乙, async () => 放进公海([c], await 原因(), "需培育"));
    if (!r.ok) throw new Error(r.error);
    expect(await 判断们(p)).toHaveLength(1);
    expect(await 以(乙, () => 撤销公海("放进", [{ id: c, 值: "" }], undefined, undefined, r.公海项目))).toMatchObject({ ok: true, updated: 1 });
    expect(await 判断们(p)).toEqual([]);
    expect(await raw.entLeadVerifyLog.count({ where: { projectId: p } })).toBe(1);
  });

  it("「隐藏潜客培育」开着：只给「有效但不想跟」，选「需培育」被拒并说原因（同销售初判）", async () => {
    await setSetting("orgRules", { ...默认组织规则, 阶段: { ...默认组织规则.阶段, 隐藏潜客培育: true } });
    invalidateSettingsCache();
    const c = await 客户(乙.id, "隐藏培育客户");
    await 项目(乙.id, c, "隐藏培育线索");
    expect(await 以(乙, () => 退回线索判断预告([c]))).toEqual({ 线索: 1, 选项: ["有效但不想跟"] });
    const r = await 以(乙, async () => 放进公海([c], await 原因(), "需培育"));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("已隐藏潜客培育");
    expect(await 以(乙, async () => 放进公海([c], await 原因(), "有效但不想跟"))).toMatchObject({ ok: true, updated: 1 });
  });

  it("系统自动收回（重复咨询）：不问、不拦、不记", async () => {
    const c = await 客户(乙.id, "系统收回客户");
    await 项目(乙.id, c, "系统收回线索");
    expect(await 重复咨询收回公海(重复咨询转令牌, c, "项目沉睡期重复咨询触发自动收回")).toMatchObject({ ok: true });
    expect(await 判断们()).toEqual([]);
  });
});

describe("超每日限额挂审批", () => {
  const 挂 = async (c: string, 判?: string) => {
    expect(await 以(乙, async () => 放进公海([c], await 原因(), 判))).toMatchObject({ ok: true, updated: 0, 待审批: 1 });
    return (await raw.entReleaseCap.findFirst({ where: { targetId: c, status: "待审批" } }))!.id;
  };
  beforeEach(async () => {
    await setSetting(每日上限设置键, 1);
    invalidateSettingsCache();
    const 垫 = await 客户(乙.id, "垫额度");
    expect(await 以(乙, async () => 放进公海([垫], await 原因()))).toMatchObject({ ok: true, updated: 1 });
  });

  it("判断跟着申请走：批准时照申请人记", async () => {
    await 开();
    const c = await 客户(乙.id, "审批客户");
    const p = await 项目(乙.id, c, "审批线索");
    const id = await 挂(c, "需培育");
    expect(await 判断们()).toEqual([]);
    expect(await 以(上级, () => 批准放回([id]))).toMatchObject({ ok: true, 批了: 1 });
    expect(await 判断们(p)).toEqual([{ projectId: p, verdict: "还需培育", userId: 乙.id }]);
  });

  it("打开开关以前就挂着的申请：批准照旧放，不因没判断作废", async () => {
    const c = await 客户(乙.id, "在途客户");
    await 项目(乙.id, c, "在途线索");
    const id = await 挂(c);
    await 开();
    expect(await 以(上级, () => 批准放回([id]))).toMatchObject({ ok: true, 批了: 1 });
    expect(await 判断们()).toEqual([]);
  });

  it("申请时没线索、批准前新建了线索：不放，说清要重新退回选判断", async () => {
    await 开();
    const c = await 客户(乙.id, "后来有线索");
    const id = await 挂(c);
    await 项目(乙.id, c, "后来的线索");
    const r = await 以(上级, () => 批准放回([id]));
    expect(r).toMatchObject({ ok: true, 批了: 0 });
    if (r.ok) expect(r.没成[0].原因).toContain("线索判断");
    expect(await 在公海(c)).toBe(false);
  });
});
