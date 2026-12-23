/**
 * T-0895（E-1412 第 9 条选 B、E-1401 第 9 条建议）：单条线索放回项目公海前必选判断。和整位客户退回（ent-return-judge.test.ts）同一个开关、同一套记录。
 *   - 开关关着：不问、不拦、不记，返回和台账都和原来一样
 *   - 开着：线索阶段没带判断 / 选「无效」/ 乱写都拒（服务端判）；「无效」走现有判无效，不进公海；商机不问
 *   - 冷项目三选一、线索验证后退回、建项目向导「公海捞取」不重复问
 *   - 挂审批的：判断跟着申请走，审批页看得到，批准时照记；「需培育」只留记录、节点不动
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
import { 规则 } from "@/lib/enterprise/rules";
import { 每日上限设置键, 待我批的放回 } from "@/lib/enterprise/release-cap";
import { 权限组织 } from "@/lib/enterprise/org";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 放进公海, 撤销公海, 批准放回, 退回原因选项 } from "@/app/(app)/customers/pool-actions";
import { 放回项目公海, 项目放回额度预告, 终止项目进程 } from "@/app/(app)/projects/actions";
import { 放回公海 } from "@/lib/project/db";
import { 销售认领 } from "@/lib/project/lead-verify";
import { 可选项 } from "@/lib/enterprise/dict";
import { 退回判断步, 退回原因带判断 } from "@/lib/enterprise/return-judge-core";
import { 操作步骤表 } from "@/lib/agent/howto";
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
const 项目 = async (owner: 人, name: string, 位: { phase: string; node: string; result?: string } = { phase: "线索", node: "线索推进" }) =>
  (await raw.project.create({ data: { name, customerId: await 客户(owner.id, `${name}客户`), ownerId: owner.id, creatorId: owner.id, ...位 } })).id;
const 商机 = { phase: "商机", node: "需求确认" };
const 判断们 = (projectId?: string) => raw.entLeadVerifyLog.findMany({ where: { step: 退回判断步, ...(projectId ? { projectId } : {}) }, select: { projectId: true, verdict: true, userId: true } });
const 现 = async (id: string) => (await raw.project.findUnique({ where: { id } }))!;
const 预告 = async (id: string) => (await 项目放回额度预告(id)).线索判断 ?? null;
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
  it("不问、不拦、不记；带了判断也不记，返回和台账、操作日志都不多一格", async () => {
    const p = await 项目(乙, "甲线索");
    expect(await 以(乙, () => 项目放回额度预告(p))).toEqual(await 以(乙, () => 项目放回额度预告()));
    expect(await 以(乙, () => 放回项目公海(p, null, "需培育"))).toEqual({ ok: true });
    expect((await 现(p)).pooledAt).not.toBeNull();
    expect(await 判断们()).toEqual([]);
    expect((await raw.entReleaseCap.findFirst({ where: { targetId: p } }))!.opts).toBeNull();
    expect((await raw.auditLog.findMany({ where: { entityId: p } })).map((x) => `${x.summary}${x.detail ?? ""}`).join()).not.toContain("线索判断");
  });
});

describe("开关开着", () => {
  beforeEach(() => 开());

  it("预告给三项；没带判断、乱写都拒，什么都没动", async () => {
    const p = await 项目(乙, "甲线索");
    expect(await 以(乙, () => 预告(p))).toEqual(["有效但不想跟", "无效", "需培育"]);
    for (const 判 of [undefined, null, "", "随便", 7]) {
      const r = await 以(乙, () => 放回项目公海(p, null, 判));
      expect(r.ok, String(判)).toBe(false);
      if (!r.ok) expect(r.error).toMatch(/线索判断.*有效但不想跟.*无效.*需培育/);
    }
    expect((await 现(p)).pooledAt).toBeNull();
    expect(await raw.entReleaseCap.count()).toBe(0);
  });

  it("选「无效」：不进公海，说清走判无效；现有判无效照常要写原因", async () => {
    const p = await 项目(乙, "无效线索");
    const r = await 以(乙, () => 放回项目公海(p, null, "无效"));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("判无效");
    expect(await 现(p)).toMatchObject({ pooledAt: null, result: null });
    expect((await 以(乙, () => 终止项目进程(p, {}))).ok).toBe(false);
    const 因 = (await 可选项("invalid"))[0];
    expect((await 以(乙, () => 终止项目进程(p, { 无效原因: 因 }))).ok).toBe(true);
    expect(await 现(p)).toMatchObject({ pooledAt: null, result: "线索流失" });
    expect(await 判断们()).toEqual([]);
  });

  it("选另两项：进公海、记一行、节点不动；操作日志写着判断；「需培育」不建培育计划", async () => {
    const a = await 项目(乙, "一号"), b = await 项目(乙, "二号");
    expect((await 以(乙, () => 放回项目公海(a, null, "有效但不想跟"))).ok).toBe(true);
    expect((await 以(乙, () => 放回项目公海(b, null, "需培育"))).ok).toBe(true);
    expect(await 判断们(a)).toEqual([{ projectId: a, verdict: "有效但不想跟", userId: 乙.id }]);
    expect(await 判断们(b)).toEqual([{ projectId: b, verdict: "还需培育", userId: 乙.id }]);
    const 后 = await 现(b);
    expect(后.pooledAt).not.toBeNull();
    expect(后.node).toBe("线索推进");
    expect(await raw.followPlan.count({ where: { projectId: b } })).toBe(0);
    expect((await raw.auditLog.findMany({ where: { entityId: b } })).some((x) => (x.detail ?? "").includes("需培育"))).toBe(true);
  });

  it("商机不问、不拦、不记；订单照旧不能放回", async () => {
    const p = await 项目(乙, "乙商机", 商机);
    expect(await 以(乙, () => 预告(p))).toBeNull();
    expect((await 以(乙, () => 放回项目公海(p, null, "需培育"))).ok).toBe(true);
    expect(await 判断们()).toEqual([]);
    const o = await 项目(乙, "乙订单", { phase: "订单", node: "合同签订" });
    expect(await 以(乙, () => 预告(o))).toBeNull();
    const r = await 以(乙, () => 放回项目公海(o));
    if (r.ok) throw new Error("订单不该放得回");
    expect(r.error).toContain("订单阶段");
  });

  it("「仅记录用」的项目不归线索判定管：不问、不拦、不记；推进出潜客培育就照常问", async () => {
    const p = await 项目(乙, "记录用", { phase: "线索", node: "潜客培育" }), q = await 项目(乙, "推进了的", { phase: "线索", node: "线索推进" });
    await raw.project.updateMany({ where: { id: { in: [p, q] } }, data: { source: "record-only" } });
    expect(await 以(乙, () => 预告(p))).toBeNull();
    expect((await 以(乙, () => 放回项目公海(p))).ok).toBe(true);
    expect((await 现(p)).pooledAt).not.toBeNull();
    expect(await 判断们()).toEqual([]);
    expect(await 以(乙, () => 预告(q))).toHaveLength(3);
    expect((await 以(乙, () => 放回项目公海(q))).ok).toBe(false);
  });

  it("上级、管理员代放一样问；退不了的人预告里不透露", async () => {
    const p = await 项目(乙, "代放线索");
    expect(await 以(丙, () => 预告(p))).toBeNull();
    expect(await 以(上级, () => 预告(p))).toHaveLength(3);
    expect((await 以(总管, () => 放回项目公海(p))).ok).toBe(false);
    expect((await 以(总管, () => 放回项目公海(p, null, "有效但不想跟"))).ok).toBe(true);
    expect(await 判断们(p)).toEqual([{ projectId: p, verdict: "有效但不想跟", userId: 总管.id }]);
  });

  it("两人同时放同一条：只进一次、只记一份判断", async () => {
    const p = await 项目(乙, "抢着放");
    await Promise.allSettled([以(乙, () => 放回项目公海(p, null, "需培育")), 以(总管, () => 放回项目公海(p, null, "有效但不想跟"))]);
    expect((await 现(p)).pooledAt).not.toBeNull();
    expect(await 判断们(p)).toHaveLength(1);
    expect(await raw.projectNodeLog.count({ where: { projectId: p, kind: "pool-release" } })).toBe(1);
  });

  it("「隐藏潜客培育」开着：没有「需培育」，硬传也拒", async () => {
    await setSetting("orgRules", { ...默认组织规则, 阶段: { ...默认组织规则.阶段, 隐藏潜客培育: true } });
    invalidateSettingsCache();
    const p = await 项目(乙, "隐藏培育");
    expect(await 以(乙, () => 预告(p))).toEqual(["有效但不想跟", "无效"]);
    const r = await 以(乙, () => 放回项目公海(p, null, "需培育"));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("已隐藏潜客培育");
  });

  it("冷项目三选一、线索验证后退回、向导「公海捞取」不重复问", async () => {
    const 冷 = await 项目(乙, "冷线索"), 捞 = await 项目(乙, "捞取线索"), 验 = await 项目(乙, "验证线索", { phase: "线索", node: "线索验证" });
    expect((await 以(乙, async () => 放回公海(乙, 冷, null, { 跳过限额: true, 三选一: { 读于: (await 现(冷)).createdAt, 轮: null } }))).ok).toBe(true);
    expect((await 以(乙, () => 放回公海(乙, 捞, null, { 分配放行: true }))).ok).toBe(true);
    await raw.entLeadVerify.create({ data: { projectId: 验, verdict: "有效线索", pending: "销售认领" } });
    expect((await 以(乙, () => 销售认领(乙, 验, false))).ok).toBe(true);
    expect(await 判断们()).toEqual([]);
  });

  it("先单条放回、再整位退回并撤销：撤销只撤整位那一下的判断，单条那条留着", async () => {
    const p = await 项目(乙, "先放的");
    const cid = (await 现(p)).customerId;
    const q = (await raw.project.create({ data: { name: "后放的", customerId: cid, ownerId: 乙.id, creatorId: 乙.id, phase: "线索", node: "线索推进" } })).id;
    expect((await 以(乙, () => 放回项目公海(p, null, "有效但不想跟"))).ok).toBe(true);
    const r = await 以(乙, async () => 放进公海([cid], (await 退回原因选项())[0], "需培育"));
    if (!r.ok) throw new Error(r.error);
    expect(await 判断们(q)).toHaveLength(1);
    expect(await 以(乙, () => 撤销公海("放进", [{ id: cid, 值: "" }], undefined, undefined, r.公海项目))).toMatchObject({ ok: true, updated: 1 });
    expect(await 判断们(q)).toEqual([]);
    expect(await 判断们(p)).toHaveLength(1);
  });
});

describe("超每日限额挂审批", () => {
  const 挂 = async (p: string, 判?: string) => {
    expect(await 以(乙, () => 放回项目公海(p, null, 判))).toMatchObject({ ok: false, 待审批: true });
    return (await raw.entReleaseCap.findFirst({ where: { targetId: p, status: "待审批" } }))!.id;
  };
  beforeEach(async () => {
    await setSetting(每日上限设置键, 1);
    invalidateSettingsCache();
    expect((await 以(乙, async () => 放回项目公海(await 项目(乙, "垫额度", 商机)))).ok).toBe(true);
  });

  it("没选判断的先拒，不占额度；选了的审批人看得到，批准时照申请人记", async () => {
    await 开();
    const p = await 项目(乙, "审批线索");
    const 拒 = await 以(乙, () => 放回项目公海(p));
    expect("待审批" in 拒).toBe(false);
    expect(await raw.entReleaseCap.count({ where: { targetId: p } })).toBe(0);
    const id = await 挂(p, "需培育");
    expect(await 判断们()).toEqual([]);
    expect(await 以(上级, async () => 待我批的放回(上级, (await 权限组织())!))).toMatchObject([{ id, 线索判断: "需培育" }]);
    expect(await 以(上级, () => 批准放回([id]))).toMatchObject({ ok: true, 批了: 1 });
    expect(await 判断们(p)).toEqual([{ projectId: p, verdict: "还需培育", userId: 乙.id }]);
  });

  it("整位客户的申请也看得到判断；没问过的申请不多一格", async () => {
    const 旧 = await 项目(乙, "在途线索");
    const 旧id = await 挂(旧);
    await 开();
    const c = (await 现(await 项目(乙, "整位线索"))).customerId;
    expect(await 以(乙, async () => 放进公海([c], (await 退回原因选项())[0], "有效但不想跟"))).toMatchObject({ ok: true, 待审批: 1 });
    const 行 = await 以(上级, async () => 待我批的放回(上级, (await 权限组织())!));
    expect(行.map((r) => r.线索判断)).toEqual([null, "有效但不想跟"]);
    // 打开开关以前就挂着的：批准照旧放，不记
    expect(await 以(上级, () => 批准放回([旧id]))).toMatchObject({ ok: true, 批了: 1 });
    expect(await 判断们(旧)).toEqual([]);
  });

  it("申请时是商机、批准前退回到线索：不放，说清要重新选判断", async () => {
    await 开();
    const p = await 项目(乙, "倒回线索", 商机);
    const id = await 挂(p);
    await raw.project.update({ where: { id: p }, data: { phase: "线索", node: "线索推进" } });
    const r = await 以(上级, () => 批准放回([id]));
    expect(r).toMatchObject({ ok: true, 批了: 0 });
    if (r.ok) expect(r.没成[0].原因).toContain("线索判断");
    expect((await 现(p)).pooledAt).toBeNull();
  });
});

describe("看得见的话", () => {
  it("审批页「退回原因」：有判断接在后面，没有判断和原来一字不差", () => {
    expect(退回原因带判断("暂无需求", "需培育")).toBe("暂无需求 · 线索判断：需培育");
    expect(退回原因带判断(null, "有效但不想跟")).toBe("线索判断：有效但不想跟");
    expect(退回原因带判断("暂无需求", null)).toBe("暂无需求");
    expect(退回原因带判断(null, null)).toBeNull();
  });
  it("开关名两半都说得通；X³ 的退回步骤提到线索判断", () => {
    expect(规则.退回前判断.名).not.toContain("整位客户");
    expect(规则.退回前判断.说明).toMatch(/单条|单个项目/);
    expect(规则.退回前判断.说明, "三选一没选过判断，不能写成已经判过").not.toMatch(/冷项目三选一[^；。]*已经判过/);
    expect(规则.退回前判断.说明).toMatch(/冷项目三选一.*不再问/);
    expect(操作步骤表).toContain("线索判断");
    expect(操作步骤表).toContain("项目退回公海");
  });
});
