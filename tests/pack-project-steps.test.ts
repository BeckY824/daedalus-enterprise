/** 项目口（T-1707 丙）：没装财务时各口回空值、不调包里代码；装着时原样转调、错误原样抛出 */
import { describe, expect, it, vi } from "vitest";
import { 项目口of } from "@/packs/project-steps";

const 假 = vi.hoisted(() => new Map<string, ReturnType<typeof vi.fn>>());
const 造 = vi.hoisted(() => (...名们: string[]) => Object.fromEntries(名们.map((n) => { const f = vi.fn(); 假.set(n, f); return [n, f]; })));
vi.mock("@/packs/finance/lib/board/cancel-revert", () => 造("取消改回拦"));
vi.mock("@/packs/finance/lib/board/price-advance", () => 造("推进低价话", "结局带往前话"));
vi.mock("@/packs/finance/lib/board/price-db", () => 造("改项目低价话"));
vi.mock("@/packs/finance/lib/board/shipment-gate", () => 造("发货堵改", "发货堵走", "手清备货"));
vi.mock("@/packs/finance/lib/board/change-guard", () => 造("项目钱要走改合同", "是补零", "是新填", "取消不补零", "记补零"));
vi.mock("@/packs/finance/lib/board/gate-db", () => 造("读财务必填"));
vi.mock("@/packs/finance/lib/finance-required-db", () => 造("财务步还差", "财务拦下"));
vi.mock("@/packs/finance/lib/commission-offline", () => 造("待判定结清提醒", "补底价提醒标已读"));
vi.mock("@/packs/finance/lib/board/stage-db", () => 造("记签约事件", "调平付款阶段"));
vi.mock("@/packs/finance/lib/board/accept-day", () => 造("验收勾选事件在", "对齐验收在"));
vi.mock("@/packs/finance/lib/fee-algo", () => 造("其他费用已迁出"));
vi.mock("@/packs/finance/lib/commission-formula-autofix", () => 造("公式补齐补固定"));
vi.mock("@/packs/finance/lib/commission-db", () => 造("分到人补底价提醒", "提醒补底价", "一律看得到底价"));
vi.mock("@/packs/finance/lib/commission-import-skip", () => 造("是导入单不计"));
vi.mock("@/packs/finance/lib/board/has-records", () => 造("记历史补录放行"));
vi.mock("@/packs/finance/lib/fee-values", () => 造("读可见费用日志页带扫到", "看得到金额", "看得到金额的"));
vi.mock("@/packs/finance/lib/base-price-log-mask", () => 造("遮日志底价"));
vi.mock("@/packs/finance/lib/payment-db", () => 造("合同附件后推进"));
vi.mock("@/packs/finance/lib/order-fx-db", () => 造("进订单补取"));
vi.mock("@/packs/finance/lib/base-price-required", () => 造("读底价格", "缺必填话"));

type 任意口 = Record<string, (...参: unknown[]) => unknown>;
const 参 = [1, 2, 3, 4, "签订合同", [], {}];
const 做完 = undefined;
const 没装回: Record<string, unknown> = {
  结局带往前话: null, 取消改回拦: null, 发货堵走: null, 发货堵改: null, 推进低价话: null, 改项目低价话: null, 财务拦下: null, 财务步还差: null,
  缺必填话: "「签订合同」还差必填：；补齐再推",
  读财务必填: {}, 读底价格: { 填了: false, 不要: true },
  项目钱要走改合同: null, 是补零: false, 是新填: false, 取消不补零: false, 记补零: null, 其他费用已迁出: false,
  待判定结清提醒: 做完, 记签约事件: 做完, 调平付款阶段: 做完, 验收勾选事件在: 做完, 公式补齐补固定: null, 分到人补底价提醒: 做完, 手清备货: 做完,
  是导入单不计: false, 提醒补底价: 0, 记历史补录放行: 做完, 一律看得到底价: false, 读可见费用日志页带扫到: null, 看得到金额: null, 看得到金额的: new Set(),
  补底价提醒标已读: 做完, 合同附件后推进: [], 对齐验收在: 做完, 进订单补取: 做完,
  遮日志底价: "照样遮",
};

describe("项目口", () => {
  it("口和包里的函数一一对上", () => {
    expect(Object.keys(项目口of()).sort()).toEqual(Object.keys(没装回).sort());
    expect([...假.keys()].sort()).toEqual(Object.keys(没装回).sort());
  });

  it("没装财务：回空值，不调包里代码", async () => {
    const 口 = 项目口of(() => false) as unknown as 任意口;
    for (const [名, 值] of Object.entries(没装回)) {
      if (名 === "遮日志底价") {
        假.get(名)!.mockReturnValueOnce("遮过");
        expect(await 口[名](...参.slice(0, 3)), 名).toBe("遮过");
        expect(假.get(名), "一律遮").toHaveBeenLastCalledWith(参[0], 参[1], 参[2], true);
        continue;
      }
      expect(await 口[名](...参), 名).toEqual(值);
      expect(假.get(名), 名).not.toHaveBeenCalled();
    }
  });

  it("装着：参数原样转给包，错误原样抛出", async () => {
    const 装 = vi.fn(() => true);
    const 口 = 项目口of(装) as unknown as 任意口;
    for (const 名 of Object.keys(没装回)) {
      const f = 假.get(名)!;
      const 这次 = 名 === "遮日志底价" ? 参.slice(0, 3) : 参;
      f.mockReturnValueOnce("回");
      const 回 = await 口[名](...这次);
      expect(f, 名).toHaveBeenLastCalledWith(...这次, ...(名 === "遮日志底价" ? [false] : []));
      if (没装回[名] !== 做完) expect(回, 名).toBe("回");
      const 错 = new Error(名);
      f.mockImplementationOnce(() => { throw 错; });
      await expect((async () => 口[名](...这次))(), 名).rejects.toBe(错);
    }
    expect(装).toHaveBeenCalledWith("财务");
  });
});
