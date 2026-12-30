/**
 * 有效沟通二期（P-沟通-16）存库那一半：保存动作放行能存、回醒目原因；③ 记标记；三条无效的沟通对钟不生效（不拨钟、不重置额度），
 * 和拨钟 / 额度同一个函数（tri-state-quota.ts 无效沟通原因of）。纯判定见 ent-meaningless-p2.test.ts
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 记 = vi.hoisted(() => ({ 开: false, 句: [] as string[], 们: new Set<{ $queryRawUnsafe: (sql: string) => Promise<unknown> }>() }));
vi.mock("@/generated/prisma", async (原) => {
  const m = await 原<typeof import("@/generated/prisma")>();
  class 记数Client extends m.PrismaClient {
    async $disconnect() {
      记.们.delete(this as never);
      return super.$disconnect();
    }
    constructor(o: ConstructorParameters<typeof m.PrismaClient>[0] = {}) {
      super({ ...o, log: [{ emit: "event", level: "query" }, ...((o?.log as never[]) ?? [])] } as never);
      (this as unknown as { $on: (e: string, f: (x: { query: string }) => void) => void }).$on("query", (e) => { if (记.开) 记.句.push(e.query); });
      // 量的时候每个客户端都要等日志齐（tests/query-log.ts 都等齐）；断开的不再算
      记.们.add(this as never);
    }
  }
  return { ...m, PrismaClient: 记数Client };
});
const mocks = vi.hoisted(() => ({ user: { id: "", name: "乙", email: "乙", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
/** 同事的客户（团队互看「加跟进」档）那条拼接 SQL 分支：单测里凑不出团队互看，开了这个开关就让 只读客户 直接说「加跟进」 */
const 互看 = vi.hoisted(() => ({ 加跟进: false }));
vi.mock("@/lib/team-scope", async (原) => {
  const m = await 原<typeof import("@/lib/team-scope")>();
  return { ...m, 只读客户: async (...a: Parameters<typeof m.只读客户>) => (互看.加跟进 ? ("加跟进" as const) : m.只读客户(...a)) };
});
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { 三态夜扫, 存沟通后重算三态 } from "@/lib/enterprise/tri-state-db";
import { 加天 } from "@/lib/enterprise/tri-state";
import { 二期起键 } from "@/lib/enterprise/tri-state-quota";
import { 读占位词, 存敷衍词 } from "@/lib/enterprise/tri-state-db";
import { 重算无效标记, 记无效标记, 记重复标记, 未计入原因们, 只算有效, 只算无效, 沟通没删, 成员表有效沟通 } from "@/lib/enterprise/meaningless-dup";
import { 读沟通判定须知 } from "@/lib/enterprise/meaningless-follow";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { beijingDay, businessValueOf } from "@/lib/business-clock";
import { saveFollowUp } from "@/app/(app)/customers/[id]/actions";

/*
  保存动作用真实的现在（写入时间是数据库引擎记的，假不了 Date），所以按今天往回数：系统起算日设成 起算前 天前，
  今天就是第 起算前 天（默认 90 天沉睡、180 天待回收）
*/
const 今天 = beijingDay(new Date());
const 前 = (n: number) => 加天(今天, -n);
const 那天 = (n: number) => new Date(`${前(n)}T00:00:00+08:00`);

let 乙: string, 客户: string;
const 钟 = async () => (await prisma.entCustomerClock.findUniqueOrThrow({ where: { customerId: 客户 } })).state;
/** 记一条已完成的电话沟通；几天前 = 沟通日期填几天前（0 = 今天，零点，不会落到未来） */
/** 页面改沟通时联系人原样带回（新记的由总闸默认带上了唯一那位） */
const 原联系人 = async (id: string) => (await prisma.followUp.findUniqueOrThrow({ where: { id }, select: { contactId: true } })).contactId;
const 记跟进 = (content: string, 几天前 = 0) => saveFollowUp({ customerId: 客户, type: "PHONE", status: "已完成", content, occurredAt: `${前(几天前)} 00:00` });
const 开三态 = (起算前: number) => setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 前(起算前) }, 三态: { ...默认三态规则, 开: true } });

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  乙 = (await prisma.user.create({ data: { email: "乙", name: "乙", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: 乙, bizRole: "sales", line: "内贸" } });
  mocks.user = { ...mocks.user, id: 乙 };
  // 企业版客户没有电话（E-260）：号记在主要联系人上
  客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "", salesOwnerId: 乙, createdAt: 那天(400), contacts: { create: { name: "甲联系人", phone: "13800000001", isPrimary: true, createdAt: 那天(400) } } } })).id;
  // 11-17 沟通必须挂项目：客户页记的沟通要有一个在推项目（一个就自动挂它），和客户一样是 400 天前建的；用线索阶段（订单在推的客户不进沉睡，这份测钟照沟通走；E-907 起商机也照常计时）
  await prisma.project.create({ data: { name: "项目", customerId: 客户, ownerId: 乙, creatorId: 乙, phase: "线索", node: "线索验证", createdAt: 那天(400), updatedAt: 那天(400) } });
  // 这一份测三态「照存 + 轻提示」：无意义沟通不能保存（F-052，默认开）关着，「OK」这类短沟通照存
  await setSetting(规则.无意义沟通拦.key, false);
  // 二期启用时刻：读路径不写库，没有这个键 = 二期未启用；这里照上线步骤预写成「一小时前」，下面的沟通都是启用后写入的
  await setSetting(二期起键, new Date(Date.now() - 3600_000).toISOString());
  invalidateSettingsCache();
});
afterEach(async () => {
  await 等通知推完();
  vi.unstubAllEnvs();
  互看.加跟进 = false;
});
afterAll(async () => { await prisma.$disconnect(); });

describe("二期三条：放行能存、不拨钟", () => {
  it("① 凑字：存得进去、回「凑字」、沉睡客户的钟不动", async () => {
    await 开三态(95);
    await 三态夜扫();
    expect(await 钟()).toBe("沉睡");
    expect(await 记跟进("哈哈哈哈哈哈")).toMatchObject({ ok: true, 短沟通: "凑字" });
    expect(await 钟()).toBe("沉睡");
    expect(await prisma.followUp.count({ where: { customerId: 客户, content: "哈哈哈哈哈哈" } })).toBe(1);
  });

  it("三态关着也醒目提示（不看三态开关），沟通照存", async () => {
    expect(await 记跟进("好的收到谢谢")).toMatchObject({ ok: true, 短沟通: "敷衍短句" });
  });

  it("② 敷衍短句：存得进去、回「敷衍短句」、不拨钟；夹在正常内容里照常有效", async () => {
    await 开三态(95);
    await 三态夜扫();
    expect(await 记跟进("好的收到谢谢")).toMatchObject({ ok: true, 短沟通: "敷衍短句" });
    expect(await 钟()).toBe("沉睡");
    expect(await 记跟进("好的，客户同意周五签合同")).toMatchObject({ ok: true });
    expect(await 钟()).toBe("活跃");
  });

  it("③ 24 小时内和自己上一条一字不差：存得进去、记标记、回「重复上一条」；第一条有效、第二条不再算（不重置额度）", async () => {
    await 开三态(95);
    await 三态夜扫();
    const 一 = await 记跟进("电话聊了预算和交付时间");
    expect(一).toMatchObject({ ok: true });
    expect((一 as { 短沟通?: string }).短沟通).toBeUndefined();
    expect(await 钟()).toBe("活跃");
    const 二 = await 记跟进("电话聊了预算和交付时间");
    expect(二).toMatchObject({ ok: true, 短沟通: "重复上一条" });
    const 标记 = await prisma.entFollowUpDup.findMany();
    expect(标记).toHaveLength(1);
    expect(标记[0].followUpId).toBe((二 as { id: string }).id);
    expect(标记[0].prevId).toBe((一 as { id: string }).id);
  });

  it("③ 重复的那条不拨钟：第一条是补录的 94 天前、第二条今天原样再记，钟不动", async () => {
    await 开三态(95);
    await 三态夜扫();
    const 一 = await 记跟进("电话聊了预算和交付时间", 94);
    await 存沟通后重算三态(客户);
    expect(await 钟()).toBe("沉睡");
    const 二 = await 记跟进("电话聊了预算和交付时间");
    // 两条都是今天写入的（沟通日期只是补录的那天）：第二条算重复，不拨钟，钟还是沉睡
    expect(二).toMatchObject({ ok: true, 短沟通: "重复上一条" });
    expect(一).toMatchObject({ ok: true });
    expect(await 钟()).toBe("沉睡");
  });

  it("③ 不同作者、不同客户、超过 24 小时、内容差一个字都不算重复", async () => {
    await 开三态(95);
    const 一 = (await 记跟进("电话聊了预算和交付时间")) as { id: string };
    const 别客户 = (await prisma.customer.create({ data: { name: "客户乙", phone: "", salesOwnerId: 乙, contacts: { create: { name: "乙联系人", phone: "13800000002", isPrimary: true } } } })).id;
    await prisma.project.create({ data: { name: "项目乙", customerId: 别客户, ownerId: 乙, creatorId: 乙, phase: "线索", node: "线索验证" } });
    expect(await saveFollowUp({ customerId: 别客户, type: "PHONE", status: "已完成", content: "电话聊了预算和交付时间", occurredAt: `${前(0)} 00:00` })).toMatchObject({ ok: true });
    expect(await 记跟进("电话聊了预算和交付时间。")).toMatchObject({ ok: true });
    await prisma.followUp.update({ where: { id: 一.id }, data: { createdAt: new Date(Date.now() - 25 * 3600_000) } });
    expect(await 记跟进("电话聊了预算和交付时间")).toMatchObject({ ok: true });
    expect(await prisma.entFollowUpDup.count()).toBe(0);
  });

  it("改内容重判：把重复的那条改成不一样，标记没了", async () => {
    await 开三态(95);
    await 记跟进("电话聊了预算和交付时间");
    const 二 = (await 记跟进("电话聊了预算和交付时间")) as { id: string };
    expect(await prisma.entFollowUpDup.count()).toBe(1);
    const r = await saveFollowUp({ id: 二.id, contactId: await 原联系人(二.id), customerId: 客户, type: "PHONE", status: "已完成", content: "电话确认了新的交付时间", occurredAt: `${前(0)} 00:00` });
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
    expect(await prisma.entFollowUpDup.count()).toBe(0);
  });

  it("总闸只管新建：没有联系人的老沟通改内容照样存得进去", async () => {
    const { id } = (await 记跟进("电话聊了预算和交付时间")) as { id: string };
    await prisma.followUp.update({ where: { id }, data: { contactId: null } });
    const r = await saveFollowUp({ id, customerId: 客户, type: "PHONE", status: "已完成", content: "电话确认了新的交付时间", occurredAt: `${前(0)} 00:00` });
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
    expect(await 原联系人(id)).toBeNull();
  });

  it("现有的拦照旧：开着「无意义沟通不能保存」时太短仍存不进去（P-沟通-15 不动）", async () => {
    await setSetting(规则.无意义沟通拦.key, true);
    invalidateSettingsCache();
    const r = await 记跟进("加微信");
    expect(r.ok).toBe(false);
    expect(await 记跟进("哈哈哈哈哈哈")).toMatchObject({ ok: true, 短沟通: "凑字" });
  });
});

describe("二期启用时刻、无效标记与统计分列", () => {
  const 沟通id = async (content: string) => (await prisma.followUp.findFirstOrThrow({ where: { customerId: 客户, content }, select: { id: true } })).id;

  it("读路径不写库：没有启用时刻就读成 null（二期未启用），不会自己补；有就原样读", async () => {
    await prisma.setting.delete({ where: { key: 二期起键 } });
    expect((await 读占位词()).二期起).toBeNull();
    expect((await 读占位词()).二期起).toBeNull();
    expect(await prisma.setting.findUnique({ where: { key: 二期起键 } })).toBeNull();
    await prisma.setting.create({ data: { key: 二期起键, value: JSON.stringify("2026-12-01T00:00:00.000Z") } });
    expect((await 读占位词()).二期起?.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    await prisma.setting.update({ where: { key: 二期起键 }, data: { value: "坏的" } });
    expect((await 读占位词()).二期起).toBeNull();
  });

  it("没有启用时刻（二期未启用）：凑字 / 敷衍短句 / 重复都不判、不记无效标记，也不写库补键", async () => {
    await prisma.setting.delete({ where: { key: 二期起键 } });
    invalidateSettingsCache();
    const r = await 记跟进("哈哈哈哈哈哈");
    expect(r).toMatchObject({ ok: true });
    expect((r as { 短沟通?: string }).短沟通).toBeUndefined();
    expect(await 记跟进("加微信")).toMatchObject({ ok: true });
    expect(await prisma.entFollowUpInvalid.count()).toBe(0);
    expect(await prisma.setting.findUnique({ where: { key: 二期起键 } })).toBeNull();
    expect(await 重算无效标记(prisma)).toEqual({ 扫: 0, 新记: 0, 删: 0, 改: 0 });
  });

  it("预写脚本：scripts/ent-meaningless-p2-start.ts 写当下时刻，已存在不覆盖，--force 才覆盖", async () => {
    const { execFileSync } = await import("node:child_process");
    const { DatabaseSync } = await import("node:sqlite");
    const fs = await import("node:fs");
    const os = await import("node:os");
    const path = await import("node:path");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "p2start-"));
    const 库 = path.join(dir, "t.db");
    const d = new DatabaseSync(库);
    d.exec('CREATE TABLE "Setting" ("key" TEXT NOT NULL PRIMARY KEY, "value" TEXT NOT NULL, "updatedAt" DATETIME NOT NULL)');
    d.close();
    const 跑 = (...参: string[]) => JSON.parse(execFileSync("npx", ["tsx", "scripts/ent-meaningless-p2-start.ts", 库, ...参], { encoding: "utf8", cwd: path.join(__dirname, "..") }).trim().split("\n").pop()!);
    const 读 = () => { const x = new DatabaseSync(库); const r = x.prepare('SELECT value FROM "Setting" WHERE key = ?').get(二期起键) as { value: string } | undefined; x.close(); return r ? (JSON.parse(r.value) as string) : null; };
    const 前 = Date.now();
    expect(跑().结果).toBe("已写入");
    const 一 = 读()!;
    expect(businessValueOf(一)).toBeGreaterThanOrEqual(前 - 1000);
    expect(跑().结果).toBe("已存在，未覆盖");
    expect(读()).toBe(一);
    await new Promise((r) => setTimeout(r, 20));
    expect(跑("--force").结果).toBe("已覆盖");
    expect(new Date(读()!).getTime()).toBeGreaterThan(new Date(一).getTime());
    fs.rmSync(dir, { recursive: true, force: true });
  }, 60_000);

  it("启用时刻在写入时间之后：新三条不生效，凑字的沟通照一期算有效、钟照拨", async () => {
    await setSetting(二期起键, new Date(Date.now() + 3600_000).toISOString());
    invalidateSettingsCache();
    await 开三态(95);
    await 三态夜扫();
    expect(await 钟()).toBe("沉睡");
    const r = await 记跟进("哈哈哈哈哈哈");
    expect(r).toMatchObject({ ok: true });
    expect((r as { 短沟通?: string }).短沟通).toBeUndefined();
    expect(await 钟()).toBe("活跃");
    expect(await prisma.entFollowUpInvalid.count()).toBe(0);
  });

  it("保存时记无效标记：新三条和一期的都记，有效的不记；改内容重判", async () => {
    await 记跟进("哈哈哈哈哈哈");
    await 记跟进("好的收到谢谢");
    await 记跟进("加微信");
    await 记跟进("客户确认下周来厂验货");
    const 因们 = Object.fromEntries((await prisma.entFollowUpInvalid.findMany({ select: { reason: true, followUp: { select: { content: true } } } })).map((x) => [x.followUp.content, x.reason]));
    expect(因们).toEqual({ 哈哈哈哈哈哈: "凑字", 好的收到谢谢: "敷衍短句", 加微信: "太短" });
    const id = await 沟通id("加微信");
    const r = await saveFollowUp({ id, contactId: await 原联系人(id), customerId: 客户, type: "PHONE", status: "已完成", content: "客户已加微信，约周五开会", occurredAt: `${前(0)} 00:00` } as never);
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
    expect(await prisma.entFollowUpInvalid.findUnique({ where: { followUpId: id } })).toBeNull();
  });

  it("统计默认只算有效，无效另数（只算有效 / 只算无效）", async () => {
    await 记跟进("哈哈哈哈哈哈");
    await 记跟进("客户确认下周来厂验货");
    await 记跟进("客户确认下周来厂验货二");
    expect(await prisma.followUp.count({ where: { ownerId: 乙, ...只算有效 } })).toBe(2);
    expect(await prisma.followUp.count({ where: { ownerId: 乙, ...只算无效 } })).toBe(1);
    expect(await prisma.followUp.count({ where: { ownerId: 乙 } })).toBe(3);
  });

  it("未计入原因们：一期无效（只提示入口存进来的）和二期三条一样标；启用时刻之前的沟通不标", async () => {
    await 记跟进("加微信");
    await 记跟进("哈哈哈哈哈哈");
    await 记跟进("客户确认下周来厂验货");
    const 旧 = await prisma.followUp.create({ data: { customerId: 客户, ownerId: 乙, type: "PHONE", title: "旧", content: "加微信旧", occurredAt: 那天(30), createdAt: 那天(30) } });
    const ids = (await prisma.followUp.findMany({ where: { customerId: 客户 }, select: { id: true } })).map((x) => x.id);
    const 标 = await 未计入原因们(ids);
    expect(new Set(标.values())).toEqual(new Set(["太短", "凑字"]));
    expect(标.has(旧.id)).toBe(false);
    expect(标.size).toBe(2);
  });

  it("重算无效标记：改了敷衍词表后按新词表补 / 删，dryRun 不写；存量没标记的沟通能补上", async () => {
    await 记跟进("拿下了拿下了");
    expect(await prisma.entFollowUpInvalid.count()).toBe(0);
    await 存敷衍词(["拿下了"]);
    expect(await 重算无效标记(prisma, { dryRun: true })).toMatchObject({ 新记: 1, 删: 0 });
    expect(await prisma.entFollowUpInvalid.count()).toBe(0);
    expect(await 重算无效标记(prisma)).toMatchObject({ 新记: 1, 删: 0 });
    expect((await prisma.entFollowUpInvalid.findFirstOrThrow()).reason).toBe("敷衍短句");
    await 存敷衍词([]);
    expect(await 重算无效标记(prisma)).toMatchObject({ 新记: 0, 删: 1 });
    expect(await prisma.entFollowUpInvalid.count()).toBe(0);
    expect(await 重算无效标记(prisma)).toMatchObject({ 扫: 1, 新记: 0, 删: 0, 改: 0 });
  });

  it("重算只看启用时刻以后写入的：之前写入的凑字沟通不补标记", async () => {
    await prisma.followUp.create({ data: { customerId: 客户, ownerId: 乙, type: "PHONE", title: "旧", content: "哈哈哈哈哈哈", occurredAt: 那天(30), createdAt: 那天(30) } });
    expect(await 重算无效标记(prisma)).toMatchObject({ 扫: 0, 新记: 0 });
    expect(await prisma.entFollowUpInvalid.count()).toBe(0);
  });

  it("成员表按人分列：有效 / 无效各数各的，回收站里的两边都不算（SettingsBody 同一组条件）", async () => {
    await 记跟进("客户确认下周来厂验货");
    await 记跟进("哈哈哈哈哈哈");
    await 记跟进("好的收到谢谢");
    const 删 = (await 记跟进("加微信")) as { id: string };
    await prisma.followUp.update({ where: { id: 删.id }, data: { deletedAt: new Date() } });
    const 有效 = (await prisma.user.findUniqueOrThrow({ where: { id: 乙 }, select: { _count: { select: { followUps: { where: { ...沟通没删, ...只算有效 } } } } } }))._count.followUps;
    const 无效 = (await prisma.followUp.groupBy({ by: ["ownerId"], where: { ...沟通没删, ...只算无效 }, _count: { _all: true } })).find((g) => g.ownerId === 乙)?._count._all;
    expect([有效, 无效]).toEqual([1, 2]);
    // 页面真的是这样数的（SettingsBody 是服务端页面，单测里不渲染：钉住源码里用的就是这两组条件、并把无效数带给成员表）
    const 源 = fs.readFileSync(path.resolve(__dirname, "../src/app/(app)/settings/SettingsBody.tsx"), "utf8");
    expect(源).toContain("followUps: { where: 成员表有效沟通 }");
    expect(源).toContain("where: { ...沟通没删, ...只算无效 }");
    expect(源).toContain("无效跟进数: 无效数们.get(u.id) ?? 0");
  });

  it("复盘沟通页签：总数照旧，另给无效数", async () => {
    await 记跟进("客户确认下周来厂验货");
    await 记跟进("哈哈哈哈哈哈");
    const { 复盘沟通of } = await import("@/packs/board/lib/review-tabs-db");
    const r = await 复盘沟通of(undefined, { 段: "all" });
    expect(r.总数).toBe(2);
    expect(r.无效数).toBe(1);
  });

  it("AI 工具 query_records：只计数 / 分组默认只数有效，另说无效几条；明细不筛", async () => {
    await 记跟进("客户确认下周来厂验货");
    await 记跟进("哈哈哈哈哈哈");
    const { TOOLS } = await import("@/lib/agent/tools");
    const { DEFAULT_BUSINESS } = await import("@/lib/business-config");
    const 工具 = TOOLS.find((x) => x.name === "query_records")!;
    const ctx = { userId: 乙, userName: "乙", b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [] };
    const 计 = await 工具.run({ 表: "跟进记录", 只计数: true }, ctx as never);
    expect(JSON.stringify(计)).toContain("另有 1 条不算有效沟通");
    expect(JSON.stringify(计.data)).toMatch(/"(总数|条数)":1\b/);
    expect(JSON.stringify(计.data)).toContain("无效沟通条数");
    const 明细 = await 工具.run({ 表: "跟进记录" }, ctx as never);
    expect(JSON.stringify(明细)).not.toContain("不算有效沟通，没数进来");
  });

  it("报告 runQuery 的跟进次数只算有效", async () => {
    await 记跟进("客户确认下周来厂验货");
    await 记跟进("哈哈哈哈哈哈");
    const { runQuery } = await import("@/lib/report-run");
    const { DEFAULT_BUSINESS } = await import("@/lib/business-config");
    const 行 = await runQuery({ metric: "followups_count", groupBy: null, from: null, to: null }, DEFAULT_BUSINESS);
    expect(行.reduce((n, x) => n + x.value, 0)).toBe(1);
  });

  it("读沟通判定须知：敷衍词单独传（客户端判 ② 用）", async () => {
    await 存敷衍词(["拿下了"]);
    expect(await 读沟通判定须知()).toMatchObject({ 敷衍词: ["拿下了"] });
    // 二期未启用（没有启用时刻）：不带敷衍词，客户端不提示新三条
    await prisma.setting.delete({ where: { key: 二期起键 } });
    expect(await 读沟通判定须知()).not.toHaveProperty("敷衍词");
  });
});

describe("E-564 起 5 个入口都标「未计入」；待定表（迁移 199）只留作单独豁免", () => {
  const 好沟通 = () => ({ type: "PHONE", method: null, initiator: null, content: "客户确认下周来厂验货", occurredAt: new Date(), nextStepAt: null, nextStepText: null });
  const 新客户 = async (名: string) => (await prisma.customer.create({ data: { name: 名, phone: "", salesOwnerId: 乙 } })).id;
  const 联系人 = { name: "联系人", position: null, phone: null, email: null, wechat: null };

  /** 四个入口各建一条沟通，回 [入口名, 沟通 id] */
  async function 四条() {
    const { 向导接着建, 只建客户接着建 } = await import("@/lib/project/wizard");
    const { 清历史隐藏标记 } = await import("@/lib/enterprise/history-hide");
    const { 线索建项目 } = await import("@/lib/project/from-lead");
    const { 查重领取记沟通 } = await import("@/lib/enterprise/dedupe-claim");
    const 出: [string, string][] = [];
    const 一 = await 新客户("向导客户");
    const 向导出: { followUpId?: string } = {};
    await prisma.$transaction((tx) => 向导接着建({ id: 乙 }, { 联系人, 项目: { name: "向导项目", ownerId: 乙, amount: 0, currency: "CNY", remark: null }, 跟进: 好沟通() } as never, 向导出, 清历史隐藏标记, 记重复标记)(tx, 一));
    出.push(["建档向导", 向导出.followUpId!]);
    const 二 = await 新客户("只建客户");
    const 只建出: { followUpId?: string } = {};
    await prisma.$transaction((tx) => 只建客户接着建({ id: 乙 }, { 联系人, 跟进: 好沟通() } as never, 只建出, 清历史隐藏标记, undefined, 记重复标记)(tx, 二));
    出.push(["只建客户", 只建出.followUpId!]);
    const 三 = await 新客户("线索客户");
    // 没有联系人的客户，线索转项目的首条记成项目进程、不成沟通（T-0727）；这里要的是沟通
    await prisma.contact.create({ data: { customerId: 三, name: "线索联系人", isPrimary: true } });
    await prisma.$transaction(async (tx) => { await 线索建项目(tx, { 线索名: "线索项目", leadId: "lead-x", customerId: 三, ownerId: 乙, creatorId: 乙, 跟进: 好沟通(), 分配方式: null }); });
    出.push(["线索转项目", (await prisma.followUp.findFirstOrThrow({ where: { customerId: 三 }, select: { id: true } })).id]);
    const 项目 = (await prisma.project.findFirstOrThrow({ where: { customerId: 客户 }, select: { id: true } })).id;
    const 四 = await prisma.$transaction((tx) => 查重领取记沟通(tx, 乙, 项目, 好沟通() as never, new Date(), false));
    出.push(["查重领取", 四]);
    return 出;
  }

  it("4 个入口各建一条沟通 → 不写待定行；改成敷衍内容后重算 / 记无效标记 / 改内容都被标「未计入」（E-564）", async () => {
    const 们 = await 四条();
    const ids = 们.map(([, id]) => id);
    expect(await prisma.entFollowUpP2Pending.count({ where: { followUpId: { in: ids } } })).toBe(0);
    // 建的是正常内容：当时不标
    expect(await prisma.entFollowUpInvalid.count()).toBe(0);
    await prisma.followUp.updateMany({ where: { id: { in: ids } }, data: { content: "哈哈哈哈哈哈" } });
    // 路 1：重算（后台改词表触发的同一个函数）
    await 重算无效标记(prisma);
    expect(await prisma.entFollowUpInvalid.count({ where: { followUpId: { in: ids } } })).toBe(4);
    // 路 2：记无效标记 / 记重复标记（改内容那条路）仍是标着的
    for (const id of ids) { await 记无效标记(prisma, id); await 记重复标记(prisma, id); }
    expect(await prisma.entFollowUpInvalid.count({ where: { followUpId: { in: ids } } })).toBe(4);
    // 路 3：销售在客户页改回正常内容 → 标记去掉；再改成敷衍 → 又标上
    for (const [, id] of 们) {
      const f = await prisma.followUp.findUniqueOrThrow({ where: { id }, select: { customerId: true, type: true, method: true, initiator: true, contactId: true, status: true, occurredAt: true } });
      const r = await saveFollowUp({ id, customerId: f.customerId, type: f.type, method: f.method, initiator: f.initiator, contactId: f.contactId, status: f.status, content: "客户确认下周来厂验货", occurredAt: f.occurredAt.toISOString() } as never);
      expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
    }
    expect(await prisma.entFollowUpInvalid.count({ where: { followUpId: { in: ids } } })).toBe(0);
  }, 60_000);

  it("待定表有行（以后单独豁免用）→ 该条不被标；删了行再重算就标上", async () => {
    const 们 = await 四条();
    const ids = 们.map(([, id]) => id);
    await prisma.followUp.updateMany({ where: { id: { in: ids } }, data: { content: "哈哈哈哈哈哈" } });
    await prisma.entFollowUpP2Pending.createMany({ data: ids.map((followUpId) => ({ followUpId })) });
    await 重算无效标记(prisma);
    for (const id of ids) await 记无效标记(prisma, id);
    expect(await prisma.entFollowUpInvalid.count({ where: { followUpId: { in: ids } } })).toBe(0);
    await prisma.entFollowUpP2Pending.deleteMany();
    await 重算无效标记(prisma);
    expect(await prisma.entFollowUpInvalid.count({ where: { followUpId: { in: ids } } })).toBe(4);
  }, 60_000);

  it("回填脚本不碰待定行的沟通", async () => {
    const 们 = await 四条();
    await prisma.followUp.updateMany({ where: { id: { in: 们.map(([, id]) => id) } }, data: { content: "哈哈哈哈哈哈" } });
    const 源 = fs.readFileSync(path.resolve(__dirname, "../scripts/ent-meaningless-invalid-backfill.ts"), "utf8");
    expect(源).toContain('NOT EXISTS (SELECT 1 FROM "EntFollowUpP2Pending"');
  });

  it("成员表「有效」数：不数任务 / 提醒、同号再次录入的留痕、无效的、回收站的", async () => {
    const 加 = (data: object) => prisma.followUp.create({ data: { customerId: 客户, ownerId: 乙, type: "PHONE", title: "", content: "客户确认下周来厂验货", occurredAt: new Date(), ...data } as never });
    await 加({});
    await 加({ type: "TASK", content: "任务" });
    await 加({ type: "REMIND", content: "提醒" });
    await 加({ title: "同号再次录入", content: "同号" });
    await 加({ deletedAt: new Date() });
    const 无效 = await 加({ content: "哈哈哈哈哈哈" });
    await prisma.entFollowUpInvalid.create({ data: { followUpId: 无效.id, reason: "凑字" } });
    const 数 = (await prisma.user.findUniqueOrThrow({ where: { id: 乙 }, select: { _count: { select: { followUps: { where: 成员表有效沟通 } } } } }))._count.followUps;
    expect(数).toBe(1);
    const 源 = fs.readFileSync(path.resolve(__dirname, "../src/app/(app)/settings/SettingsBody.tsx"), "utf8");
    expect(源).toContain("followUps: { where: 成员表有效沟通 }");
  });
});
