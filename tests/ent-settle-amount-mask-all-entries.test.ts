/**
 * 结算 x 遮金额 并车守卫（1213-t2）：市场管理、渠道运营在每个入口都看不到结算金额、已开票金额、开票%、回款；销售管理 / 总管理对照看得到；
 * 结算开关开 / 关各一遍。入口：项目列表（行 + 看板合计）、详情、客户页（历史变更项目块）、复盘页（项目现在 / 一段 / 概况）、
 * 开票页、渠道页（渠道底）、首页 AI（list_projects / query_records / query_metric / list_channels / get_customer / my_recap）。
 * 数据全是编的；时间一律用固定时刻，不依赖今天。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 写能力开关 } from "@/lib/capability-store";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 读项目列表 } from "@/lib/project/list";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 取渠道底 } from "@/packs/channels/lib/channel-stats-db";
import { 项目现在, 项目一段 } from "@/packs/board/ui/overview/project-stats";
import { 复盘概况of } from "@/packs/board/lib/review-extras-db";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 读项目历史们, 读项目历史 } from "../src/app/(app)/customers/[id]/history-actions";
import { 项目结算可见 } from "../src/app/(app)/customers/[id]/history-data";
import { 读开票页 } from "@/packs/finance/lib/invoice-list";
import { 开票超可开票, 开票超可开票话 } from "@/packs/finance/lib/settle-view";
import { 读客户历史 } from "../src/app/(app)/customers/[id]/history-actions";
import { 按客户编号读操作日志 } from "../src/app/(app)/settings/audit-customer-actions";
import { 写批量对象 } from "@/lib/enterprise/audit-targets";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string, managerId?: string, role = "SALES"): Promise<人> => {
  const email = `${key}@x`;
  const u = await prisma.user.create({ data: { email, name: key, title: "", role, password: "x", active: true } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(managerId ? { managerId } : {}) } });
  return { id: u.id, name: key, email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };
const ctx = (u: 人) => ({ userId: u.id, userName: u.name, b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [] as never[] });
const 用 = (name: string) => TOOLS.find((x) => x.name === name)!;
const 串 = (x: unknown) => JSON.stringify(x ?? null);

// 固定时钟：只当基准，不代表哪一天
const 基 = 1_950_000_000_000;
const 现在 = new Date(基);
const 前 = new Date(基 - 30 * 86_400_000);
const 后 = new Date(基 + 30 * 86_400_000);

// 每个数都唯一，好在返回串里认
const 预计 = 111111, 合同 = 222222, 结算 = 424242, 已开票 = 535353, 底价 = 646464, 回款 = 757575;
/** 泄漏认的串：结算金额、已开票金额、底价、回款、结算币种；开票% = 已开票 / 可开票（= 合同）= 240.9 */
const 漏 = /424242|535353|646464|757575|JPY|240\.9/;

let 总管: 人, 销管: 人, 销售: 人, 市管: 人, 渠运: 人, 下: 人;
let 客户编号: number, 批量日志: string;
let 渠道: string, 客户: string, 海项目: string, 下建项目: string;

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  invalidateSettingsCache();
  总管 = await 造人("zong", "director", undefined, "ADMIN");
  销管 = await 造人("smgr", "sales_mgr");
  销售 = await 造人("sale", "sales", 销管.id);
  市管 = await 造人("shiguan", "marketing_mgr");
  渠运 = await 造人("quyun", "channel_ops", 市管.id);
  下 = await 造人("xiaji", "market", 市管.id);
  渠道 = (await prisma.channel.create({ data: { name: "编造渠道", attr: "公域引流", platform: "抖音", channelOwnerId: 渠运.id } })).id;
  客户 = (await prisma.customer.create({ data: { name: "编造客户", phone: "13900000001", salesOwnerId: 销售.id, channelId: 渠道 } })).id;
  const 基础 = {
    customerId: 客户, phase: "订单", node: "生产备货", currency: "CNY", contractCurrency: "CNY", channelId: 渠道, amount: 预计, contractAmount: 合同,
    settleAmount: 结算, settleCurrency: "JPY", settleStatus: "已确认", invoicedAmount: 已开票, settleSource: "财务填", settleById: 销管.id, settleConfirmedById: 销管.id, settleConfirmedAt: new Date(基),
  };
  // 公海里的（对市场管理、渠道运营遮）；下级建、销售负责的（对市场管理遮）
  // 客户在公海：市场管理、渠道运营才看得到这位，历史变更 / get_customer 两条不会拿到「无权」空过
  await prisma.customerPool.create({ data: { customerId: 客户, reason: "手动" } });
  海项目 = (await prisma.project.create({ data: { ...基础, name: "公海订单", ownerId: 销售.id, creatorId: 销售.id, pooledAt: new Date(基), poolPrevOwnerId: 销售.id } })).id;
  下建项目 = (await prisma.project.create({ data: { ...基础, name: "下建订单", ownerId: 销售.id, creatorId: 下.id } })).id;
  for (const p of [海项目, 下建项目]) {
    await prisma.entProjectPayment.create({ data: { projectId: p, paidAt: new Date(基), currency: "CNY", amount: 回款, userId: 销管.id } });
    await prisma.entCommission.create({ data: { projectId: p, basePrice: 底价, basePriceCurrency: "JPY" } });
    for (const [action, summary] of [["settle-fill", `填结算 ${结算} JPY，已开票 ${已开票}`], ["settle-confirm", `确认结算 ${结算} JPY`], ["settle-invoiced", `改已开票金额 ${已开票}`], ["settle-base", `补结算底价 ${底价} JPY`]] as const) {
      await prisma.auditLog.create({ data: { userId: 销管.id, userName: 销管.name, action, entity: "Project", entityId: p, summary, detail: JSON.stringify({ 结算金额: 结算, 已开票金额: 已开票, 底价 }), at: new Date(基) } });
    }
  }
  // 1213A-B3：一次批量操作只有一条日志，涉及的客户（和项目所属客户）记进对象清单；客户页历史、设置 → 操作日志「客户编号」筛选都按清单查
  客户编号 = (await prisma.customer.update({ where: { id: 客户 }, data: { customerNo: 4242 }, select: { customerNo: true } })).customerNo!;
  const 批 = await prisma.auditLog.create({ data: { userId: 销管.id, userName: 销管.name, action: "update", entity: "Customer", entityId: null, summary: "[批次 b3mask · 批量改跟进状态] 共 2 位", detail: JSON.stringify({ 数: 2 }), at: new Date(基) } });
  批量日志 = 批.id;
  await 写批量对象(prisma, 批.id, "Customer", [客户, "other-customer"]);
  忘掉企业版范围();
});
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

/** 一个入口 = 一个取数函数：返回这个人在这个入口看到的全部内容（串） */
type 入口 = { 名: string; 取: (u: 人) => Promise<string>; 对照有钱?: (开: boolean) => RegExp | null };
const 入口们: 入口[] = [
  {
    名: "项目列表（行 + 看板合计）",
    取: async (u) => 串(await 以(u, () => 读项目列表(u, {}, undefined, { 每列: true, 要列表页: true }))),
    对照有钱: (开) => (开 ? /424242/ : /222222/),
  },
  {
    名: "项目详情：公海订单",
    取: async (u) => 以(u, async () => { const r = await 读项目详情(u as never, 海项目); return r.种 === "有" ? 串(r.props.p) : `（${r.种}）`; }),
  },
  {
    名: "项目详情：下级建的订单",
    取: async (u) => 以(u, async () => { const r = await 读项目详情(u as never, 下建项目); return r.种 === "有" ? 串(r.props.p) : `（${r.种}）`; }),
  },
  {
    名: "客户页：历史变更项目块（含展开的这一个）",
    取: async (u) => 以(u, async () => {
      const 出 = [await 读项目历史们(客户, 下建项目), await 读项目历史们(客户, 海项目), await 读项目历史(客户, 下建项目), await 读项目历史(客户, 海项目)];
      for (const r of 出.slice(0, 2)) expect(串(r), "看得到这位客户，不是无权空过").not.toContain('"error"');
      return 串(出);
    }),
  },
  {
    名: "客户页：历史变更的结算可见（钱数 / 底价）",
    取: async (u) => 以(u, async () => 串([await 项目结算可见(u as never, 海项目), await 项目结算可见(u as never, 下建项目)])),
  },
  {
    名: "复盘页：项目现在 / 一段 / 概况",
    取: async (u) => 以(u, async () => 串([await 项目现在("CNY", undefined, null, u), await 项目一段(前, 后, "day" as never, "CNY", undefined, null, u), await 复盘概况of(undefined, u, "CNY")])),
  },
  {
    名: "开票页",
    取: async (u) => 以(u, async () => 串(await 读开票页(u as never, {}, 现在))),
  },
  {
    名: "渠道页：渠道底",
    取: async (u) => 以(u, async () => 串((await 取渠道底([渠道], u)).行)),
  },
  {
    名: "客户页：历史变更客户块（批量操作按对象清单查出的行）",
    取: async (u) => 以(u, async () => 串(await 读客户历史(客户, "全部"))),
  },
  {
    名: "设置：操作日志按客户编号查（含批量操作行）",
    取: async (u) => 以(u, async () => 串(await 按客户编号读操作日志(String(客户编号)))),
  },
  { 名: "首页 AI list_projects", 取: async (u) => 以(u, async () => 串((await 用("list_projects").run({}, ctx(u))).data)) },
  { 名: "首页 AI query_records（项目）", 取: async (u) => 以(u, async () => 串((await 用("query_records").run({ 表: "项目" }, ctx(u))).data)) },
  { 名: "首页 AI query_records（项目回款）", 取: async (u) => 以(u, async () => 串((await 用("query_records").run({ 表: "项目回款" }, ctx(u))).data)) },
  { 名: "首页 AI query_metric 合同额", 取: async (u) => 以(u, async () => 串((await 用("query_metric").run({ metric: "contract_amount", groupBy: null, from: null, to: null }, ctx(u))).data)) },
  { 名: "首页 AI list_channels", 取: async (u) => 以(u, async () => 串((await 用("list_channels").run({}, ctx(u))).data)) },
  { 名: "首页 AI get_customer", 取: async (u) => 以(u, async () => { const s = 串((await 用("get_customer").run({ id: 客户 }, ctx(u))).data); expect(s, "看得到这位客户，不是无权空过").not.toContain('"error"'); return s; }) },
  { 名: "首页 AI my_recap", 取: async (u) => 以(u, async () => 串((await 用("my_recap").run({ period: "recent", days: 90 }, ctx(u))).data)) },
];

for (const 开 of [true, false]) {
  describe(`结算开关${开 ? "开" : "关"}：市场管理 / 渠道运营每个入口都看不到结算金额、已开票金额、开票%、回款`, () => {
    beforeAll(async () => {
      await 写能力开关("finance-mgmt", 开);
      invalidateSettingsCache();
    });
    afterAll(async () => {
      await 写能力开关("finance-mgmt", false);
      invalidateSettingsCache();
    });

    for (const 入 of 入口们) {
      it(`${入.名}：市场管理、渠道运营没有这几样钱`, async () => {
        for (const [称, u] of [["市场管理", 市管], ["渠道运营", 渠运]] as const) {
          const s = await 入.取(u);
          const 中 = s.match(漏);
          const 旁 = 中 ? s.slice(Math.max(0, 中.index! - 60), 中.index! + 40) : "";
          expect(中, `${入.名} / ${称}：返回内容里不该出现结算金额、已开票金额、底价、回款、开票%；漏在：${旁}`).toBeNull();
        }
      }, 120_000);
    }

    it("复盘页「现在」：被遮项目的结算币种、确认状态怎么改，市场管理看到的都一字不变（外币数、待核数也不变）", async () => {
      const 看 = () => 以(市管, async () => 串(await 项目现在("CNY", undefined, null, 市管)));
      const 原 = await 看();
      await prisma.project.update({ where: { id: 下建项目 }, data: { settleCurrency: "CNY", settleStatus: "待确认", amountPending: true } });
      const 改后 = await 看();
      await prisma.project.update({ where: { id: 下建项目 }, data: { settleCurrency: "JPY", settleStatus: "已确认", amountPending: false } });
      expect(改后).toBe(原);
    }, 120_000);

    it("对照：总管理在项目列表看得到钱（开着看结算金额、关着看合同金额）；销售管理在下级建的订单详情照样看到结算块（开着）", async () => {
      const 列 = 入口们[0];
      expect(await 列.取(总管)).toMatch(列.对照有钱!(开)!);
      const 详 = await 以(销管, async () => { const r = await 读项目详情(销管 as never, 下建项目); return r.种 === "有" ? 串(r.props.p) : ""; });
      if (开) expect(详).toMatch(/424242/);
      else expect(详).not.toMatch(/424242/); // 关着视同没有结算那几列
    }, 120_000);

    it("对照：开票页只有财务名单 / 系统管理员进得去；市场管理、渠道运营 403；总管理（系统管理员）开着时看得到已开票金额", async () => {
      for (const u of [市管, 渠运]) expect(((await 以(u, () => 读开票页(u as never, {}, 现在))) as { ok: boolean }).ok).toBe(false);
      const 管 = await 以(总管, () => 读开票页(总管 as never, {}, 现在));
      if (开) expect(串(管)).toMatch(/535353/);
      else expect(串(管)).not.toMatch(/535353/);
    }, 120_000);
  });
}

describe("批量操作按客户查（B3）：谁看得到、看到什么", () => {
  it("客户页历史变更：批量那条按对象清单出现（总管理 / 销管对照），内容不带结算钱数", async () => {
    for (const u of [总管, 销管]) {
      const r = await 以(u, () => 读客户历史(客户, "全部"));
      expect(串(r), `${u.name}：批量日志应出现在客户页历史里`).toContain("批量改跟进状态");
      expect(串(r)).not.toMatch(漏);
    }
  });
  it("设置 → 操作日志按客户编号查：系统管理员看得到批量行（带批次号）；市场管理、渠道运营、销售进不去（没有权限）", async () => {
    const 管 = await 以(总管, () => 按客户编号读操作日志(String(客户编号)));
    expect(管.ok).toBe(true);
    if (管.ok) expect(管.行们.map((x) => x.id)).toContain(批量日志);
    for (const u of [市管, 渠运, 下, 销售]) {
      const r = await 以(u, () => 按客户编号读操作日志(String(客户编号)));
      expect(r.ok, `${u.name} 不该查得到`).toBe(false);
    }
  });
});

describe("入口清单自检", () => {
  it("每个会带钱的入口都在表里（加新入口要在这里加一行）", () => {
    const 名 = 入口们.map((x) => x.名).join("|");
    for (const k of ["项目列表", "项目详情", "历史变更", "复盘页", "开票页", "渠道页", "list_projects", "query_records", "query_metric", "list_channels", "get_customer", "my_recap"]) expect(名).toContain(k);
  });
});

describe("改开票框超过可开票金额：只提醒一句、不拦（审查小提示 2）", () => {
  it("同币种超过才提醒；空 / 币种不同 / 等于不提醒", () => {
    expect(开票超可开票(120, 100, "CNY", "CNY")).toBe(true);
    expect(开票超可开票(100, 100, "CNY", "CNY")).toBe(false);
    expect(开票超可开票(120, 100, "USD", "CNY")).toBe(false);
    expect(开票超可开票(null, 100, "CNY", "CNY")).toBe(false);
    expect(开票超可开票(120, null, "CNY", "CNY")).toBe(false);
    expect(开票超可开票话).toMatch(/仍可保存/);
    expect(开票超可开票话).toMatch(/可开票金额/);
  });
});
