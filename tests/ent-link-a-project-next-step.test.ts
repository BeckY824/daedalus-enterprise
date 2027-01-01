/**
 * T-0560 联动-A + T-0615（F-085 延伸）：项目「进行中有下一步」补进红数 / 角标 / 要跟 N 条，日程页「项目下一步」按 F-085 同排序、取段有上限、超出写总数。
 * 口径：红数只数「我负责的」项目（日程页「我的」范围）；北京 00:00 老数据与当天 08:30 同属一个北京日历日，所以按日历日分「逾期 / 今天」，北京 00:00–08:30 不多算逾期。
 * 真库、真组织架构；时钟 = 固定注入 new Date(1_700_000_000_000)（北京 06:13，早于 08:30，专挑这一段），不取真实今天，不写日历日期。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const mocks = vi.hoisted(() => ({ 漏: null as string | null, user: null as unknown as { id: string; name: string; email: string; role: string; title: string; avatar: null } }));
const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-link-a-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, redirect: () => { throw new Error("REDIRECT"); } }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  // 替身：mocks.漏 有值时，按 id 取详情那句不返回该 id（模拟轻取与取详情之间项目被删）
  const 漏 = 加上限定(raw).$extends({ query: { project: { findMany({ args, query }) {
    const 组 = (args.where?.id as { in?: string[] } | undefined)?.in;
    return query(mocks.漏 && 组 ? { ...args, where: { ...args.where, id: { in: 组.filter((i) => i !== mocks.漏) } } } : args);
  } } } });
  return { prisma: 漏, defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 取计划页属性 } from "@/app/(app)/follow-ups/plans/load";
import { 补计划详情 } from "@/app/(app)/follow-ups/plans/plan-rows";
import { 合项目 } from "@/lib/plans-project-light";
import { 数角标, 数提醒, 照数 } from "@/lib/enterprise/reminders-db";
import { 今天要跟句 } from "@/lib/follow-sentence";
import { 北京今天零点 } from "@/lib/roster-week";
import { 时刻转北京墙钟 } from "@/lib/project-core/time-fields";

const 现在 = new Date(1_700_000_000_000); // 北京 06:13（早于 08:30）
const 零点 = 北京今天零点(现在);
const 小时 = 3_600_000;
const 角色: Record<string, string> = { lka_a: "SALES", lka_b: "SALES", lka_admin: "SALES" };
const 以 = <T,>(id: string, fn: () => Promise<T>): Promise<T> => {
  mocks.user = { id, name: id, email: `${id}@x.com`, role: 角色[id], title: "", avatar: null };
  忘掉企业版范围();
  return 以谁的身份(id, fn);
};
let 客户A: string;
let 客户B: string;
const 建 = (name: string, 时: number | null, o: { owner?: string; customerId?: string; result?: string; pooledAt?: Date; deletedAt?: Date } = {}) =>
  raw.project.create({ data: { name, customerId: o.customerId ?? 客户A, ownerId: o.owner ?? "lka_a", creatorId: o.owner ?? "lka_a", nextStepAt: 时 === null ? null : new Date(零点.getTime() + 时), ...(o.result ? { result: o.result } : {}), ...(o.pooledAt ? { pooledAt: o.pooledAt } : {}), ...(o.deletedAt ? { deletedAt: o.deletedAt } : {}) } });
const 清项目 = () => raw.$executeRawUnsafe('DELETE FROM "Project"');

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["EntFollowUpMeta", "EntBlocker", "FollowUpProject", "ProjectMember", "ProjectContact", "ProjectCustomer", "ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const id of Object.keys(角色)) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: 角色[id] } });
  await raw.entMember.createMany({ data: [{ userId: "lka_a", bizRole: "sales" }, { userId: "lka_b", bizRole: "sales" }, { userId: "lka_admin", bizRole: "admin" }] });
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  客户A = (await raw.customer.create({ data: { name: "QA-联动A客户", phone: "13800005601", salesOwnerId: "lka_a" } })).id;
  客户B = (await raw.customer.create({ data: { name: "QA-联动B客户", phone: "13800005602", salesOwnerId: "lka_b" } })).id;
});

afterAll(async () => {
  vi.useRealTimers();
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

const 日 = (d: Date | string) => 时刻转北京墙钟(new Date(d))!.slice(0, 10);

describe("T-0560 红数 / 角标补算项目下一步", () => {
  it("逾期 / 今天按北京日历日分；北京 00:00–08:30 的老数据算今天、不算逾期；不是我的 / 有结局 / 在公海 / 已删 / 没填的都不数", async () => {
    await 清项目();
    await 建("逾期两天", -48 * 小时);
    await 建("昨天最后一毫秒", -1); // 昨天 23:59:59.999
    await 建("今天零点（老数据）", 0); // 北京 00:00 = 当天 08:30，今天
    await 建("今天 08:30", 8.5 * 小时);
    await 建("明天零点", 24 * 小时); // 明天，不数
    await 建("有结局", 2 * 小时, { result: "won" });
    await 建("在公海", 2 * 小时, { pooledAt: 现在 });
    await 建("已软删", 2 * 小时, { deletedAt: 现在 });
    await 建("没填下一步", null);
    await 建("别人的", 2 * 小时, { owner: "lka_b", customerId: 客户B });
    const 数 = await 以("lka_a", () => 数角标("lka_a", false, 现在));
    expect(数).toMatchObject({ 逾期: 2, 今天: 2 });
    expect(await 以("lka_a", () => 数提醒("lka_a", 现在))).toEqual({ 逾期: 2, 今天: 2, 项目: 4 });
    // 老写法（带限定的 count）与一句 SQL 同数
    expect(await 以("lka_a", () => 照数("lka_a", 现在))).toEqual({ 逾期: 2, 今天: 2, 项目: 4 });
    // 另一个钟：08:30 之后，00:00 的老数据照样是今天（日历日口径），不会因为过了 08:30 变逾期
    const 晚 = new Date(现在.getTime() + 3 * 小时);
    expect(await 以("lka_a", () => 数角标("lka_a", false, 晚))).toMatchObject({ 逾期: 2, 今天: 2 });
    expect(await 以("lka_b", () => 数角标("lka_b", false, 现在))).toMatchObject({ 逾期: 0, 今天: 1 });
  });

  it("计数与列表同口径：日程页「项目下一步」里我的那几条，按日历日分出来的逾期 / 今天等于红数", async () => {
    const 属性 = await 以("lka_a", () => 取计划页属性(mocks.user as never, {}));
    const 我的 = (属性.项目下一步 ?? []).filter((x) => x.ownerId === "lka_a");
    const 今天串 = 日(零点);
    const 逾期 = 我的.filter((x) => 日(x.有效时刻!) < 今天串).length;
    const 今天 = 我的.filter((x) => 日(x.有效时刻!) === 今天串).length;
    const 红 = await 以("lka_a", () => 数角标("lka_a", false, 现在));
    expect({ 逾期, 今天 }).toEqual({ 逾期: 红.逾期, 今天: 红.今天 });
    expect(我的.length).toBeGreaterThan(红.逾期 + 红.今天 - 1); // 列表里还有明天的
  });

  it("欢迎句：名下只有逾期项目下一步时，括号里写出项目那部分（和「逾期跟进」信号只数计划待办的口径分开写）", async () => {
    await 清项目();
    await raw.$executeRawUnsafe('DELETE FROM "FollowPlan"');
    await raw.$executeRawUnsafe('DELETE FROM "Task"');
    await 建("逾期甲", -48 * 小时);
    await 建("逾期乙", -2 * 小时);
    await 建("逾期丙", -26 * 小时);
    const 数 = await 以("lka_a", () => 数提醒("lka_a", 现在));
    expect(数).toEqual({ 逾期: 3, 今天: 0, 项目: 3 });
    expect(今天要跟句(数)).toBe("今天要跟 3 条（3 条已逾期，含项目下一步 3 条）");
    // 只有今天的项目：不写已逾期，只写含项目
    await 清项目();
    await 建("今天甲", 2 * 小时);
    expect(今天要跟句(await 以("lka_a", () => 数提醒("lka_a", 现在)))).toBe("今天要跟 1 条（含项目下一步 1 条）");
    // 项目为 0：不写括号里那半句
    expect(今天要跟句({ 逾期: 2, 今天: 1, 项目: 0 })).toBe("今天要跟 3 条（2 条已逾期）");
    expect(今天要跟句({ 逾期: 0, 今天: 0, 项目: 0 })).toBeNull();
  });

  it("照数（带限定的 prisma 那条路，数角标 范围不含本人时走它）：项目计数与一句数同口径；客户在公海的项目不数；待确认共享项目不数（含 看已删）", async () => {
    await 清项目();
    await 建("正常逾期", -2 * 小时);
    await 建("正常今天", 2 * 小时);
    const 公海客户 = (await raw.customer.create({ data: { name: "QA-联动公海客户", phone: "13800005603", salesOwnerId: "lka_a" } })).id;
    await raw.customerPool.create({ data: { customerId: 公海客户 } });
    await 建("客户在公海", -2 * 小时, { customerId: 公海客户 });
    const 待 = await 建("待确认共享", -2 * 小时, { deletedAt: 现在 });
    await raw.entShareConfirm.create({ data: { projectId: 待.id, customerId: 客户A, creatorId: "lka_a", state: "待确认", createdAt: 现在 } });
    const 期望 = { 逾期: 1, 今天: 1, 项目: 2 };
    expect(await 以("lka_a", () => 数角标("lka_a", false, 现在))).toMatchObject(期望);
    expect(await 以("lka_a", () => 照数("lka_a", 现在))).toEqual(期望);
    // 看已删() 里裸 SQL 不加 deletedAt 条件，但待确认借的软删仍排除（同 soft-delete-core 去掉待确认）
    const { 看已删 } = await import("@/lib/enterprise/soft-delete-core");
    expect(await 以("lka_a", () => 看已删(() => 数角标("lka_a", false, 现在)))).toMatchObject(期望);
  });

  it("日程页：「我的」项目行不被全员那段上限挤掉，公海客户的项目「我的」不摆、团队保留且打码", async () => {
    await 清项目();
    const 行 = (i: number, 时: number, owner: string) => ({ name: `Q${i}`, customerId: 客户A, ownerId: owner, creatorId: owner, nextStepAt: new Date(零点.getTime() + 时) });
    // 他人 650 个更近的逾期把全员段占满；我（lka_admin）名下 1 个很老的逾期，应仍在列表里
    await raw.project.createMany({ data: Array.from({ length: 650 }, (_, i) => 行(i, -(i + 1) * 60_000, "lka_a")) });
    await raw.project.create({ data: 行(9999, -90 * 24 * 小时, "lka_admin") });
    const 公海客户 = (await raw.customer.findFirst({ where: { phone: "13800005603" } }))!.id;
    await 建("公海那条 13800005603", -60_000 * 2, { customerId: 公海客户, owner: "lka_admin" });
    const r = await 以("lka_admin", () => 取计划页属性(mocks.user as never, {}));
    const 项目们 = r.项目下一步 ?? [];
    expect(项目们.some((x) => x.项目名 === "Q9999")).toBe(true);
    // 团队 / 全部范围保留，项目名按公海口径打码（原名不外露）；「我的」范围（页面按 在公海 滤）排除
    const 公海行 = 项目们.filter((x) => x.在公海);
    expect(公海行.length).toBeGreaterThan(0);
    expect(项目们.some((x) => x.项目名.includes("13800005603"))).toBe(false);
    expect(公海行.every((x) => x.项目名.includes("公海那条"))).toBe(true);
    const 红 = await 以("lka_admin", () => 数角标("lka_admin", false, 现在));
    expect(项目们.filter((x) => x.ownerId === "lka_admin" && !x.在公海).length).toBe(红.逾期 + 红.今天);
  });

  it("不是企业版：不补项目（个人版没有项目下一步）", async () => {
    delete process.env.CRM_ENTERPRISE;
    忘掉企业版范围();
    expect(await 数角标("lka_a", false, 现在)).toMatchObject({ 逾期: 0, 今天: 0 });
    process.env.CRM_ENTERPRISE = "1";
    忘掉企业版范围();
  });
});

describe("T-0615 日程页项目下一步：同排序、有上限、超出写总数", () => {
  it("今天零点起升序在前、逾期降序在后；每段取满 600，总数 > 返回数时给 项目下一步总数；本周到期的不被逾期挤掉", async () => {
    await 清项目();
    const 行 = (i: number, 时: number) => ({ name: `P${i}`, customerId: 客户A, ownerId: "lka_a", creatorId: "lka_a", nextStepAt: new Date(零点.getTime() + 时) });
    // 650 个逾期（-1 分钟、-2 分钟……往前）、620 个今起（零点后第 1、2……分钟）
    await raw.project.createMany({ data: Array.from({ length: 650 }, (_, i) => 行(i, -(i + 1) * 60_000)) });
    await raw.project.createMany({ data: Array.from({ length: 620 }, (_, i) => 行(1000 + i, i * 60_000)) });
    const r = await 以("lka_admin", () => 取计划页属性(mocks.user as never, {}));
    // T-1071 分批下发：第一批只带页面一上来要摆的（今天组、逾期组各 100），清单是全部 1200 行
    const 头 = r.项目下一步 ?? [];
    expect(头.length).toBe(200);
    expect(r.项目下一步总数).toBe(1270);
    // 页面「再看」走的同一个补取（一次最多 500）：接着取到齐，一行不少
    const 全单 = 合项目(头, r.项目轻);
    const 缺 = 全单.filter((x) => "待取" in x).map((x) => x.key);
    expect(缺.length).toBe(1000);
    const 补到 = new Map(头.map((x) => [x.key, x]));
    for (let i = 0; i < 缺.length; i += 500) {
      const 批 = await 以("lka_admin", () => 补计划详情(缺.slice(i, i + 500)));
      for (const x of 批.项目下一步 ?? []) 补到.set(x.key, x);
    }
    const 项目们 = 全单.map((x) => 补到.get(`project:${x.id}`)!);
    expect(项目们.filter(Boolean).length).toBe(1200);
    const 时们 = 项目们.map((x) => new Date(x.有效时刻!).getTime());
    // 前 600 = 今天零点起：时间升序，第一个是零点那条（老数据 00:00 → 08:30 有效时刻）
    expect(项目们[0].项目名).toBe("P1000");
    expect(项目们.slice(0, 600).every((x) => Number(x.项目名.slice(1)) >= 1000)).toBe(true);
    // 后 600 = 逾期：降序（最近逾期在前），最老的 50 个被截；最近一个是 P0
    expect(项目们[600].项目名).toBe("P0");
    expect(项目们[1199].项目名).toBe("P599");
    expect(时们.length).toBe(1200);
  });

  it("没取满：不给总数（不多问一句 count、页面不写总数句）", async () => {
    await 清项目();
    await 建("只一条", 2 * 小时);
    const r = await 以("lka_admin", () => 取计划页属性(mocks.user as never, {}));
    expect(r.项目下一步?.length).toBe(1);
    expect("项目下一步总数" in r).toBe(false);
  });

  it("轻取与取详情之间项目被删：详情缺一行，页面数据不抛错、该行不出现，其余照常", async () => {
    await 清项目();
    const 甲 = await 建("还在", 2 * 小时);
    const 乙 = await 建("被删了", 3 * 小时);
    mocks.漏 = 乙.id;
    try {
      const r = await 以("lka_admin", () => 取计划页属性(mocks.user as never, {}));
      expect((r.项目下一步 ?? []).map((x) => x.id)).toEqual([甲.id]);
      const 我 = await 以("lka_a", () => 取计划页属性(mocks.user as never, {}));
      expect((我.项目下一步 ?? []).map((x) => x.id)).toEqual([甲.id]);
    } finally { mocks.漏 = null; }
  });
});
