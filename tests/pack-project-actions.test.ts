import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ 勾已开票: vi.fn(), 填结算: vi.fn(), 确认结算: vi.fn(), 撤销确认结算: vi.fn(), 改已开票金额: vi.fn(), 清看到的: vi.fn(), 标提成已线下结清: vi.fn(), 判待判定提成: vi.fn(), 存项目底价: vi.fn(), 只提醒话: vi.fn(), 结清会清取消金额: vi.fn() }));
vi.mock("@/packs/finance/lib/invoiced", () => ({ 勾已开票: h.勾已开票 }));
vi.mock("@/packs/finance/lib/settle-write", () => ({ 填结算: h.填结算, 确认结算: h.确认结算, 撤销确认结算: h.撤销确认结算, 改已开票金额: h.改已开票金额 }));
vi.mock("@/packs/finance/lib/settle-view", () => ({ 清看到的: h.清看到的 }));
vi.mock("@/packs/finance/lib/commission-offline", () => ({ 标提成已线下结清: h.标提成已线下结清, 判待判定提成: h.判待判定提成 }));
vi.mock("@/packs/finance/ui/projects/commission-actions", () => ({ 存项目底价: h.存项目底价 }));
vi.mock("@/packs/finance/lib/finance-required-db", () => ({ 只提醒话: h.只提醒话 }));
vi.mock("@/packs/finance/lib/board/cancel-revert", () => ({ 结清会清取消金额: h.结清会清取消金额 }));

import { 项目动作口of } from "@/packs/project-actions";

type 任意 = (...a: unknown[]) => unknown;
const 名们 = Object.keys(h) as (keyof typeof h)[];
beforeEach(() => 名们.forEach((n) => h[n].mockReset()));

describe("没装时", () => {
  const 口 = 项目动作口of(() => false) as unknown as Record<string, 任意>;
  it("回关着的值，不调包里代码", async () => {
    for (const n of ["勾已开票", "填结算", "确认结算", "撤销确认结算", "改已开票金额", "标提成已线下结清", "判待判定提成", "存项目底价"]) expect(await 口[n](), n).toEqual({ ok: false, error: "没有开通财务" });
    expect(口.清看到的({})).toBeNull();
    expect(await 口.结清会清取消金额()).toBe(false);
    expect(await 口.只提醒话()).toBe("");
    名们.forEach((n) => expect(h[n], n).not.toHaveBeenCalled());
  });
});

describe("装着时", () => {
  const 口 = 项目动作口of(() => true) as unknown as Record<string, 任意>;
  it("原样转调", async () => {
    for (const n of 名们) {
      h[n].mockReturnValue(n);
      expect(await 口[n]("甲", "乙", "丙"), n).toBe(n);
      expect(h[n].mock.calls[0].slice(0, 2), n).toEqual(["甲", "乙"]);
    }
  });
  it("错误原样抛", async () => {
    for (const n of 名们) {
      const 错 = new Error(n);
      h[n].mockImplementation(() => { throw 错; });
      await expect((async () => 口[n]("甲", "乙", "丙"))(), n).rejects.toBe(错);
    }
  });
});
