/**
 * T-0699 用例 10：X³ 查按公式提成的提成——谁看得到和提成卡一把尺；切换视图、「每人选」关着不给数；算不出说缺什么；公式、快照、各项的值任何时候不给。
 * 另查日志：操作日志、服务端报错里不带个人比例和单笔金额。数据都是编的，时间用注入的固定时钟（基 + 分钟）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null }, 视图: false }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/view-as", async (原) => ({ ...(await 原<object>()), 视图外部拒: async () => (mocks.视图 ? { ok: false, error: "切换视图里不给" } : null) }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 可标已开票键, 权限组织 } from "@/lib/enterprise/org";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 确认结算 } from "@/packs/finance/lib/settle-write";
import { 遮日志底价 } from "@/packs/finance/lib/base-price-log-mask";
import { TOOLS } from "@/lib/agent/tools";
import { 认字段, 查询表 } from "@/lib/agent/query";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 读项目提成 } from "@/packs/finance/lib/commission-db";
import { ProjectCommissionCard } from "@/packs/finance/ui/projects/id/ProjectCommission";
import { 存提成公式 } from "@/packs/finance/lib/commission-formula-db";
import { 读操作日志 } from "@/lib/enterprise/log-read";
import { 公式没固定找谁话, 公式补齐了话, 没固定原因 } from "@/lib/project/settle-words";
import { 服务端出错行 } from "@/lib/telemetry/server";
import type { 公式, 公式项id } from "@/packs/finance/lib/commission-formula";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 财务: 人, 销管: 人, 甲: 人, 乙: 人;
let pid = "", 客户id = "", 费 = "", 密费 = "";
const 时 = (分: number) => new Date(1_700_013_600_000 + 分 * 60_000); // 固定基准毫秒，不代表哪一天
const 比例键 = "entCommissionRatesByUser", 公式键 = "entCommissionFormulaByUser";
const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 写 = async (key: string, v: unknown) => {
  const value = JSON.stringify(v);
  await prisma.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
  invalidateSettingsCache();
};
const 行 = (id = pid) => prisma.entCommission.findUniqueOrThrow({ where: { projectId: id } });
const 项 = (id = pid) => prisma.project.findUniqueOrThrow({ where: { id } });
const 改项 = (data: Record<string, unknown>) => prisma.project.update({ where: { id: pid }, data });
const 确认 = async (分 = 1) => { const p = await 项(), c = await prisma.entCommission.findUnique({ where: { projectId: pid } }); return 以(财务, () => 确认结算(财务, pid, { 结算金额: p.settleAmount!, 币种: p.settleCurrency!, 底价: c?.basePrice ?? null }, 时(分))); };

type 简 = [比例: number, ...项们: string[]];
/** 「-居间费」= 减；不带号 = 加 */
const 式 = (行们: 简[], 下限: number | null = null, 上限: number | null = null): 公式 => ({
  行: 行们.map(([比例, ...们]) => ({ 比例, 项们: 们.map((x) => (x.startsWith("-") ? { 项: x.slice(1) as 公式项id, 号: "-" as const } : { 项: x as 公式项id, 号: "+" as const })) })), 下限, 上限,
});
const 底加溢 = () => 式([[2, "底价"], [30, "结算金额", "-底价", "-居间费"]]);
const 选公式 = async (f: 公式, 别: Record<string, unknown> = {}, 版本 = 1) => { await 写(比例键, { [甲.id]: { 口径: "公式", ...别 } }); await 写(公式键, { [甲.id]: { 版本, ...f } }); };

const 原财务 = [...开票列表财务];
beforeEach(async () => {
  mocks.视图 = false;
  await resetDb();
  invalidateSettingsCache(); 清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  财务 = await 造人("fin", "测试财务", "SALES", "admin");
  销管 = await 造人("mgr", "测试销管", "SALES", "sales_mgr");
  甲 = await 造人("s1", "测试甲", "SALES", "sales");
  乙 = await 造人("s2", "测试乙", "SALES", "sales");
  await prisma.entMember.update({ where: { userId: 甲.id }, data: { managerId: 销管.id } });
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 甲.id } })).id;
  pid = (await prisma.project.create({ data: { name: "编造订单一", customerId: 客户id, ownerId: 甲.id, creatorId: 甲.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY", contractAmount: 100000, contractCurrency: "CNY", brokerFee: 5000, settleAmount: 100000, settleCurrency: "CNY", settleStatus: "待确认" } })).id;
  await prisma.projectMember.create({ data: { projectId: pid, userId: 乙.id, inviteStatus: "JOINED" } });
  await prisma.entCommission.create({ data: { projectId: pid, basePrice: 70000, basePriceCurrency: "CNY", updatedById: 甲.id } });
  费 = (await prisma.entCustomFeeField.create({ data: { name: "编造运费", fillRoles: "[\"sales\"]" } })).id;
  密费 = (await prisma.entCustomFeeField.create({ data: { name: "编造密费", fillRoles: "[\"director\"]", viewRoles: "[\"director\"]" } })).id;
  await 写能力开关("finance-mgmt", true);
  await 写能力开关("settle-pick", true);
  invalidateSettingsCache(); 忘掉企业版范围();
});
afterEach(() => {
  开票列表财务.clear(); for (const id of 原财务) 开票列表财务.add(id);
  vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存();
});


type 说明 = { 说明: string; 按原因: Record<string, number>; 项目: { 项目: string; 原因: string }[] };
type 答 = { summary: string; data: { error?: string; 总数?: number; 结果?: Record<string, unknown>[]; 提成没算出来的项目?: 说明 } };
const 问 = (u: 人, args: Record<string, unknown> = {}) => { 忘掉企业版范围(); return 以(u, () => TOOLS.find((t) => t.name === "query_records")!.run({ 表: "提成", ...args }, { userId: u.id, userName: u.name, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [] } as never)) as Promise<答>; };
const 原因 = (r: 答) => r.data.提成没算出来的项目?.项目.find((x) => x.项目 === "编造订单一")?.原因 ?? "";
const 卡 = async (u: 人) => { const p = await 项(); return 以(u, async () => 读项目提成(u, p, [乙.id], await 权限组织(), () => "", prisma)); };
/** 快照、公式里才有的：费用项名字、比例、每项的值、每行的数 */
const 只在公式里 = /编造运费|编造密费|37\.51|8123|fixedFormula|行金额|夹前合计|项们/;
const 隐 = (开: boolean) => 写能力开关("settle-base-off", 开 ? true : undefined);

describe("已固定的：看不看得到、给什么和提成卡一样", () => {
  beforeEach(async () => {
    await prisma.entProjectFeeValue.create({ data: { fieldId: 费, projectId: pid, amount: 8123, currency: "CNY" } });
    await 选公式(式([[37.51, "结算金额", "-底价", `-费用:${费}`]]));
    expect(await 确认()).toMatchObject({ ok: true, 固定了提成: true });
  });
  it("看得到提成卡的人给合计；看不到的一行不出；公式、快照、各项的值谁都不给", async () => {
    const 丙 = await 造人("s3", "测试丙", "SALES", "sales");
    for (const u of [管, 财务, 甲, 乙, 销管, 丙]) {
      const t = await 卡(u), r = await 问(u);
      expect(r.data.总数 ?? 0, u.name).toBe(t ? 1 : 0);
      if (t) expect(JSON.stringify(r.data.结果), u.name).toContain(String(t.公式!.实际!.合计));
      else expect(JSON.stringify(r), u.name).not.toContain("编造订单一");
      expect(JSON.stringify(r), u.name).not.toMatch(只在公式里);
    }
    expect(await 卡(丙)).toBeNull();
  });
  it("隐藏结算底价开着：不给底价；关着也没有快照这一列，问公式就指去提成卡", async () => {
    await 隐(true);
    for (const u of [财务, 甲, 乙, 销管]) {
      const r = await 问(u);
      expect(r.data.总数, u.name).toBe(1);
      expect(JSON.stringify(r), u.name).not.toMatch(/70,?000/);
      expect(JSON.stringify(r), u.name).not.toMatch(只在公式里);
    }
    for (const 开 of [true, false]) {
      await 隐(开);
      expect(Object.values(查询表("提成").字段).map((f) => f.列)).not.toContain("fixedFormula");
      for (const s of ["公式", "提成公式", "公式快照", "fixedFormula"]) expect(() => 认字段("提成", s), s).toThrow("到项目页的提成卡看");
      expect(认字段("提成", "定格口径").列).toBe("fixedMode");
    }
  });
  it("切换视图里不给数，也不说有几个；「每人选」关着不给按公式固定的数，说清为什么", async () => {
    mocks.视图 = true;
    for (const 表 of ["提成", "提成分配"]) {
      const r = await 问(管, { 表 });
      expect(r.data, 表).toEqual({ error: "切换视图里不给" });
    }
    mocks.视图 = false;
    await 写能力开关("settle-pick", undefined);
    const 合计 = (await prisma.entCommission.findUniqueOrThrow({ where: { projectId: pid } })).fixedTotal!;
    for (const u of [管, 甲]) for (const 分组 of [{}, { 只计数: true }]) {
      const r = await 问(u, 分组);
      expect(r.data.总数, u.name).toBe(0);
      expect(JSON.stringify(r)).not.toContain(String(合计));
      expect(原因(r)).toContain("「每人选结算口径」关着");
    }
  });
});

describe("算不出的：说缺什么，和提成卡同一句；看不到的不说", () => {
  it("缺合同金额：说缺什么、补齐自动固定，但导入补上的要撤销再确认；导入补齐了 = 要撤销再确认", async () => {
    await 改项({ contractAmount: null });
    await 选公式(式([[10, "合同金额"], [1, "底价"]]));
    expect(await 确认()).toMatchObject({ ok: true, 固定了提成: false });
    for (const u of [管, 财务, 甲]) {
      const 句 = 原因(await 问(u));
      expect(句, u.name).toContain((await 卡(u))!.公式!.没数!);
      // 不一定看得到全部费用的人，不承诺补上就固定（T-0836）
      expect(句, u.name).toMatch(u === 管 ? /补齐那一刻会自动固定提成.*核对表导入.*批量导入.*撤销结算确认/ : /补齐后还没固定的，请找总管理或财务核对$/);
    }
    await 改项({ contractAmount: 90000 }); // 库里直接补 = 导入补的那种，没触发自动固定
    expect(原因(await 问(管))).toBe(公式补齐了话);
    const r = await 问(甲);
    expect(原因(r)).toBe(公式没固定找谁话);
    expect(JSON.stringify(r)).not.toMatch(/9,?000(?!0)/);
  });
  it("没底价、公式没配好：原话已经说了会自动固定，不重复", async () => {
    await prisma.entCommission.update({ where: { projectId: pid }, data: { basePrice: null } });
    await 选公式(底加溢());
    await 确认();
    expect(原因(await 问(管))).toBe(没固定原因.没底价);
    expect(原因(await 问(甲))).toBe("底价还没填；补齐后还没固定的，请找总管理或财务核对");
    await 改项({ brokerFee: null });
    expect(原因(await 问(甲))).toBe("底价还没填；结算已确认，提成还没固定：居间费没填，没有就填 0；填完还没固定的，请找总管理或财务核对");
    expect(原因(await 问(管))).toMatch(/^底价还没填；居间费没填，填上才自动固定提成，没有就填 0（.*核对表导入/);
    await 改项({ brokerFee: 5000 });
    await 写(公式键, {});
    expect(原因(await 问(甲))).toBe(没固定原因.公式没算);
  });
  it("看不到的费用项、藏着底价：不点名，只说找谁", async () => {
    await prisma.entProjectFeeValue.create({ data: { fieldId: 密费, projectId: pid, amount: 10, currency: "USD" } });
    await 选公式(式([[10, "结算金额", `-费用:${密费}`]]));
    await 确认();
    expect(原因(await 问(管))).toContain("编造密费");
    for (const u of [甲, 乙, 销管]) {
      const r = await 问(u);
      expect(原因(r), u.name).toContain("核对");
      expect(JSON.stringify(r), u.name).not.toMatch(/编造密费|USD/);
    }
    await 隐(true);
    for (const u of [甲, 乙, 销管]) expect(原因(await 问(u)), u.name).toBe((await 卡(u))!.公式!.后);
  });
});

describe("日志里不带个人比例、单笔金额", () => {
  it("操作日志：配公式、固定、撤销走一遍，看不到底价的人那份里没有比例和各项的值；摘要谁看都没有", async () => {
    await prisma.entProjectFeeValue.create({ data: { fieldId: 费, projectId: pid, amount: 8123, currency: "CNY" } });
    await 确认();
    const f = 式([[37.51, "结算金额", `-费用:${费}`]]);
    await prisma.entCommission.updateMany({ data: { fixedAt: null, fixedTotal: null, fixedDeal: null, fixedBase: null } });
    expect(await 以(财务, () => 存提成公式(财务, { [甲.id]: { 公式: f, 看到的: { 版本: null, 口径: "底价" } } }, 时(5)))).toMatchObject({ ok: true, 补固定: [{ projectId: pid }] });
    const 志 = (u: 人) => 以(u, async () => 读操作日志({ 全部: true }, u));
    for (const 开 of [false, true]) {
      await 隐(开);
      expect(JSON.stringify(await 志(销管))).not.toMatch(/37\.51|8123/);
      expect((await 志(财务)).map((x) => x.summary).join("\n")).not.toMatch(/37\.51|8123/);
    }
  });
  it("带公式快照、公式设置键的旧明细：隐藏底价开着时数字全换掉", async () => {
    await 隐(true);
    const 行们 = [{ entity: "EntCommission", entityId: pid, summary: "编造", detail: JSON.stringify({ fixedFormula: JSON.stringify({ 比例: 37.51, 值: 8123 }), entCommissionFormulaByUser: { x: { 比例: 37.51 } } }) }];
    const 出 = await 以(乙, async () => 遮日志底价(乙, await 权限组织(), 行们));
    expect(JSON.stringify(出)).not.toMatch(/37\.51|8123/);
  });
  it("服务端报错：写提成撞上重复、出错记录落盘，都不带要写的数", async () => {
    const 写错 = async (data: Record<string, unknown>) => (await prisma.entCommission.create({ data: { projectId: pid, fixedFormula: "比例37.51", ...data } as never }).catch((x: unknown) => x)) as Error;
    const 重 = await 写错({ fixedTotal: 87654321 });
    expect(重.message).toContain("Unique constraint");
    expect(`${重.message}\n${重.stack}`).not.toMatch(/87654321|37\.51/);
    // 类型不对（只有代码写错才会）：Prisma 的原文带值，落盘的那一行不带
    const 型 = await 写错({ fixedTotal: "87654321" });
    expect(JSON.stringify(服务端出错行(型, { headers: {} }, { routeType: "action", routePath: "/projects/[id]" }, { role: "未登录" }))).not.toMatch(/87654321|37\.51/);
  });
});

describe("结算币种和合同不同、还没确认（T-1520）", () => {
  beforeEach(async () => {
    await 改项({ settleCurrency: "USD" });
    await prisma.entCommission.update({ where: { projectId: pid }, data: { basePriceCurrency: "USD" } });
  });
  /** 真卡渲染出来的 HTML：数据走 读项目提成，和项目页一样 */
  const 画卡 = async (u: 人) => renderToStaticMarkup(createElement(ProjectCommissionCard, { projectId: pid, t: (await 卡(u))!, 忙: false, 跑: async () => true, 底价叫: "结算底价", 结算开: true, 订单阶段: true }));
  it("底价按结算币种填对了：三种人的卡只说等财务确认，没有重填、没有确认钮；确认后照 USD 固定", async () => {
    for (const u of [甲, 乙, 财务]) {
      const 页 = await 画卡(u);
      expect(页, u.name).toContain("结算还没确认，先不出预估");
      expect(页, u.name).toContain("由财务确认结算后固定");
      expect(页, u.name).not.toMatch(/重填|按 USD 确认|按 USD 算/);
    }
    expect(await 确认()).toMatchObject({ ok: true, 固定了提成: true });
    expect(await 画卡(乙)).not.toContain("结算还没确认");
    expect((await 行()).fixedTotal).toBe(10400);
  });
  it("底价还是按 CNY 填的：确认前后都要重填，只有负责人有钮，别人写请项目负责人重填", async () => {
    await prisma.entCommission.update({ where: { projectId: pid }, data: { basePriceCurrency: "CNY" } });
    for (const 已确认 of [false, true]) {
      if (已确认) await 改项({ settleStatus: "已确认" });
      const 甲页 = await 画卡(甲);
      expect(甲页).toContain("重填底价后固定");
      expect(甲页).toContain("按 USD 确认");
      expect(甲页).not.toContain("请项目负责人");
      if (已确认) expect(甲页).toContain("现在按 USD 记，请按 USD 重填");
      for (const u of [乙, 财务]) {
        const 页 = await 画卡(u);
        expect(页, u.name).toContain("请项目负责人重填底价后固定");
        expect(页, u.name).not.toContain("按 USD 确认");
        // 没确认时成交还是 CNY，预估照算，那句话卡上不摆
        if (已确认) expect(页, u.name).toContain("现在按 USD 记，请项目负责人按 USD 重填");
      }
    }
  });
  it("按公式、确认后还缺条件（用合同金额而合同是 CNY）：确认前不承诺会算出来", async () => {
    await 选公式(式([[10, "合同金额"], [1, "底价"]]));
    for (const u of [甲, 乙, 财务]) {
      const 页 = await 画卡(u);
      expect(页, u.name).toContain("结算还没确认，先不出预估");
      expect(页, u.name).not.toMatch(/重填|按 USD 算/);
    }
  });
});
