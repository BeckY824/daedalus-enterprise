import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ 带验收事件: vi.fn(), 删到账凭证: vi.fn(), 认批次附件: vi.fn(), 删验收报告行: vi.fn(), 待办原件: vi.fn(), 认凭证挂件: vi.fn(), 凭证所在: vi.fn(), 能看改价全部: vi.fn() }));
vi.mock("@/lib/project/finance-board/stage-db", () => ({ 带验收事件: h.带验收事件 }));
vi.mock("@/lib/project/finance-board/platform-attach", () => ({ 删到账凭证: h.删到账凭证, 认批次附件: h.认批次附件, 已确认凭证不能删话: "已确认" }));
vi.mock("@/lib/project/finance-board/accept-day", () => ({ 删验收报告行: h.删验收报告行 }));
vi.mock("@/lib/project/finance-board/todo-detail", () => ({ 待办原件: h.待办原件 }));
vi.mock("@/lib/project/proof-db", () => ({ 认凭证挂件: h.认凭证挂件, 凭证所在: h.凭证所在 }));
vi.mock("@/lib/project/finance-board/price-read", () => ({ 能看改价全部: h.能看改价全部 }));
vi.mock("@/packs/feishu/lib/feishu-attach", () => ({ 原文附件名: "原文.txt" }));

import { 附件口of } from "@/packs/attachment-steps";

type 任意 = (...a: unknown[]) => unknown;
const 名们 = Object.keys(h) as (keyof typeof h)[];
beforeEach(() => 名们.forEach((n) => h[n].mockReset()));

describe("没装时", () => {
  const 口 = 附件口of(() => false) as unknown as Record<string, 任意>;
  it("回关着的值，不调包里代码", async () => {
    const 没有 = { 错: "找不到这个附件", 状态: 404 };
    expect(await 口.认凭证挂件({ paymentId: "p" }, false)).toEqual(没有);
    expect(await 口.认凭证挂件({ invoiceId: "i" }, false)).toEqual(没有);
    expect(await 口.认凭证挂件({}, false)).toBeNull();
    expect(await 口.认批次附件({ settleId: "s" }, false)).toEqual(没有);
    expect(await 口.能看改价全部()).toBe(false);
    expect(await 口.删到账凭证()).toBe(false);
    expect(await 口.待办原件()).toBeNull();
    expect(await 口.删验收报告行()).toBeUndefined();
    const a = { paymentId: "p" };
    expect(await 口.凭证所在(a)).toBe(a);
    expect(await 口.带验收事件("项目", new Date(0), async () => "存了")).toBe("存了");
    expect(口.原文附件名()).toBe("");
    名们.forEach((n) => expect(h[n], n).not.toHaveBeenCalled());
  });
});

describe("装着时", () => {
  const 口 = 附件口of(() => true) as unknown as Record<string, 任意>;
  it("原样转调", async () => {
    for (const n of 名们) {
      h[n].mockReturnValue(n);
      const 回 = await 口[n]("甲", "乙", "丙");
      expect(回, n).toBe(n === "删验收报告行" ? undefined : n);
      expect(h[n].mock.calls[0].slice(0, 2), n).toEqual(n === "凭证所在" ? ["甲"] : ["甲", "乙"]);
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
