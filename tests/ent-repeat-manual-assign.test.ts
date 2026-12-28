/**
 * 老客户负责人接不了 → 直属上级手动指定，满 90 分钟没指定再提醒（T-0577 乙；客户 E-1416 第 04 条、E-1422 选 B）：
 *   - 接不了（暂停 / 停用 / 到持有上限）：不建线索、不由系统挑人，只通知客户负责人的直属上级；没填 / 停用 / 不是销售管理 → 系统管理员
 *   - 上级在「重复咨询待补建」里选人；暂停的人（自己关的、管理员停的）不在框里、提交也拒；系统管理员随时能指定
 *   - 90 分钟提醒：挂钟、夜里留到早上、只一次；已补建 / 已关闭 / 进公海不提醒；存量已超时的第一遍一起提醒
 *   - 上级和系统管理员同时点只成一次；通知不带号码、客户名、沟通原文
 * 时间全是注入的固定毫秒数（周三 10:00 / 21:00 北京）
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, onTestFinished, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 本人接收key } from "@/lib/enterprise/receive-self";
import { 超时转生效key } from "@/lib/enterprise/reply-overdue";
import { 默认组织规则 } from "@/lib/project/org-rules";
import { 出口C建线索, 出口C框数据 } from "@/app/(app)/customers/repeat-inquiry-actions";
import { 补建待补建, 不补建待补建 } from "@/app/(app)/projects/attach/unbuilt-actions";
import { 读待补建栏, 待补建栏链接, 不能处理待补建话, 手选的人接不了话 } from "@/lib/enterprise/repeat-unbuilt";
import { 读未建线索, 未建键 } from "@/lib/enterprise/unbuilt-record";
import { 重复咨询来源 } from "@/lib/project/system-created";
import { 默认三态规则 } from "@/lib/project/org-rules";
import { 走重复咨询分支 } from "@/lib/enterprise/repeat-inquiry-v1-run";
import { 入口走v1key } from "@/lib/enterprise/repeat-inquiry-v1";
import { 重复咨询沉睡开关key } from "@/lib/enterprise/repeat-sleep-switch";
import { 同号再次录入 } from "@/lib/enterprise/same-number-collab";
import { AI建档查重详 } from "@/lib/enterprise/ai-lead-dedupe";
import { 确认重复咨询 } from "@/app/(app)/customers/number-actions";
import { 签无台账凭据 } from "@/lib/enterprise/dedup-off-pass";
import { 注入授权读取, 注入开关读取, type 授权状态 } from "@/lib/capability";
import { 验号码 } from "@/lib/enterprise/contact-format";
import { 以谁的身份 } from "@/lib/enterprise/visibility";
import { beijingDay } from "@/lib/business-clock";
import { 加天 } from "@/lib/enterprise/tri-state";

const 分 = 60_000, 时 = 60 * 分, 天 = 24 * 时;
const 周三十点 = 20_005 * 天 + 2 * 时;
const 周三二十一点 = 20_005 * 天 + 13 * 时;
/** 表单串（北京时间）：基准前 1 小时 */
const 沟通时刻 = new Date(周三十点 - 时 + 8 * 时).toISOString().slice(0, 16).replace("T", " ");
const 在 = (基: number, 加: number) => new Date(基 + 加);
const 扫 = async (t: Date) => {
  vi.setSystemTime(t);
  const { 钟上待补建提醒 } = await import("@/lib/enterprise/repeat-unbuilt-clock");
  return 钟上待补建提醒(t);
};

type 人 = { id: string; name: string };
let 总管: 人, 市场: 人, 甲: 人, 乙: 人, 丙: 人, 上级: 人, 别的管: 人, 渠道: string;
async function 造人(key: string, name: string, bizRole: string, 补: { line?: string; managerId?: string } = {}): Promise<人> {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...补 } });
  return { id: u.id, name };
}
const 当 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name }; 忘掉企业版范围(); };
const 设 = async (k: string, v: unknown) => { await setSetting(k, v); invalidateSettingsCache(); };
const 原文 = "老客户来电问新一期报价";
let 序 = 0;
async function 老客户(owner = 甲.id): Promise<{ id: string; 号: string }> {
  序 += 1;
  const 号 = `1390000${String(序).padStart(4, "0")}`;
  const c = await prisma.customer.create({ data: { name: `老客户${序}`, phone: "", salesOwnerId: owner, channelId: 渠道, attributionChannelId: 渠道, customerNo: 序 } });
  await prisma.contact.create({ data: { name: "王经理", phone: 号, isPrimary: true, customerId: c.id } });
  return { id: c.id, 号 };
}
async function 交(c: { 号: string }, 内容 = 原文) {
  当(市场);
  return 出口C建线索("手机号", c.号, { type: "PHONE", content: 内容, occurredAt: 沟通时刻 }, { 渠道, 对接人: { 撞上的: true } });
}
async function 留一条(owner?: string) {
  const c = await 老客户(owner);
  expect(await 交(c)).toMatchObject({ ok: true, 没建: true });
  return { ...c, ...(await 记of(c.id)) };
}
async function 记of(customerId: string) {
  const 行 = await prisma.entDupeHit.findFirstOrThrow({ where: { customerId, unbuilt: { not: null } } });
  return { 键: 未建键(行.id, 0), 记: 读未建线索(行.unbuilt)[0] };
}
const 新线索 = (customerId: string) => prisma.project.findMany({ where: { customerId, source: 重复咨询来源 } });
const 首通 = async () => (await prisma.entNotice.findMany({ where: { kind: "待分配" } })).map((x) => x.userId).sort();
const 提醒们 = () => prisma.entNotice.findMany({ where: { title: { contains: "90 分钟" } } });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(周三十点);
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  总管 = await 造人("boss", "总管某", "director");
  市场 = await 造人("mkt", "渠运某", "channel_ops");
  上级 = await 造人("up", "上级某", "sales_mgr", { line: "内贸" });
  别的管 = await 造人("other", "别管某", "sales_mgr", { line: "内贸" });
  甲 = await 造人("jia", "甲某", "sales", { line: "内贸", managerId: 上级.id });
  乙 = await 造人("yi", "乙某", "sales", { line: "内贸", managerId: 上级.id });
  丙 = await 造人("bing", "丙某", "sales", { line: "内贸", managerId: 别的管.id });
  await setSetting("business", { projectMode: true });
  await setSetting(规则.线索分配.key, true);
  await setSetting(自动分配不参与key, { [总管.id]: "禁止", [甲.id]: "暂停" });
  await setSetting(超时转生效key, new Date(0).toISOString());
  渠道 = (await prisma.channel.create({ data: { name: "小红书|笔记", channelOwnerId: 总管.id } })).id;
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("接不了：不由系统挑人，交直属上级", () => {
  it("负责人暂停、同线有能接的销售：不建线索、不分配；只通知直属上级（不带号码、客户名、沟通原文）；上级指定后才建", async () => {
    const c = await 老客户();
    当(市场);
    const 框 = await 出口C框数据("手机号", c.号);
    expect(框.ok && 框.没人接).toContain("直属上级");
    const r = await 交(c);
    expect(r).toMatchObject({ ok: true, 没建: true, 提示: expect.stringContaining("已通知直属上级") });
    expect(await 新线索(c.id)).toEqual([]);
    expect(await prisma.entLeadAssign.count()).toBe(0);
    expect(await prisma.project.count({ where: { awaitAssignAt: { not: null } } })).toBe(0);
    expect(await 首通()).toEqual([上级.id]);
    const n = await prisma.entNotice.findFirstOrThrow({ where: { userId: 上级.id } });
    expect(n.link).toBe(待补建栏链接);
    for (const 不许 of [c.号, `老客户${序}`, 原文]) expect(`${n.title}${n.body}`).not.toContain(不许);
    const { 键 } = await 记of(c.id);
    当(上级);
    const 选 = await 补建待补建(键);
    expect("要手选" in 选 && 选.要手选.候选.map((x) => x.id)).toEqual(expect.arrayContaining([乙.id, 丙.id]));
    expect(await 新线索(c.id)).toEqual([]);
    expect(await 补建待补建(键, 乙.id)).toMatchObject({ ok: true });
    expect(await 新线索(c.id)).toMatchObject([{ ownerId: 乙.id, creatorId: 市场.id, assignMode: "指定分配" }]);
    expect((await 记of(c.id)).记).toMatchObject({ 状态: "已补建", 处理: { 谁: { id: 上级.id }, 线索: { 落法: "手选" } } });
  });

  it("负责人到持有上限：同样只交直属上级，点补建也不自动分给别人", async () => {
    await 设(自动分配不参与key, { [总管.id]: "禁止" });
    await 设("orgRules", { ...默认组织规则, 公海: { ...默认组织规则.公海, 持有上限开: true, 默认上限: 10, 每人上限: { [甲.id]: 0 } } });
    const c = await 留一条();
    expect(await 首通()).toEqual([上级.id]);
    当(上级);
    const r = await 补建待补建(c.键);
    expect("要手选" in r && r.要手选.候选.map((x) => x.id)).not.toContain(甲.id);
    expect(await 新线索(c.id)).toEqual([]);
  });

  it("没填上级 / 上级停用 / 上级不是销售管理：都只通知系统管理员，系统管理员能指定", async () => {
    const 三种: [string, () => Promise<unknown>][] = [
      ["没填", () => prisma.entMember.update({ where: { userId: 甲.id }, data: { managerId: null } })],
      ["不是销售管理", () => prisma.entMember.update({ where: { userId: 甲.id }, data: { managerId: 丙.id } })],
      ["停用", async () => {
        await prisma.entMember.update({ where: { userId: 甲.id }, data: { managerId: 上级.id } });
        await prisma.user.update({ where: { id: 上级.id }, data: { active: false } });
      }],
    ];
    for (const [名, 改] of 三种) {
      await 改();
      忘掉企业版范围();
      await prisma.entNotice.deleteMany();
      const c = await 留一条();
      expect(await 首通(), 名).toEqual([总管.id]);
      expect(c.记.通知了.类别, 名).toBe("系统管理员");
      当(总管);
      expect(await 补建待补建(c.键, 乙.id), 名).toMatchObject({ ok: true });
    }
  });

  it("负责人停用（离职）：交他停用前填的直属上级", async () => {
    await prisma.user.update({ where: { id: 甲.id }, data: { active: false } });
    const c = await 留一条();
    expect(await 首通()).toEqual([上级.id]);
    当(上级);
    expect(await 补建待补建(c.键, 乙.id)).toMatchObject({ ok: true });
  });

  it("同线别的销售管理：栏里看不到、点不了；直属上级和系统管理员看得到", async () => {
    const c = await 留一条();
    expect((await 读待补建栏(别的管)).管).toEqual([]);
    expect((await 读待补建栏(上级)).管).toHaveLength(1);
    expect((await 读待补建栏(总管)).管).toHaveLength(1);
    当(别的管);
    expect(await 补建待补建(c.键, 乙.id)).toEqual({ ok: false, error: 不能处理待补建话 });
    expect(await 不补建待补建(c.键, "问问价")).toEqual({ ok: false, error: 不能处理待补建话 });
    expect(await 新线索(c.id)).toEqual([]);
  });

  it("暂停的人（管理员停的、自己关了接收的）不在候选里，提交也拒", async () => {
    await 设(自动分配不参与key, { [总管.id]: "禁止", [甲.id]: "暂停", [丙.id]: "暂停" });
    await 设(本人接收key, { [乙.id]: { 接收: false, 周末假日接收: true } });
    const c = await 留一条();
    当(上级);
    const r = await 补建待补建(c.键);
    const 候 = "要手选" in r ? r.要手选.候选.map((x) => x.id) : null;
    expect(候).not.toBeNull();
    for (const x of [甲, 乙, 丙]) {
      expect(候).not.toContain(x.id);
      expect(await 补建待补建(c.键, x.id)).toEqual({ ok: false, error: 手选的人接不了话 });
    }
    expect(await 新线索(c.id)).toEqual([]);
  });

  it("上级和系统管理员同时点：只成一次，后到的回已被处理", async () => {
    const c = await 留一条();
    当(上级);
    const 一 = 补建待补建(c.键, 乙.id);
    当(总管);
    const 二 = 补建待补建(c.键, 丙.id);
    const 两 = await Promise.all([一, 二]);
    expect(两.filter((x) => x.ok)).toHaveLength(1);
    expect(两.find((x) => !x.ok)).toMatchObject({ ok: false, error: expect.stringContaining("已经补建了"), 刷新: true });
    expect(await 新线索(c.id)).toHaveLength(1);
    expect(await prisma.entLeadAssign.count()).toBe(1);
  });
});

describe("同一条咨询怎么认：两次都没填内容", () => {
  it("渠道、对接人也相同才算同一次；渠道不同、对接人不同各另记一条", async () => {
    const c = await 老客户();
    const 再 = async (分钟后: number, 材料: Parameters<typeof 走重复咨询分支>[4]) => {
      vi.setSystemTime(在(周三十点, 分钟后 * 分));
      当(市场);
      await 以谁的身份(市场.id, () => 走重复咨询分支(市场, c.id, "测试", new Date(), 材料));
    };
    const 记们 = async () => (await prisma.entDupeHit.findMany({ where: { customerId: c.id, unbuilt: { not: null } } })).flatMap((x) => 读未建线索(x.unbuilt));
    await 再(0, { 渠道: "甲渠道" });
    await 再(1, { 渠道: "甲渠道" });
    expect((await 记们()).map((x) => x.渠道.名)).toEqual(["甲渠道"]);
    await 再(5, { 渠道: "乙渠道" });
    expect((await 记们()).map((x) => x.渠道.名).sort()).toEqual(["乙渠道", "甲渠道"]);
    await 再(6, { 渠道: "乙渠道" });
    expect(await 记们()).toHaveLength(2);
    // 渠道同、对接人不同（带号码认到了联系人）
    await 再(7, { 渠道: "乙渠道", 撞键: { 类型: "手机号", 值: c.号 } });
    expect(await 记们()).toHaveLength(3);
  });
});

describe("满 90 分钟没指定再提醒", () => {
  it("89 分不提醒；90 分提醒上级和系统管理员各一次；再扫不重复；不带号码、客户名、沟通原文；不自动转人", async () => {
    const c = await 留一条();
    expect(await 扫(在(周三十点, 89 * 分))).toMatchObject({ 提醒: 0 });
    expect(await 扫(在(周三十点, 90 * 分))).toMatchObject({ 提醒: 1 });
    const 通 = await 提醒们();
    expect(通.map((x) => x.userId).sort()).toEqual([上级.id, 总管.id].sort());
    for (const n of 通) {
      expect(n.link).toBe(待补建栏链接);
      for (const 不许 of [c.号, `老客户${序}`, 原文]) expect(`${n.title}${n.body}`).not.toContain(不许);
    }
    expect(await 扫(在(周三十点, 91 * 分))).toMatchObject({ 提醒: 0 });
    expect(await 扫(在(周三十点, 26 * 时))).toMatchObject({ 提醒: 0 });
    expect(await 提醒们()).toHaveLength(2);
    expect(await 新线索(c.id)).toEqual([]);
    // 提醒过之后照样能指定
    当(总管);
    expect(await 补建待补建(c.键, 乙.id)).toMatchObject({ ok: true });
  });

  it("夜里不发，留到早上 08:30 后第一遍", async () => {
    vi.setSystemTime(周三二十一点);
    await 留一条();
    expect(await 扫(在(周三二十一点, 90 * 分))).toMatchObject({ 提醒: 0, 夜里留到早上: 1 });
    expect(await 提醒们()).toHaveLength(0);
    expect(await 扫(在(周三二十一点, 11 * 时 + 40 * 分))).toMatchObject({ 提醒: 1 });
    expect(await 提醒们()).toHaveLength(2);
  });

  it("已补建、已关闭、客户在公海里的不提醒", async () => {
    const 建 = await 留一条(), 关 = await 留一条(), 海 = await 留一条();
    当(上级);
    expect(await 补建待补建(建.键, 乙.id)).toMatchObject({ ok: true });
    expect(await 不补建待补建(关.键, "问问价")).toMatchObject({ ok: true });
    await prisma.customerPool.create({ data: { customerId: 海.id } });
    expect(await 扫(在(周三十点, 2 * 时))).toMatchObject({ 提醒: 0 });
    expect(await 提醒们()).toHaveLength(0);
  });

  it("早已超时的（同一行两条也算）第一遍各提醒一次；客户换了负责人按现负责人的上级；两遍同时扫不重复", async () => {
    const c = await 留一条();
    expect(await 交(c, "又来电：改要两台")).toMatchObject({ ok: true, 没建: true });
    await prisma.customer.update({ where: { id: c.id }, data: { salesOwnerId: 丙.id } });
    const 两遍 = await Promise.all([扫(在(周三十点, 5 * 天)), 扫(在(周三十点, 5 * 天))]);
    expect(两遍[0].提醒 + 两遍[1].提醒).toBe(2);
    const 通 = await 提醒们();
    expect(通.map((x) => x.userId).sort()).toEqual([别的管.id, 别的管.id, 总管.id, 总管.id].sort());
    expect(await 扫(在(周三十点, 6 * 天))).toMatchObject({ 提醒: 0 });
  });

  it("有这个提醒之前就挂着的存量：同一位收件人合成一条、写明几条，只一次；之后新交的照每条一次", async () => {
    const 旧 = [await 留一条(), await 留一条(), await 留一条()];
    for (const 行 of await prisma.entDupeHit.findMany({ where: { unbuilt: { not: null } } })) {
      const { 逐条提醒: _去, ...老 } = 读未建线索(行.unbuilt)[0];
      await prisma.entDupeHit.update({ where: { id: 行.id }, data: { unbuilt: JSON.stringify(老) } });
    }
    const 新 = [await 留一条(), await 留一条()];
    expect(await 扫(在(周三十点, 5 * 天))).toMatchObject({ 提醒: 旧.length + 新.length });
    const 通 = await 提醒们();
    for (const u of [上级, 总管]) {
      const 他的 = 通.filter((x) => x.userId === u.id);
      expect(他的.filter((x) => x.title.startsWith(`有 ${旧.length} 条`)), u.name).toHaveLength(1);
      expect(他的, u.name).toHaveLength(1 + 新.length);
    }
    expect(await 扫(在(周三十点, 6 * 天))).toMatchObject({ 提醒: 0 });
    expect(await 提醒们()).toHaveLength(通.length);
  });
});

/** 沉睡客户 + 一条线索阶段项目，都在 owner 名下；owner 默认暂停（beforeEach）。三态起算在基准前 95 天（默认 90 天沉睡） */
async function 沉睡客户(owner = 甲.id) {
  const 前 = (n: number) => 加天(beijingDay(new Date(周三十点)), -n);
  const 早 = new Date(周三十点 - 400 * 天);
  await 设("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 前(95) }, 三态: { ...默认三态规则, 开: true } });
  const c = await 老客户(owner);
  await prisma.customer.update({ where: { id: c.id }, data: { createdAt: 早 } });
  await prisma.contact.updateMany({ where: { customerId: c.id }, data: { createdAt: 早 } });
  const p = await prisma.project.create({ data: { name: "原项目", customerId: c.id, ownerId: owner, creatorId: owner, channelId: 渠道, phase: "线索", node: "潜客培育", bizLine: "内贸", flowLine: "内贸", createdAt: 早, updatedAt: 早 } });
  return { ...c, 项目: p.id };
}
const 试验田: 授权状态 = { 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: [], 签发时间: new Date().toISOString(), 试验田: true } };
const 材料 = { 渠道: "小红书|笔记", 联系人: "李工", 原文 };
/** 没收回公海、没由系统挑人：客户和原项目还在原负责人名下，没有分配记录、没有新线索；留了待补建 */
async function 没动过(c: { id: string; 项目: string }, owner: string, 名: string) {
  expect((await prisma.customer.findUniqueOrThrow({ where: { id: c.id } })).salesOwnerId, 名).toBe(owner);
  expect((await prisma.project.findUniqueOrThrow({ where: { id: c.项目 } })).ownerId, 名).toBe(owner);
  expect(await prisma.customerPool.count({ where: { customerId: c.id } }), 名).toBe(0);
  expect(await prisma.entLeadAssign.count(), 名).toBe(0);
  expect(await 新线索(c.id), 名).toEqual([]);
  const { 键, 记 } = await 记of(c.id);
  expect(记.状态, 名).toBe("待补建");
  return { 键, 记 };
}

describe("沉睡客户、负责人接不了：不收回公海、不由系统挑人，走手动指定", () => {
  const 种: [string, () => Promise<unknown>, string][] = [
    ["管理员暂停", async () => {}, "没人接"],
    ["管理员暂停、规则「线索分配」关着", () => 设(规则.线索分配.key, false), "没人接"],
    ["自己关了接收", async () => { await 设(自动分配不参与key, {}); await 设(本人接收key, { [甲.id]: { 接收: false, 周末假日接收: true } }); }, "没人接"],
    ["账号停用", () => prisma.user.update({ where: { id: 甲.id }, data: { active: false } }), "没人接"],
    ["到持有上限", async () => {
      await 设(自动分配不参与key, {});
      const { getSetting } = await import("@/lib/settings");
      const 现 = (await getSetting<typeof 默认组织规则>("orgRules"))!;
      await 设("orgRules", { ...现, 公海: { ...默认组织规则.公海, 持有上限开: true, 默认上限: 10, 每人上限: { [甲.id]: 0 } } });
    }, "到上限"],
  ];
  it.each(种)("%s：留待补建、通知直属上级；上级指定后才建线索，客户不动", async (名, 改, 类) => {
    const c = await 沉睡客户();
    await 改();
    当(市场);
    const r = await 以谁的身份(市场.id, () => 走重复咨询分支(市场, c.id, "测试", new Date(), { ...材料, 撞键: { 类型: "手机号", 值: c.号 } }));
    expect(r).toMatchObject({ 走了: "手动指定", 已推: true, 提示: expect.stringContaining("已通知直属上级") });
    const { 键, 记 } = await 没动过(c, 甲.id, 名);
    expect(记).toMatchObject({ 类, 渠道: { id: 渠道 }, 交的人: { id: 市场.id }, 客户负责人: { id: 甲.id } });
    expect(记.沟通.内容).toContain(原文);
    expect(await 首通()).toEqual([上级.id]);
    当(上级);
    expect(await 补建待补建(键, 乙.id)).toMatchObject({ ok: true });
    expect(await 新线索(c.id)).toMatchObject([{ ownerId: 乙.id, creatorId: 市场.id, channelId: 渠道 }]);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: c.id } })).salesOwnerId).toBe(甲.id);
  });

  it("负责人能接：照原规则收回公海并自动分配，不留待补建", async () => {
    const c = await 沉睡客户();
    await 设(自动分配不参与key, { [总管.id]: "禁止" });
    当(市场);
    const r = await 以谁的身份(市场.id, () => 走重复咨询分支(市场, c.id, "测试", new Date(), 材料));
    expect(r.走了).toBe("沉睡支");
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: c.id } })).salesOwnerId).not.toBe(甲.id);
    expect(await prisma.entDupeHit.count({ where: { unbuilt: { not: null } } })).toBe(0);
  });

  it("各入口结果一致：确认卡、新建线索 / 手工建档 / 首页 AI（同号再次录入）、出口 C（换人开关开着）", async () => {
    const 录 = (入口: string) => async (c: { 号: string }) => {
      const 号 = 验号码("手机号", c.号);
      if (!号.ok) throw new Error("号码样例没过格式");
      expect(await 同号再次录入({ ...市场, email: "t" } as never, 号, { 入口: 入口 as never, 渠道id: 渠道, 内容: 原文 }), 入口).toMatchObject({ 走: true, 反馈: expect.stringContaining("已通知直属上级") });
    };
    const 入口们: [string, (c: { id: string; 号: string }) => Promise<unknown>][] = [
      ["确认卡", async (c) => {
        const h = await prisma.entDupeHit.create({ data: { userId: 市场.id, keyType: "手机号", keyValue: c.号, customerId: c.id, ownerId: 甲.id } });
        expect(await 确认重复咨询(h.id, true, undefined, 材料)).toMatchObject({ ok: true, 提示: expect.stringContaining("已通知直属上级") });
      }],
      ["新建线索", 录("新建线索")], ["手工建档", 录("手工建档")], ["AI建档", 录("AI建档")],
      ["出口 C", async (c) => {
        await 设(重复咨询沉睡开关key, true);
        const 框 = await 出口C框数据("手机号", c.号);
        expect(框.ok && 框.没人接).toContain("直属上级");
        expect(框.ok && 框.沉睡预告).toBeFalsy();
        expect(await 交(c)).toMatchObject({ ok: true, 没建: true, 提示: expect.stringContaining("已通知直属上级") });
      }],
    ];
    for (const [名, 走] of 入口们) {
      const c = await 沉睡客户();
      await prisma.entNotice.deleteMany();
      当(市场);
      await 以谁的身份(市场.id, () => 走(c));
      const { 记 } = await 没动过(c, 甲.id, 名);
      expect(记.渠道.id, 名).toBe(渠道);
      expect(记.对接人, 名).toHaveProperty("撞上的联系人");
      expect(await 首通(), 名).toEqual([上级.id]);
    }
  });

  /** 入口开关 × 沉睡换人开关：入口关着 = 整条回旧流程，负责人接不了也不交上级 */
  const 四格: [入口开: boolean, 换人开: boolean, 结果: "交上级" | "系统换人" | "并到原项目"][] = [
    [true, true, "交上级"],
    [true, false, "交上级"],
    [false, true, "系统换人"],
    [false, false, "并到原项目"],
  ];
  const 接不了的: [string, () => Promise<unknown>][] = [
    ["暂停", async () => {}],
    ["到上限", async () => {
      await 设(自动分配不参与key, { [总管.id]: "禁止" });
      const { getSetting } = await import("@/lib/settings");
      const 现 = (await getSetting<typeof 默认组织规则>("orgRules"))!;
      await 设("orgRules", { ...现, 公海: { ...默认组织规则.公海, 持有上限开: true, 默认上限: 10, 每人上限: { [甲.id]: 0 } } });
    }],
  ];
  it.each(接不了的.flatMap(([因, 改]) => 四格.map(([入口开, 换人开, 结果]) => [因, 入口开 ? "开" : "关", 换人开 ? "开" : "关", 结果, 改] as const)))("沉睡、负责人%s × 入口开关%s × 换人开关%s → %s", async (_因, 入口开, 换人开, 结果, 改) => {
    const c = await 沉睡客户();
    await 改();
    await 设(入口走v1key, 入口开 === "开");
    await 设(重复咨询沉睡开关key, 换人开 === "开");
    当(市场);
    const 号 = 验号码("手机号", c.号);
    if (!号.ok) throw new Error("号码样例没过格式");
    const r = await 以谁的身份(市场.id, () => 同号再次录入(市场, 号, { 入口: "新建线索", 渠道id: 渠道, 内容: 原文 }));
    if (结果 === "交上级") {
      expect(r).toMatchObject({ 走: true, 手动指定: true, 反馈: expect.stringContaining("已通知直属上级") });
      await 没动过(c, 甲.id, 结果);
      return;
    }
    expect(r).toMatchObject({ 走: true, 项目id: c.项目 });
    expect(r).not.toHaveProperty("手动指定");
    expect(await prisma.entDupeHit.count({ where: { unbuilt: { not: null } } })).toBe(0);
    expect(await prisma.followUp.count({ where: { customerId: c.id, content: { contains: 原文 } } })).toBe(1);
    const 现负责人 = (await prisma.project.findUniqueOrThrow({ where: { id: c.项目 } })).ownerId;
    if (结果 === "系统换人") {
      // 照规则「线索分配」挑（内贸线没暂停的都在池里，含销售管理），不是原负责人、不是录入人
      const 接 = [乙, 丙, 上级, 别的管].find((x) => x.id === 现负责人);
      expect(接).toBeTruthy();
      expect(r).toMatchObject({ 自动分配: { 原: 甲.name, 新: 接!.name } });
    } else {
      expect(现负责人).toBe(甲.id);
      expect(r).not.toHaveProperty("自动分配");
    }
  });

  it.each([["有撞号台账", true], ["没有撞号台账（试验田）", false]] as const)("负责人停用、客户转让交接中、没人在推：确认卡点「是」说没存上、不交上级、能再点；接手人确认后再点就存上（%s）", async (_名, 台账) => {
    // 录入人看不到这位客户时也要认得出交接中
    await 设(规则.按组织看客户.key, true);
    const c = await 沉睡客户();
    await prisma.project.update({ where: { id: c.项目 }, data: { result: "失败" } });
    await prisma.user.update({ where: { id: 甲.id }, data: { active: false } });
    const 交接 = await prisma.entHandover.create({ data: { kind: "转让", fromUserId: 甲.id, toUserId: 乙.id, byUserId: 上级.id, customerIds: JSON.stringify([c.id]), counts: "{}" } });
    const 还原 = 台账 ? [] : [注入授权读取(() => 试验田), 注入开关读取((k) => (k === "dedup-trace" ? false : undefined))];
    onTestFinished(() => 还原.forEach((f) => f()));
    const h = 台账 ? (await prisma.entDupeHit.create({ data: { userId: 市场.id, keyType: "手机号", keyValue: c.号, customerId: c.id, ownerId: 甲.id } })).id : 签无台账凭据({ userId: 市场.id, customerId: c.id, keyType: "手机号", keyValue: c.号 });
    当(市场);
    const 点 = () => 以谁的身份(市场.id, () => 确认重复咨询(h, true, undefined, 材料));
    for (let i = 0; i < 2; i++) {
      const r = await 点();
      expect(r).toMatchObject({ ok: false, error: expect.stringContaining("没存上") });
      for (const 要 of ["转让交接中", "还在", "接手人确认后", "系统管理员"]) expect(!r.ok && r.error).toContain(要);
    }
    expect(await prisma.entDupeHit.count({ where: { OR: [{ unbuilt: { not: null } }, { repeatChoice: { not: null } }] } })).toBe(0);
    expect(await prisma.followUp.count({ where: { customerId: c.id } })).toBe(0);
    // 等确认的接手人和原负责人各收一条、点两次不重复（T-1320）；没有交上级的通知
    const 通知 = await prisma.entNotice.findMany({ select: { userId: true, title: true } });
    expect(通知.map((n) => n.userId).sort()).toEqual([甲.id, 乙.id].sort());
    for (const n of 通知) expect(n.title).toContain("确认接手后跟进");
    await prisma.entHandover.update({ where: { id: 交接.id }, data: { status: "已确认" } });
    await prisma.customer.update({ where: { id: c.id }, data: { salesOwnerId: 乙.id } });
    expect(await 点()).toMatchObject({ ok: true });
    expect(await prisma.followUp.count({ where: { customerId: c.id, content: { contains: 原文 } } })).toBe(1);
  });

  it("10 分钟内同一内容再交：认前一条，不多留；渠道认不出、没有号码也留得下来、能指定", async () => {
    const c = await 沉睡客户();
    当(市场);
    const 再 = () => 以谁的身份(市场.id, () => 走重复咨询分支(市场, c.id, "测试", new Date(), { 渠道: "认不出的渠道", 原文 }));
    expect((await 再()).走了).toBe("手动指定");
    expect((await 再()).走了).toBe("手动指定");
    const 行 = await prisma.entDupeHit.findMany({ where: { customerId: c.id, unbuilt: { not: null } } });
    expect(行.flatMap((x) => 读未建线索(x.unbuilt))).toHaveLength(1);
    expect((await 读待补建栏(上级)).管).toMatchObject([{ 渠道: "认不出的渠道" }]);
    当(上级);
    expect(await 补建待补建(未建键(行[0].id, 0), 乙.id)).toMatchObject({ ok: true });
    expect(await 新线索(c.id)).toMatchObject([{ ownerId: 乙.id, contactId: null }]);
  });
});

describe("选人框按原负责人的业务线；暂停的人不管规则开没开都不能指定", () => {
  /** 客户区域定成外贸（客户地址在境外），原负责人是内贸 */
  const 外贸客户 = async () => {
    const c = await 老客户();
    await prisma.customer.update({ where: { id: c.id }, data: { addrCountry: "美国" } });
    return c;
  };
  const 候选of = async (键: string) => { const r = await 补建待补建(键); return "要手选" in r ? r.要手选.候选.map((x) => x.id) : null; };

  it("内贸负责人、客户区域是外贸：上级和系统管理员都只列内贸的人，外贸的提交也拒；负责人停用了也按他的线", async () => {
    const 外 = await 造人("wai", "外某", "sales", { line: "外贸" });
    忘掉企业版范围();
    for (const 停 of [false, true]) {
      if (停) await prisma.user.update({ where: { id: 甲.id }, data: { active: false } });
      const c = await 外贸客户();
      await 交(c);
      const { 键, 记 } = await 记of(c.id);
      expect(记.线).toBe("内贸");
      for (const u of [上级, 总管]) {
        当(u);
        const 候 = await 候选of(键);
        expect(候).toContain(乙.id);
        expect(候).not.toContain(外.id);
        expect(await 补建待补建(键, 外.id)).toEqual({ ok: false, error: 手选的人接不了话 });
      }
      expect(await 补建待补建(键, 乙.id)).toMatchObject({ ok: true });
    }
  });

  it("原负责人没有业务线：退回按客户区域定线", async () => {
    const 外 = await 造人("wai", "外某", "sales", { line: "外贸" });
    await prisma.entMember.update({ where: { userId: 甲.id }, data: { line: null } });
    忘掉企业版范围();
    const c = await 外贸客户();
    await 交(c);
    const { 键 } = await 记of(c.id);
    当(上级);
    const 候 = await 候选of(键);
    expect(候).toContain(外.id);
    expect(候).not.toContain(乙.id);
  });

  it("规则「线索分配」关着：管理员暂停的、自己关的都不列、提交也拒；没暂停的照常可选", async () => {
    await 设(规则.线索分配.key, false);
    await 设(自动分配不参与key, { [甲.id]: "暂停", [丙.id]: "暂停" });
    await 设(本人接收key, { [别的管.id]: { 接收: false, 周末假日接收: true } });
    const c = await 留一条();
    for (const u of [上级, 总管]) {
      当(u);
      const 候 = await 候选of(c.键);
      expect(候).toEqual(expect.arrayContaining([乙.id, 上级.id]));
      for (const x of [甲, 丙, 别的管]) {
        expect(候).not.toContain(x.id);
        expect(await 补建待补建(c.键, x.id)).toEqual({ ok: false, error: 手选的人接不了话 });
      }
    }
    expect(await 补建待补建(c.键, 乙.id)).toMatchObject({ ok: true });
  });

  it("接收日历（按人停表开着）今天请假 / 点灭的：不列、提交也拒，规则关着也一样", async () => {
    await 设(规则.线索分配.key, false);
    await 设(自动分配不参与key, { [甲.id]: "暂停" });
    const m = await import("@/lib/enterprise/stop-clock-settings");
    vi.spyOn(m, "停表开着").mockResolvedValue(true);
    vi.spyOn(m, "停表不接收原因").mockImplementation(async (id: string) => (id === 丙.id ? "请假中" : id === 别的管.id ? "这天设了不接收" : null));
    const c = await 留一条();
    当(上级);
    const 候 = await 候选of(c.键);
    expect(候).toContain(乙.id);
    for (const x of [丙, 别的管]) {
      expect(候).not.toContain(x.id);
      expect(await 补建待补建(c.键, x.id)).toEqual({ ok: false, error: 手选的人接不了话 });
    }
    vi.restoreAllMocks();
  });
});

describe("负责人接不了：活跃 / 沉睡 × 暂停 / 停用 / 到上限 × 有没有在推项目 × 各入口，一律交直属上级", () => {
  type 客 = { id: string; 号: string; 项目: string };
  async function 活跃客户(): Promise<客> {
    const c = await 老客户();
    const p = await prisma.project.create({ data: { name: "原项目", customerId: c.id, ownerId: 甲.id, creatorId: 甲.id, channelId: 渠道, phase: "线索", node: "潜客培育", bizLine: "内贸", flowLine: "内贸" } });
    return { ...c, 项目: p.id };
  }
  const 状态们: [string, () => Promise<客>][] = [["活跃", 活跃客户], ["沉睡", () => 沉睡客户()]];
  const 因们: [string, () => Promise<unknown>][] = [
    ["管理员暂停", async () => {}],
    ["自己关了接收", async () => { await 设(自动分配不参与key, { [总管.id]: "禁止" }); await 设(本人接收key, { [甲.id]: { 接收: false, 周末假日接收: true } }); }],
    ["日历不接收", async () => {
      await 设(自动分配不参与key, { [总管.id]: "禁止" });
      const m = await import("@/lib/enterprise/stop-clock-settings");
      vi.spyOn(m, "停表开着").mockResolvedValue(true);
      vi.spyOn(m, "停表不接收原因").mockImplementation(async (id: string) => (id === 甲.id ? "请假中" : null));
    }],
    ["停用", () => prisma.user.update({ where: { id: 甲.id }, data: { active: false } })],
    ["到上限", async () => {
      await 设(自动分配不参与key, { [总管.id]: "禁止" });
      const { getSetting } = await import("@/lib/settings");
      const 现 = (await getSetting<typeof 默认组织规则>("orgRules")) ?? 默认组织规则;
      await 设("orgRules", { ...现, 公海: { ...默认组织规则.公海, 持有上限开: true, 默认上限: 10, 每人上限: { [甲.id]: 0 } } });
    }],
  ];
  const 好 = (c: 客) => { const 号 = 验号码("手机号", c.号); if (!号.ok) throw new Error("号码样例没过格式"); return 号; };
  const 录 = (入口: string) => async (c: 客) =>
    expect(await 同号再次录入(市场, 好(c), { 入口, 渠道id: 渠道, 内容: 原文 })).toMatchObject({ 走: true, 手动指定: true, 反馈: expect.stringContaining("已通知直属上级") });
  const AI = async (c: 客) => {
    const r = await AI建档查重详([好(c)], 市场, { 入口: "AI建档", 渠道id: 渠道, 内容: 原文 });
    expect(r?.话).toContain("已通知直属上级");
    expect(r).not.toHaveProperty("同事");
    expect(r).not.toHaveProperty("挂靠");
  };
  const 入口们: [string, (c: 客) => Promise<unknown>][] = [
    ["确认卡", async (c) => {
      const h = await prisma.entDupeHit.create({ data: { userId: 市场.id, keyType: "手机号", keyValue: c.号, customerId: c.id, ownerId: 甲.id } });
      expect(await 确认重复咨询(h.id, true, undefined, 材料)).toMatchObject({ ok: true, 提示: expect.stringContaining("已通知直属上级") });
    }],
    ["新建线索", 录("新建线索")], ["手工建档", 录("手工建档")], ["首页 AI", AI],
    ["请上级指定", async (c) => expect(await 交(c)).toMatchObject({ ok: true, 没建: true, 提示: expect.stringContaining("已通知直属上级") })],
  ];
  const 表 = 状态们.flatMap(([态, 造]) => 因们.flatMap(([因, 改]) => [true, false].map((有项目): [string, () => Promise<客>, () => Promise<unknown>, boolean] => [`${态} × ${因} × ${有项目 ? "有" : "没有"}在推项目`, 造, 改, 有项目])));

  it.each(表)("%s", async (_名, 造, 改, 有项目) => {
    for (const [入口, 走] of 入口们) {
      const c = await 造();
      if (!有项目) await prisma.project.update({ where: { id: c.项目 }, data: { result: "失败" } });
      await 改();
      忘掉企业版范围();
      await prisma.entNotice.deleteMany();
      当(市场);
      await 以谁的身份(市场.id, () => 走(c));
      await 没动过(c, 甲.id, 入口);
      const 账 = await prisma.entDupeHit.findMany({ where: { customerId: c.id } });
      expect(账.flatMap((x) => 读未建线索(x.unbuilt)), 入口).toHaveLength(1);
      expect((await prisma.entNotice.findMany()).map((x) => x.userId), 入口).toEqual([上级.id]);
      expect(await prisma.task.count({ where: { customerId: c.id } }), 入口).toBe(0);
      expect(await prisma.entRepeatTodo.count({ where: { customerId: c.id } }), 入口).toBe(0);
      expect(await prisma.followUp.count({ where: { customerId: c.id } }), 入口).toBe(0);
    }
  });

  it("回退开关「入口走 v1」关着：整条新流程不启用，照旧写进现有项目、不留待补建", async () => {
    await 设(入口走v1key, false);
    const c = await 活跃客户();
    当(市场);
    const r = await 以谁的身份(市场.id, () => 同号再次录入(市场, 好(c), { 入口: "新建线索", 渠道id: 渠道, 内容: 原文 }));
    expect(r).toMatchObject({ 走: true, 邀请: "发了" });
    expect(await prisma.entDupeHit.count({ where: { unbuilt: { not: null } } })).toBe(0);
  });

  it("点过「不是同一客户」、负责人能接又没有在推项目：都不转手动指定", async () => {
    const 否 = await 活跃客户();
    await prisma.entDupeHit.create({ data: { userId: 市场.id, keyType: "手机号", keyValue: 否.号, customerId: 否.id, repeatChoice: "填理由新建", repeatReason: "编的" } });
    当(市场);
    const 走 = (c: 客) => 以谁的身份(市场.id, () => 同号再次录入(市场, 好(c), { 入口: "新建线索", 渠道id: 渠道, 内容: 原文 }));
    expect(await 走(否)).toEqual({ 走: false, 原因: "已填理由新建" });
    await 设(自动分配不参与key, { [总管.id]: "禁止" });
    const 能 = await 活跃客户();
    await prisma.project.update({ where: { id: 能.项目 }, data: { result: "失败" } });
    expect(await 走(能)).toMatchObject({ 走: true, 项目id: null, 反馈: expect.stringContaining("写进客户沟通记录") });
    expect(await prisma.entDupeHit.count({ where: { unbuilt: { not: null } } })).toBe(0);
  });

  it("AI 卡交过上级，旧页面上又点「请上级指定」、AI 卡再点一次：还是一条待补建，补填的内容并进去", async () => {
    const c = await 活跃客户();
    当(市场);
    await 以谁的身份(市场.id, () => AI(c));
    expect(await 交(c, "补一句：要两台")).toMatchObject({ ok: true, 没建: true });
    expect(await 交(c, "补一句：要两台")).toMatchObject({ ok: true, 没建: true });
    const 条 = (await prisma.entDupeHit.findMany({ where: { customerId: c.id } })).flatMap((x) => 读未建线索(x.unbuilt));
    expect(条).toHaveLength(1);
    expect(条[0].沟通.内容).toContain(原文);
    expect(条[0].沟通.内容).toContain("补一句：要两台");
    expect(await 首通()).toEqual([上级.id]);
  });

  it("先在卡上点「请上级指定」、又从 AI 卡交同一客户：还是一条待补建，两段话都在，AI 卡再点不重复接（第 5 次实操乙 1.4）", async () => {
    const c = await 活跃客户();
    当(市场);
    expect(await 交(c, "手填一句：要两台")).toMatchObject({ ok: true, 没建: true });
    await 以谁的身份(市场.id, () => AI(c));
    await 以谁的身份(市场.id, () => AI(c));
    const 条 = (await prisma.entDupeHit.findMany({ where: { customerId: c.id } })).flatMap((x) => 读未建线索(x.unbuilt));
    expect(条).toHaveLength(1);
    expect(条[0].自动转).toBeUndefined();
    expect(条[0].沟通.内容.startsWith("手填一句：要两台")).toBe(true);
    expect(条[0].沟通.内容.split(原文)).toHaveLength(2);
  });

  it("同一条同时交两次（两个标签页）：只留一条", async () => {
    const c = await 活跃客户();
    await Promise.all([交(c), 交(c)]);
    expect((await prisma.entDupeHit.findMany({ where: { customerId: c.id } })).flatMap((x) => 读未建线索(x.unbuilt))).toHaveLength(1);
  });
});
