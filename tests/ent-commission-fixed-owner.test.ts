// T-1291：提成固定以后换负责人，负责人那一份仍归固定时的负责人
import { 去编号 } from "./helpers/strip-ids";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 读组织 } from "@/lib/enterprise/org";
import { invalidateSettingsCache } from "@/lib/settings";
import { 固定实际提成, 存提成分配, 读项目提成 } from "@/packs/finance/lib/commission-db";
import { 清固定列 } from "@/packs/finance/lib/commission-tiers-db";
import { 更正实际提成 } from "@/packs/finance/lib/commission-db";
import { 离职放进公海 } from "@/lib/project/offboard-move";
import dayjs from "dayjs";
import { 打不开的本人提成 } from "@/packs/finance/lib/agent/commission-own-fixed";
import { 钱表收到项目 } from "@/packs/finance/lib/agent/commission-unfixed";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { setSetting } from "@/lib/settings";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 写能力开关 } from "@/lib/capability-store";
import { 金额 as 金额格式 } from "@/lib/currency";
import { 项目结算可见 } from "../src/app/(app)/customers/[id]/history-data";

// 固定时钟（某个周三北京 10:00；只假 Date，定时器照走）
vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(1_949_767_200_000);

const model = vi.hoisted(() => ({ calls: [] as { name: string; args: unknown }[] }));
vi.mock("@/lib/llm", () => ({
  buildSystemPrompt: () => "只基于数据回答",
  chatMessagesJSON: async () => ({ final: true }),
  chatTools: async () => {
    const next = model.calls.shift();
    return { text: "", toolCalls: next ? [{ id: "c", function: { name: next.name, arguments: JSON.stringify(next.args) } }] : [] };
  },
  chatTextStream: async (_m: unknown, _o: unknown, token: (t: string) => void) => { token("模型自己的话。"); return "模型自己的话。"; },
}));
const mocks = vi.hoisted(() => ({ user: { id: "", name: "甲", email: "a@t", role: "ADMIN" }, 开: true }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getSessionUser: async () => mocks.user }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const 时 = new Date(Date.now() - 3_600_000);
let 老板 = "", 原 = "", 新 = "", 员 = "", 项目id = "";
const 名 = (uid: string) => ({ [老板]: "老板", [原]: "原", [新]: "新", [员]: "员" })[uid] ?? "已不在的成员";
const 人 = (id: string) => ({ id, name: "x", email: "x@t", role: id === 老板 ? "ADMIN" : "SALES" });
const 卡 = async (uid: string) => {
  const p = await prisma.project.findUniqueOrThrow({ where: { id: 项目id } });
  const 在组 = (await prisma.projectMember.findMany({ where: { projectId: 项目id, inviteStatus: "JOINED" } })).map((m) => m.userId);
  return 读项目提成(人(uid), p, 在组, await 读组织(), 名, prisma);
};
const 份 = async () => (await 卡(老板))!.每人.map((x) => [x.name, x.金额]);
const 固定 = () => prisma.$transaction((tx) => 固定实际提成(tx, 项目id, 时));
const 转给 = (ownerId: string, pooledAt: Date | null = null) => prisma.project.update({ where: { id: 项目id }, data: { ownerId, pooledAt } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const 建 = async (name: string, role = "SALES") => (await prisma.user.create({ data: { email: name, name, title: "", role, password: "x" } })).id;
  老板 = await 建("老板", "ADMIN"); 原 = await 建("原"); 新 = await 建("新"); 员 = await 建("员");
  await prisma.entMember.createMany({ data: [{ userId: 老板, bizRole: "director" }, { userId: 原, bizRole: "sales" }, { userId: 新, bizRole: "sales" }, { userId: 员, bizRole: "sales" }] });
  mocks.user = 人(老板);
  const c = await prisma.customer.create({ data: { name: "客户", phone: "13800000001", salesOwnerId: 原 } });
  项目id = (await prisma.project.create({ data: { name: "一期", customerId: c.id, ownerId: 原, creatorId: 原, phase: "订单", node: "首款支付", amount: 120000 } })).id;
  await prisma.projectMember.create({ data: { projectId: 项目id, userId: 员, inviteStatus: "JOINED" } });
  await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 100000 } });
  await prisma.entCommissionSplit.create({ data: { projectId: 项目id, userId: 员, percent: 25, setById: 原 } });
});
// 开关有进程内缓存，清库清不掉：开过的逐个关回去，后面的用例才固定得了
afterEach(async () => {
  for (const k of ["finance-mgmt", "settle-pick", "settle-base-off"] as const) await 写能力开关(k, false);
  vi.unstubAllEnvs();
});

describe("固定后换负责人", () => {
  it("固定时记下负责人；转走后那份仍在原负责人名下，别人的不变；转回不重复", async () => {
    expect(await 固定()).toBe(true);
    expect((await prisma.entCommission.findUniqueOrThrow({ where: { projectId: 项目id } })).fixedOwnerId).toBe(原);
    await 转给(新);
    expect(await 份()).toEqual([["原", 6000], ["员", 2000]]);
    await 转给(原);
    expect((await 卡(老板))!.每人.map((x) => [x.userId, x.金额])).toEqual([[原, 6000], [员, 2000]]);
  });
  it("没固定就转走：随新负责人", async () => {
    await 转给(新);
    expect((await 卡(老板))!.每人[0].userId).toBe(新);
  });
  it("进公海再被人领走仍归原负责人；停用了标「已停用」、金额不掉", async () => {
    await 固定();
    await 转给(原, 时);
    await 转给(新);
    await prisma.user.update({ where: { id: 原 }, data: { active: false } });
    expect((await 份())[0]).toEqual(["原（已停用）", 6000]);
  });
  it("重算：清掉固定值一并清记下的人，再固定记当时的负责人", async () => {
    await 固定();
    await prisma.entCommission.update({ where: { projectId: 项目id }, data: 清固定列 });
    await 转给(新);
    await 固定();
    expect((await 卡(老板))!.每人[0].userId).toBe(新);
  });
  it("原负责人不在项目里了也看得到自己那份；新负责人照现有规矩看得到", async () => {
    await 固定();
    await 转给(新);
    expect((await 卡(原))!.每人[0]).toMatchObject({ userId: 原, 金额: 6000 });
    expect(await 卡(新)).not.toBeNull();
  });
  it("分配：换人后新负责人不能动原负责人那份，总管理能改、原负责人不能填进分配", async () => {
    await 固定();
    await 转给(新);
    expect((await 卡(新))!.能改).toBe(false);
    mocks.user = 人(新);
    expect(await 存提成分配(人(新), 项目id, { [员]: 90 })).toMatchObject({ ok: false, error: expect.stringContaining("负责人换过，分配请总管理改") });
    expect(await 存提成分配(人(老板), 项目id, { [原]: 10 })).toMatchObject({ ok: false });
    mocks.user = 人(老板);
    expect(await 存提成分配(人(老板), 项目id, { [员]: 50 })).toMatchObject({ ok: true, ownerId: 原 });
  });
  // 订单阶段的项目页面上退不进公海；这里走停用交接「放进公海」那个真实动作，同样清组员
  it("进公海清掉组员：组员那份还在，不并回负责人", async () => {
    await 固定();
    await prisma.$transaction((tx) => 离职放进公海(tx, { 进公海客户: [], 进公海项目: [项目id] } as never, 老板));
    expect(await prisma.projectMember.count({ where: { projectId: 项目id } })).toBe(0);
    expect((await 卡(老板))!.每人.map((x) => [x.name, x.金额])).toEqual([["原", 6000], ["员", 2000]]);
  });
  it("撤销确认再固定：按新的分配存", async () => {
    await 固定();
    await prisma.entCommission.update({ where: { projectId: 项目id }, data: 清固定列 });
    await prisma.entCommissionSplit.updateMany({ where: { projectId: 项目id }, data: { percent: 50 } });
    await 固定();
    expect(await 份()).toEqual([["原", 4000], ["员", 4000]]);
  });
  it("总管理改分配：退组的人还能改，快照跟着改、合计不变；更正合计后按快照比例分", async () => {
    await 固定();
    await 转给(新);
    await prisma.projectMember.deleteMany({ where: { projectId: 项目id } });
    expect((await 卡(老板))!).toMatchObject({ 分配: { [员]: 25 }, 组员: [{ userId: 员 }] });
    expect(await 存提成分配(人(老板), 项目id, { [员]: 40 })).toMatchObject({ ok: true, 前: { [员]: 25 }, 后: { [员]: 40 } });
    expect(await 份()).toEqual([["原", 4800], ["员", 3200]]);
    await prisma.entMember.update({ where: { userId: 老板 }, data: { bizRole: "director" } });
    expect(await 更正实际提成(人(老板), 项目id, 10000, "核对")).toMatchObject({ ok: true });
    expect(await 份()).toEqual([["原", 6000], ["员", 4000]]);
    const 快 = JSON.parse((await prisma.entCommission.findUniqueOrThrow({ where: { projectId: 项目id } })).fixedShares!);
    expect(快.map((x: { 金额: number }) => x.金额)).toEqual([6000, 4000]);
  });
  it("老单没快照：照现在的分配和组员算", async () => {
    await 固定();
    await prisma.entCommission.update({ where: { projectId: 项目id }, data: { fixedShares: null } });
    await prisma.projectMember.deleteMany({ where: { projectId: 项目id } });
    expect(await 份()).toEqual([["原", 8000]]);
  });
  it("X³：原负责人打不开项目时只拿到项目名、固定时间、本人金额；别人拿不到，项目本身仍看不到", async () => {
    await setSetting(规则.按组织看客户.key, true);
    invalidateSettingsCache();
    await 固定();
    await 转给(新);
    await prisma.projectMember.deleteMany({ where: { projectId: 项目id } });
    const 问 = (uid: string) => { 忘掉企业版范围(); return 以谁的身份(uid, async () => { const 圈 = await 钱表收到项目(uid, true); return { 圈, 本人: await 打不开的本人提成(uid, 圈.看得到提成, { where: {}, 有关联: false }) }; }); };
    const r = await 问(原);
    expect(r.圈.看得到提成).toEqual([]);
    expect(r.本人!.项目).toEqual([{ 项目: "一期", 固定时间: expect.any(String), 本人提成: expect.stringMatching(/6,?000/) }]);
    expect(去编号(r.本人)).not.toMatch(/客户|138|100000|2,?000/);
    expect((await 问(员)).本人!.项目).toEqual([expect.objectContaining({ 本人提成: expect.stringMatching(/2,?000/) })]);
    expect((await 问(新)).本人).toBeNull();
    // 走真实的查数工具：本人那段带得出来，结果行里没有这个项目
    忘掉企业版范围();
    const 答 = await 以谁的身份(原, () => TOOLS.find((t) => t.name === "query_records")!.run({ 表: "提成" }, { userId: 原, userName: "原", b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [] } as never)) as { data: { 结果?: unknown[]; 本人已固定提成?: { 项目: unknown[] } } };
    expect(答.data.结果 ?? []).toEqual([]);
    expect(答.data.本人已固定提成!.项目).toHaveLength(1);
  });
});

const 打不开问 = async (uid: string) => {
  await setSetting(规则.按组织看客户.key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
  return 以谁的身份(uid, async () => 打不开的本人提成(uid, (await 钱表收到项目(uid, true)).看得到提成, { where: {}, 有关联: false }));
};
const 走人 = () => prisma.projectMember.deleteMany({ where: { projectId: 项目id } });

describe("本人已固定提成的币种", () => {
  it.each([false, true])("人民币项目、美元合同（财务管理开 = %s）：X³ 和提成卡都写美元", async (开) => {
    await 写能力开关("finance-mgmt", 开);
    await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: 120000, contractCurrency: "USD", ...(开 ? { settleAmount: 120000, settleCurrency: "USD", settleStatus: "已确认" } : {}) } });
    await prisma.entCommission.update({ where: { projectId: 项目id }, data: { basePriceCurrency: "USD" } });
    expect(await 固定()).toBe(true);
    await 转给(新);
    await 走人();
    expect((await 卡(老板))!.币种).toBe("USD");
    expect((await 打不开问(原))!.项目[0].本人提成).toBe(金额格式(6000, "USD"));
  });
});

describe("原负责人是渠道运营、又是建档人", () => {
  it("只因建档看得到的项目也列本人那一条，不带客户、底价、别人金额", async () => {
    await prisma.entMember.update({ where: { userId: 原 }, data: { bizRole: "channel_ops" } });
    await 固定();
    await 转给(新);
    await 走人();
    const r = await 打不开问(原);
    expect(r!.项目).toEqual([{ 项目: "一期", 固定时间: expect.any(String), 本人提成: 金额格式(6000, "CNY") }]);
    expect(去编号(r)).not.toMatch(/客户|138|100000|2,?000/);
  });
});

describe("组员问自己那一行", () => {
  it("退组后打不开项目：只列本人那份；还在组里能打开的不重复列", async () => {
    await 固定();
    await 转给(新);
    expect((await 打不开问(员))!.项目).toEqual([]); // 还在组里：只在「看得到的」那段
    await 走人();
    const r = await 打不开问(员);
    expect(r!.项目).toEqual([{ 项目: "一期", 固定时间: expect.any(String), 本人提成: 金额格式(2000, "CNY") }]);
    expect(去编号(r)).not.toMatch(/客户|138|100000|6,?000|8,?000/);
  });
});

describe("隐藏结算底价：项目历史和提成卡认同一个负责人", () => {
  const 开藏底价 = async () => { for (const k of ["finance-mgmt", "settle-pick", "settle-base-off"] as const) await 写能力开关(k, true); };
  const 历史底价 = (uid: string) => { 忘掉企业版范围(); return 以谁的身份(uid, async () => (await 项目结算可见(人(uid) as never, 项目id)).底价); };
  beforeEach(async () => {
    await 开藏底价();
    await prisma.project.update({ where: { id: 项目id }, data: { creatorId: 老板, settleAmount: 120000, settleCurrency: "CNY", settleStatus: "已确认" } });
  });
  it("固定后换人：固定时的负责人看得到，新负责人看不到", async () => {
    expect(await 固定()).toBe(true);
    await 转给(新);
    await prisma.projectMember.create({ data: { projectId: 项目id, userId: 原, inviteStatus: "JOINED" } });
    expect((await 卡(原))!.项目底价).toBe(100000);
    expect(await 历史底价(原)).toBe(true);
    expect((await 卡(新))!.项目底价).toBeNull();
    expect(await 历史底价(新)).toBe(false);
  });
  it("没固定的照旧认现负责人", async () => {
    await 转给(新);
    expect(await 历史底价(新)).toBe(true);
  });
});

describe("提成卡认得出换过负责人", () => {
  it("固定后换人才带记号；没换过、没固定的不带", async () => {
    expect((await 卡(老板))!.换过负责人).toBeUndefined();
    expect(await 固定()).toBe(true);
    expect((await 卡(老板))!.换过负责人).toBeUndefined();
    await 转给(新);
    expect((await 卡(老板))!.换过负责人).toBe(true);
  });
});

describe("提成分配表", () => {
  it("固定快照之外的分配行不出", async () => {
    expect(await 固定()).toBe(true);
    await prisma.entCommissionSplit.create({ data: { projectId: 项目id, userId: 新, percent: 10, setById: 老板 } });
    忘掉企业版范围();
    const 答 = await 以谁的身份(老板, () => TOOLS.find((t) => t.name === "query_records")!.run({ 表: "提成分配" }, { userId: 老板, userName: "老板", b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [] } as never)) as { data: { 结果?: unknown[] } };
    expect(答.data.结果).toHaveLength(1);
  });
});

describe("本人提成由程序算好、分币种合计（T-1415）", () => {
  const 查 = async (uid: string, args: Record<string, unknown> = { 表: "提成" }) => {
    await setSetting(规则.按组织看客户.key, true);
    invalidateSettingsCache();
    忘掉企业版范围();
    return (await 以谁的身份(uid, () => TOOLS.find((t) => t.name === "query_records")!.run(args, { userId: uid, userName: "x", b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [] } as never))) as { data: { 总数: number; 结果?: Record<string, unknown>[]; 本人已固定提成?: import("@/lib/pack-slots").本人提成说明 } };
  };
  // 第二单：美元
  const 两单 = async () => {
    await 固定();
    const 一 = await prisma.project.findUniqueOrThrow({ where: { id: 项目id } });
    const 二 = (await prisma.project.create({ data: { name: "二期", customerId: 一.customerId, ownerId: 原, creatorId: 原, phase: "订单", node: "首款支付", amount: 120000, contractAmount: 120000, contractCurrency: "USD" } })).id;
    await prisma.projectMember.create({ data: { projectId: 二, userId: 员, inviteStatus: "JOINED" } });
    await prisma.entCommission.create({ data: { projectId: 二, basePrice: 100000, basePriceCurrency: "USD" } });
    await prisma.entCommissionSplit.create({ data: { projectId: 二, userId: 员, percent: 25, setById: 原 } });
    await prisma.$transaction((tx) => 固定实际提成(tx, 二, 时));
    return 二;
  };
  const 元 = 金额格式(2000, "CNY"), 美 = 金额格式(2000, "USD");

  it("在组组员：看得到的两单各带币种，合计分开不相加；提成总额带币种", async () => {
    const 二 = await 两单();
    const r = await 查(员);
    const 段 = r.data.本人已固定提成!;
    expect(段.项目).toEqual([]);
    expect(段.看得到的!.项目.map((x) => [x.项目, x.本人提成]).sort()).toEqual([["一期", 元], ["二期", 美]].sort());
    expect(段.看得到的!.本人合计!.split("、").sort()).toEqual([元, 美].sort());
    expect(r.data.结果!.map((x) => x["提成总额币种"]).sort()).toEqual(["CNY", "USD"]);
    // 跟着筛选走：只查二期
    const 筛 = await 查(员, { 表: "提成", 关联: { 路径: "提成.项目", 条件: [{ 字段: "项目名称", 运算: "包含", 值: "二期" }] } });
    expect(筛.data.本人已固定提成!.看得到的).toEqual({ 项目: [{ 项目: "二期", 本人提成: 美 }], 本人合计: 美 });
    expect(二).toBeTruthy();
  });

  it("移出的组员：0 行也带得出两单、两种币的合计", async () => {
    await 两单();
    await prisma.project.updateMany({ data: { ownerId: 新 } });
    await prisma.projectMember.deleteMany();
    const r = await 查(员);
    expect(r.data.总数).toBe(0);
    expect(r.data.本人已固定提成!.项目).toHaveLength(2);
    expect(r.data.本人已固定提成!.本人合计!.split("、").sort()).toEqual([元, 美].sort());
    expect(r.data.本人已固定提成!.看得到的).toBeUndefined();
  });

  it("负责人：本人 = 总额减分出去的；总管理看别人的单不冒充本人", async () => {
    await 两单();
    expect((await 查(原)).data.本人已固定提成!.看得到的!.项目.map((x) => x.本人提成).sort()).toEqual([金额格式(6000, "CNY"), 金额格式(6000, "USD")].sort());
    expect((await 查(老板)).data.本人已固定提成).toBeUndefined();
  });

  const 单们 = (r: Awaited<ReturnType<typeof 查>>) => (r.data.本人已固定提成?.看得到的?.项目 ?? []).map((x) => x.项目).sort();
  const 条 = (字段: string, 运算: string, 值: string) => [{ 字段, 运算, 值 }];
  const 项目叫 = (值: string) => ({ 路径: "提成.项目", 条件: 条("项目名称", "包含", 值) });

  it("按本人查：负责人查分配表成员＝自己、组员查提成归属人＝自己，2 单都在", async () => {
    await 两单();
    expect(单们(await 查(原, { 表: "提成分配", 条件: 条("成员", "等于", "原") }))).toEqual(["一期", "二期"]);
    expect(单们(await 查(员, { 表: "提成", 条件: 条("提成归属人", "等于", "员") }))).toEqual(["一期", "二期"]);
  });

  it("负责人没分给别人：分配表一行没有，本人那单照样在", async () => {
    await prisma.entCommissionSplit.deleteMany();
    await 固定();
    const r = await 查(原, { 表: "提成分配" });
    expect(r.data.总数).toBe(0);
    expect(单们(r)).toEqual(["一期"]);
  });

  it("既当负责人又当组员：两张表合计一样，两种币分开", async () => {
    await prisma.entCommissionSplit.deleteMany(); // 一期没有分配行：提成分配表出不来这单，本人段照样得有
    await 固定();
    const 一 = await prisma.project.findUniqueOrThrow({ where: { id: 项目id } });
    const 二 = (await prisma.project.create({ data: { name: "二期", customerId: 一.customerId, ownerId: 新, creatorId: 新, phase: "订单", node: "首款支付", amount: 120000, contractAmount: 120000, contractCurrency: "USD" } })).id;
    await prisma.projectMember.create({ data: { projectId: 二, userId: 原, inviteStatus: "JOINED" } });
    await prisma.entCommission.create({ data: { projectId: 二, basePrice: 100000, basePriceCurrency: "USD" } });
    await prisma.entCommissionSplit.create({ data: { projectId: 二, userId: 原, percent: 25, setById: 新 } });
    await prisma.$transaction((tx) => 固定实际提成(tx, 二, 时));
    const 合 = async (表: string) => (await 查(原, { 表 })).data.本人已固定提成!.看得到的!.本人合计!.split("、").sort();
    expect(await 合("提成")).toEqual([金额格式(8000, "CNY"), 美].sort());
    expect(await 合("提成分配")).toEqual(await 合("提成"));
  });

  it("筛别人：不给本人段", async () => {
    await 两单();
    expect((await 查(原, { 表: "提成分配", 条件: 条("成员", "等于", "员") })).data.本人已固定提成).toBeUndefined();
    expect((await 查(老板, { 表: "提成", 条件: 条("提成归属人", "等于", "原") })).data.本人已固定提成).toBeUndefined();
  });

  it("比例条件不套到本人段，说明写清", async () => {
    await 两单();
    const r = await 查(原, { 表: "提成分配", 条件: 条("分配比例", "大于", "90") });
    expect(单们(r)).toEqual(["一期", "二期"]);
    expect(r.data.本人已固定提成!.说明).toContain("没按它们筛");
  });

  it("移出的组员：按固定时间、按项目查空就不给；时间对得上照给", async () => {
    await 两单();
    await prisma.project.updateMany({ data: { ownerId: 新 } });
    await prisma.projectMember.deleteMany();
    const 上月 = dayjs().subtract(1, "month").format("YYYY-MM-DD");
    expect((await 查(员, { 表: "提成", 条件: 条("定格时间", "不晚于", 上月) })).data.本人已固定提成).toBeUndefined();
    expect((await 查(员, { 表: "提成", 条件: 条("定格时间", "不早于", 上月) })).data.本人已固定提成!.项目).toHaveLength(2);
    expect((await 查(员, { 表: "提成", 关联: 项目叫("二期") })).data.本人已固定提成).toBeUndefined();
  });

  const 整轮答 = async (args: Record<string, unknown>) => {
    model.calls = [{ name: "query_records", args }];
    忘掉企业版范围();
    const { runAgent } = await import("@/lib/agent/run");
    return (await 以谁的身份(员, () => runAgent({ question: "我的提成有哪些", 原话: "我的提成有哪些", user: { id: 员, name: "员" }, b: { ...DEFAULT_BUSINESS, projectMode: true } } as never, {} as never))).text;
  };
  it("整轮回答：移出的组员泛问不被「未找到」盖掉；点名查项目照旧答未找到", async () => {
    await 两单();
    await prisma.project.updateMany({ data: { ownerId: 新 } });
    await prisma.projectMember.deleteMany();
    expect(await 整轮答({ 表: "提成" })).not.toContain("未找到匹配记录");
    expect(await 整轮答({ 表: "提成", 关联: 项目叫("编造不存在") })).toContain("未找到匹配记录");
  });

  it.each(["提成", "提成分配"])("移出的组员：按更新时间查（%s）按定格时间收，筛空照旧答未找到", async (表) => {
    await 两单();
    await prisma.project.updateMany({ data: { ownerId: 新 } });
    await prisma.projectMember.deleteMany();
    const 上月 = dayjs().subtract(1, "month").format("YYYY-MM-DD");
    const 空 = { 表, 条件: 条("更新时间", "不晚于", 上月) };
    expect((await 查(员, 空)).data.本人已固定提成).toBeUndefined();
    expect(await 整轮答(空)).toContain("未找到匹配记录");
    expect((await 查(员, { 表, 条件: 条("更新时间", "不早于", 上月) })).data.本人已固定提成!.项目).toHaveLength(2);
    // 两个时间都带：都收
    expect((await 查(员, { 表, 条件: [...条("定格时间", "不早于", 上月), ...条("更新时间", "不晚于", 上月)] })).data.本人已固定提成).toBeUndefined();
  });
});

it("底价币：和这张卡写的币种一样就不带，不一样才带出底价自己的币种（T-1620）", async () => {
  const 改底 = (basePriceCurrency: string | null) => prisma.entCommission.update({ where: { projectId: 项目id }, data: { basePriceCurrency } });
  for (const [记, 要] of [["CNY", undefined], [null, undefined], ["USD", "USD"]] as const) {
    await 改底(记);
    const 看 = (await 卡(老板))!;
    expect({ 币种: 看.币种, 底价: 看.项目底价, 底价币: 看.底价币 }, String(记)).toEqual({ 币种: "CNY", 底价: 100000, 底价币: 要 });
  }
});
