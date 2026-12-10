/**
 * 渠道看板按主渠道算（总第 2 份 2-一-1）+ 漏斗零值柱宽（2-一-2b / T-0240）：纯函数，不碰库。
 * 角色：渠道运营只看到自己负责的几个子渠道、市场管理看得到更多（可见范围由页面读库时收，这里证明聚合只并「传进来的行」，不把没传的子渠道补回来）
 */
import { describe, expect, it } from "vitest";
import { 按主渠道算看板, 算看板, 漏斗柱宽类, 合并期数, type 看板底数, type 渠道期数, type 看板子渠道 } from "@/lib/enterprise/channel-dash";
import type { 主渠道行 } from "@/lib/enterprise/channel-main-core";

const 数 = (线索: number, 商机: number, 订单 = 0, 名单?: 渠道期数["名单"]): 渠道期数 => ({
  线索, 已判定: 线索, 有效: 商机, 商机, 订单, 成交: 订单 ? [{ 币种: "CNY", 合计: 订单 * 100 }] : [], 投入: [], 起线索: 线索, 起有效: 商机, 起转商机: 商机, ...(名单 ? { 名单 } : {}),
});
const 主: 主渠道行[] = [
  { id: "mA", name: "主A", allowSub: true, selfDev: false, category: null, active: true, sort: 0, ownerId: "u1", ownerName: "负责人一", attr: "公域引流" },
  { id: "mB", name: "主B", allowSub: true, selfDev: false, category: null, active: true, sort: 1, ownerId: null, ownerName: null, attr: null },
];
const 子 = (id: string, mainId: string | null, 投入数 = 0, platform: string | null = null): 看板子渠道 => ({ id, name: `${id}名`, attr: null, channelOwnerName: "某人", 投入数, mainId, platform });
const 全 = (m: Record<string, 渠道期数>) => ({ 本月: m, 本季: m, 全部: m }) as 看板底数;
const 底 = 全({ a1: 数(40, 8, 2, { 列表: 30, 公海: 10, 商机公海: 0, 订单公海: 0 }), a2: 数(20, 0), b1: 数(50, 5, 1) });

describe("漏斗柱宽类", () => {
  it("零值严格为 0 宽，小值给最小 15%，总线索 0 时全 0", () => {
    expect(漏斗柱宽类(0, 100)).toBe("chan-w0");
    expect(漏斗柱宽类(1, 1000)).toBe("chan-w15");
    expect(漏斗柱宽类(100, 100)).toBe("chan-w100");
    expect(漏斗柱宽类(0, 0)).toBe("chan-w0");
    expect(漏斗柱宽类(5, 0)).toBe("chan-w0");
  });
});

describe("看板按主渠道聚合", () => {
  const 渠道们 = [子("a1", "mA"), 子("a2", "mA", 1), 子("b1", "mB")];
  it("数按主渠道相加，渠道数 = 主渠道数，TOP5 / 预警按主渠道一行", () => {
    const 主看 = 按主渠道算看板(渠道们, 底, 主);
    expect(主看.渠道们.map((r) => r.id)).toEqual(["mA", "mB"]);
    expect(主看.子们.get("mA")).toEqual(["a1", "a2"]);
    const k = 算看板(主看.渠道们, 主看.底数.全部, false);
    expect(k.渠道数).toBe(2);
    expect(k.线索).toBe(110);
    expect(k.商机).toBe(13);
    expect(k.榜.map((x) => [x.id, x.线索])).toEqual([["mA", 60], ["mB", 50]]);
    expect(k.榜[0].名单).toEqual({ 列表: 30, 公海: 10, 商机公海: 0, 订单公海: 0 });
    // 同一批子渠道按子渠道算，总数不变
    const 子看 = 算看板(渠道们, 底.全部, false);
    expect(子看.线索).toBe(k.线索);
    expect(子看.订单).toBe(k.订单);
    expect(子看.渠道数).toBe(3);
  });
  it("环形图按主渠道自己的属性 / 负责人，去补录落到名下第一个没录投入的子渠道", () => {
    const 主看 = 按主渠道算看板(渠道们, 底, 主);
    expect(主看.渠道们[0]).toMatchObject({ attr: "公域引流", channelOwnerName: "负责人一" });
    expect(主看.渠道们[1].channelOwnerName).toBe("—");
    expect(主看.首个未录.get("mA")).toBe("a1");
    expect(主看.首个未录.get("mB")).toBe("b1");
  });
  it("没补挂主渠道的老渠道按主渠道显示名归一组", () => {
    const 主看 = 按主渠道算看板([子("x1", null, 0, "老渠道"), 子("x2", null, 0, "老渠道")], 全({ x1: 数(3, 1), x2: 数(4, 0) }), 主);
    expect(主看.渠道们.map((r) => r.id)).toEqual(["名:老渠道"]);
    expect(算看板(主看.渠道们, 主看.底数.全部, false).线索).toBe(7);
  });
  it("渠道运营（只传自己的子渠道）与市场管理（传更多）：只并传进来的，不补回没传的子渠道", () => {
    const 渠运 = 按主渠道算看板([子("a1", "mA")], 底, 主);
    const 市管 = 按主渠道算看板(渠道们, 底, 主);
    expect(算看板(渠运.渠道们, 渠运.底数.全部, false).线索).toBe(40);
    expect(渠运.子们.get("mA")).toEqual(["a1"]);
    expect(算看板(市管.渠道们, 市管.底数.全部, false).线索).toBe(110);
  });
  it("自定义档、市场判定开关一并带上；合并期数里可选项都没有就保持没有", () => {
    const 带 = { ...底, 自定义: { a1: 数(1, 1) }, 市场判定开: true } as 看板底数;
    const 主看 = 按主渠道算看板(渠道们, 带, 主);
    expect(主看.底数.自定义?.mA.线索).toBe(1);
    expect(主看.底数.市场判定开).toBe(true);
    expect(合并期数([数(1, 0), 数(2, 0)]).名单).toBeUndefined();
    expect(合并期数([数(1, 0), 数(2, 0)]).市场判过).toBeUndefined();
  });
});
