/**
 * 210：首页 AI 推进卡的签约日期一格（推进到订单且项目没有签约日期）。
 * 全程固定年份（数字拼）和注入的「现在」，不依赖真实今天。
 */
import { describe, expect, it } from "vitest";
import { buildProjectProposal, 项目卡缺, 要填签约日期, type 项目卡 } from "@/lib/agent/project-proposals";

const 现在 = new Date(`${2001}-06-15T04:00:00Z`);
const 底 = { id: "c1", customerId: "k1", customerName: "测试客户", reason: "推进" };
const 到订单 = { phase: "订单", node: "生产备货" };
const 建 = (extra: Record<string, unknown>) => {
  const r = buildProjectProposal(底, "project_node", { targetId: "p1", targetName: "测试项目", 目标: "订单", 到: 到订单, 从阶段: "商机", ...extra }, undefined, 现在);
  return r;
};

describe("要填签约日期：推进到订单、项目上还没有", () => {
  it("商机推进到订单、没有日期 = 要", () => expect(要填签约日期("商机", 到订单, null)).toBe(true));
  it("项目上已经有日期 = 不要", () => expect(要填签约日期("商机", 到订单, new Date(现在))).toBe(false));
  it("已经在订单阶段（同阶段改节点）= 不要", () => expect(要填签约日期("订单", 到订单, null)).toBe(false));
  it("推到商机或定结局 = 不要", () => {
    expect(要填签约日期("线索", { phase: "商机", node: "x" }, null)).toBe(false);
    expect(要填签约日期("商机", { ...到订单, result: "丢单" }, null)).toBe(false);
  });
});

describe("推进卡缺签约日期：确认按钮不放行（单张和批量都走 项目卡缺）", () => {
  it("要签约日期且没填：差「签约日期」", () => {
    const r = 建({ 要签约日期: true });
    expect(r.ok).toBe(true);
    if (r.ok) expect(项目卡缺(r.proposal as 项目卡)).toEqual(["签约日期"]);
  });
  it("聊天里说了就预填，填了就放行", () => {
    const r = 建({ 要签约日期: true, 签约日期: `${2001}-06-02` });
    expect(r.ok && r.proposal.kind === "project_node" && r.proposal.签约日期).toBe(`${2001}-06-02`);
    if (r.ok) expect(项目卡缺(r.proposal as 项目卡)).toEqual([]);
  });
  it("未来日期不收，原因写清", () => {
    const r = 建({ 要签约日期: true, 签约日期: `${2001}-06-16` });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("未来");
  });
  it("今天可以收", () => expect(建({ 要签约日期: true, 签约日期: `${2001}-06-15` }).ok).toBe(true));
  it("不要签约日期的卡不受影响", () => {
    const r = 建({});
    if (r.ok) expect(项目卡缺(r.proposal as 项目卡)).toEqual([]);
  });
});
