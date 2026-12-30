/**
 * 低效渠道预警排除「历史（未分店）」（1212A-61，E-1239 / E-1243）：纯函数，不碰库。
 * 名单和「全员平均」两边都去掉；统计总数、漏斗、TOP5 照算；子渠道视图、主渠道视图都要排除。
 */
import { describe, expect, it } from "vitest";
import { 按主渠道算看板, 算看板, type 看板底数, type 渠道期数, type 看板子渠道 } from "@/packs/channels/lib/channel-dash";
import { 是历史未分店, type 主渠道行 } from "@/lib/enterprise/channel-main-core";

/** 已判定 0：分母固定用总线索，数好算 */
const 数 = (线索: number, 转: number): 渠道期数 => ({ 线索, 已判定: 0, 有效: 0, 商机: 转, 订单: 0, 成交: [], 投入: [], 起线索: 线索, 起有效: 0, 起转商机: 转, 起有效转商机: 转 });
const 子 = (id: string, name: string, mainId: string): 看板子渠道 => ({ id, name, attr: null, channelOwnerName: "某人", 投入数: 1, mainId, platform: null });
const 主: 主渠道行[] = ["mT", "mD"].map((id, i) => ({ id, name: id === "mT" ? "淘宝" : "抖音", allowSub: true, selfDev: false, category: null, active: true, sort: i, ownerId: null, ownerName: null, attr: null }));
const 全 = (m: Record<string, 渠道期数>) => ({ 本月: m, 本季: m, 全部: m }) as 看板底数;

const 历史名 = "淘宝|历史（未分店）";
const 渠道们 = [子("h", 历史名, "mT"), 子("t1", "淘宝|东店", "mT"), 子("d1", "抖音|甲", "mD"), 子("d2", "抖音|乙", "mD")];
// 历史 100 条 0 转化；东店 40 条转 20；甲 40 条转 20；乙 40 条转 6
const 底 = 全({ h: 数(100, 0), t1: 数(40, 20), d1: 数(40, 20), d2: 数(40, 6) });

describe("是历史未分店", () => {
  it("只认拆出来的子渠道名，括号全 / 半角都认；主渠道名叫这个、别的子渠道不算", () => {
    expect(是历史未分店("淘宝|历史（未分店）")).toBe(true);
    expect(是历史未分店("淘宝｜历史(未分店)")).toBe(true);
    expect(是历史未分店("历史（未分店）")).toBe(false);
    expect(是历史未分店("淘宝|东店")).toBe(false);
    expect(是历史未分店(null)).toBe(false);
  });
});

describe("低效预警排除历史（未分店）", () => {
  it("子渠道视图：名单里没有它，平均也不含它——乙（15%）在平均剔除后不漏报；总数照算", () => {
    const k = 算看板(渠道们, 底.全部, false);
    expect(k.预警.map((w) => w.id)).toEqual(["d2"]);
    expect(k.线索).toBe(220);
    expect(k.渠道数).toBe(4);
    expect(k.榜[0]).toMatchObject({ id: "h", 线索: 100 });
  });
  it("没有历史渠道时行为同原来：一个都不剔", () => {
    const k = 算看板(渠道们.slice(1), 底.全部, false);
    expect(k.预警.map((w) => w.id)).toEqual(["d2"]);
  });
  it("主渠道视图：并之前先剔历史子渠道。淘宝（东店 20/40）不被历史拉低，抖音（26/80=32.5%）不低于一半", () => {
    const 主看 = 按主渠道算看板(渠道们, 底, 主);
    const k = 算看板(主看.渠道们, 主看.底数.全部, false, 主看.预警底数.全部);
    expect(k.预警).toEqual([]);
    // 总数、TOP5 仍含历史：淘宝 140 条
    expect(k.线索).toBe(220);
    expect(k.榜.map((x) => [x.id, x.线索])).toEqual([["mT", 140], ["mD", 80]]);
    expect(主看.预警底数.全部.mT.线索).toBe(40);
    expect(主看.底数.全部.mT.线索).toBe(140);
  });
  it("主渠道视图：不剔的话平均被历史拖低（对照，证明剔除起作用）", () => {
    const 底2 = 全({ h: 数(100, 0), t1: 数(40, 20), d1: 数(40, 4), d2: 数(40, 4) });
    const 主看 = 按主渠道算看板(渠道们, 底2, 主);
    // 剔除后：全员 = 28/120 = 23.3%，抖音 8/80 = 10% < 11.7% 一半 → 预警
    expect(算看板(主看.渠道们, 主看.底数.全部, false, 主看.预警底数.全部).预警.map((w) => w.id)).toEqual(["mD"]);
    // 没传预警底 = 原来算法：全员 = 28/220 = 12.7%，一半 6.4%，抖音 10% 不算低
    expect(算看板(主看.渠道们, 主看.底数.全部, false).预警).toEqual([]);
  });
  it("全是历史渠道：不除零、没有预警，KPI 总数照算", () => {
    const 只历史 = [子("h", 历史名, "mT")];
    const k = 算看板(只历史, 底.全部, false);
    expect(k.预警).toEqual([]);
    expect(k.线索).toBe(100);
    const 主看 = 按主渠道算看板(只历史, 底, 主);
    const k2 = 算看板(主看.渠道们, 主看.底数.全部, false, 主看.预警底数.全部);
    expect(k2.预警).toEqual([]);
    expect(k2.线索).toBe(100);
  });
});
