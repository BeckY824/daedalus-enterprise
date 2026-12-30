/**
 * 外贸 WhatsApp 沟通要有手机号（T-0958）：开关开着，逐个入口核「拦下、库里一行不多」。判法本身见 ent-wa-need-phone.test.ts。号码、名字都是编造的
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ 提醒坏: false, user: { id: "", name: "", email: "t", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
// 只让「请补手机号」那条提醒按需抛错，别的通知照真的发
vi.mock("@/lib/enterprise/notify", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/notify")>();
  return { ...m, notify: async (...a: Parameters<typeof m.notify>) => { if (mocks.提醒坏 && a[1].key?.startsWith("repeat-unbuilt-phone:")) throw new Error("提醒没发成"); return m.notify(...a); } };
});
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
// 老线索表的入口企业版一进门就拦：这里放开，只核转客户那一判（同 lead-convert-project.test.ts）
vi.mock("@/lib/enterprise/project-only", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/project-only")>();
  return { ...m, 只用项目挡老入口: async (类: Parameters<typeof m.只用项目挡老入口>[0]) => (类 === "线索" ? null : m.只用项目挡老入口(类)) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京时刻 } from "./helpers/beijing-date";
import { 回填放回人列 } from "./helpers/pool-prev-owner-seed";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { dayjs } from "@/lib/utils";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 规则 } from "@/lib/enterprise/rules-table";
import { 查重领取口径 } from "@/lib/enterprise/dedupe-claim";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 公海里的, 号没写加号话, 缺手机号话 } from "@/lib/enterprise/wa-need-phone-text";
import { 默认写卡 } from "@/packs/feishu/lib/feishu-direct";
import { 建档向导, 建档只建客户 } from "@/app/(app)/projects/actions";
import { 给客户建项目 } from "@/app/(app)/customers/[id]/project-actions";
import { saveFollowUp } from "@/app/(app)/customers/[id]/actions";
import { 查重领取 } from "@/app/(app)/customers/pool-actions";
import { 出口C建线索 } from "@/app/(app)/customers/repeat-inquiry-actions";
import { convertLead, mergeLeadInto } from "@/app/(app)/leads/actions";
import { 去补手机号 } from "@/app/(app)/follow-method-actions";
import { applyProposal } from "@/app/(app)/dashboard/apply";
import type { Proposal } from "@/lib/agent/proposals";
import { 补建待补建 } from "@/app/(app)/projects/attach/unbuilt-actions";
import { 重复咨询沉睡开关key } from "@/lib/enterprise/repeat-sleep-switch";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { 读未建线索, 未建键 } from "@/lib/enterprise/unbuilt-record";
import { 重复咨询来源 } from "@/lib/project/system-created";
import { 加天 } from "@/lib/enterprise/tri-state";
import { beijingDay } from "@/lib/business-clock";

type 人 = { id: string; name: string; role: string };
let 总管: 人, 市场: 人, 甲: 人, 乙: 人, 渠道: string;
const 造人 = async (key: string, bizRole: string, line?: string, role = "SALES"): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(line ? { line } : {}) } });
  return { id: u.id, name: key, role };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...mocks.user, ...u }; 忘掉企业版范围(); invalidateSettingsCache(); return 以谁的身份(u.id, fn); };
const 时间 = () => dayjs().subtract(1, "hour").format("YYYY-MM-DD HH:mm");
const 沟通 = () => ({ type: "WHATSAPP", method: "WhatsApp", content: "客户问了交期和包装方式，约好再报价", occurredAt: 时间() });
const 邮箱 = "buyer@example.com";

/** 外贸客户：主联系人只有邮箱，没有手机、座机 */
async function 客户(owner: string, 有项目 = true) {
  const c = await prisma.customer.create({ data: { name: "Sample Trading Ltd", addrCountry: "美国", phone: "", salesOwnerId: owner, channelOwnerId: owner, channelId: 渠道 } });
  const 联系人 = await prisma.contact.create({ data: { name: "Test Person", customerId: c.id, isPrimary: true } });
  await prisma.contactMethod.create({ data: { customerId: c.id, contactId: 联系人.id, kind: "email", value: 邮箱, numberKey: 邮箱, formatStatus: "ok" } });
  const p = 有项目 ? await prisma.project.create({ data: { name: "外贸项目", bizLine: "外贸", customerId: c.id, ownerId: owner, creatorId: owner, phase: "商机", node: "明确需求" } }) : null;
  return { id: c.id, 联系人: 联系人.id, 项目: p?.id ?? "" };
}
const 行数 = async () => ({
  客户: await prisma.customer.count(), 项目: await prisma.project.count(), 联系人: await prisma.contact.count(), 号: await prisma.contactMethod.count(),
  沟通: await prisma.followUp.count(), 沟通挂: await prisma.followUpProject.count(), 计划: await prisma.followPlan.count(), 待办: await prisma.task.count(),
  分配: await prisma.entLeadAssign.count(), 节点: await prisma.projectNodeLog.count(), 换人: await prisma.customerOwnerLog.count(), 公海: await prisma.customerPool.count(),
});
/** 拦下、说的是那句、一行没多 */
async function 拦下(谁: 人, 做: () => Promise<unknown>) {
  const 前 = await 行数();
  const r = await 以(谁, 做);
  expect(r).toMatchObject({ ok: false, error: 缺手机号话 });
  expect(await 行数()).toEqual(前);
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(北京时刻("2001-01-03 11:00"));
  mocks.提醒坏 = false;
  await resetDb(); invalidateSettingsCache(); 忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  总管 = await 造人("boss", "director", undefined, "ADMIN");
  市场 = await 造人("mkt", "channel_ops");
  甲 = await 造人("jia", "sales", "外贸");
  乙 = await 造人("yi", "sales", "外贸");
  await setSetting("business", { ...DEFAULT_BUSINESS, projectMode: true });
  await setSetting(规则.线索分配.key, true);
  await setSetting(自动分配不参与key, { [总管.id]: "禁止" });
  await setSetting(规则.WhatsApp要手机号.key, true);
  渠道 = (await prisma.channel.create({ data: { name: "展会|样例", channelOwnerId: 总管.id } })).id;
  invalidateSettingsCache();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });
afterAll(async () => { await prisma.$disconnect(); });

const 客户格 = (owner: string) => ({
  name: "Newfield Trading Ltd", phone: "", school: null, grade: null, major: null, followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null,
  salesOwnerId: owner, channelId: 渠道, referrerCustomerId: null, touchpoint: "公司资源", 企业资料: { bizLine: "外贸" },
});
const 新联系人 = { name: "New Person", position: "Buyer", phone: "", 号码们: [{ kind: "email", value: "new@example.com" }] };
const 首条 = () => ({ ...沟通(), 节点: "潜客培育", 明确回复: false });
const 向导 = (owner: string) => ({ 客户: 客户格(owner), 联系人: 新联系人, 项目: { name: "一期", amount: 0, currency: "CNY", ownerId: owner, 业务线: "外贸" }, 跟进: 首条(), 向导页: true }) as never;

describe("开关开着、没有手机号：各入口都拦，一行不写", () => {
  it("建档向导：自己名下", () => 拦下(甲, () => 建档向导(向导(甲.id))));
  it("建档向导：转给别人", () => 拦下(总管, () => 建档向导(向导(乙.id))));
  it("只建客户", () => 拦下(甲, () => 建档只建客户({ 客户: 客户格(甲.id), 联系人: 新联系人, 跟进: 首条() } as never)));
  it("给已有客户建项目", async () => {
    const c = await 客户(甲.id);
    await 拦下(甲, () => 给客户建项目({ customerId: c.id, 项目: { name: "二期", amount: 0, currency: "CNY", ownerId: 甲.id, 业务线: "外贸" }, 跟进: 首条() } as never));
  });
  it("查重领取", async () => {
    const c = await 客户(总管.id, false);
    await prisma.customerPool.create({ data: { customerId: c.id, userId: 总管.id, reason: "手动" } });
    await 回填放回人列(prisma);
    await 拦下(市场, () => 查重领取("邮箱", 邮箱, 沟通() as never, c.id, { 渠道, 对接人: { 原id: c.联系人 } }));
  });
  describe("查重领取：客户没填国家、看不出内外贸，按接手人的线判", () => {
    /** 在公海、没填国家、只有邮箱的客户 */
    const 公海客户 = async (旧项目 = false) => {
      const c = await 客户(总管.id, false);
      await prisma.customer.update({ where: { id: c.id }, data: { addrCountry: null } });
      if (旧项目) await prisma.project.create({ data: { name: "旧项目", customerId: c.id, ownerId: 总管.id, creatorId: 总管.id, phase: "线索", node: "潜客培育", pooledAt: dayjs().subtract(1, "hour").toDate() } });
      await prisma.customerPool.create({ data: { customerId: c.id, userId: 总管.id, reason: "手动" } });
      await 回填放回人列(prisma);
      return c;
    };
    const 领 = (c: { id: string; 联系人: string }) => 查重领取("邮箱", 邮箱, 沟通() as never, c.id, { 渠道, 对接人: { 原id: c.联系人 } });
    it("接手人外贸、没手机号：拦，带「去补」的标记", async () => {
      const c = await 公海客户();
      await 拦下(市场, async () => { const r = await 领(c); expect(r).toMatchObject({ 缺手机号: true }); return r; });
    });
    it("只领旧项目、接手人外贸、没手机号：拦", async () => {
      const c = await 公海客户(true);
      查重领取口径.新建线索项目 = false;
      try { await 拦下(市场, () => 查重领取("邮箱", 邮箱, 沟通() as never, c.id)); } finally { 查重领取口径.新建线索项目 = true; }
    });
    it("接手人内贸：不拦", async () => {
      await prisma.entMember.updateMany({ where: { userId: { in: [甲.id, 乙.id] } }, data: { line: "内贸" } });
      const c = await 公海客户();
      expect(await 以(市场, () => 领(c))).toMatchObject({ ok: true });
    });
    it("接手人外贸、有手机号：不拦", async () => {
      const c = await 公海客户();
      await prisma.contactMethod.create({ data: { customerId: c.id, contactId: c.联系人, kind: "phone", value: "+1 415 555 2671", numberKey: "14155552671", formatStatus: "ok" } });
      expect(await 以(市场, () => 领(c))).toMatchObject({ ok: true });
    });
  });
  it("重复咨询", async () => {
    await 客户(甲.id);
    await 拦下(市场, () => 出口C建线索("邮箱", 邮箱, 沟通() as never, { 渠道, 对接人: { 撞上的: true }, 负责人名: 甲.name }));
  });
  it("线索转客户：线索的号不算数就拦、并到已有客户也拦；线索自带号照转", async () => {
    const c = await 客户(甲.id);
    const 线索 = (phone: string) => prisma.lead.create({ data: { name: "Harbor Trading Ltd", phone, contact: "Test Person", ownerId: 甲.id } });
    const 没号 = await 线索("583920"); // 空的更早就拦了（要先补电话），这里用格式不对的号
    await 拦下(总管, () => convertLead(没号.id, 沟通()));
    // 并入要先撞得上：客户名下也有这个格式不对的号，它同样不算数
    await prisma.contactMethod.create({ data: { customerId: c.id, contactId: c.联系人, kind: "phone", value: "583920", numberKey: "583920", formatStatus: "bad" } });
    await 拦下(总管, () => mergeLeadInto(没号.id, c.id, 沟通()));
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: 没号.id } })).customerId).toBeNull();
    const 有号 = await 线索("+447911123456");
    expect(await 以(总管, () => convertLead(有号.id, 沟通()))).toMatchObject({ ok: true });
  });
  it("X³ 记沟通卡：客户的、项目的", async () => {
    const c = await 客户(甲.id);
    await 拦下(甲, () => applyProposal(客户卡(c)));
    await 拦下(甲, () => applyProposal({ id: "p2", reason: "记下这次沟通", kind: "project_followup", targetId: c.项目, type: "WHATSAPP", content: 沟通().content, 下一步: "寄样品", 下一步时间: dayjs().add(1, "day").format("YYYY-MM-DD HH:mm"), 要卡点: false } as unknown as Proposal));
  });
  it("飞书卡写入", async () => {
    const c = await 客户(甲.id);
    await 拦下(甲, () => 默认写卡(mocks.user as never, 客户卡(c), { 种: "人点" }));
  });
  it("完成计划：沟通没存、计划还没完成", async () => {
    const c = await 客户(甲.id);
    const 计划 = await prisma.followPlan.create({ data: { customerId: c.id, ownerId: 甲.id, subject: "回访", plannedAt: new Date(), method: "WHATSAPP" } });
    await 拦下(甲, () => saveFollowUp({ ...沟通(), customerId: c.id, projectId: c.项目, status: "已完成", 附带: { tasks: [], 完成计划: 计划.id } } as never));
    expect(await prisma.followPlan.findUniqueOrThrow({ where: { id: 计划.id } })).toEqual(计划);
  });
});

describe("重复咨询：按真会落库的那条线判；开关关着都不拦", () => {
  const 交 = () => 以(市场, () => 出口C建线索("邮箱", 邮箱, 沟通() as never, { 渠道, 对接人: { 撞上的: true }, 负责人名: 甲.name }));
  const 关开关 = async () => { await setSetting(规则.WhatsApp要手机号.key, false); invalidateSettingsCache(); };
  const 设线 = (u: 人, line: string | null) => prisma.entMember.update({ where: { userId: u.id }, data: { line } });
  const 停 = (...们: 人[]) => setSetting(自动分配不参与key, Object.fromEntries([[总管.id, "禁止"], ...们.map((u) => [u.id, "暂停"])]));
  const 新建的 = (customerId: string) => prisma.project.findFirst({ where: { customerId, source: 重复咨询来源 } });

  it("负责人没设线、部门是外贸：拦；关着照建，线是外贸", async () => {
    const 部 = await prisma.entDept.create({ data: { name: "外贸部" } });
    await prisma.entMember.update({ where: { userId: 甲.id }, data: { line: null, deptId: 部.id } });
    const c = await 客户(甲.id);
    await 拦下(市场, 交);
    await 关开关();
    expect(await 交()).toMatchObject({ ok: true });
    expect(await 新建的(c.id)).toMatchObject({ bizLine: "外贸" });
  });

  /** 客户进沉睡待定、名下那条是线索阶段 */
  const 沉睡客户 = async (线: { bizLine?: string; flowLine: string }) => {
    const 天 = (n: number) => 加天(beijingDay(new Date()), -n);
    const 老 = new Date(`${天(400)}T00:00:00+08:00`);
    await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 天(95) }, 三态: { ...默认三态规则, 开: true } });
    await setSetting(重复咨询沉睡开关key, true);
    const c = await 客户(甲.id);
    await prisma.customer.update({ where: { id: c.id }, data: { createdAt: 老 } });
    await prisma.project.update({ where: { id: c.项目 }, data: { phase: "线索", node: "潜客培育", ...线, createdAt: 老 } });
    return c;
  };

  it("沉睡换人：客户负责人内贸、现有线索外贸：拦，人没换；关着照收回，两边不同线留公海等分配", async () => {
    const c = await 沉睡客户({ flowLine: "外贸" });
    await 设线(甲, "内贸");
    const 谁 = async () => (await prisma.project.findUniqueOrThrow({ where: { id: c.项目 } })).ownerId;
    const 通知数 = await prisma.entNotice.count();
    await 拦下(市场, 交);
    expect(await 谁()).toBe(甲.id);
    expect(await prisma.entNotice.count()).toBe(通知数);
    await 关开关();
    expect(await 交()).toMatchObject({ ok: true, 没建: true });
    // 收回照走；客户跟原负责人算内贸、线索是外贸，两边不同线不硬分（1212A-70f）：留公海，能分配的人收到通知（T-1468）
    const p = await prisma.project.findUniqueOrThrow({ where: { id: c.项目 }, select: { pooledAt: true } });
    expect(p.pooledAt).not.toBeNull();
    expect(await prisma.entNotice.count({ where: { userId: 总管.id, title: { contains: "在公海等分配" } } })).toBe(1);
  });

  for (const bizLine of ["内贸", "暂不分配"]) it(`沉睡换人挑不到人、留公海不新建（现有线索${bizLine}，走内贸）：没号不拦、沟通记上（E-850 / E-853）`, async () => {
    const c = await 沉睡客户({ bizLine, flowLine: "内贸" });
    expect(await 以(市场, 交)).toMatchObject({ ok: true, 没建: true });
    expect(await 新建的(c.id)).toBeNull();
    expect((await prisma.project.findUniqueOrThrow({ where: { id: c.项目 } })).ownerId).toBe("");
    expect(await prisma.followUp.count({ where: { customerId: c.id } })).toBe(1);
  });

  describe("负责人接不了、交上级指定", () => {
    const 留着的 = async (customerId: string) => {
      const 行 = await prisma.entDupeHit.findFirst({ where: { customerId, unbuilt: { not: null } } });
      return 行 ? { 键: 未建键(行.id, 0), 记: 读未建线索(行.unbuilt)[0]! } : null;
    };
    const 补号提醒 = () => prisma.entNotice.findMany({ where: { userId: 市场.id, title: { startsWith: "请补手机号" } } });

    it("待指定的线是外贸：交单就拦，不留待补建；关着照留", async () => {
      const c = await 客户(甲.id);
      await 停(甲);
      await 拦下(市场, 交);
      expect(await 留着的(c.id)).toBeNull();
      await 关开关();
      expect(await 交()).toMatchObject({ ok: true, 没建: true });
      expect(await 留着的(c.id)).not.toBeNull();
    });
    it("负责人没有线、这位客户也在国外：也拦", async () => {
      await 客户(甲.id);
      await 设线(甲, null);
      await 停(甲);
      await 拦下(市场, 交);
    });
    it("待指定的线是内贸：不拦，补建也不提醒", async () => {
      const c = await 客户(甲.id);
      await 设线(甲, "内贸"); await 设线(乙, "内贸");
      await 停(甲);
      expect(await 交()).toMatchObject({ ok: true, 没建: true });
      const 条 = (await 留着的(c.id))!;
      expect(await 以(总管, () => 补建待补建(条.键, 乙.id))).toMatchObject({ ok: true });
      expect(await 补号提醒()).toHaveLength(0);
    });
    it("提醒补号出错：上级照样看到补建成功，线索和沟通都在", async () => {
      const c = await 客户(甲.id);
      await 设线(甲, null);
      await prisma.customer.update({ where: { id: c.id }, data: { addrCountry: null } });
      await 停(甲);
      expect(await 交()).toMatchObject({ ok: true, 没建: true });
      const 条 = (await 留着的(c.id))!;
      mocks.提醒坏 = true;
      expect(await 以(总管, () => 补建待补建(条.键, 乙.id))).toMatchObject({ ok: true });
      expect(await 新建的(c.id)).toMatchObject({ ownerId: 乙.id });
      expect(await 补号提醒()).toHaveLength(0);
    });
    for (const 开 of [true, false]) it(`交时看不出线、指定后才定成外贸：照样建、沟通留着${开 ? "，提醒记录人补号" : "；关着不提醒"}`, async () => {
      const c = await 客户(甲.id);
      await 设线(甲, null);
      await prisma.customer.update({ where: { id: c.id }, data: { addrCountry: null } });
      await 停(甲);
      if (!开) await 关开关();
      expect(await 交()).toMatchObject({ ok: true, 没建: true });
      const 条 = (await 留着的(c.id))!;
      expect(条.记.线).toBeNull();
      expect(await 以(总管, () => 补建待补建(条.键, 乙.id))).toMatchObject({ ok: true });
      expect(await 新建的(c.id)).toMatchObject({ ownerId: 乙.id, bizLine: "外贸" });
      expect(await prisma.followUp.count({ where: { customerId: c.id, ownerId: 市场.id } })).toBe(1);
      expect(await 补号提醒()).toHaveLength(开 ? 1 : 0);
    });
  });

  it("国外号没写 +：说格式不对，不说还没有手机号；关着照存", async () => {
    const c = await 客户(甲.id);
    await prisma.contactMethod.create({ data: { customerId: c.id, contactId: c.联系人, kind: "phone", value: "447911123456", numberKey: "447911123456", formatStatus: "bad" } });
    const 记 = () => 以(甲, () => saveFollowUp({ ...沟通(), customerId: c.id, projectId: c.项目, status: "已完成" } as never));
    expect(await 记()).toMatchObject({ ok: false, error: 号没写加号话, 缺手机号: true });
    expect(await prisma.followUp.count()).toBe(0);
    await 关开关();
    expect(await 记()).toMatchObject({ ok: true });
  });
});

for (const 号 of ["1380013579", "138001357901"]) it(`国内号写成 ${号.length} 位：说清要 11 位，不只叫人加 +`, async () => {
  const c = await 客户(甲.id);
  await prisma.contactMethod.create({ data: { customerId: c.id, contactId: c.联系人, kind: "phone", value: 号, numberKey: 号, formatStatus: "bad" } });
  const r = await 以(甲, () => saveFollowUp({ ...沟通(), customerId: c.id, projectId: c.项目, status: "已完成" } as never));
  expect(r).toMatchObject({ ok: false, error: "号码格式不对：国内手机号要 11 位；国外号前面要加 + 和国家码", 缺手机号: true });
});

describe("「去补手机号」给谁", () => {
  it("客户负责人给地址；只负责项目的人、组员不给；客户在公海说公海", async () => {
    const c = await 客户(甲.id);
    const 丙 = await 造人("bing", "sales", "外贸");
    const 项目 = await prisma.project.create({ data: { name: "同事的项目", bizLine: "外贸", customerId: c.id, ownerId: 乙.id, creatorId: 乙.id, phase: "商机", node: "明确需求" } });
    await prisma.projectMember.create({ data: { projectId: 项目.id, userId: 丙.id, inviteStatus: "JOINED" } });
    const 问 = (谁: 人) => 以(谁, () => 去补手机号({ customerId: c.id, projectId: 项目.id }));
    expect(await 问(甲)).toBe(`/customers/${c.id}?补手机号=1`);
    expect(await 问(乙)).toBeNull();
    expect(await 问(丙)).toBeNull();
    await prisma.customerPool.create({ data: { customerId: c.id, userId: 甲.id, reason: "手动" } });
    expect(await 问(甲)).toBe(公海里的);
  });
});

const 客户卡 = (c: { id: string; 项目: string }) =>
  ({ id: "p1", kind: "add_followup", customerId: c.id, customerName: "Sample Trading Ltd", reason: "记下这次沟通", projectId: c.项目, title: "", ...沟通() }) as unknown as Proposal;
