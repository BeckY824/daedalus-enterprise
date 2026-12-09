/**
 * E-984 / E-990：放回公海不设每日上限（默认 0 = 不限，取代 E-612 的 20 条）。同一人一天放回 25 条全部直接进公海、无审批单；
 * 台账照记（谁哪天退回几条，退回记录可查）；旧待审批单仍可批 / 驳回；系统管理员 / 预告不变；项目放回同样不限。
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
import { 放进公海, 退回原因选项, 批准放回, 驳回放回, 放回额度预告 } from "@/app/(app)/customers/pool-actions";
import { 放回项目公海 } from "@/app/(app)/projects/actions";
import { saveBusiness, getBusiness } from "@/lib/business";
import { 退回记录, 退回记录范围, 每日上限, 每日上限设置键 } from "@/lib/enterprise/release-cap";
import { 权限组织 } from "@/lib/enterprise/org";
import { setSetting } from "@/lib/settings";
import { beijingDay } from "@/lib/business-clock";

type 人 = { id: string; name: string; role: string };
let 总管: 人;
let 上级: 人;
let 上上级: 人;
let 乙: 人;
let 丙: 人;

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
/** 注入的时钟：取运行时一刻（期望值都按它推算，不写死日历日期） */
const 现在 = new Date(Date.now());
const 今日 = () => beijingDay(现在);
const 前几天 = (n: number) => beijingDay(new Date(现在.getTime() - n * 86400000));
/** 把这位今天已放回的条数垫到 n（直接写台账，省得真放 20 次） */
const 垫 = async (u: 人, n: number, day = 今日()) => {
  await raw.entReleaseCap.createMany({ data: Array.from({ length: n }, (_, i) => ({ userId: u.id, day, kind: "customer", targetId: `垫-${u.id}-${day}-${i}`, status: "已放回" })) });
};
const 在公海 = async (id: string) => !!(await raw.customerPool.findUnique({ where: { customerId: id } }));
const 负责人 = async (id: string) => (await raw.customer.findUnique({ where: { id }, select: { salesOwnerId: true } }))!.salesOwnerId;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  总管 = await 造人("dir@x", "总管某", "ADMIN", "director");
  上上级 = await 造人("mgr0@x", "上上级", "MANAGER", "sales_mgr");
  上级 = await 造人("mgr@x", "上级某", "MANAGER", "sales_mgr", 上上级.id);
  乙 = await 造人("yi@x", "销售乙", "SALES", "sales", 上级.id);
  丙 = await 造人("bing@x", "销售丙", "SALES", "sales", 上级.id);
  await raw.user.create({ data: { email: "no-owner@placeholder.local", name: "无负责人", role: "SALES", password: "x", active: false } });
  当(总管);
  await saveBusiness({ ...(await getBusiness()), projectMode: true });
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: JSON.stringify(true) }, create: { key: 规则.按组织看客户.key, value: JSON.stringify(true) } });
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

describe("E-984 放回不设日上限", () => {
  it("同一人一天放回 25 条客户：全部直接进公海、没有待审批单、上级没有通知，台账 25 条已放回", async () => {
    const ids = await 多个客户(乙.id, 25);
    const 原 = await 原因();
    for (const id of ids) expect(await 以(乙, async () => 放进公海([id], 原))).toMatchObject({ ok: true, updated: 1 });
    for (const id of ids) expect(await 在公海(id)).toBe(true);
    expect(await raw.entReleaseCap.count({ where: { status: "待审批" } })).toBe(0);
    expect(await raw.entReleaseCap.count({ where: { userId: 乙.id, day: 今日(), status: "已放回" } })).toBe(25);
    expect(await 通知of(上级)).toHaveLength(0);
  });

  it("批量一次放 25 条：全进公海、不挂审批；预告 0 条挂起", async () => {
    const ids = await 多个客户(乙.id, 25);
    const r = await 以(乙, async () => 放进公海(ids, await 原因()));
    expect(r).toMatchObject({ ok: true, updated: 25 });
    expect(r.ok && r.待审批).toBeFalsy();
    expect(await raw.entReleaseCap.count({ where: { status: "待审批" } })).toBe(0);
    expect(await 以(乙, () => 放回额度预告(50))).toMatchObject({ 已用: 25, 会挂起: 0 });
  });

  it("项目放回同样不限：已垫 30 条仍直接进公海", async () => {
    await 垫(乙, 30);
    const c = await 客户(乙.id, "不限项目客户");
    const p = await 项目(乙.id, c, "不限项目");
    const r = await 以(乙, async () => 放回项目公海(p, await 原因()));
    expect(r.ok).toBe(true);
    expect("待审批" in r).toBe(false);
    expect((await raw.project.findUniqueOrThrow({ where: { id: p } })).pooledAt).not.toBeNull();
    expect(await raw.entReleaseCap.count({ where: { status: "待审批" } })).toBe(0);
  });

  it("系统管理员放回：不记台账（源码扫描：系统身份超时收回不占额度，仅静态守门）", () => {
    const 超时 = readFileSync("src/lib/project/db.ts", "utf8").split("export async function 公海超时收回(")[1].split("\nexport async function ")[0];
    expect(超时).not.toContain("占额度们");
  });

  it("已有的旧待审批单仍能批准 / 驳回", async () => {
    const [a, b] = await 多个客户(乙.id, 2);
    const 选 = await 原因();
    await raw.entReleaseCap.createMany({ data: [a, b].map((t) => ({ userId: 乙.id, day: 今日(), kind: "customer", targetId: t, status: "待审批", reason: 选, approverId: 上级.id, createdAt: 现在 })) });
    const 行们 = await raw.entReleaseCap.findMany({ where: { status: "待审批" }, orderBy: { targetId: "asc" } });
    const 批的 = 行们.find((x) => x.targetId === a)!;
    const 驳的 = 行们.find((x) => x.targetId === b)!;
    expect(await 以(上级, () => 批准放回([批的.id]))).toMatchObject({ ok: true, 批了: 1 });
    expect(await 在公海(a)).toBe(true);
    expect(await 以(上级, () => 驳回放回([驳的.id], "旧单驳回"))).toMatchObject({ ok: true });
    expect(await 在公海(b)).toBe(false);
    expect(await 负责人(b)).toBe(乙.id);
  });

  it("E-990 退回记录：按人按日汇总条数（客户 / 项目分开），已作废不算；总管理 / 系统管理员可看", async () => {
    await 垫(乙, 3);
    await 垫(丙, 2);
    await raw.entReleaseCap.create({ data: { userId: 乙.id, day: 今日(), kind: "project", targetId: "p-x", status: "已放回" } });
    await raw.entReleaseCap.create({ data: { userId: 乙.id, day: 今日(), kind: "customer", targetId: "c-void", status: "已作废" } });
    const 记 = await 退回记录(30, 现在);
    const 乙行 = 记.find((r) => r.userId === 乙.id)!;
    expect(乙行).toMatchObject({ day: 今日(), 姓名: "销售乙", 条数: 4, 客户: 3, 项目: 1 });
    expect(记.find((r) => r.userId === 丙.id)).toMatchObject({ 条数: 2 });
    expect(记[0].userId).toBe(乙.id);
  });

  it("退回记录窗口正好 30 个自然日（含今天）：第 30 天进、第 31 天不进；待审批计入、已驳回不计入", async () => {
    const 记一条 = (day: string, status: string, t: string) => raw.entReleaseCap.create({ data: { userId: 乙.id, day, kind: "customer", targetId: t, status } });
    await 记一条(前几天(29), "已放回", "首日");
    await 记一条(前几天(30), "已放回", "窗外");
    await 记一条(今日(), "待审批", "待批");
    await 记一条(今日(), "已驳回", "驳回");
    const 记 = await 退回记录(30, 现在);
    expect(记.map((r) => r.day).sort()).toEqual([前几天(29), 今日()].sort());
    expect(记.find((r) => r.day === 今日())).toMatchObject({ 条数: 1 });
    expect(记.find((r) => r.day === 前几天(29))).toMatchObject({ 条数: 1 });
  });

  it("退回记录范围：系统管理员全部；条线总管理只见本线；销售管理 / 销售 null；只看人们 过滤查询", async () => {
    const 线总 = await 造人("line@x", "线总某", "ADMIN", "director");
    await raw.entMember.update({ where: { userId: 线总.id }, data: { line: "外贸" } });
    const 线内 = await 造人("in@x", "线内销售", "SALES", "sales", 线总.id);
    忘掉企业版范围();
    const org = await 权限组织();
    const 身份 = (u: 人) => ({ id: u.id, role: u.role, name: u.name, email: "", title: "", avatar: null });
    expect(退回记录范围(身份(总管), org)).toBe("全部");
    const 范围 = 退回记录范围(身份(线总), org);
    expect(Array.isArray(范围) && 范围.includes(线内.id) && !范围.includes(乙.id)).toBe(true);
    expect(退回记录范围(身份(上级), org)).toBeNull();
    expect(退回记录范围(身份(乙), org)).toBeNull();
    await 垫(线内, 2);
    await 垫(乙, 3);
    const 只本线 = await 退回记录(30, 现在, 范围 as string[]);
    expect(只本线.map((r) => r.userId)).toEqual([线内.id]);
    expect((await 退回记录(30, 现在)).map((r) => r.userId).sort()).toEqual([乙.id, 线内.id].sort());
  });

  it("每日上限设置：非法值 / 负数 / 0 都当不限；正数恢复限额", async () => {
    for (const v of [-5, "abc", null, 0, 0.4]) {
      await setSetting(每日上限设置键, v);
      invalidateSettingsCache();
      expect(await 每日上限()).toBe(0);
    }
    await setSetting(每日上限设置键, 20);
    invalidateSettingsCache();
    expect(await 每日上限()).toBe(20);
  });
});
