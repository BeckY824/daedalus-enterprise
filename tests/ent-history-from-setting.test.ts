/**
 * 设置 → 组织规则 →「历史数据起算日期」（E-572）：设历史起算日期 / 预估历史起算（settings/org-actions.ts）。
 * 钉的是：系统管理员（能管设置的总管理）能存 / 清空；销售、管理员（只读）、不是企业版被拒、一行不写；
 * 只许今天（北京）以后的日期、格式不对的拒；存成那天北京 00:00 的 ISO、读取处 历史起算时刻 读得到；
 * 每次改留一条操作记录（改前、改后）；没变不写日志；预估按真起链同一套判定数条数、不写库。
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "a@x", role: "ADMIN", title: "", avatar: null },
  企业版: true,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => mocks.企业版 }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { getSetting, setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 设历史起算日期, 预估历史起算 } from "@/app/(app)/settings/org-actions";
import { 历史起算key, 历史起算时刻, 超时转生效key } from "@/lib/enterprise/reply-overdue";
import { 北京日 } from "@/lib/enterprise/cn-workday";

let 老板: string, 销售: string, 管员: string, 甲: string;
const 当 = (id: string, role = "SALES") => { mocks.user = { ...mocks.user, id, role }; };
const 天后 = (n: number) => 北京日(new Date(Date.now() + n * 86_400_000));
const 日志们 = () => prisma.auditLog.findMany({ where: { entityId: 历史起算key }, orderBy: { at: "asc" } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  mocks.企业版 = true;
  const 建人 = async (email: string, name: string, role: string) => (await prisma.user.create({ data: { email, name, title: "", role, password: "x" } })).id;
  老板 = await 建人("boss", "老板", "ADMIN");
  销售 = await 建人("s1", "小王", "SALES");
  管员 = await 建人("adm", "管员", "ADMIN");
  甲 = await 建人("jia", "甲", "SALES");
  await prisma.entMember.createMany({ data: [{ userId: 老板, bizRole: "director" }, { userId: 管员, bizRole: "admin" }, { userId: 甲, bizRole: "sales", line: "内贸" }] });
  当(老板, "ADMIN");
});

describe("设历史起算日期", () => {
  it("系统管理员能存：存成那天北京 00:00 的 ISO，历史起算时刻读得到（到点以后）；留一条操作记录（改前 不启用、改后 日期）", async () => {
    const 日 = 天后(10);
    expect(await 设历史起算日期(日)).toEqual({ ok: true });
    invalidateSettingsCache();
    expect(await getSetting<string>(历史起算key)).toBe(new Date(`${日}T00:00:00+08:00`).toISOString());
    // 还没到点 = 不启用
    expect(await 历史起算时刻(new Date())).toBeNull();
    expect(await 历史起算时刻(new Date(`${日}T00:00:01+08:00`))).toEqual(new Date(`${日}T00:00:00+08:00`));
    const 日志 = await 日志们();
    expect(日志).toHaveLength(1);
    expect(日志[0]).toMatchObject({ action: "update", entity: "Setting", userId: 老板 });
    expect(日志[0].summary).toBe(`改历史数据起算日期：不启用 → ${日}`);
    expect(JSON.parse(日志[0].detail!)).toEqual({ 改前: "不启用", 改后: 日 });
  });

  it("改日期记改前改后；清空 = 不启用、记一条；已经是不启用再清、同一天再存都不写日志", async () => {
    const 甲日 = 天后(5), 乙日 = 天后(20);
    await 设历史起算日期(甲日);
    expect(await 设历史起算日期(乙日)).toEqual({ ok: true });
    expect(await 设历史起算日期(乙日)).toEqual({ ok: true });
    expect(await 设历史起算日期(null)).toEqual({ ok: true });
    expect(await 设历史起算日期("")).toEqual({ ok: true });
    invalidateSettingsCache();
    expect(await 历史起算时刻(new Date(Date.now() + 100 * 86_400_000))).toBeNull();
    const 明细 = (await 日志们()).map((l) => JSON.parse(l.detail!));
    expect(明细).toEqual([
      { 改前: "不启用", 改后: 甲日 },
      { 改前: 甲日, 改后: 乙日 },
      { 改前: 乙日, 改后: "不启用" },
    ]);
  });

  it("只许今天以后：今天、过去、格式不对、不存在的日期都拒，不写库不写日志", async () => {
    for (const 坏 of [北京日(new Date()), 天后(-1), 天后(-400), `${天后(0).slice(0, 4)}-13-40`, `${天后(0).slice(0, 4)}-02-30`, "明天", 天后(1).replace(/-/g, "/"), `${天后(400).slice(0, 4)}-1-1`]) { // 末项：月日不补零
      expect(await 设历史起算日期(坏)).toMatchObject({ ok: false });
    }
    expect(await prisma.setting.count({ where: { key: 历史起算key } })).toBe(0);
    expect(await 日志们()).toEqual([]);
  });

  it("别的角色被拒：销售、管理员（只读）、没业务角色的账号 ADMIN、不是企业版；一行不写", async () => {
    const 没角色 = (await prisma.user.create({ data: { email: "a2", name: "账号管理员", title: "", role: "ADMIN", password: "x" } })).id;
    for (const 设 of [() => 当(销售), () => 当(管员, "ADMIN"), () => 当(没角色, "ADMIN"), () => { mocks.企业版 = false; }]) {
      mocks.企业版 = true; 当(老板, "ADMIN");
      设();
      expect(await 设历史起算日期(天后(10))).toMatchObject({ ok: false, error: "只有总管理能改组织架构" });
      expect(await 预估历史起算(天后(10))).toMatchObject({ ok: false });
    }
    expect(await prisma.setting.count({ where: { key: 历史起算key } })).toBe(0);
    expect(await 日志们()).toEqual([]);
  });

  it("勾了「不管设置」的总管理被拒：存、预估都不行，一行不写", async () => {
    await prisma.entMember.update({ where: { userId: 老板 }, data: { noSettings: true } });
    expect(await 设历史起算日期(天后(10))).toMatchObject({ ok: false, error: "只有总管理能改组织架构" });
    expect(await 预估历史起算(天后(10))).toMatchObject({ ok: false });
    expect(await prisma.setting.count({ where: { key: 历史起算key } })).toBe(0);
    expect(await 日志们()).toEqual([]);
  });

  it("改前值是旧数据里写坏的串：当不启用，照常能存", async () => {
    await setSetting(历史起算key, "不是时刻");
    const 日 = 天后(3);
    expect(await 设历史起算日期(日)).toEqual({ ok: true });
    expect(JSON.parse((await 日志们())[0].detail!)).toEqual({ 改前: "不启用", 改后: 日 });
  });
});

describe("预估历史起算", () => {
  it("没有线索 = 0；日期不合规的拒", async () => {
    expect(await 预估历史起算(天后(5))).toEqual({ ok: true, 数: 0 });
    expect(await 预估历史起算(天后(-2))).toMatchObject({ ok: false });
  });

  it("数的是会进计时的：负责人在这位客户上没记过有效沟通的才算；有沟通的、已成交的、已进商机的不算；不写库、不改日志", async () => {
    // 生效时刻在将来：现在分的、导入的都算「生效以前」，才走历史起算
    await setSetting(超时转生效key, new Date(Date.now() + 3_600_000).toISOString());
    invalidateSettingsCache();
    let 序 = 0;
    const 建 = async (补: Record<string, unknown> = {}) => {
      序++;
      const c = await prisma.customer.create({ data: { name: `客户${序}`, phone: "", salesOwnerId: 甲, contacts: { create: { name: `联系人${序}`, phone: `1390001${String(序).padStart(4, "0")}`, isPrimary: true } } } });
      const p = await prisma.project.create({ data: { name: `线索${序}`, customerId: c.id, ownerId: 甲, creatorId: 老板, phase: "线索", node: "潜客培育", bizLine: "内贸", ...补 } });
      await prisma.entLeadAssign.create({ data: { projectId: p.id, toUserId: 甲, fromUserId: 老板, byUserId: 老板, month: "2026-11", counted: false, createdAt: p.createdAt } });
      return { p, c };
    };
    await 建();
    await 建();
    const 跟过 = await 建();
    await prisma.followUp.create({ data: { type: "PHONE", content: "和客户聊了产品报价和交期，客户说下周回复", occurredAt: new Date(), title: "", status: "已完成", customerId: 跟过.c.id, ownerId: 甲 } });
    await 建({ result: "成交" });
    await 建({ phase: "商机" });
    const 之前 = { 设: await prisma.setting.count(), 链: await prisma.entReplyOverdue.count(), 日志: await prisma.auditLog.count() };
    expect(await 预估历史起算(天后(5))).toEqual({ ok: true, 数: 2 });
    expect({ 设: await prisma.setting.count(), 链: await prisma.entReplyOverdue.count(), 日志: await prisma.auditLog.count() }).toEqual(之前);
  });
});
