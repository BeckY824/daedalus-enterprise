import { beforeEach, describe, expect, it, vi } from "vitest";

// 包里的函数换成记名字和入参的假件：这里只验口——装着原样转调，没装回空值且不调
const 调过 = vi.hoisted(() => [] as [string, unknown[]][]);
const 假 = vi.hoisted(() => (名: string) => (...参: unknown[]) => { 调过.push([名, 参]); return 名; });
vi.mock("@/packs/finance/lib/invoiced", () => ({ 开票和结算动作们: ["开票动作"], 已开票历史文: 假("历史文"), 已开票明细人: 假("明细人") }));
vi.mock("@/packs/finance/lib/commission", () => ({ 提成负责人: 假("提成负责人") }));
vi.mock("@/packs/finance/lib/commission-db", () => ({ 能看提成: 假("能看提成"), 底价对我隐藏: 假("隐藏") }));
vi.mock("@/packs/finance/lib/fee-values", () => ({ 费用值动作: "费用动作", 我看得到的费用字段ids: 假("字段ids"), 我看得到的费用字段集: 假("字段集") }));
vi.mock("@/packs/finance/lib/board/invoice-ask-taken", () => ({ 告诉接手人退回的开票: 假("告诉") }));

const { 客户历史口of } = await import("@/packs/customer-history");

const 件们 = [["已开票历史文", "历史文"], ["已开票明细人", "明细人"], ["提成负责人", "提成负责人"], ["能看提成", "能看提成"], ["底价对我隐藏", "隐藏"], ["我看得到的费用字段ids", "字段ids"], ["我看得到的费用字段集", "字段集"], ["告诉接手人退回的开票", "告诉"]] as const;
const 调 = (口: ReturnType<typeof 客户历史口of>, 名: (typeof 件们)[number][0], 参: unknown[]) => (口[名] as (...a: unknown[]) => unknown)(...参);

describe("客户历史口", () => {
  beforeEach(() => { 调过.length = 0; });

  it("装着：原样转调，参数和返回值都不动", async () => {
    const 口 = 客户历史口of(() => true);
    const 参 = [{}, {}];
    for (const [名, 记] of 件们) expect(await 调(口, 名, 参), 名).toBe(记);
    expect(调过.map(([n]) => n)).toEqual(件们.map(([, n]) => n));
    expect(调过.every(([, p]) => p[0] === 参[0] && p[1] === 参[1])).toBe(true);
    expect([口.开票和结算动作们(), 口.费用值动作()]).toEqual([["开票动作"], "费用动作"]);
  });

  it("没装财务：动作和字段是空的，底价按藏着、提成不给看，包里的代码一个不调", async () => {
    const 口 = 客户历史口of(() => false);
    const 值: Record<string, unknown> = {};
    for (const [名] of 件们) 值[名] = await 调(口, 名, ["负责人", null]);
    expect(值).toEqual({ 已开票历史文: { 文: "", 因: [] }, 已开票明细人: [], 提成负责人: "负责人", 能看提成: false, 底价对我隐藏: true, 我看得到的费用字段ids: [], 我看得到的费用字段集: new Set(), 告诉接手人退回的开票: undefined });
    expect([口.开票和结算动作们(), 口.费用值动作()]).toEqual([[], ""]);
    expect(调过).toEqual([]);
  });
});
