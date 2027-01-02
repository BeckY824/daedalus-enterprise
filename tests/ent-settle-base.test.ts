/**
 * 金额第一刀·底座（1212A-67A）：结算九列 + 「财务管理」开关 + 取数唯一函数及其 SQL 孪生 + 守卫矩阵。
 * 矩阵：开 / 关 × 阶段 × 结算状态 × 有无合同 × 币种，纯函数（订单展示金额含来源 / 合计金额）与 SQL（按展示金额分组 / 展示外币条件）逐格对拍。
 * 另有静态守卫：直接读 contractAmount 的文件，新增的必须经 order-amount.ts（现存没接的钉在白名单、注明归哪张单）。
 * 不依赖今天的日期；数据全是编造的。
 */
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 新功能开着, 能力表, 现状放行新增, 二阶段前已有 } from "@/lib/capability";
import { 结算开着 } from "@/lib/project-core/settle-switch";
import { 订单展示金额, 订单展示金额含来源, 合计金额, 订单金额列of, 合计金额列, 合计金额列of, 订单取合同条件, 订单不取合同条件, 订单取结算条件, 订单取合同条件of, 订单不取合同条件of, 展示外币条件, 按展示金额分组, 按展示金额分组含待核, 展示币种SQL, 展示金额SQL, type 带金额的项目 } from "@/lib/project/order-amount";
import { 订单金额列 } from "@/lib/project-core/order-amount";
import { 历史成交无合同来源, 历史成交无合同的 } from "@/lib/project-core/system-created";

const ROOT = path.resolve(__dirname, "..");
const 新九列 = ["settleAmount", "settleCurrency", "settleStatus", "settleSource", "settleById", "settleAt", "settleConfirmedById", "settleConfirmedAt", "invoicedAmount"] as const;

describe("迁移与 schema：Project 九列全可空，不改现有数据", () => {
  it("schema 里九列都在 Project 里、都是可空（带 ?）", () => {
    const 体 = fs.readFileSync(path.join(ROOT, "prisma/schema.prisma"), "utf8").match(/^model Project \{([\s\S]*?)^\}/m)![1];
    for (const c of 新九列) expect(体, c).toMatch(new RegExp(`^\\s+${c}\\s+\\w+\\?`, "m"));
  });
  it("迁移文件：只放这九句 ADD COLUMN，一句不多（不回填、不 UPDATE）", () => {
    const f = fs.readdirSync(path.join(ROOT, "migrations")).filter((x) => x.includes("project-settle-cols"));
    expect(f).toHaveLength(1);
    const 句们 = fs.readFileSync(path.join(ROOT, "migrations", f[0]), "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("--"));
    expect(句们.map((l) => l.match(/^ALTER TABLE "Project" ADD COLUMN "(\w+)" (REAL|TEXT|DATETIME);$/)?.[1])).toEqual([...新九列]);
  });
  it("库里九列都有、没有默认值；新建项目后九列全是 null", async () => {
    await resetDb();
    const 列 = (await prisma.$queryRawUnsafe(`PRAGMA table_info("Project")`)) as { name: string; notnull: number; dflt_value: unknown }[];
    for (const c of 新九列) { const x = 列.find((y) => y.name === c); expect(x, c).toBeTruthy(); expect(Number(x!.notnull), c).toBe(0); expect(x!.dflt_value, c).toBeNull(); }
    const u = await prisma.user.create({ data: { email: "sb0@t", name: "甲", title: "", role: "ADMIN", password: "x" } });
    const c = await prisma.customer.create({ data: { name: "编造客户", phone: "13900000002", salesOwnerId: u.id } });
    const p = await prisma.project.create({ data: { name: "空列", customerId: c.id, ownerId: u.id, creatorId: u.id, phase: "订单", node: "生产备货", amount: 5 } });
    const 行 = (await prisma.project.findUniqueOrThrow({ where: { id: p.id } })) as unknown as Record<string, unknown>;
    for (const k of 新九列) expect(行[k], k).toBeNull();
  });
});

describe("「财务管理」开关：默认关、显式 true 才开", () => {
  afterAll(() => { 清能力缓存(); vi.unstubAllEnvs(); });
  it("能力表登记、是「新增」、在现状放行白名单里（c2 没有授权文件，要靠它才能拨开）", () => {
    expect(能力表.财务管理).toBe("finance-mgmt");
    expect(二阶段前已有).not.toContain("finance-mgmt");
    expect(现状放行新增).toContain("finance-mgmt");
  });
  it("没设 = 关；写 true = 开；写 false / 删键 = 关；非企业版恒关", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb();
    清能力缓存();
    expect(结算开着()).toBe(false);
    expect(新功能开着("finance-mgmt")).toBe(false);
    await 写能力开关("finance-mgmt", true);
    expect(结算开着()).toBe(true);
    await 写能力开关("finance-mgmt", false);
    expect(结算开着()).toBe(false);
    await 写能力开关("finance-mgmt", true);
    await 写能力开关("finance-mgmt", undefined);
    expect(结算开着()).toBe(false);
    await 写能力开关("finance-mgmt", true);
    vi.stubEnv("CRM_ENTERPRISE", "");
    expect(结算开着()).toBe(false);
  });
  it("select 列按开关：关着没有结算三列（视同没有新列），开着多三列；老常量不变", () => {
    expect(订单金额列of(false)).toBe(订单金额列);
    expect(合计金额列of(false)).toBe(合计金额列);
    expect(订单金额列of(true)).toMatchObject({ ...订单金额列, settleAmount: true, settleCurrency: true, settleStatus: true });
    expect(合计金额列of(true)).toMatchObject({ ...合计金额列, settleAmount: true, settleCurrency: true, settleStatus: true });
    expect(Object.keys(订单金额列)).toEqual(["phase", "amount", "currency", "contractAmount", "contractCurrency"]);
    expect(订单取合同条件of(false)).toBe(订单取合同条件);
    expect(订单不取合同条件of(false)).toBe(订单不取合同条件);
  });
});

/* ───────────────────────── 矩阵 ───────────────────────── */

type 格 = { 阶段: string; 合同: { a: number | null; c: string | null }; 结算: { s: string | null; a: number | null; c: string | null }; id?: string; 名: string };
const 阶段们 = ["线索", "商机", "订单"] as const;
const 合同们: 格["合同"][] = [{ a: null, c: null }, { a: null, c: "USD" }, { a: 100, c: "CNY" }, { a: 100, c: "USD" }, { a: 100, c: null }, { a: 100, c: "" }, { a: 0, c: "USD" }];
const 结算们: 格["结算"][] = [
  { s: null, a: null, c: null }, { s: null, a: 30, c: "USD" }, { s: "待确认", a: 30, c: "USD" }, { s: "已确认", a: null, c: "USD" },
  { s: "已确认", a: 30, c: "CNY" }, { s: "已确认", a: 30, c: "USD" }, { s: "已确认", a: 30, c: null }, { s: "已确认", a: 30, c: "" }, { s: "已确认", a: 0, c: "USD" },
];
const 项目币种 = "CNY";
const 预计 = 10;
const 全格: 格[] = [];
for (const 阶段 of 阶段们) for (const 合同 of 合同们) for (const 结算 of 结算们) 全格.push({ 阶段, 合同, 结算, 名: `矩阵|${阶段}|${合同.a}/${合同.c}|${结算.s}/${结算.a}/${结算.c}` });

const 行of = (g: 格): 带金额的项目 => ({ phase: g.阶段, amount: 预计, currency: 项目币种, contractAmount: g.合同.a, contractCurrency: g.合同.c, settleStatus: g.结算.s, settleAmount: g.结算.a, settleCurrency: g.结算.c });
/** 期望：独立于被测代码，照文件头三支规则手写一遍 */
function 期望(g: 格, 开: boolean): { 数: number; 币种: string; 来源: string } {
  if (g.阶段 === "订单" && 开 && g.结算.s === "已确认" && g.结算.a != null) return { 数: g.结算.a, 币种: g.结算.c || 项目币种, 来源: "结算" };
  if (g.阶段 === "订单" && g.合同.a != null) return { 数: g.合同.a, 币种: g.合同.c || 项目币种, 来源: "合同" };
  return { 数: 预计, 币种: 项目币种, 来源: "预计" };
}

describe("守卫矩阵 · 纯函数（开 / 关 × 阶段 × 结算状态 × 有无合同 × 币种）", () => {
  it(`全部 ${全格.length} 格：开着照三支取数，关着视同没有结算列（行里带着结算列也不用）`, () => {
    for (const g of 全格) for (const 开 of [true, false]) {
      expect(订单展示金额含来源(行of(g), 开), `${g.名} 开=${开}`).toEqual(期望(g, 开));
      expect(订单展示金额(行of(g), 开), `${g.名} 开=${开}`).toEqual({ 数: 期望(g, 开).数, 币种: 期望(g, 开).币种 });
      expect(合计金额(行of(g), 开), `${g.名} 开=${开}`).toEqual({ 数: 期望(g, 开).数, 币种: 期望(g, 开).币种 });
    }
  });
  it("关着 = 行里压根没有结算列：和老写法逐格一样（老函数的取法）", () => {
    for (const g of 全格) {
      const { settleStatus: _a, settleAmount: _b, settleCurrency: _c, ...无列 } = 行of(g);
      void _a; void _b; void _c;
      expect(订单展示金额含来源(无列), g.名).toEqual(期望(g, false));
      expect(订单展示金额含来源(行of(g), false), g.名).toEqual(订单展示金额含来源(无列));
      const 老 = 无列.phase === "订单" && 无列.contractAmount != null ? { 数: 无列.contractAmount, 币种: 无列.contractCurrency || 无列.currency } : { 数: 无列.amount, 币种: 无列.currency };
      expect(订单展示金额(无列), g.名).toEqual(老);
    }
  });
  it("不传开关参数 = 看行里有没有结算列（行里有已确认的就取结算）", () => {
    expect(订单展示金额含来源({ phase: "订单", amount: 1, currency: "CNY", contractAmount: 2, contractCurrency: "CNY", settleStatus: "已确认", settleAmount: 3, settleCurrency: "USD" })).toEqual({ 数: 3, 币种: "USD", 来源: "结算" });
    expect(订单展示金额含来源({ phase: "订单", amount: 1, currency: "CNY", contractAmount: 2, contractCurrency: "CNY", settleStatus: "待确认", settleAmount: 3, settleCurrency: "USD" })).toEqual({ 数: 2, 币种: "CNY", 来源: "合同" });
  });
  it("历史成交・无合同：没确认结算记 0；财务确认了结算就是真金额（合计照算）；单个项目自己的金额栏不受影响", () => {
    const 基 = { phase: "订单", amount: 7, currency: "CNY", source: 历史成交无合同来源, contractAmount: null };
    expect(合计金额(基, true)).toEqual({ 数: 0, 币种: "CNY" });
    expect(合计金额({ ...基, settleStatus: "待确认", settleAmount: 9, settleCurrency: "CNY" }, true)).toEqual({ 数: 0, 币种: "CNY" });
    expect(合计金额({ ...基, settleStatus: "已确认", settleAmount: 9, settleCurrency: "USD" }, true)).toEqual({ 数: 9, 币种: "USD" });
    expect(合计金额({ ...基, settleStatus: "已确认", settleAmount: 9, settleCurrency: "USD" }, false)).toEqual({ 数: 0, 币种: "CNY" });
    expect(订单展示金额(基, true)).toEqual({ 数: 7, 币种: "CNY" });
  });
});

describe("守卫矩阵 · SQL 孪生与纯函数逐格对拍（读库）", () => {
  beforeAll(async () => {
    await resetDb();
    const u = await prisma.user.create({ data: { email: "sb1@t", name: "乙", title: "", role: "ADMIN", password: "x" } });
    const c = await prisma.customer.create({ data: { name: "编造客户矩阵", phone: "13900000003", salesOwnerId: u.id } });
    for (const g of 全格) {
      const p = await prisma.project.create({
        data: {
          name: g.名, customerId: c.id, ownerId: u.id, creatorId: u.id, phase: g.阶段, node: "n", amount: 预计, currency: 项目币种,
          contractAmount: g.合同.a, contractCurrency: g.合同.c, settleStatus: g.结算.s, settleAmount: g.结算.a, settleCurrency: g.结算.c,
        },
      });
      g.id = p.id;
    }
    // 历史成交・无合同的几条（订单、合同空、source 标记）：对拍无合同那支
    for (const [名, 结算] of [["史|无结算", null], ["史|待确认", { s: "待确认", a: 9, c: "USD" }], ["史|已确认", { s: "已确认", a: 9, c: "USD" }]] as const) {
      await prisma.project.create({
        data: {
          name: 名, customerId: c.id, ownerId: u.id, creatorId: u.id, phase: "订单", node: "n", amount: 7, currency: "CNY", source: 历史成交无合同来源,
          ...(结算 ? { settleStatus: 结算.s, settleAmount: 结算.a, settleCurrency: 结算.c } : {}),
        },
      });
    }
  });

  it("按展示金额分组：每格单独分组，币种和金额 = 纯函数（开 / 关各一遍）", async () => {
    for (const 开 of [true, false]) {
      for (const g of 全格) {
        const 组 = await 按展示金额分组(prisma, { id: g.id }, ["currency"] as const, 开);
        const 想 = 期望(g, 开);
        expect(组, `${g.名} 开=${开}`).toHaveLength(1);
        expect({ 币种: 组[0].currency, 数: 组[0]._sum.amount, 个: 组[0]._count._all }, `${g.名} 开=${开}`).toEqual({ 币种: 想.币种, 数: 想.数, 个: 1 });
      }
    }
  });

  it("展示外币条件：每格命中与否 = 纯函数「展示金额 > 0 且币种 ≠ 本位币」（本位币 CNY / USD、开 / 关）", async () => {
    for (const 本位 of ["CNY", "USD"]) for (const 开 of [true, false]) {
      for (const g of 全格) {
        const 想 = 期望(g, 开);
        const 中 = await prisma.project.count({ where: { AND: [{ id: g.id }, 展示外币条件(本位, 开)] } });
        expect(中, `${g.名} 本位=${本位} 开=${开}`).toBe(想.数 > 0 && 想.币种 !== 本位 ? 1 : 0);
      }
    }
  });

  it("金额排序的 SQL 取法（展示币种SQL / 展示金额SQL，order-amount.ts 里）：每格取出的币种和金额 = 订单展示金额（开 / 关各一遍）", async () => {
    for (const 开 of [true, false]) {
      for (const g of 全格) {
        const 行 = await prisma.$queryRawUnsafe<{ c: string; a: number }[]>(`SELECT ${展示币种SQL(开)} AS c, ${展示金额SQL(开)} AS a FROM "Project" p WHERE p.id = ?`, g.id);
        const 想 = 期望(g, 开);
        expect(行, `${g.名} 开=${开}`).toHaveLength(1);
        expect({ 币种: 行[0].c, 数: Number(行[0].a) }, `${g.名} 开=${开}`).toEqual({ 币种: 想.币种, 数: 想.数 });
      }
    }
  });

  it("三支互斥：开着时每个项目恰好落在 结算 / 合同 / 预计 三条件之一；关着只有后两支", async () => {
    for (const 开 of [true, false]) {
      const 结 = 开 ? await prisma.project.findMany({ where: 订单取结算条件, select: { id: true } }) : [];
      const 合 = await prisma.project.findMany({ where: 订单取合同条件of(开), select: { id: true } });
      const 余 = await prisma.project.findMany({ where: 订单不取合同条件of(开), select: { id: true } });
      const 总 = await prisma.project.count();
      const 全 = [...结, ...合, ...余].map((x) => x.id);
      expect(new Set(全).size, `开=${开} 有重叠`).toBe(全.length);
      expect(全.length, `开=${开} 有漏`).toBe(总);
      // 各支对应的来源和纯函数一致
      const 来源按id = new Map<string, string>();
      for (const g of 全格) 来源按id.set(g.id!, 期望(g, 开).来源);
      for (const x of 结) if (来源按id.has(x.id)) expect(来源按id.get(x.id)).toBe("结算");
      for (const x of 合) if (来源按id.has(x.id)) expect(来源按id.get(x.id)).toBe("合同");
      for (const x of 余) if (来源按id.has(x.id)) expect(来源按id.get(x.id)).toBe("预计");
    }
  });

  it("整批合计：按币种分组的总和 = 纯函数逐个相加（含历史成交・无合同那三条；开 / 关）", async () => {
    const 全部 = await prisma.project.findMany({ select: { ...合计金额列of(true), name: true } });
    for (const 开 of [true, false]) {
      const 想: Record<string, [number, number]> = {};
      for (const p of 全部) { const m = 合计金额(p as unknown as 带金额的项目, 开); (想[m.币种] ??= [0, 0]); 想[m.币种][0] += 1; 想[m.币种][1] += m.数; }
      const 组 = await 按展示金额分组(prisma, {}, ["currency"] as const, 开);
      const 实 = Object.fromEntries(组.map((x) => [x.currency, [x._count._all, x._sum.amount]]));
      expect(实, `开=${开}`).toEqual(想);
      // 含待核版同口径（没有待核单，待核全 0，合计相同）
      const 含 = await 按展示金额分组含待核(prisma, {}, ["currency"] as const, 开);
      expect(Object.fromEntries(含.map((x) => [x.currency, [x._count._all, x._sum.amount, x.待核]])), `含待核 开=${开}`).toEqual(Object.fromEntries(Object.entries(想).map(([k, v]) => [k, [...v, 0]])));
    }
  });

  it("历史成交・无合同：关着 / 未确认记 0（个数照算、记「无合同」数）；已确认的结算开着时记真金额、不再算无合同", async () => {
    const 一组 = async (名: string, 开: boolean) => (await 按展示金额分组(prisma, { name: 名 }, ["currency"] as const, 开)).map((x) => ({ 币种: x.currency, 数: x._sum.amount, 个: x._count._all, 无合同: x.无合同 ?? 0 }));
    expect(await 一组("史|无结算", true)).toEqual([{ 币种: "CNY", 数: 0, 个: 1, 无合同: 1 }]);
    expect(await 一组("史|待确认", true)).toEqual([{ 币种: "CNY", 数: 0, 个: 1, 无合同: 1 }]);
    expect(await 一组("史|已确认", true)).toEqual([{ 币种: "USD", 数: 9, 个: 1, 无合同: 0 }]);
    expect(await 一组("史|已确认", false)).toEqual([{ 币种: "CNY", 数: 0, 个: 1, 无合同: 1 }]);
  });

  it("关着时 SQL 与「列都不存在」的老写法一字不差：分组结果和手写的老两句 groupBy 相同（库里虽然有结算值）", async () => {
    const 老一 = await prisma.project.groupBy({ by: ["currency"], where: { AND: [订单不取合同条件, { NOT: 历史成交无合同的 }] }, _count: { _all: true }, _sum: { amount: true } });
    const 老二 = await prisma.project.groupBy({ by: ["currency", "contractCurrency"], where: 订单取合同条件, _count: { _all: true }, _sum: { contractAmount: true } });
    const 想: Record<string, number> = {};
    for (const r of 老一) 想[r.currency] = (想[r.currency] ?? 0) + (r._sum.amount ?? 0);
    for (const r of 老二) 想[r.contractCurrency || r.currency] = (想[r.contractCurrency || r.currency] ?? 0) + (r._sum.contractAmount ?? 0);
    const 实 = Object.fromEntries((await 按展示金额分组(prisma, {}, ["currency"] as const)).map((x) => [x.currency, x._sum.amount]));
    expect(实).toEqual(想);
  });
});

/* ───────────────────────── 静态守卫 ───────────────────────── */

describe("静态守卫：直接读 contractAmount 的文件，新增的必须经唯一函数（order-amount.ts）", () => {
  /**
   * 现存没接的（2026-12-12 开工时 ent/main 实查）：钉在这里，注明归哪张单。接上之后从这里删（守卫会要求你删：名单里的文件如果已经 import order-amount 就红）。
   * B = 读接线单（看板 / 列表 / 复盘 / 首页 AI / 客户页小列表）；C = 写 + 权限 + 导入单；D = 界面单；不改 = 有理由不走（写在后面）。
   */
  const 白名单: Record<string, string> = {
    "src/lib/pack-write/project.ts": "包改项目的写口（T-1799）：只列能写哪几格，不读金额、不展示",
    "src/packs/finance/lib/agent/payment-totals.ts": "X³ 回款合计：contractAmount 传 null 只为套用 算回款 的入参形状，合的是回款表和退款表，不读项目合同金额",
    "src/app/(app)/customers/[id]/history-data.ts": "C：历史变更要认新动作名；B 单核过：select 带金额但项目块只列名字 / 阶段 / 条数，不展示金额，不接",
    "src/packs/finance/lib/board/proof-extra.ts": "发票补充们（T-1056）：读发票表同号各行的 amount 算「这张票还差多少没分」，是发票明细，不是项目合同金额",
    "src/packs/finance/lib/board/due-remind.ts": "到期提醒（T-1289）：读合同明细表的状态和 amount，只判合同是不是全作废、还有没有不是 0 的有效合同，决定催不催，不显示也不合计",
    "src/packs/finance/lib/payment-db.ts": "列已退：读退款单表的 amount 从回款里减，是退款明细，不是项目合同金额",
    "src/actions/project-edit-actions.ts": "C：写入口（预计成交金额订单阶段只读的服务端拦），不是展示",
    "src/app/(app)/projects/[id]/load.ts": "D：详情页「合同与财务」那组（结算 / 状态 / 已开票金额行），D 单加行",
    "src/app/(app)/projects/[id]/ProjectDetail.tsx": "D：同上，界面单",
    "src/packs/finance/ui/projects/id/ProjectAmountCard.tsx": "1217A-179：合同金额格 / 回款% 分母从 ProjectDetail 原行搬来，取的还是详情页已按 order-amount 算好的值，界面单",
    "src/app/(app)/projects/[id]/ProjectTeam.tsx": "D：编辑项目弹窗，订单阶段预计成交金额置灰，界面单",
    "src/packs/finance/lib/fee-algo.ts": "1217A-187：可开票算法的取数，合同金额只是交给唯一出口 可开票金额() 的入参类型，不展示、不合计",
    "src/packs/finance/lib/fee-card.ts": "1217A-196：总览卡费用卡，把这一行的合同金额等原样交给唯一出口 可开票金额() 算币种不同项数，不展示、不合计",
    "src/packs/finance/lib/invoice-list.ts": "D：财务页取数，加结算 / 已开票金额 / 开票%",
    "src/lib/project-core/contracts.ts": "多合同纯计算（金额第二刀 A 单）：读 contractAmount 只是「项目上那一格」的退路类型，合计在这里算，不是展示金额分支",
    "src/lib/project-core/contracts-sql.ts": "多合同 SQL 孪生（金额第二刀 G 单）：取带合同行的项目时 select 项目上那一格做合计的退路 / 展示金额的列，合计本身走 contracts.ts 合计合同 + order-amount 订单展示金额含来源",
    "src/packs/finance/lib/finance-required-db.ts": "推进必填财务项（T-0573）：读合同金额只作回款收齐的分母（回款比），不做展示 / 合计",
    "src/packs/finance/lib/proof-number.ts": "发票号归组（proof-db 超行拆出）：读的是发票表的金额（amount: true），不读合同金额",
    "src/packs/finance/lib/proof-db.ts": "发票、回款凭证、财务确认（金额第二刀 B1 单）：读的是发票表的金额（amount: true）和项目上手填的已开票金额，不读合同金额做展示 / 合计",
    "src/packs/finance/lib/proof-invoice-sum.ts": "从 proof-db.ts 搬出的已开票合计（T-1056）：读的是发票表的金额和项目上手填的已开票金额，不读合同金额做展示 / 合计",
    "src/packs/finance/lib/red-zero.ts": "红冲到 0 的项目（T-1056）：读的是发票表的金额，只判已开票合计是否冲到 0，不读项目合同金额",
    "src/lib/agent/query-contract-note.ts": "首页 AI 按合同金额筛选 / 排序时的说明文字（金额第二刀 H 单）：只判断查询规格里有没有这个字段名，不读金额",
    "src/lib/project/contract-card-db.ts": "合同卡取数（金额第二刀 H 单）：合同条目自己的取数，项目上那一格只做「还没有合同」时的提示，不是订单展示金额",
    "src/lib/enterprise-import/contract-cell-skip.ts": "导入跳过合同金额格（金额第二刀 H 单）：写入侧判断，不是展示金额",
    "src/packs/finance/ui/projects/id/finance/ContractExtraCard.tsx": "写入：合同金额是 0 的已签单从卡上补成正数，只提交、不展示（T-1056）",
    "src/lib/project/contracts-db.ts": "多合同取数（金额第二刀 A 单）：统一取合同金额的函数本身（改写合同列 / 合同金额们of），读项目上那一格做退路、带入计数按它数",
    "src/lib/project-core/invoice-amount.ts": "不改：可开票金额按合同金额算（开票口径，和展示金额无关）",
    "src/packs/finance/lib/other-fee-migrate.ts": "不改：迁移空跑只为算迁后可开票金额会不会变，读合同金额按开票口径，不做展示或合计（T-0499）",
    "src/packs/finance/lib/fee-impact.ts": "不改：改算法前算影响个数，按合同金额走同一个 可开票金额()（开票口径，不是展示金额）",
    "src/packs/finance/lib/invoice-closed.ts": "不改：财务管理关着时可开票金额由服务端按旧算式给，开票口径（1217A-211）",
    "src/packs/finance/lib/invoice-adjust.ts": "不改：财务手改可开票金额，开票口径",
    "src/packs/finance/lib/invoiced.ts": "不改：勾已开票的写入口，开票口径（C 单只在合并拦截处加条件）",
    "src/lib/agent/query.ts": "不改（B 单审后更正）：这里只是通用查询的列字典（登记原始列「商机金额」「合同金额」，不取数、不求和）；开着「财务管理」时每行的订单金额 / 订单币种 / 金额来源和合计，都在 tools.ts 的 query_records 里按统一取法算（只读创建人的行不给），合计另走 query_metric；所以字典本身不接",
    "src/lib/biz-core/field-perm-table.ts": "不改：字段权限的字段名叫法表，不取数",
    "src/lib/enterprise-import/project-target.ts": "C：导入写入，订单阶段预计成交金额跳过",
    "src/lib/enterprise-import/types.ts": "C：导入类型",
    "src/lib/enterprise-import/clean.ts": "C：导入清洗",
    "src/lib/enterprise-import/mapping.ts": "C：导入列映射",
    "src/lib/project/profile-rules.ts": "C：项目资料字段规则（写）",
    "src/lib/project-core/inline-edit.ts": "C：就地改（写）",
    "src/lib/flows/edit-project.ts": "C：改项目字段的服务端（写），订单阶段预计成交金额只读在这里拦（从 lib/project/db.ts 搬来，T-1798）",
    "src/lib/project/db.ts": "C：项目读写的服务端，contractAmount 只用于写入和判断",
    "src/lib/biz-core/required.ts": "不改：必填「金额」发生在赢单前（拆单第 3 节）",
    "src/lib/project/payment-sum.ts": "从 review-extras.ts 原样搬来（T-1706丁），不改（B 单核过）：复盘待办的回款判断，按合同金额算应收（回款口径），不是展示金额；第二刀回款凭证再议",
    "src/packs/board/lib/review-extras-db.ts": "不改（B 单核过）：同上（取合同金额 / 币种给回款判断）",
    "src/lib/project/history-deal-fill.ts": "不改：历史成交无合同补合同金额的脚本入口，只认合同金额",
    "src/lib/project/amount-pending.ts": "不改：金额待核标记，管预计成交金额，和结算无关（拆单第 3 节）",
    "src/lib/project-core/system-created.ts": "不改：判定「历史成交・无合同」（来源 + 订单阶段 + 合同金额空），只认合同金额",
    "scripts/ent-history-deal-fill-report.cjs": "不改：历史成交无合同补合同金额的只读报告，只认合同金额",
    "scripts/ent-money-switches-core.ts": "不改：开四个金额开关的脚本（T-0485），amount 是回款表的，只用来数外币回款有几笔没确认汇率，不展示、不合计项目金额",
    "scripts/ent-settle-diff.cjs": "不改：差额脚本，故意同时算「改前（预计成交金额）」和「改后（结算 → 合同 → 预计）」两套，对比用（B 单，只读）",
    // 守卫补扫单独的 amount: true 后新命中的（12-12 审查 A 单）：都不是项目金额
    "src/actions/customer-actions.ts": "误中：签约记录 / 商机（客户层）的 amount，不是项目金额",
    "src/lib/enterprise/customer-list-query.ts": "误中：客户列表的签约记录 amount",
    "src/app/(app)/customers/[id]/brief-load.ts": "误中：客户详情 AI 取签约记录 amount",
    "src/app/(app)/dashboard/page.tsx": "不改：首页「本月签约」读旧签约表 contract.amount，不是项目金额（拆单第 3 节，上线前在 3703 核一眼）",
    "src/packs/board/ui/overview/data.ts": "误中：团队版复盘读签约表 contract.amount",
    "src/lib/enterprise/merge-request.ts": "误中：项目回款（entProjectPayment）的 amount，不是项目金额",
    "src/lib/agent/project-tools.ts": "误中：项目回款的 amount",
    "src/lib/enterprise-import/apply.ts": "C：导入写入侧；这里命中的 amount: true 是商机预览读数，不是展示金额",
    "src/lib/project-core/edit-seen.ts": "编辑项目防互相盖掉（T-1222）：合同金额只列进连格组、按原值比对有没有被别人改过（撞车提示里回的也是这一格原值），不取项目金额做展示或合计",
    "src/packs/finance/lib/recon-import.ts": "核对表导入（T-0576）：读合同金额只作写前校验和核对有没有人改过，不展示、不合计",
    "src/packs/finance/lib/recon-steps.ts": "核对表写入、撤回（T-0576）：改合同金额的写入口、快照和日志，不合计",
    "src/lib/project/amount-mask.ts": "遮金额（E-1266）：只把金额 / 合同金额 / 结算各列在读出来的行上清零，不取数、不做展示（并车 1213-t2）",
    "src/lib/pack-read/finance-sql.mjs": "取消待核的判定 SQL（T-1056，原在财务包 cancel-rule.mjs，T-1808 搬来）：只判合同金额是否大于 0（签没签过），不取数展示；纯 JS 给脚本直接跑，引不了唯一函数",
    "src/packs/finance/lib/board/refund-new.ts": "退款登记（T-1056）：读退款表里待确认单的金额（占额度），不是项目金额",
    "src/lib/enterprise/ai-card-after.ts": "误中：AI 卡重复点的回话里那一笔回款（EntProjectPayment.amount），不是项目金额（T-1361）",
    "src/lib/project/contract-card-change.ts": "合同卡收成「发起变更」（T-1260）：只拿 1 去问改合同的闸补零放不放，不读、不展示合同金额",
    "src/packs/finance/lib/board/cancel-tell.ts": "取消后告诉该办的人（T-1432）：票和到账各自按币种合计，和财务核的「留下多少」比，读的是发票表、回款表，不是项目金额",
    "src/packs/finance/lib/board/cancel-revert.ts": "取消改回（T-1290）：确认过的到账减退款算净收款是不是 0，读的是回款表、退款表，不是项目金额",
    "src/packs/finance/lib/board/invoice-room.ts": "开票申请上的「合同还能开」（T-1390）：合同列先过 改写合同列，再交给发票卡那套 开票分母含算法 算可开票金额，不自己取数",
    "src/packs/channels/lib/balance-read.ts": "渠道余额（T-1135）：读渠道投入表的 amount，不是项目金额",
    "src/packs/finance/lib/recon-red.ts": "误中：发票表的 amount，只用来认哪几张红字原票已作废（T-1396）",
    "src/packs/finance/lib/board/ship-due.ts": "发货起算的应收日（T-1637）：读到账冲抵表的 amount，只判这一段到齐没有，不是项目金额",
    "src/packs/finance/lib/board/stage-db.ts": "付款阶段（T-1056）：读回款表这一笔的金额（改冲抵），不是项目金额，不展示合同金额",
  };
  const 命中 = /contractAmount|_sum: ?\{ ?(amount|contractAmount)|\bamount: true/;
  function 扫(dir: string, out: string[] = []): string[] {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== "generated" && e.name !== "node_modules" && e.name !== "handson") 扫(f, out); }
      else if (/\.(ts|tsx|cjs|mjs)$/.test(e.name)) out.push(f);
    }
    return out;
  }
  // 补扫 scripts/（12-12 审查 A 单：脚本里自己取项目金额也要登记）
  const 全 = [...扫(path.join(ROOT, "src")), ...扫(path.join(ROOT, "scripts"))].map((f) => ({ 相对: path.relative(ROOT, f), 文: fs.readFileSync(f, "utf8") }));
  const 已接仍直读: Record<string, { 处: number; 因: string }> = {
    "src/packs/finance/lib/board/contract-extra-db.ts": { 处: 1, 因: "只判合同那一格是不是 0，决定挂不挂「先改合同金额」，不取数展示（T-1056）" },
    "src/packs/finance/lib/board/platform-amount.ts": { 处: 2, 因: "平台单填订单金额的写入口（T-1056）：只判合同金额填没填，决定要不要把预计成交金额一起改成订单金额，不展示、不合计" },
    "src/app/(app)/customers/[id]/project-zone.ts": { 处: 3, 因: "客户页项目列表 select（结算三列随开关一起带上，展示走唯一函数）；清看不到项目的金额里置空合同金额（遮钱，不取数）；给 换合同合计 传空值占位，不读" },
    "src/packs/board/ui/overview/project-stats.ts": { 处: 10, 因: "类型 / 内存分组的 _sum.amount 结构（已是展示金额）、后售行 select（随开关带结算三列）、遮金额分组的组类型（E-1266，遮的那批记 0），取数都经唯一函数与 SQL 孪生" },
    "src/packs/channels/lib/credit-load.ts": { 处: 1, 因: "撞单归属（T-1629）：取成交项目的 select，随开关带结算三列，金额走 订单展示金额" },
    "src/packs/channels/lib/channel-stats-db.ts": { 处: 2, 因: "取渠道底 select（随开关带结算三列，合计走 合计金额）；渠道投入表 amount 不是项目金额" },
    "src/lib/agent/tools.ts": { 处: 11, 因: "签约记录 / 回款表 amount 不是项目金额（6 处）；创建人遮钱列名单；list_projects select 随开关带结算三列；创建人只读遮钱（含结算三列）" },
    "src/packs/finance/lib/commission-db.ts": { 处: 3, 因: "固定实际提成的 select 与参数类型、固定实际提成函数的项目参数类型（67C 第三轮带币种）：固定时的成交金额口径归 C 单（加「已确认」门），读卡已走 订单展示金额含来源" },
    "src/packs/finance/lib/commission-formula-calc.ts": { 处: 4, 因: "提成公式的「合同金额」「可开票金额」两项要的就是合同金额本身（T-0699），走 合同金额们of / 可开票金额()；成交金额由调用方走 订单展示金额 传进来" },
    "src/lib/project/contract-seed.ts": { 处: 10, 因: "T-0399 带入现有订单合同的脚本逻辑：读项目上的合同金额 / 币种做范围判断和写合同行，前后对比里再走唯一函数算展示金额；一次性数据脚本，不是各处金额的取数入口" },
    "src/packs/finance/lib/settle-history.ts": { 处: 8, 因: "67E 历史迁移脚本：按 amount / 合同金额分档写结算列（只读旧列、不做展示），只在迁移时跑一次，不是各处金额的取数入口" },
    "src/packs/finance/lib/board/cancel-db.ts": { 处: 1, 因: "确认取消（T-1056）：读合同明细表生效行按币种合计，只作留下金额的上限校验（写入侧），不展示合同金额" },
    "src/packs/finance/lib/board/todo-detail.ts": { 处: 2, 因: "财务对照面板（T-1241、T-1283）：读退款表的 amount 算退完还剩多少，不是项目金额；另一处把项目的合同列交给 改写合同列 再走唯一函数" },
    "src/packs/finance/lib/board/stage-card.ts": { 处: 2, 因: "付款阶段卡（T-1056）：读回款表、发票表的 amount（到账和开票明细），不是项目金额" },
    "src/packs/finance/lib/board/change-guard.ts": { 处: 5, 因: "改合同的闸（T-1056）：只判改之前是不是 0、是不是没填，改之后是不是正数，决定放不放、调不调付款阶段；比合计走 取项目合同金额，不展示" },
    "src/packs/finance/lib/board/invoice-ask-db.ts": { 处: 3, 因: "开票卡（T-1056）：三处读的是合同明细表（应收上限的分币种行）、发票表（已开）、回款表（已到账）的 amount，只作超额提醒，不是项目合同金额；项目上那一格经 合同格列 / 取项目合同金额 交给 应收of" },
    "src/packs/finance/lib/board/stage-receivable.ts": { 处: 1, 因: "付款阶段应收（T-1056）：读合同明细表生效行，按币种交给 应收of 算应收（回款口径，可多币种，order-amount 的单一展示金额表达不了）。项目上那一格经 合同格列 / 取项目合同金额" },
    "src/lib/project/list.ts": { 处: 5, 因: "后筛候选 / 取全 select（随开关带结算三列）、流失拆列（线索阶段，不是订单展示）、创建人遮钱、行映射（开着才带结算三列、创建人只读置空）" },
    "src/lib/agent/report-run.ts": { 处: 2, 因: "签约表 contract.amount（团队版，不是项目金额）一处；企业版按项目的 select 里 amount 与 合计金额列of(开) 并列，开着时金额走统一取法（期间口径不变）" },
    "src/lib/project/board.ts": { 处: 1, 因: "卡片类型声明" },
    "src/lib/project/required-fill.ts": { 处: 3, 因: "必填判断（T-0610）：取底价币种时把合同金额交给 订单展示金额（只取币种）一处，另两处是「合同金额 / 金额填没填」的必填判断，不展示、不合计" },
    "src/packs/finance/lib/board/refund-card.ts": { 处: 2, 因: "登记退款选「退哪笔到账」：读的是那一笔到账自己的金额（EntProjectPayment.amount），用来认是哪一笔，不是合同或项目金额；另一处（T-1526）读发票表自己的 amount，交给 发票超留下 数取消后还有几张没作废，也不是合同金额" },
    "src/packs/finance/lib/payment-pct.ts": { 处: 1, 因: "总览卡回款%（12-16 审后）：把页面已有的合同金额 / 结算三列原样交给 订单展示金额含来源 取分母（口径同它），不自己取数" },
    "src/lib/review/metrics.ts": { 处: 4, 因: "（1214A amtFix 多一处：外币回款先冲同币种合同，要判项目有没有这个币种的合同）回款：应收 = 合同金额 − 已回款，是回款口径不是展示金额；第二刀回款凭证上线后再议是否改按结算（B 单定：第一刀不接，需总控 / Even 确认）" },
  };
  const 直读行数 = (文: string) => 文.split("\n").filter((l) => 命中.test(l) && !/^\s*(\/\/|\*|\/\*)/.test(l)).length;
  const 本体 = new Set(["src/lib/project/order-amount.ts", "src/lib/project-core/order-amount.ts"]);
  const 引唯一函数 = (文: string) => /from ["'](?:@\/lib\/project(?:-core)?|\.)\/order-amount["']/.test(文);

  it("读 contractAmount / 合计项目金额的文件：要么 import order-amount，要么在白名单（新增的不许悄悄自己取）", () => {
    const 野 = 全.filter((x) => 命中.test(x.文) && !引唯一函数(x.文) && !本体.has(x.相对) && !(x.相对 in 白名单)).map((x) => x.相对);
    expect(野, "新增文件直接读合同金额 / 项目金额做展示或合计：改走 lib/project/order-amount.ts，写入 / 非展示的才进白名单并写明理由").toEqual([]);
  });
  it("白名单不许发霉：名单里的文件都还在、还命中、还没接唯一函数（接上了就从名单删）", () => {
    const 有 = new Map(全.map((x) => [x.相对, x]));
    const 坏: string[] = [];
    for (const k of Object.keys(白名单)) {
      const x = 有.get(k);
      if (!x) 坏.push(`${k}：文件不在了`);
      else if (!命中.test(x.文)) 坏.push(`${k}：已不再读合同金额，从白名单删掉`);
      else if (引唯一函数(x.文)) 坏.push(`${k}：已经走唯一函数，从白名单删掉`);
    }
    expect(坏).toEqual([]);
    for (const [k, 因] of Object.entries(白名单)) expect(因.length, k).toBeGreaterThan(3);
  });
  it("已接文件也逐处登记：import 了唯一函数不等于整个放行——每个文件里仍直读 contractAmount / amount 的处数钉住，多一处就红（要写理由）", () => {
    const 实: Record<string, number> = {};
    for (const x of 全) if (引唯一函数(x.文) && !本体.has(x.相对) && 直读行数(x.文) > 0) 实[x.相对] = 直读行数(x.文);
    expect(实).toEqual(Object.fromEntries(Object.entries(已接仍直读).map(([k, v]) => [k, v.处])));
    for (const [k, v] of Object.entries(已接仍直读)) expect(v.因.length, k).toBeGreaterThan(5);
  });
  it("已经走唯一函数的文件不许绕回：它们不再手写「合同金额优先」那套（contractAmount ?? / != null 取数）", () => {
    const 已接 = 全.filter((x) => 引唯一函数(x.文) && !本体.has(x.相对));
    expect(已接.length).toBeGreaterThan(5);
    // 只看最典型的手写取法：`contractAmount != null ? … : …amount`；这些文件现在都没有
    const 手写 = 已接.filter((x) => /contractAmount\s*(!=|!==)\s*null\s*\?/.test(x.文)).map((x) => x.相对);
    expect(手写).toEqual([]);
  });
});
