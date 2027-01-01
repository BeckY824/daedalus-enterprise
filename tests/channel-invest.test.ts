/**
 * 企业版渠道（2026-10-29 渠道改版）的服务端：
 * - saveChannel 的企业表单：渠道属性 / 渠道名称 / 来源必填，全称一律拼成「名称|来源」（P16 不让手填），属性要在字典里；不交 attr 的老调用照旧。
 * - 渠道投入：只有系统管理员、市场管理能录、能删（10-29 P16 写死；11-19 条线总管理只看），渠道负责人、销售管理、销售只能看；录了投入的渠道不能删。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "a@x", role: "ADMIN", title: "", avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 改权限key } from "@/lib/enterprise/edit-perm";
import { 系统管理员标记键 } from "@/lib/project-core/org-core";
import { saveChannel, deleteChannel, listChannelInvests, addChannelInvest, deleteChannelInvest } from "@/packs/channels/ui/actions";
import { 读渠道统计 } from "@/packs/channels/lib/channel-stats-db";
import { 渠道余额 } from "@/packs/channels/lib/channel-stats";
import { 北京时刻 } from "./helpers/beijing-date";

let 老板: string;
let 负责人: string;
let 市场经理: string;
let 总管: string;
let 销售经理: string;
let 销售: string;
let 渠道: string;

const 当 = (id: string, role = "SALES") => { mocks.user = { ...mocks.user, id, role }; };

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  const 建人 = async (email: string, name: string, role: string, bizRole?: string) => {
    const id = (await prisma.user.create({ data: { email, name, title: "", role, password: "x" } })).id;
    if (bizRole) await prisma.entMember.create({ data: { userId: id, bizRole } });
    return id;
  };
  老板 = await 建人("boss", "老板", "ADMIN", "director"); // 11-01 权限只认业务角色
  负责人 = await 建人("own", "渠道运营", "SALES", "channel_ops");
  市场经理 = await 建人("mm", "市场经理", "SALES", "marketing_mgr");
  总管 = await 建人("dir", "总管", "SALES", "director");
  销售经理 = await 建人("sm", "销售经理", "SALES", "sales_mgr");
  销售 = await 建人("s1", "小王", "SALES", "sales");
  渠道 = (await prisma.channel.create({ data: { name: "抖音|官方号", attr: "公域引流", platform: "抖音", channelOwnerId: 负责人 } })).id;
  当(老板, "ADMIN");
});
afterEach(() => vi.unstubAllEnvs());

describe("saveChannel 企业表单", () => {
  const 交 = (x: Partial<Parameters<typeof saveChannel>[0]> = {}) =>
    saveChannel({ name: "", phone: null, remark: null, channelOwnerId: 负责人, attr: "公域引流", platform: "小红书", source: "店铺", ...x });

  it("全称不填拼成 名称|来源；记下创建人、属性、结束日期、状态", async () => {
    const r = await 交({ endDate: "2026-12-31", active: false });
    expect(r.ok).toBe(true);
    const c = await prisma.channel.findUniqueOrThrow({ where: { id: (r as { id: string }).id } });
    expect(c).toMatchObject({ name: "小红书|店铺", attr: "公域引流", platform: "小红书", active: false, createdById: 老板, channelOwnerId: 负责人 });
    expect(c.endDate?.getFullYear()).toBe(2026);
  });

  it("全称不让手填：交来的 name 不看，一律拼；编辑时改了来源，全称跟着换", async () => {
    const r = await 交({ name: "小红书旗舰店" });
    expect(r.ok).toBe(true);
    const id = (r as { id: string }).id;
    expect((await prisma.channel.findUniqueOrThrow({ where: { id } })).name).toBe("小红书|店铺");
    expect((await 交({ id, name: "小红书|店铺", source: "某店" })).ok).toBe(true);
    expect((await prisma.channel.findUniqueOrThrow({ where: { id } })).name).toBe("小红书|某店");
  });

  it("属性、主渠道必填，子渠道可空；属性要在字典里、全称不能重复、不能太长", async () => {
    expect(await 交({ attr: "" })).toEqual({ ok: false, error: "请选择渠道属性" });
    expect(await 交({ platform: " " })).toEqual({ ok: false, error: "请选择主渠道" });
    // 11-08 渠道两层：子渠道留空 = 单一入口，全称就是主渠道名
    const 空子 = await 交({ source: "" });
    expect(空子.ok).toBe(true);
    expect((await prisma.channel.findUniqueOrThrow({ where: { id: (空子 as { id: string }).id } })).name).toBe("小红书");
    expect((await 交({ attr: "瞎写的" })).ok).toBe(false);
    expect(await 交({ platform: "抖音", source: "官方号" })).toEqual({ ok: false, error: "渠道「抖音|官方号」已存在" });
    expect(await 交({ platform: "长".repeat(40), source: "短".repeat(40) })).toEqual({ ok: false, error: "主渠道加子渠道拼成的全称最多 80 个字，请缩短" });
    expect((await 交({ platform: "长".repeat(40), source: "短".repeat(39) })).ok).toBe(true);
    expect((await 交({ endDate: "不是日期" })).ok).toBe(false);
  });

  it("编辑时属性没动：这一项后来停用了也照收", async () => {
    await prisma.entDictItem.create({ data: { kind: "channelAttr", name: "公域引流", active: false, sort: 0 } });
    await prisma.entDictItem.create({ data: { kind: "channelAttr", name: "客户介绍", active: true, sort: 1 } });
    const r = await saveChannel({ id: 渠道, name: "抖音|官方号", phone: null, remark: "改个备注", channelOwnerId: 负责人, attr: "公域引流", platform: "抖音", source: "官方号" });
    expect(r.ok).toBe(true);
    // 新建选停用的那项不收
    expect((await 交({ attr: "公域引流" })).ok).toBe(false);
  });

  it("不交 attr 的老调用（客户表单里就地建渠道）照原来只要 name；主渠道当场按名字挂好（11-17 复盘第 7 类）", async () => {
    const r = await saveChannel({ name: "林老师", phone: null, remark: null, channelOwnerId: 负责人 });
    expect(r.ok).toBe(true);
    const 主 = await prisma.entChannelMain.findUniqueOrThrow({ where: { name: "林老师" } });
    expect(await prisma.channel.findFirst({ where: { name: "林老师" } })).toMatchObject({ attr: null, platform: "林老师", mainId: 主.id, createdById: 老板 });
  });
});

describe("渠道投入", () => {
  const 录 = (amount = 300, x: Partial<Parameters<typeof addChannelInvest>[0]> = {}) =>
    addChannelInvest({ channelId: 渠道, amount, currency: "CNY", date: "2015-10-20", remark: "十月投流", ...x });

  it("只有系统管理员（不设线的总管理）、市场管理能录（11-01 只认业务角色）；渠道负责人、销售管理、销售不能录但能看", async () => {
    expect((await 录(100)).ok).toBe(true);
    当(总管);
    expect((await 录(200)).ok).toBe(true);
    当(市场经理);
    expect((await 录(50)).ok).toBe(true);
    for (const 谁 of [负责人, 销售经理, 销售]) {
      当(谁);
      expect(await 录(1)).toEqual({ ok: false, error: "只有系统管理员、市场管理能录渠道投入，别的角色只能看" });
      const 看 = await listChannelInvests(渠道);
      expect(看).toMatchObject({ ok: true, 能录: false, 不能录因: "只有系统管理员、市场管理能录渠道投入，别的角色只能看" });
      expect((看 as { rows: unknown[] }).rows).toHaveLength(3);
    }
    当(市场经理);
    expect(await listChannelInvests(渠道)).toMatchObject({ ok: true, 能录: true });
    expect(await listChannelInvests(渠道)).not.toHaveProperty("不能录因");
  });

  it("11-19：条线总管理（设了线、没标系统管理员）只能看——录、删都拒，抽屉照样看得到记录；标了系统管理员的条线总管理能录", async () => {
    const 条线总管 = (await prisma.user.create({ data: { email: "line", name: "条线总管", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: 条线总管, bizRole: "director", line: "内贸" } });
    const 有一笔 = await 录(100);
    expect(有一笔.ok).toBe(true);
    当(条线总管);
    expect(await 录(1)).toEqual({ ok: false, error: "只有系统管理员、市场管理能录渠道投入，别的角色只能看" });
    const 笔 = await prisma.entChannelInvest.findFirstOrThrow({ where: { channelId: 渠道 } });
    expect(await deleteChannelInvest(笔.id)).toMatchObject({ ok: false, error: "只有系统管理员、市场管理能录渠道投入，别的角色只能看" });
    expect(await listChannelInvests(渠道)).toMatchObject({ ok: true, 能录: false, rows: [expect.anything()] });
    expect(await prisma.entChannelInvest.count()).toBe(1);
    await setSetting(系统管理员标记键, [条线总管]);
    invalidateSettingsCache();
    expect((await 录(5)).ok).toBe(true);
  });

  it("老配置里存过「录入渠道投入」也不管用：负责人加进去照样不能录，市场管理去掉照样能录", async () => {
    await setSetting(改权限key, { 渠道投入: ["总管理员", "销售管理"] });
    invalidateSettingsCache();
    当(市场经理);
    expect((await 录()).ok).toBe(true);
    当(销售经理);
    expect((await 录()).ok).toBe(false);
    当(负责人);
    expect((await 录()).ok).toBe(false);
  });

  it("金额、日期、币种、备注都挡；录了留记录；列表新的在前、带录入人", async () => {
    expect(await 录(0)).toEqual({ ok: false, error: "投入金额要大于 0" });
    expect(await 录(-5)).toEqual({ ok: false, error: "投入金额要大于 0" });
    expect(await 录(Number.NaN)).toEqual({ ok: false, error: "投入金额要大于 0" });
    expect(await 录(1e12)).toEqual({ ok: false, error: "投入金额太大了，检查一下位数" });
    expect(await 录(1, { date: "乱写" })).toEqual({ ok: false, error: "请选投入日期" });
    expect(await 录(1, { currency: "XXX" })).toEqual({ ok: false, error: "币种不对" });
    expect(await 录(1, { remark: "字".repeat(201) })).toEqual({ ok: false, error: "备注最多 200 个字" });
    expect(await 录(1, { channelId: "没有这个" })).toMatchObject({ ok: false, error: expect.stringMatching(/不在了/) });
    expect(await prisma.entChannelInvest.count()).toBe(0);

    await 录(100.456, { date: "2015-10-01" });
    await 录(200, { date: "2015-10-15", remark: "  " });
    const 看 = await listChannelInvests(渠道);
    if (!看.ok) throw new Error(看.error);
    expect(看.能录).toBe(true);
    expect(看.rows.map((r) => [r.amount, r.remark, r.userName])).toEqual([[200, null, "老板"], [100.46, "十月投流", "老板"]]);
    const 记 = await prisma.auditLog.findMany({ where: { entity: "Channel", entityId: 渠道 }, select: { summary: true } });
    expect(记.map((x) => x.summary)).toEqual(expect.arrayContaining(["给渠道「抖音|官方号」录入投入 CNY 200"]));
  });

  it("类型不选、老数据都算消耗；传别的值拒、不写库", async () => {
    expect((await 录(100)).ok).toBe(true);
    // 老数据：建行时没给 kind，库里默认就是消耗
    await prisma.entChannelInvest.create({ data: { channelId: 渠道, amount: 50, date: 北京时刻("2015-10-20 00:00"), userId: 老板 } });
    for (const kind of ["退款", ""]) expect(await 录(1, { kind })).toEqual({ ok: false, error: "投入类型只能是消耗或充值" });
    const 看 = await listChannelInvests(渠道);
    if (!看.ok) throw new Error(看.error);
    expect(看.rows.map((r) => r.kind)).toEqual(["消耗", "消耗"]);
    const 统 = (await 读渠道统计([{ id: 渠道, createdAt: 北京时刻("2015-10-01 00:00"), endDate: null }], 北京时刻("2015-10-29 12:00")))[渠道];
    expect(统.当前投入).toEqual([{ 币种: "CNY", 合计: 150 }]);
  });

  it("选充值：不进当前投入和产出比，余额算得到，明细带「充值」", async () => {
    await 录(400, { kind: "消耗" });
    await 录(1000, { kind: "充值" });
    const 客户 = await prisma.customer.create({ data: { name: "客户甲", phone: "13900000001", salesOwnerId: 销售, channelId: 渠道 } });
    await prisma.project.create({ data: { customerId: 客户.id, name: "单子", phase: "订单", amount: 1000, currency: "CNY", ownerId: 销售, creatorId: 销售 } });
    const 统 = (await 读渠道统计([{ id: 渠道, createdAt: 北京时刻("2015-10-01 00:00"), endDate: null }], 北京时刻("2015-10-29 12:00")))[渠道];
    expect(统).toMatchObject({ 当前投入: [{ 币种: "CNY", 合计: 400 }], 产出比: 2.5 });
    expect(渠道余额(await prisma.entChannelInvest.findMany({ where: { channelId: 渠道 } }))).toEqual([{ 币种: "CNY", 合计: 600 }]);
    const 看 = await listChannelInvests(渠道);
    if (!看.ok) throw new Error(看.error);
    expect(看.rows.map((r) => [r.amount, r.kind]).sort()).toEqual([[1000, "充值"], [400, "消耗"]].sort());
  });

  it("删投入：按同样的人挡；删了留记录", async () => {
    const id = ((await 录(100)) as { id: string }).id;
    当(销售);
    expect((await deleteChannelInvest(id)).ok).toBe(false);
    当(负责人);
    expect((await deleteChannelInvest(id)).ok).toBe(false);
    当(市场经理);
    expect(await deleteChannelInvest(id)).toEqual({ ok: true });
    expect(await deleteChannelInvest(id)).toMatchObject({ ok: false, error: expect.stringMatching(/不在了/) });
    expect(await prisma.auditLog.count({ where: { summary: { startsWith: "删除渠道「抖音|官方号」的一笔投入" } } })).toBe(1);
  });

  it("录了投入的渠道不能删；投入删光才能删", async () => {
    const id = ((await 录(100)) as { id: string }).id;
    expect(await deleteChannel(渠道)).toEqual({ ok: false, error: "该渠道已录了 1 笔投入，不能删除。如需停用请点「停用」" });
    await deleteChannelInvest(id);
    expect(await deleteChannel(渠道)).toEqual({ ok: true });
  });

  it("项目来源挂在这个渠道上的不能删（11-03 A1-1）：客户来源是别的渠道也要数到，不然项目来源被悄悄清空", async () => {
    const 别的 = (await prisma.channel.create({ data: { name: "小红书|店铺", channelOwnerId: 负责人 } })).id;
    const 客户 = await prisma.customer.create({ data: { name: "客户甲", phone: "13800000001", salesOwnerId: 销售, channelId: 别的 } });
    const p = await prisma.project.create({ data: { customerId: 客户.id, name: "单子", phase: "订单", ownerId: 销售, creatorId: 销售, channelId: 渠道 } });
    当(市场经理);
    expect(await deleteChannel(渠道)).toEqual({ ok: false, error: "该渠道是 1 个项目的项目来源，不能删除。如需停用请点「停用」" });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).channelId).toBe(渠道);
    await prisma.project.update({ where: { id: p.id }, data: { channelId: null } });
    expect(await deleteChannel(渠道)).toEqual({ ok: true });
  });

  it("读渠道统计：项目按客户的渠道归，投入合计、产出比跟着算", async () => {
    await 录(400);
    const 客户 = await prisma.customer.create({ data: { name: "客户甲", phone: "13800000001", salesOwnerId: 销售, channelId: 渠道 } });
    await prisma.project.create({ data: { customerId: 客户.id, name: "单子", phase: "订单", amount: 1000, currency: "CNY", ownerId: 销售, creatorId: 销售 } });
    await prisma.project.create({ data: { customerId: 客户.id, name: "线索一", phase: "线索", ownerId: 销售, creatorId: 销售 } });
    const 统 = (await 读渠道统计([{ id: 渠道, createdAt: 北京时刻("2015-10-01 00:00"), endDate: null }], 北京时刻("2015-10-29 12:00")))[渠道];
    expect(统).toMatchObject({ 关联线索: 1, 关联订单: 1, 关联项目: 2, 累计成交: [{ 币种: "CNY", 合计: 1000 }], 当前投入: [{ 币种: "CNY", 合计: 400 }], 产出比: 2.5, 累计运营天数: 28 });
  });
});
