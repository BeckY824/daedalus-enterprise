/**
 * 公海转回冷却 · 接入口（E-926 二）：客户转让 / 就地改负责人 / 改项目负责人 / 自动挑人跳过 / 领客户带公海项目；每个入口 挡住、90 天后放行、不是原负责人放行。
 * 时间都以 Date.now() 为基准偏移，不写死日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { assignSalesOwner } from "@/app/(app)/customers/actions";
import { 撤回交接 } from "@/app/(app)/customers/handover-actions";
import { 客户移交中 } from "@/lib/enterprise/handover-waiting";
import { 字段权限key } from "@/lib/enterprise/field-perm";
import { 改项目 } from "@/lib/project/db";
import { 项目冷却中的人们, 客户冷却中的人们 } from "@/lib/enterprise/return-cooldown-db";
import { 带走公海项目 } from "@/lib/carry-over-db";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 老板: 人, 甲: 人, 乙: 人, 丙: 人;
let 序 = 0;

const 造人 = async (key: string, name: string, bizRole = "sales", role = "SALES"): Promise<人> => {
  const email = `${key}@x`;
  const u = await raw.user.create({ data: { email, name, title: "", role, password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole, line: bizRole === "director" ? null : "内贸" } });
  return { id: u.id, name, email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => {
  mocks.user = { ...u };
  忘掉企业版范围();
  return 以谁的身份(u.id, fn);
};
const 客户 = async (ownerId: string, 补: Record<string, unknown> = {}) => {
  序++;
  return (await raw.customer.create({
    data: { name: `测试客户${序}`, phone: "", salesOwnerId: ownerId, contacts: { create: { name: `联系人${序}`, phone: `139${String(序).padStart(8, "0")}`, isPrimary: true } }, ...补 },
  })).id;
};
const 负责人of = async (c: string) => (await raw.customer.findUniqueOrThrow({ where: { id: c } })).salesOwnerId;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  老板 = await 造人("boss", "老板", "director", "ADMIN");
  甲 = await 造人("jia", "销售甲某");
  乙 = await 造人("yi", "销售乙某");
  丙 = await 造人("bing", "销售丙某");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(async () => {
  await 等通知推完();
  vi.unstubAllEnvs();
  忘掉企业版范围();
});


const 天 = 86400_000;
const 前 = (n: number) => new Date(Date.now() - n * 天);
const 放痕客户 = (c: string, from: string, 天数: number, userId = from) => raw.customerOwnerLog.create({ data: { customerId: c, userId, fromOwnerId: from, toOwnerId: "占位", kind: "pool-release", at: 前(天数) } });
const 放痕项目 = (p: string, c: string, from: string, 天数: number) => raw.projectNodeLog.create({ data: { projectId: p, userId: from, kind: "pool-release", fromOwnerId: from, toOwnerId: null, at: 前(天数), toPhase: "线索", toNode: "新线索" } });
const 项目 = async (customerId: string, ownerId: string) => (await raw.project.create({ data: { name: `项目${++序}`, customerId, ownerId, creatorId: ownerId } })).id;

describe("客户转让（assignSalesOwner，销售管理 / 总管理手动改负责人，Q4 = A）", () => {
  it("90 天内转回原负责人：挡，提示剩余天数不带日期；转给别人、他人不受影响", async () => {
    const c = await 客户(乙.id);
    await 放痕客户(c, 甲.id, 10);
    const r = await 以(老板, () => assignSalesOwner([c], 甲.id, null, undefined, { 说明: "测试原因" }));
    expect(r.ok).toBe(false);
    if (!r.ok) { expect(r.error).toBe("这家客户 80 天内不能回到「销售甲某」手里"); expect(/\d+月\d+日/.test(r.error)).toBe(false); }
    expect(await 负责人of(c)).toBe(乙.id);
    const 丙r = await 以(老板, () => assignSalesOwner([c], 丙.id, null, undefined, { 说明: "测试原因" }));
    expect(丙r.ok, JSON.stringify(丙r)).toBe(true);
  });
  it("满 90 天放行", async () => {
    const c = await 客户(乙.id);
    await 放痕客户(c, 甲.id, 91);
    expect((await 以(老板, () => assignSalesOwner([c], 甲.id, null, undefined, { 说明: "测试原因" }))).ok).toBe(true);
    expect(await 负责人of(c)).toBe(甲.id);
  });
});

describe("项目改负责人（改项目）", () => {
  it("系统 / 本人放进公海的项目：冷却内挡、不是他放行、满期放行", async () => {
    const c = await 客户(乙.id);
    const p = await 项目(c, 乙.id);
    await 放痕项目(p, c, 甲.id, 3);
    const 挡 = await 以(老板, () => 改项目(老板, p, { ownerId: 甲.id } as never));
    expect(挡.ok).toBe(false);
    if (!挡.ok) expect(挡.error).toBe("这个项目 87 天内不能回到「销售甲某」手里");
    const 别人 = await 以(老板, () => 改项目(老板, p, { ownerId: 丙.id } as never));
    expect(别人.ok).toBe(true);
    const q = await 项目(c, 乙.id);
    await 放痕项目(q, c, 甲.id, 95);
    expect((await 以(老板, () => 改项目(老板, q, { ownerId: 甲.id } as never))).ok).toBe(true);
  });
});

describe("自动挑人跳过 / 领客户带公海项目", () => {
  it("项目冷却中的人们：冷却内有他、满期没有；客户同理", async () => {
    const c = await 客户(乙.id);
    const p = await 项目(c, 乙.id);
    await 放痕项目(p, c, 甲.id, 20);
    expect([...(await 项目冷却中的人们(p))]).toEqual([甲.id]);
    expect([...(await 项目冷却中的人们(p, new Date(Date.now() + 71 * 天)))]).toEqual([]);
    await 放痕客户(c, 丙.id, 1);
    expect([...(await 客户冷却中的人们(c))]).toEqual([丙.id]);
  });
  it("领客户带公海项目：领取人在项目冷却内 → 留公海；不是他 → 照带；满期 → 照带", async () => {
    const c = await 客户(丙.id);
    const 项目甲 = await 项目(c, 丙.id), 项目满期 = await 项目(c, 丙.id);
    await raw.project.updateMany({ where: { id: { in: [项目甲, 项目满期] } }, data: { pooledAt: new Date(), ownerId: "" } });
    await 放痕项目(项目甲, c, 甲.id, 10);
    await 放痕项目(项目满期, c, 甲.id, 100);
    await raw.customer.update({ where: { id: c }, data: { salesOwnerId: 甲.id } });
    const 带走了 = await raw.$transaction((tx) => 带走公海项目(tx as never, [c], 甲.id, 老板.id));
    expect(带走了).toEqual([项目满期]);
    expect((await raw.project.findUniqueOrThrow({ where: { id: 项目甲 } })).pooledAt).not.toBeNull();
    await raw.customer.update({ where: { id: c }, data: { salesOwnerId: 丙.id } });
    const 带乙 = await raw.$transaction((tx) => 带走公海项目(tx as never, [c], 丙.id, 老板.id));
    expect(带乙).toEqual([项目甲]);
  });
});

describe("T-1217 批量被挡说清是哪几位；发起人看得见移交中", () => {
  it("挡一部分：逐位写名字、回 挡住；去掉它们再转其余成功；全挡、单位各照旧", async () => {
    const a = await 客户(乙.id), b = await 客户(乙.id), c = await 客户(乙.id);
    await 放痕客户(a, 甲.id, 10);
    await 放痕客户(b, 甲.id, 20);
    const 转 = (ids: string[]) => 以(老板, () => assignSalesOwner(ids, 甲.id, null, undefined, { 说明: "测试原因" }));
    const 名 = async (id: string) => (await raw.customer.findUniqueOrThrow({ where: { id } })).name;
    const r = await 转([a, b, c]);
    expect(r).toMatchObject({ ok: false, 挡住: [a, b] });
    if (!r.ok) {
      expect(r.error).toContain(`${await 名(a)}（这家客户 80 天内不能回到「销售甲某」手里）`);
      expect(r.error).toContain(`${await 名(b)}（这家客户 70 天内`);
      expect(r.error).not.toContain(await 名(c));
    }
    expect(await 负责人of(c)).toBe(乙.id);
    const 单 = await 转([a]);
    expect(单).toEqual({ ok: false, error: "这家客户 80 天内不能回到「销售甲某」手里" });
    expect((await 转([c])).ok).toBe(true);
    expect(await 负责人of(c)).toBe(甲.id);
  });
  it("移交中：只给发起人本人，撤回后就没有了", async () => {
    const c = await 客户(乙.id), 别的 = await 客户(乙.id);
    const h = await raw.entHandover.create({ data: { kind: "转让", fromUserId: 乙.id, toUserId: 甲.id, byUserId: 乙.id, customerIds: JSON.stringify([c]), projectIds: "[]", counts: "{}", status: "待确认" } });
    expect(await 客户移交中(乙.id, c)).toEqual({ id: h.id, 给: "销售甲某", 位数: 1 });
    expect(await 客户移交中(老板.id, c)).toBeNull();
    expect(await 客户移交中(乙.id, 别的)).toBeNull();
    expect((await 以(乙, () => 撤回交接(h.id))).ok).toBe(true);
    expect(await 客户移交中(乙.id, c)).toBeNull();
  });
  it("一笔 3 位：带出位数，撤回后 3 位都不在移交中", async () => {
    const ids = [await 客户(乙.id), await 客户(乙.id), await 客户(乙.id)];
    const h = await raw.entHandover.create({ data: { kind: "转让", fromUserId: 乙.id, toUserId: 甲.id, byUserId: 乙.id, customerIds: JSON.stringify(ids), projectIds: "[]", counts: "{}", status: "待确认" } });
    expect((await 客户移交中(乙.id, ids[1]))?.位数).toBe(3);
    expect((await 以(乙, () => 撤回交接(h.id))).ok).toBe(true);
    for (const c of ids) expect(await 客户移交中(乙.id, c)).toBeNull();
  });
  it("点名按看的人打码；没有转让权的人拿不到名字；去掉后只剩 1 位又被挡照样点名", async () => {
    const 号 = "13912345678";
    const a = await 客户(乙.id, { name: `编造甲 ${号}` }), b = await 客户(乙.id, { name: `编造乙 ${号}` });
    await 放痕客户(a, 甲.id, 10);
    await 放痕客户(b, 甲.id, 20);
    const 转 = (who: 人, ids: string[], 去掉过?: boolean) => 以(who, () => assignSalesOwner(ids, 甲.id, null, undefined, { 说明: "测试原因", 去掉过 }));
    const 有权 = await 转(老板, [a, b]);
    expect(有权.ok ? "" : 有权.error).toContain(`编造甲 ${号}`);
    const 单 = await 转(老板, [a], true);
    expect(单).toMatchObject({ ok: false, 挡住: [a] });
    expect(单.ok ? "" : 单.error).toContain("编造甲");
    const 无权 = await 转(丙, [a, b]);
    expect(无权).not.toHaveProperty("挡住");
    expect(无权.ok ? "" : 无权.error).not.toContain("编造");
    await setSetting(规则.字段权限.key, true);
    await setSetting(字段权限key, { 电话: { sales: "藏" } });
    invalidateSettingsCache();
    忘掉企业版范围();
    const 藏 = await 转(乙, [a, b]);
    expect(藏).toMatchObject({ ok: false, 挡住: [a, b] });
    expect(藏.ok ? "" : 藏.error).toContain("编造甲");
    expect(藏.ok ? "" : 藏.error).not.toContain(号);
  });
});
