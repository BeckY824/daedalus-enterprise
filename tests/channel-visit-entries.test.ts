/**
 * T-1629 辛：表格导入、查重后直接建线索也记来访。数据全是编造的。
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, currentUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 默认组织规则, 默认三态规则 } from "@/lib/project-core/org-rules";
import { 加天 } from "@/lib/enterprise/tri-state";
import { beijingDay } from "@/lib/business-clock";
import { getBusiness } from "@/lib/business";
import { 字段表, 猜列 } from "@/lib/import/fields";
import { 清空暂存 } from "@/lib/import/staging";
import { 执行导入, 撤销批次 } from "@/app/(app)/customers/import-actions";
import { 出口C建线索 } from "@/app/(app)/customers/repeat-inquiry-actions";

const 钟 = new Date(1_700_020_000_000);
const 号 = "13800000001";
let 市场 = "", 销售 = "", 渠道 = "";

async function 造人(key: string, name: string, bizRole: string, line?: string) {
  const u = await prisma.user.create({ data: { email: `${key}@x.test`, name, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(line ? { line } : {}) } });
  return u.id;
}
const 当 = (id: string, name: string) => { mocks.user = { ...mocks.user, id, name }; 忘掉企业版范围(); };
const 来访们 = () => prisma.entChannelVisit.findMany();

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 钟 });
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  清空暂存();
  invalidateSettingsCache();
  忘掉企业版范围();
  await setSetting("business", { projectMode: true } as never);
  await setSetting(规则.线索分配.key, true);
  await setSetting(规则.按组织看客户.key, true);
  市场 = await 造人("mkt", "运营某", "channel_ops");
  销售 = await 造人("sale", "销售某", "sales", "内贸");
  渠道 = (await prisma.channel.create({ data: { name: "展会", channelOwnerId: 市场 } })).id;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("表格导入记来访", () => {
  const 导 = async (数据: string[][]) => {
    const boss = (await prisma.user.findUnique({ where: { email: `boss${数据.length}@x.test` } }))?.id ?? await 造人(`boss${数据.length}`, "总管某", "director");
    当(boss, "总管某");
    const 表头 = ["客户名称", "手机号", "来源渠道"];
    return 执行导入({ 表头, 数据, 映射: 猜列(表头, 字段表(await getBusiness())), 重复行: "跳过" }, "a.csv");
  };
  const 三行 = [["导入甲", "13800000001", "展会"], ["导入乙", "13800000002", "展会"], ["导入丙", "13800000003", ""]];

  it("两行带渠道、一行没带：两条来访；撞到已有的行不再记", async () => {
    expect(await 导(三行)).toMatchObject({ ok: true, 新建: 3 });
    const 行 = await 来访们();
    expect(行.map((x) => [x.channelId, x.entry, x.channelOwnerId, x.state])).toEqual([[渠道, "导入", 市场, "新客户"], [渠道, "导入", 市场, "新客户"]]);
    await prisma.entChannelVisit.deleteMany();
    expect(await 导([...三行, ["导入甲", "13800000001", "展会"]])).toMatchObject({ ok: true, 新建: 0 });
    expect(await 来访们()).toHaveLength(0);
  });

  const 撤 = async () => 撤销批次((await prisma.importBatch.findFirstOrThrow({ where: { revertedAt: null } })).id);

  it("两行带渠道、撤销、再导：来访只有两条", async () => {
    await 导(三行);
    expect(await 撤()).toMatchObject({ ok: true, 删掉: 3 });
    expect(await 来访们()).toHaveLength(0);
    清空暂存();
    expect(await 导([...三行])).toMatchObject({ ok: true, 新建: 3 });
    expect(await 来访们()).toHaveLength(2);
  });

  it("没装渠道包：撤销照常成", async () => {
    vi.stubEnv("CRM_PACKS_OFF", "渠道");
    await 导(三行);
    expect(await 撤()).toMatchObject({ ok: true, 删掉: 3 });
  });

  it("这一行回滚：来访也不留", async () => {
    await prisma.$executeRawUnsafe(`CREATE TRIGGER t1629_fail BEFORE INSERT ON "ImportRow" BEGIN SELECT RAISE(ABORT, 'x'); END`);
    try {
      await 导(三行.slice(0, 1)).catch(() => {});
    } finally {
      await prisma.$executeRawUnsafe(`DROP TRIGGER t1629_fail`);
    }
    expect(await prisma.customer.count()).toBe(0);
    expect(await 来访们()).toHaveLength(0);
  });

  it("没装渠道包：照常导入、不记", async () => {
    vi.stubEnv("CRM_PACKS_OFF", "渠道");
    expect(await 导(三行)).toMatchObject({ ok: true, 新建: 3 });
    expect(await 来访们()).toHaveLength(0);
  });
});

describe("查重后直接建线索记来访", () => {
  const 现场 = async () => {
    const c = await prisma.customer.create({ data: { name: "编的客户", phone: "", salesOwnerId: 销售, channelId: 渠道, customerNo: 900001 } });
    await prisma.contact.create({ data: { name: "编的人", phone: 号, isPrimary: true, customerId: c.id } });
    当(市场, "运营某");
    return c.id;
  };
  const 交 = () => 出口C建线索("手机号", 号, { type: "PHONE", content: "又来问价", occurredAt: new Date(钟.getTime() - 3_600_000).toISOString() } as never, { 渠道, 对接人: { 撞上的: true } });

  it("建了线索：一条，挂在新线索上；马上再交不多记", async () => {
    const id = await 现场();
    expect(await 交()).toMatchObject({ ok: true });
    await 交();
    const 线索 = await prisma.project.findFirstOrThrow({ where: { customerId: id } });
    expect((await 来访们()).map((x) => [x.projectId, x.entry, x.stuck])).toEqual([[线索.id, "出口C", false]]);
  });

  it("负责人接不了、没建线索：一条", async () => {
    await 现场();
    await prisma.user.update({ where: { id: 销售 }, data: { active: false } });
    expect(await 交()).toMatchObject({ ok: true, 没建: true });
    expect(await 来访们()).toHaveLength(1);
  });

  it("没装渠道包：照常建线索、不记", async () => {
    vi.stubEnv("CRM_PACKS_OFF", "渠道");
    await 现场();
    expect(await 交()).toMatchObject({ ok: true });
    expect(await 来访们()).toHaveLength(0);
  });

  const 天前 = (n: number) => 加天(beijingDay(钟), -n);
  const 交内容 = (content: string) => 出口C建线索("手机号", 号, { type: "PHONE", content, occurredAt: new Date(钟.getTime() - 3_600_000).toISOString() } as never, { 渠道, 对接人: { 撞上的: true } });
  /** 400 天前建的客户带一条线索，起算日 95 天前 = 已沉睡；另有一位销售可接 */
  const 沉睡现场 = async () => {
    await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 天前(95) }, 三态: { ...默认三态规则, 开: true } });
    invalidateSettingsCache();
    await 造人("cand", "销售乙", "sales", "内贸");
    const id = await 现场();
    const 那天 = new Date(`${天前(400)}T00:00:00+08:00`);
    await prisma.customer.update({ where: { id }, data: { createdAt: 那天 } });
    const p = await prisma.project.create({ data: { name: "编的项目", customerId: id, ownerId: 销售, creatorId: 销售, channelId: 渠道, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: 那天, updatedAt: 那天 } });
    return { 客户: id, 项目: p.id };
  };

  it("沉睡收回成功：只有一条；连点两次不多", async () => {
    const x = await 沉睡现场();
    expect(await 交内容("又来问价")).toMatchObject({ ok: true, 没建: true });
    await 交内容("又来问价");
    expect((await prisma.project.findUniqueOrThrow({ where: { id: x.项目 } })).ownerId).not.toBe(销售);
    expect(await prisma.project.count({ where: { customerId: x.客户 } })).toBe(1);
    expect((await 来访们()).map((v) => [v.projectId, v.entry, v.stuck])).toEqual([[x.项目, "出口C", false]]);
  });

  it("内容不同的补记（10 分钟内同一渠道）：沟通多一条，来访还是一条", async () => {
    const x = await 沉睡现场();
    await 交内容("又来问价");
    const 前 = await prisma.followUp.count({ where: { customerId: x.客户 } });
    expect(await 交内容("又来问交期")).toMatchObject({ ok: true, 没建: true });
    await 交内容("又来问交期");
    expect(await prisma.followUp.count({ where: { customerId: x.客户 } })).toBe(前 + 1);
    expect(await 来访们()).toHaveLength(1);
  });

  it("负责人到持有上限、没建线索：一条；连点两次不多", async () => {
    const id = await 现场();
    await setSetting("orgRules", { ...默认组织规则, 公海: { ...默认组织规则.公海, 持有上限开: true, 默认上限: 10, 每人上限: { [销售]: 0 } } });
    invalidateSettingsCache();
    expect(await 交()).toMatchObject({ ok: true, 没建: true });
    await 交();
    expect(await prisma.project.count({ where: { customerId: id } })).toBe(0);
    expect((await 来访们()).map((v) => [v.entry, v.stuck])).toEqual([["出口C", false]]);
  });
});
