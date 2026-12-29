/** 几张整份存的设置卡、主渠道：两个人各开一页先后存，后存的不盖掉先存的（T-1594、T-1595）。同一格改得不同整笔不存。日期都是固定的 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "老板", email: "a@x", role: "ADMIN", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, requireAdmin: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { getSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 三方合整份 } from "@/lib/settings-three-way";
import { getBusiness } from "@/lib/business";
import { 设字段权限, 设改权限, 设回收站副手, 设职务对照 } from "@/app/(app)/settings/org-actions";
import { saveBusinessSettings } from "@/app/(app)/settings/actions";
import { 存公司自定日 } from "@/app/(app)/settings/holiday-actions";
import { 存重要日子, 读重要日子 } from "@/app/(app)/settings/important-days-actions";
import { saveChannel, saveMainChannel } from "@/app/(app)/channels/actions";
import { 版本冲突 } from "@/lib/edit-version";
import { 字段权限key } from "@/lib/enterprise/field-perm-table";
import { 改权限key } from "@/lib/enterprise/edit-perm-table";
import { 公司自定日key } from "@/lib/enterprise/cn-workday";
import { 通讯录键 } from "@/lib/enterprise/org-sync";

const 撞 = (哪: string) => ({ ok: false, error: `「${哪}」刚被别人改过，没存上。刷新后再改` });
const 人: string[] = [];
beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache(); 忘掉企业版范围();
  人.length = 0;
  for (const [i, bizRole] of ["director", "sales", "sales", "sales"].entries()) {
    const u = await prisma.user.create({ data: { email: `m${i}@x`, name: `编造${i}`, title: "", role: i ? "SALES" : "ADMIN", password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole } });
    人.push(u.id);
  }
  mocks.user = { ...mocks.user, id: 人[0] };
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); 忘掉企业版范围(); });

describe("三方合整份", () => {
  it("名单按加减合；表逐格合；别人删掉的不回来；一处撞就报那一处", () => {
    expect(三方合整份({ 名: ["a", "b"] }, { 名: ["a", "b", "c"] }, { 名: ["b", "d"] })).toEqual({ 合: { 名: ["b", "d", "c"] }, 撞: [] });
    expect(三方合整份({ 名: ["a", "b"] }, { 名: ["b", "a"] }, { 名: ["a", "b"] }).合).toEqual({ 名: ["b", "a"] }); // 只换了先后也算改
    expect(三方合整份({ 名: ["a", "b"] }, { 名: ["b", "a"] }, { 名: ["a", "b", "c"] })).toEqual({ 合: { 名: ["b", "a", "c"] }, 撞: [] }); // 换先后撞上别人加人，两样都在
    expect(三方合整份({ 名: ["a", "b", "c"] }, { 名: ["b", "a", "c"] }, { 名: ["c", "a", "b"] }).撞).toEqual([["名"]]); // 两人排得不一样
    expect(三方合整份({ x: { p: 1, q: 1 } }, { x: { p: 2, q: 1 } }, { x: { p: 1, q: 3 } })).toEqual({ 合: { x: { p: 2, q: 3 } }, 撞: [] });
    expect(三方合整份({ d: { a: 1 } }, { d: { a: 1 }, e: { a: 1 } }, {})).toEqual({ 合: { e: { a: 1 } }, 撞: [] });
    expect(三方合整份({ d: { a: 1 } }, { d: { a: 2 } }, {}).撞).toEqual([["d"]]); // 别人删了、我改了
    expect(三方合整份({ x: 1 }, { x: 2 }, { x: 3 }).撞).toEqual([["x"]]);
    expect(三方合整份({ x: 1 }, { x: 2 }, { x: 2 }).撞).toEqual([]);
  });
});

it("字段权限：各改各的格都在；同一格改得不同后存的不存；日志写清哪格变了", async () => {
  const 看 = { 电话: { sales: "看" } };
  expect(await 设字段权限(看)).toEqual({ ok: true });
  expect(await 设字段权限({ 电话: { sales: "藏" } }, 看)).toEqual({ ok: true });
  expect(await 设字段权限({ 电话: { sales: "看", channel_ops: "看" } }, 看)).toEqual({ ok: true });
  expect(await getSetting(字段权限key)).toEqual({ 电话: { sales: "藏", channel_ops: "看" } });
  const r = await 设字段权限({}, 看); // 乙拿旧页面把销售那格放开
  expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/^「电话.*（.+）」刚被别人改过，没存上。刷新后再改$/) });
  expect(await getSetting(字段权限key)).toEqual({ 电话: { sales: "藏", channel_ops: "看" } });
  const 志 = await prisma.auditLog.findMany({ where: { entityId: 字段权限key }, orderBy: { at: "asc" }, select: { summary: true } });
  expect(志[1].summary).toContain("只能看 → 看不到");
});

it("后台设置谁能改：各勾各的都在；没动过的项不写进库", async () => {
  expect(await 设改权限({ 线索配额: ["直属上级"] }, {})).toEqual({ ok: true }); // 甲去掉虚线上级
  expect(await 设改权限({ 线索配额: ["直属上级", "虚线上级", "销售管理"] }, {})).toEqual({ ok: true }); // 乙加上销售管理
  const 存 = await getSetting<Record<string, string[]>>(改权限key);
  expect(Object.keys(存!)).toEqual(["线索配额"]);
  expect([...存!.线索配额].sort()).toEqual(["直属上级", "销售管理"].sort());
});

it("回收站副手：甲去掉的不回来，乙加的在；清空存成没有", async () => {
  const [, a, b, c] = 人;
  await 设回收站副手([a, b]);
  await 设回收站副手([b], [a, b]);
  expect(await 设回收站副手([a, b, c], [a, b])).toEqual({ ok: true });
  const 键 = (await prisma.auditLog.findFirstOrThrow({ where: { summary: { startsWith: "改回收站副手" } }, select: { entityId: true } })).entityId!;
  expect(await getSetting(键)).toEqual([b, c]);
  await 设回收站副手([], [b, c]);
  expect(await getSetting(键)).toBeNull();
});

it("业务配置：甲加的选项、乙改的另一栏都在，回来的是真存下那份；同一格撞了不存", async () => {
  const 看 = await getBusiness();
  expect(await saveBusinessSettings({ ...看, sources: [...看.sources, "编造来源"] }, 看)).toMatchObject({ ok: true });
  const r = await saveBusinessSettings({ ...看, customer: "买家", industries: [...看.industries, "编造行业"] }, 看);
  expect(r).toMatchObject({ ok: true, 值: { customer: "买家" } });
  const 现 = await getBusiness();
  expect(现.sources).toContain("编造来源");
  expect([现.customer, 现.industries.includes("编造行业")]).toEqual(["买家", true]);
  expect(await saveBusinessSettings({ ...看, customer: "主顾" }, 看)).toEqual(撞("核心名词"));
  expect((await getBusiness()).customer).toBe("买家");
});

it("放假日：甲录的一天不丢、日志不写成乙删的；甲删的不回来；同一天录得不一样不存", async () => {
  const 天 = (日: string, 类型: "放假" | "补班" = "放假") => ({ 日, 类型, 说明: "" });
  await 存公司自定日([天("2001-02-01")]);
  const 看 = [天("2001-02-01")];
  await 存公司自定日([天("2001-02-01"), 天("2001-02-05")], 看);
  expect(await 存公司自定日([天("2001-02-01"), 天("2001-02-03")], 看)).toEqual({ ok: true, 变了: true });
  expect(await getSetting(公司自定日key)).toEqual([天("2001-02-01"), 天("2001-02-03"), 天("2001-02-05")]);
  const 志 = await prisma.auditLog.findMany({ where: { entity: "EntCompanyDays" }, select: { summary: true } });
  expect(志.some((l) => l.summary.includes("删除"))).toBe(false);
  expect(await 存公司自定日([...看, 天("2001-02-05", "补班")], 看)).toEqual(撞("2001-02-05"));
  await 存公司自定日([天("2001-02-03"), 天("2001-02-05")], [天("2001-02-01"), 天("2001-02-03"), 天("2001-02-05")]);
  await 存公司自定日([...看, 天("2001-02-07")], 看);
  expect((await getSetting<{ 日: string }[]>(公司自定日key))!.map((x) => x.日)).toEqual(["2001-02-03", "2001-02-05", "2001-02-07"]);
});

it("重要日子：甲加的日期、乙改的提前天数都在", async () => {
  const 读 = async () => { const r = await 读重要日子(); if (!r.ok) throw new Error(r.error); return r.设置; };
  const 看 = await 读();
  const 日 = { id: "d1", 名: "编造纪念日", 日: "2001-03-01", 每年: true, 开: true, 提前: 1 };
  expect(await 存重要日子({ ...看, 自定义: [日] }, 看)).toEqual({ ok: true });
  expect(await 存重要日子({ ...看, 开: !看.开, 生日: { 开: true, 提前: 9 } }, 看)).toEqual({ ok: true });
  expect(await 读()).toMatchObject({ 开: !看.开, 生日: { 开: true, 提前: 9 }, 自定义: [日] });
  expect(await 存重要日子({ ...看, 生日: { 开: true, 提前: 5 } }, 看)).toEqual(撞("联系人生日"));
});

it("职务对照：各对各的职务都在，同步开关和别的设置不动", async () => {
  await prisma.setting.create({ data: { key: 通讯录键("feishu"), value: JSON.stringify({ 开: true, 职务们: ["业务员", "主管"] }) } });
  expect(await 设职务对照("feishu", { 业务员: "sales" }, {})).toEqual({ ok: true });
  expect(await 设职务对照("feishu", { 主管: "sales_mgr" }, {})).toEqual({ ok: true });
  expect(await getSetting(通讯录键("feishu"))).toMatchObject({ 开: true, 角色对照: { 业务员: "sales", 主管: "sales_mgr" } });
  expect(await 设职务对照("feishu", { 业务员: "sales_mgr" }, {})).toEqual(撞("业务员"));
});

describe("渠道", () => {
  const 建主 = async () => { const r = await saveMainChannel({ name: "编造主渠道", allowSub: true, selfDev: false }); if (!r.ok) throw new Error(r.error); return r.id; };
  it("拨开关只动那一格：别人刚改的名字、另一个开关、分类都不退回去；新建不给名字不行", async () => {
    const id = await 建主();
    await prisma.entChannelMain.update({ where: { id }, data: { name: "编造新名", allowSub: false, category: "线上" } });
    expect((await saveMainChannel({ id, selfDev: true })).ok).toBe(true);
    expect(await prisma.entChannelMain.findUnique({ where: { id } })).toMatchObject({ name: "编造新名", allowSub: false, selfDev: true, category: "线上" });
    expect(await saveMainChannel({ selfDev: true })).toMatchObject({ ok: false });
    expect(await saveMainChannel({ id, name: " " })).toMatchObject({ ok: false });
  });
  it("子渠道自己没填属性：改备注不把沿用的写死；自己选了别的照存", async () => {
    const id = await 建主();
    await prisma.entChannelMain.update({ where: { id }, data: { attr: "公域引流" } });
    const c = await prisma.channel.create({ data: { name: "编造主渠道|子", platform: "编造主渠道", mainId: id, channelOwnerId: 人[0] } });
    const 存 = (attr: string, remark: string) => saveChannel({ id: c.id, name: c.name, platform: "编造主渠道", source: "子", attr, remark, channelOwnerId: 人[0], active: true } as never);
    expect(await 存("公域引流", "改了备注")).toMatchObject({ ok: true });
    expect(await prisma.channel.findUnique({ where: { id: c.id } })).toMatchObject({ attr: null, remark: "改了备注" });
    // 弹窗开着时主渠道属性被别人改了：没动过属性的交空，仍跟主渠道走
    await prisma.entChannelMain.update({ where: { id }, data: { attr: "客户介绍" } });
    expect(await 存("", "又改备注")).toMatchObject({ ok: true });
    expect(await prisma.channel.findUnique({ where: { id: c.id } })).toMatchObject({ attr: null, remark: "又改备注" });
    await prisma.entChannelMain.update({ where: { id }, data: { attr: "公域引流" } });
    expect(await 存("客户介绍", "改了备注")).toMatchObject({ ok: true });
    expect((await prisma.channel.findUnique({ where: { id: c.id } }))!.attr).toBe("客户介绍");
    // 主渠道刚被别人清了属性、改了名：说关掉重开，不建出旧名的主渠道
    await prisma.channel.update({ where: { id: c.id }, data: { attr: null } });
    for (const data of [{ attr: null }, { attr: "公域引流", name: "编造新名" }]) {
      await prisma.entChannelMain.update({ where: { id }, data });
      expect(await 存("", "再改备注")).toEqual({ ok: false, error: 版本冲突 });
    }
    expect(await prisma.entChannelMain.count({ where: { name: "编造主渠道" } })).toBe(0);
  });
});
