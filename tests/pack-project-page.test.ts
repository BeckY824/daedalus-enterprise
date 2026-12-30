/** 项目页口（T-1707 己）：没装财务、教练时各口回「能力关着」的值、不调包里代码；装着时原样转调、错误原样抛出 */
import { describe, expect, it, vi } from "vitest";
import { 项目页口of } from "@/packs/project-page";

const 假 = vi.hoisted(() => new Map<string, ReturnType<typeof vi.fn>>());
const 造 = vi.hoisted(() => (...名们: string[]) => Object.fromEntries(名们.map((n) => { const f = vi.fn(); 假.set(n, f); return [n, f]; })));
vi.mock("@/packs/finance/ui/projects/id/finance/load", () => 造("读财务挂载"));
vi.mock("@/packs/finance/lib/board/commission-unpaid", () => 造("读未到账"));
vi.mock("@/packs/finance/lib/board/accept-day", () => 造("读验收日格"));
vi.mock("@/packs/finance/lib/board/stock-pick", () => 造("挂备货灰项"));
vi.mock("@/packs/finance/lib/commission-db", () => 造("事务里负责人的口径", "读底价提示", "读项目提成"));
vi.mock("@/packs/finance/lib/base-price-required", () => 造("底价谁填", "商机漏底价"));
vi.mock("@/packs/finance/lib/settle-card", () => 造("结算格of", "费用卡取", "确认后提成取"));
vi.mock("@/packs/finance/lib/fee-algo", () => 造("读算法包", "其他费用已迁出"));
vi.mock("@/packs/finance/lib/invoice-closed", () => 造("关着可开票格of"));
vi.mock("@/packs/coach/lib/coach-topic-db", () => 造("读项目主题"));
vi.mock("@/packs/finance/lib/payment-db", () => 造("列回款", "列已退"));
vi.mock("@/packs/finance/lib/invoiced", () => 造("已开票格of", "已开票了", "开票按金额开着", "费用口径of"));
vi.mock("@/packs/finance/lib/proof-db", () => 造("改写已开票列"));
vi.mock("@/packs/finance/lib/proof-card-db", () => 造("凭证卡数据of", "撤销确认入口of"));
vi.mock("@/packs/finance/lib/commission-offline", () => 造("待判定改由谁办"));

type 任意口 = Record<string, (...参: unknown[]) => unknown>;
const 格 = { 备货选项: [] };
const 行们 = [{ id: "a" }];
const 参们: Record<string, unknown[]> = { 挂备货灰项: [格, {}, {}], 改写已开票列: [行们] };
const 参 = (名: string) => 参们[名] ?? [1, 2, 3];
const 没装回: Record<string, unknown> = {
  读财务挂载: {}, 读未到账: null, 读验收日格: {}, 挂备货灰项: 格,
  事务里负责人的口径: { 口径: "底价", 结算金额比例: null, 底价视同: "底价" }, 读底价提示: null, 读项目提成: null,
  底价谁填: { 能填: false, 话: "" }, 商机漏底价: null, 结算格of: undefined, 费用卡取: undefined, 确认后提成取: undefined,
  读算法包: undefined, 其他费用已迁出: false, 关着可开票格of: null, 读项目主题: null, 列回款: [], 列已退: [],
  已开票格of: undefined, 已开票了: false, 开票按金额开着: false, 费用口径of: { 居间费: true, 其他费用: true }, 改写已开票列: 行们,
  凭证卡数据of: null, 撤销确认入口of: null, 待判定改由谁办: null,
};

describe("项目页口", () => {
  it("每个口都在表里", () => {
    expect(Object.keys(项目页口of()).sort()).toEqual(Object.keys(没装回).sort());
  });

  it("没装：回固定值，一次也不调包里代码", async () => {
    const 口 = 项目页口of(() => false) as unknown as 任意口;
    for (const [名, 值] of Object.entries(没装回)) expect(await 口[名](...参(名)), 名).toEqual(值);
    for (const [名, f] of 假) expect(f, 名).not.toHaveBeenCalled();
  });

  it("装着：参数和返回值原样转调", async () => {
    const 口 = 项目页口of(() => true) as unknown as 任意口;
    for (const 名 of Object.keys(没装回)) {
      const 回 = { 名 };
      假.get(名)!.mockReturnValueOnce(回);
      expect(await 口[名](...参(名)), 名).toBe(回);
      expect(假.get(名), 名).toHaveBeenLastCalledWith(...参(名));
    }
  });

  it("装着：出错原样抛出", async () => {
    const 口 = 项目页口of(() => true) as unknown as 任意口;
    const 错 = new Error("坏了");
    for (const 名 of Object.keys(没装回)) {
      假.get(名)!.mockImplementationOnce(() => { throw 错; });
      await expect((async () => 口[名](...参(名)))(), 名).rejects.toBe(错);
    }
  });

  it("只看自己那个包", async () => {
    const 只教练 = 项目页口of((包) => 包 === "教练") as unknown as 任意口;
    假.forEach((f) => f.mockReset());
    for (const 名 of Object.keys(没装回)) await 只教练[名](...参(名));
    expect([...假].filter(([, f]) => f.mock.calls.length).map(([名]) => 名)).toEqual(["读项目主题"]);
  });
});
