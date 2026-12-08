/**
 * E-990：冷项目新节奏开、项目冷天数 >= 三选一档（cold-rhythm.ts）时放回不限量（当天已放满 20 条也直接进公海）；开关关或没冷到档时照 E-612 挂审批。
 * E-1019：读冷项目的起算日与回收（客户钟）同口径 计时起算日({系统起算日, 导入完成日})。天数都按常量与注入的时间推，不写日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "boss@local", role: "ADMIN", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { readFileSync } from "node:fs";
import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 放进公海, 撤销公海, 退回原因选项, 批准放回, 驳回放回, 放回额度预告 } from "@/app/(app)/customers/pool-actions";
import { 放回项目公海 } from "@/app/(app)/projects/actions";
import { 放回公海 } from "@/lib/project/db";
import { saveBusiness, getBusiness } from "@/lib/business";
import { 持有数 } from "@/lib/project/db";
import { 待审批的项目ids, 待我批的放回 } from "@/lib/enterprise/release-cap";
import { 权限组织 } from "@/lib/enterprise/org";
import { beijingDay } from "@/lib/business-clock";
import { 注入授权读取, 注入开关读取 } from "@/lib/capability";
import { 冷项目新节奏key } from "@/lib/enterprise/cold-rhythm";
import { 新节奏档 } from "@/lib/enterprise/cold-rhythm";
import { 读冷项目 } from "@/lib/enterprise/tri-state-detail";
import { 计时起算日, 差天 } from "@/lib/enterprise/tri-state";
import { setSetting } from "@/lib/settings";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { 生效组织规则 } from "@/lib/project/org-rules-store";

type 人 = { id: string; name: string; role: string };
let 总管: 人;
let 总管二: 人;
let 上级: 人;
let 上上级: 人;
let 乙: 人;
let 丙: 人;
let 无上级: 人;

async function 造人(email: string, name: string, role: string, bizRole: string, managerId?: string): Promise<人> {
  const u = await raw.user.create({ data: { email, name, title: "", role, password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole, managerId: managerId ?? null } });
  return { id: u.id, name, role };
}
const 当 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name, role: u.role }; };
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { 当(u); return 以谁的身份(u.id, fn); };
let 序号 = 0;
const 客户 = async (ownerId: string, name: string) => (await raw.customer.create({ data: { name, phone: "", salesOwnerId: ownerId, contacts: { create: { name: `${name}联系人`, phone: `139${String(10000000 + ++序号)}`, isPrimary: true } } } })).id;
const 项目 = async (ownerId: string, customerId: string, name: string) => (await raw.project.create({ data: { name, customerId, ownerId, creatorId: ownerId } })).id;
const 多个客户 = async (ownerId: string, n: number) => { const ids: string[] = []; for (let i = 0; i < n; i++) ids.push(await 客户(ownerId, `限额客户${序号}-${i}`)); return ids; };
const 通知of = async (u: 人) => {
  await 等通知推完();
  return raw.entNotice.findMany({ where: { userId: u.id, kind: "放回审批" }, orderBy: { createdAt: "asc" }, select: { title: true, body: true, link: true, dedupeKey: true } });
};
const 原因 = async () => (await 退回原因选项())[0];
const 今日 = () => beijingDay(new Date());
/** 把这位今天已放回的条数垫到 n（直接写台账，省得真放 20 次） */
const 垫 = async (u: 人, n: number, day = 今日()) => {
  await raw.entReleaseCap.createMany({ data: Array.from({ length: n }, (_, i) => ({ userId: u.id, day, kind: "customer", targetId: `垫-${u.id}-${day}-${i}`, status: "已放回" })) });
};
const 在公海 = async (id: string) => !!(await raw.customerPool.findUnique({ where: { customerId: id } }));
const 负责人 = async (id: string) => (await raw.customer.findUnique({ where: { id }, select: { salesOwnerId: true } }))!.salesOwnerId;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  总管 = await 造人("dir@x", "总管某", "ADMIN", "director");
  总管二 = await 造人("dir2@x", "总管乙", "ADMIN", "director");
  上上级 = await 造人("mgr0@x", "上上级", "MANAGER", "sales_mgr");
  上级 = await 造人("mgr@x", "上级某", "MANAGER", "sales_mgr", 上上级.id);
  乙 = await 造人("yi@x", "销售乙", "SALES", "sales", 上级.id);
  丙 = await 造人("bing@x", "销售丙", "SALES", "sales", 上级.id);
  无上级 = await 造人("solo@x", "销售独", "SALES", "sales");
  await raw.user.create({ data: { email: "no-owner@placeholder.local", name: "无负责人", role: "SALES", password: "x", active: false } });
  当(总管);
  await saveBusiness({ ...(await getBusiness()), projectMode: true });
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: JSON.stringify(true) }, create: { key: 规则.按组织看客户.key, value: JSON.stringify(true) } });
  invalidateSettingsCache();
  忘掉企业版范围();
});
const 还原: (() => void)[] = [];
const 三态开 = async () => { await setSetting("orgRules", { ...默认组织规则, 三态: { ...默认三态规则, 开: true } }); invalidateSettingsCache(); };
const 开 = (值: boolean) => {
  还原.push(注入授权读取(() => ({ 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: [], 试验田: true, 签发时间: new Date().toISOString() } })));
  还原.push(注入开关读取((k) => (k === 冷项目新节奏key ? 值 : undefined)));
};
afterEach(() => {
  while (还原.length) 还原.pop()!();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

beforeEach(三态开);
const 天 = 86_400_000;
/** 一个冷了 老 天的项目（项目建档在 老 天前、没有任何沟通），属于乙 */
const 冷项目 = async (老: number) => {
  const c = await 客户(乙.id, `冷客户${序号}`);
  const p = await 项目(乙.id, c, "冷线索");
  await raw.project.update({ where: { id: p }, data: { createdAt: new Date(Date.now() - 老 * 天) } });
  return { c, p };
};
const 项目在公海 = async (p: string) => !!(await raw.project.findUnique({ where: { id: p } }))?.pooledAt;
const 放 = (p: string) => 以(乙, async () => 放回项目公海(p, await 原因()));

describe("E-990 冷项目放回不限量", () => {
  it("开 + 当天已放满 20 条：冷到三选一档的项目放回直接进公海，不挂审批、不占额度", async () => {
    开(true);
    await 垫(乙, 20);
    const { p } = await 冷项目(新节奏档.三选一 + 1);
    expect(await 放(p)).not.toMatchObject({ 待审批: true });
    expect(await 项目在公海(p)).toBe(true);
    expect(await raw.entReleaseCap.count({ where: { userId: 乙.id, targetId: p } })).toBe(0);
  });

  it("开 + 已放满 20 条：刚好冷到三选一档当天也不限；差 1 天（没到档）仍挂审批", async () => {
    开(true);
    await 垫(乙, 20);
    const 到 = await 冷项目(新节奏档.三选一);
    expect(await 放(到.p)).not.toMatchObject({ 待审批: true });
    expect(await 项目在公海(到.p)).toBe(true);
    const 没到 = await 冷项目(新节奏档.三选一 - 1);
    expect(await 放(没到.p)).toMatchObject({ ok: true, 待审批: true });
    expect(await 项目在公海(没到.p)).toBe(false);
  });

  it("关（设 false）：同样已放满 20 条，冷 43+ 的项目放回仍挂审批", async () => {
    开(false);
    await 垫(乙, 20);
    const { p } = await 冷项目(新节奏档.三选一 + 1);
    expect(await 放(p)).toMatchObject({ ok: true, 待审批: true });
    expect(await 项目在公海(p)).toBe(false);
    expect(await raw.entReleaseCap.count({ where: { userId: 乙.id, targetId: p, status: "待审批" } })).toBe(1);
  });

  it("没注入授权（c2 现状）：仍挂审批", async () => {
    await 垫(乙, 20);
    const { p } = await 冷项目(新节奏档.三选一 + 1);
    expect(await 放(p)).toMatchObject({ ok: true, 待审批: true });
  });

  it("放回项目公海 server action 不接受客户端传的放行参数（第二个参数之后的都忽略）", () => {
    expect(放回项目公海.length).toBeLessThanOrEqual(3);
  });
});

describe("E-1019 读冷项目起算日与回收同口径", () => {
  it("同一家客户导入后：项目钟的起点 = 客户钟起算日（导入完成日 + 30），不是项目建档日", async () => {
    开(true);
    const 现在 = new Date();
    const 今天 = beijingDay(现在);
    const { c, p } = await 冷项目(新节奏档.三选一 * 3);
    const 导入于 = new Date(现在.getTime() - 新节奏档.三选一 * 2 * 天); // 导入完成日
    const 批 = await raw.entImportBatch.create({ data: { source: "excel", status: "done", finishedAt: 导入于 } });
    await raw.entImportRow.create({ data: { batchId: 批.id, entity: "customer", externalId: "x", targetId: c, kind: "create", written: "{}" } });
    const 起算 = 计时起算日({ 系统起算日: (await 生效组织规则()).超时回收.起算日 || undefined, 导入完成日: beijingDay(导入于) });
    expect(起算).not.toBeNull();
    const 预期 = 差天(起算!, 今天);
    expect((await 读冷项目([p], 现在))[p]).toBe(预期);
    expect(预期).toBeLessThan(新节奏档.三选一 * 3); // 比按项目建档日算的短
  });

  it("没有导入记录：照项目最近动静（建档日）算，不受影响", async () => {
    开(true);
    const 老 = 新节奏档.三选一 * 2;
    const { p } = await 冷项目(老);
    expect((await 读冷项目([p]))[p]).toBe(老);
  });
});
