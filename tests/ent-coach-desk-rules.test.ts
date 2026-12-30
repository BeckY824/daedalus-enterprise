/**
 * 6.3 主管工作台触发规则（packs/coach/lib/coach-desk-rules.ts）纯判定：默认值、五条各自开 / 关 / 改天数、时刻跨点（注入时钟）、存值校验。
 * 时钟全是注入的固定时刻，期望值按输入算，不写死日历日期。
 */
import { describe, it, expect } from "vitest";
import {
  默认触发配置, 复制默认, 解读配置, 规整整份, 判项目, 触发键们,
  type 项目事实, type 触发配置, type 卡点事实, type 主题事实,
} from "@/packs/coach/lib/coach-desk-rules";

const 天 = 24 * 3600 * 1000;
const 现在 = new Date(4_000_000_000_000);
const 前 = (毫秒: number) => new Date(现在.getTime() - 毫秒);
const 项目 = (改: Partial<项目事实> = {}): 项目事实 => ({ id: "p1", name: "项目一", node: "报价", 节点起: 前(1 * 天), 最近沟通: 前(1 * 天), 建档: 前(100 * 天), nextStepAt: null, nextStepText: null, ...改 });
const 配 = (改: Partial<触发配置> = {}): 触发配置 => ({ ...复制默认(), ...改 });
const 键们 = (r: ReturnType<typeof 判项目>) => r.map((x) => x.键);

describe("默认值", () => {
  it("前三条开（7 / 1 / 14），后两条关（3 / 0）", () => {
    expect(默认触发配置).toEqual({
      noContact: { 开: true, 天数: 7 }, nextOverdue: { 开: true, 天数: 1 }, nodeStuck: { 开: true, 天数: 14 },
      topicNoReply: { 开: false, 天数: 3 }, blockerOver: { 开: false, 天数: 0 },
    });
  });
  it("没存 = 默认；缺哪条补哪条；某条坏了只那一条回默认", () => {
    expect(解读配置(null)).toEqual({ 配置: 默认触发配置, 坏: [] });
    const 缺 = 解读配置({ noContact: { 开: false, 天数: 10 } });
    expect(缺.配置.noContact).toEqual({ 开: false, 天数: 10 });
    expect(缺.配置.nodeStuck).toEqual({ 开: true, 天数: 14 });
    const 坏 = 解读配置({ noContact: { 开: false, 天数: 0 }, nodeStuck: { 开: true, 天数: 20 } });
    expect(坏.坏).toEqual(["noContact"]);
    expect(坏.配置.noContact).toEqual({ 开: true, 天数: 7 });
    expect(坏.配置.nodeStuck.天数).toBe(20);
    expect(解读配置("x").坏).toHaveLength(5);
  });
});

describe("存值校验", () => {
  it("五条都要有、天数是范围内整数；卡点超时限可填 0，别的从 1 起", () => {
    expect(规整整份(复制默认()).ok).toBe(true);
    for (const 改 of [{ noContact: { 开: true, 天数: 0 } }, { nodeStuck: { 开: true, 天数: 1.5 } }, { nextOverdue: { 开: true, 天数: 366 } }, { topicNoReply: { 开: "是", 天数: 3 } }]) {
      expect(规整整份({ ...复制默认(), ...改 }).ok).toBe(false);
    }
    expect(规整整份({ ...复制默认(), blockerOver: { 开: true, 天数: 0 } }).ok).toBe(true);
    const 缺一条 = { ...复制默认() } as Record<string, unknown>;
    delete 缺一条.nodeStuck;
    expect(规整整份(缺一条).ok).toBe(false);
    expect(规整整份(null).ok).toBe(false);
  });
});

describe("没沟通", () => {
  it("时刻跨点：差一毫秒不中，满 7 天整中；有理由", () => {
    const c = 配();
    expect(键们(判项目(项目({ 最近沟通: 前(7 * 天 - 1) }), [], [], c, 现在))).not.toContain("noContact");
    const 中 = 判项目(项目({ 最近沟通: 前(7 * 天) }), [], [], c, 现在).find((x) => x.键 === "noContact");
    expect(中?.理由).toContain("7 天没沟通");
  });
  it("改天数：设 3 天，3 天就中", () => {
    const c = 配({ noContact: { 开: true, 天数: 3 } });
    expect(键们(判项目(项目({ 最近沟通: 前(3 * 天) }), [], [], c, 现在))).toContain("noContact");
    expect(键们(判项目(项目({ 最近沟通: 前(3 * 天 - 1) }), [], [], c, 现在))).not.toContain("noContact");
  });
  it("关着不判；从没沟通过按建档算并写明", () => {
    expect(键们(判项目(项目({ 最近沟通: 前(99 * 天) }), [], [], 配({ noContact: { 开: false, 天数: 7 } }), 现在))).not.toContain("noContact");
    const 中 = 判项目(项目({ 最近沟通: null, 建档: 前(8 * 天) }), [], [], 配(), 现在).find((x) => x.键 === "noContact");
    expect(中?.理由).toContain("还没沟通过");
  });
});

describe("下一步过期", () => {
  it("没有下一步不中；过期差 1 毫秒不中、满 1 天中；改成 3 天", () => {
    expect(键们(判项目(项目(), [], [], 配(), 现在))).not.toContain("nextOverdue");
    expect(键们(判项目(项目({ nextStepAt: 前(1 * 天 - 1) }), [], [], 配(), 现在))).not.toContain("nextOverdue");
    expect(键们(判项目(项目({ nextStepAt: 前(1 * 天) }), [], [], 配(), 现在))).toContain("nextOverdue");
    const c = 配({ nextOverdue: { 开: true, 天数: 3 } });
    expect(键们(判项目(项目({ nextStepAt: 前(2 * 天) }), [], [], c, 现在))).not.toContain("nextOverdue");
    expect(键们(判项目(项目({ nextStepAt: 前(3 * 天) }), [], [], c, 现在))).toContain("nextOverdue");
    expect(键们(判项目(项目({ nextStepAt: new Date(现在.getTime() + 天) }), [], [], 配(), 现在))).not.toContain("nextOverdue");
  });
});

describe("同节点停滞", () => {
  it("14 天跨点；理由带节点名；关着不判", () => {
    expect(键们(判项目(项目({ 节点起: 前(14 * 天 - 1) }), [], [], 配(), 现在))).not.toContain("nodeStuck");
    const 中 = 判项目(项目({ 节点起: 前(14 * 天) }), [], [], 配(), 现在).find((x) => x.键 === "nodeStuck");
    expect(中?.理由).toContain("「报价」停了 14 天");
    expect(键们(判项目(项目({ 节点起: 前(50 * 天) }), [], [], 配({ nodeStuck: { 开: false, 天数: 14 } }), 现在))).not.toContain("nodeStuck");
  });
});

describe("后两条默认关、能自己打开", () => {
  const 主题: 主题事实[] = [{ projectId: "p1", title: "问预算", createdAt: 前(3 * 天) }, { projectId: "别的", title: "x", createdAt: 前(30 * 天) }];
  const 卡: 卡点事实[] = [{ projectId: "p1", title: "客户换人", type: "中度卡点", dueAt: 前(2 * 天) }, { projectId: "别的", title: "y", type: "重要卡点", dueAt: 前(30 * 天) }];
  it("默认关：有数据也不中", () => {
    expect(键们(判项目(项目(), 卡, 主题, 配(), 现在))).toEqual([]);
  });
  it("教练主题没回：打开后 3 天跨点，只认本项目", () => {
    const c = 配({ topicNoReply: { 开: true, 天数: 3 } });
    expect(键们(判项目(项目(), 卡, 主题, c, 现在))).toEqual(["topicNoReply"]);
    expect(键们(判项目(项目(), 卡, [{ projectId: "p1", title: "t", createdAt: 前(3 * 天 - 1) }], c, 现在))).toEqual([]);
  });
  it("卡点超时限：打开后过了时限就中（0 天），宽限 3 天则 2 天不中；没到时限不中", () => {
    const c = 配({ blockerOver: { 开: true, 天数: 0 } });
    const 中 = 判项目(项目(), 卡, 主题, c, 现在);
    expect(键们(中)).toEqual(["blockerOver"]);
    expect(中[0].理由).toContain("超解决时限 2 天");
    expect(键们(判项目(项目(), 卡, 主题, 配({ blockerOver: { 开: true, 天数: 3 } }), 现在))).toEqual([]);
    expect(键们(判项目(项目(), [{ ...卡[0], dueAt: new Date(现在.getTime() + 1) }], [], c, 现在))).toEqual([]);
  });
});

describe("五条全开", () => {
  it("一个项目可以同时命中多条，各有理由", () => {
    const c = 配({ topicNoReply: { 开: true, 天数: 3 }, blockerOver: { 开: true, 天数: 0 } });
    const r = 判项目(项目({ 最近沟通: 前(9 * 天), nextStepAt: 前(2 * 天), 节点起: 前(20 * 天) }), [{ projectId: "p1", title: "卡", type: "轻度卡点", dueAt: 前(1) }], [{ projectId: "p1", title: "t", createdAt: 前(5 * 天) }], c, 现在);
    expect(键们(r).sort()).toEqual([...触发键们].sort());
    for (const x of r) expect(x.理由.length).toBeGreaterThan(3);
  });
});
