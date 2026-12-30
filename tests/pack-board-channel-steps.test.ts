import { beforeEach, describe, expect, it, vi } from "vitest";
import { 看板口of } from "@/packs/board-steps";
import { 渠道口of } from "@/packs/channel-steps";

const 包里 = vi.hoisted(() => ({ 点阵: vi.fn(), 三态: vi.fn(), 复盘卡: vi.fn(), 常用: vi.fn(), 最近: vi.fn(), 存渠道: vi.fn() }));
vi.mock("@/packs/board/lib/review-tabs-db", () => ({ 复盘点阵of: 包里.点阵 }));
vi.mock("@/packs/board/lib/board-tri-dots", () => ({ 看板三态点: 包里.三态 }));
vi.mock("@/packs/board/lib/review-card", () => ({ 生成项目复盘卡: 包里.复盘卡 }));
vi.mock("@/packs/channels/lib/channel-recent", () => ({ 带常用: 包里.常用, 我的最近用过: 包里.最近 }));
vi.mock("@/packs/channels/ui/actions", () => ({ saveChannel: 包里.存渠道 }));

const 渠道们 = [{ id: "c1" }, { id: "c2" }];
const 渠道 = { name: "n", phone: null, remark: null };
beforeEach(() => Object.values(包里).forEach((f) => f.mockReset().mockResolvedValue("包里的")));

describe("看板口、渠道口", () => {
  it("没装：回空的、说没开通，包里代码一个不调", async () => {
    const 板 = 看板口of(() => false);
    const 道 = 渠道口of(() => false);
    const 点阵 = await 板.复盘点阵of(["u1"]);
    expect(点阵.天.every((d) => d.条 === 0)).toBe(true);
    expect(await 板.看板三态点([])).toBeUndefined();
    expect(await 板.生成项目复盘卡("p1", "u1")).toEqual({ ok: false, error: "项目复盘卡暂未开通" });
    expect(await 道.带常用(渠道们, "u1")).toEqual(渠道们);
    expect(await 道.我的最近用过("u1")).toEqual({ 渠道: [], 国家: [], 业务线: [] });
    expect(await 道.saveChannel(渠道)).toEqual({ ok: false, error: "渠道管理暂未开通" });
    for (const f of Object.values(包里)) expect(f).not.toHaveBeenCalled();
  });

  it("装着：参数原样转给包里，结果原样回来", async () => {
    const 板 = 看板口of(() => true);
    const 道 = 渠道口of(() => true);
    expect([await 板.复盘点阵of(["u1"]), await 板.看板三态点([]), await 板.生成项目复盘卡("p1", "u1"), await 道.带常用(渠道们, "u1"), await 道.我的最近用过("u1"), await 道.saveChannel(渠道)]).toEqual(Array(6).fill("包里的"));
    expect(包里.点阵.mock.calls).toEqual([[["u1"]]]);
    expect(包里.三态.mock.calls).toEqual([[[]]]);
    expect(包里.复盘卡.mock.calls).toEqual([["p1", "u1"]]);
    expect(包里.常用.mock.calls).toEqual([[渠道们, "u1"]]);
    expect(包里.最近.mock.calls).toEqual([["u1"]]);
    expect(包里.存渠道.mock.calls).toEqual([[渠道]]);
  });
});
