/** 写卡工具的参数键归一（lib/agent/arg-keys.ts）和出卡后回给模型的「已填 / 还缺」（project-proposals.ts 卡上实情）：纯函数，不连库 */
import { describe, it, expect } from "vitest";
import { 归一参数键, 参数键别名 } from "@/lib/agent/arg-keys";
import { 建议SCHEMAS } from "@/lib/agent/schemas";
import { buildProjectProposal, 卡上实情, type 项目卡 } from "@/lib/agent/project-proposals";

const 每条 = Object.entries(参数键别名).flatMap(([工具, 表]) => Object.entries(表).flatMap(([中, 英们]) => 英们.map((英) => ({ 工具, 中, 英 }))));

describe("参数键归一", () => {
  it.each(每条)("$工具：$英 → $中，值原样；中英都给以中文为准；中文空着才看英文", ({ 工具, 中, 英 }) => {
    const 值 = [{ 任意: "值" }];
    expect(归一参数键(工具, { [英]: 值, reason: "r" })).toEqual({ [中]: 值, reason: "r" });
    expect(归一参数键(工具, { [中]: "中文的", [英]: "英文的" })).toEqual({ [中]: "中文的", [英]: "英文的" });
    for (const 空 of ["", " ", null, []]) expect(归一参数键(工具, { [中]: 空, [英]: "英文的" })).toEqual({ [中]: "英文的" });
  });

  it("名单里的中文键真有这个参数，英文写法不撞这个工具自己的参数，也不一词两用", () => {
    expect(每条.length).toBeGreaterThan(0);
    for (const [工具, 表] of Object.entries(参数键别名)) {
      const 参 = Object.keys(建议SCHEMAS[工具].properties ?? {});
      const 英 = Object.values(表).flat();
      for (const 中 of Object.keys(表)) expect(参, 工具).toContain(中);
      expect(英.filter((k) => 参.includes(k)), 工具).toEqual([]);
      expect(new Set(英).size, 工具).toBe(英.length);
    }
  });

  it("不在名单里的键不吞、不改；别的工具的 changes 不动；不改传进来的对象", () => {
    const 参 = { target: "下一步", 没见过的键: 1, foo: "x" };
    expect(归一参数键("propose_project_node", 参)).toEqual({ 目标: "下一步", 没见过的键: 1, foo: "x" });
    expect(参).toEqual({ target: "下一步", 没见过的键: 1, foo: "x" });
    const 客 = { id: "c", changes: { city: "杭州" } };
    expect(归一参数键("propose_customer_update", 客)).toEqual(客);
    expect(归一参数键("constructor", 客)).toEqual(客);
  });
});

describe("卡上实情", () => {
  const 底 = { id: "x", customerId: "", customerName: "", reason: "r", targetId: "p", targetName: "云帆一期" };
  it("落点已带好：写明到哪、还缺无", () => {
    const r = 卡上实情({ ...底, kind: "project_node", 目标: "下一步", 原因: "", 异常类别: "", 到: { phase: "线索", node: "线索验证" }, 从阶段: "线索" } as 项目卡);
    expect(r.还缺).toEqual([]);
    expect(r.话).toMatch(/^卡上已填好：把项目「云帆一期」推到 线索·线索验证。还缺：无。回答里不要说卡上还要补什么。/);
    // 卡面齐了不等于项目必填齐了（3704 实操：回「不用再补」，一确认就报还差 7 项必填）
    expect(r.话).toContain("点确认时会核对必填");
    expect(r.话).toContain("不要说「不用再补」");
  });
  it("真缺的照列：推到订单没签约日期", () => {
    const r = 卡上实情({ ...底, kind: "project_node", 目标: "转订单", 原因: "", 异常类别: "", 到: { phase: "订单", node: "签约" }, 从阶段: "商机", 要签约日期: true } as 项目卡);
    expect(r.还缺).toEqual(["签约日期"]);
    expect(r.话).toContain("还缺：签约日期。");
  });
  it("几个候选：候选自带落点就只差选哪一个，不说差去哪一步", () => {
    const 候选 = ["甲", "乙"].map((名) => ({ id: 名, 名, 补: { 到: { phase: "线索", node: "线索验证" }, 从阶段: "线索" } }));
    expect(卡上实情({ ...底, targetId: "", targetName: "", kind: "project_node", 目标: "下一步", 原因: "", 异常类别: "", 候选 } as 项目卡).还缺).toEqual(["选哪一个"]);
  });

  const 沟通 = { ...底, kind: "project_followup", type: "PHONE", content: "聊了", 下一步: "寄样品", 下一步时间: "2000-01-02 08:30", 要卡点: false, 卡点类型: "", 影响等级: "", 阻碍原因: [] };
  const 填好 = (话: string) => 话.slice(0, 话.indexOf("。"));
  it.each([["组员记", { 组员记: true }], ["售后回访", { 售后回访: true }]])("%s：卡上不摆下一步，不说已填好，告诉模型这张卡不收下一步", (_名, 标) => {
    const r = 卡上实情({ ...沟通, ...标 } as 项目卡);
    expect(r.还缺).toEqual([]);
    expect(填好(r.话)).not.toMatch(/下一步|寄样品/);
    expect(r.话).toContain("这张卡不收下一步");
    // 没带下一步的不多这一句
    expect(卡上实情({ ...沟通, ...标, 下一步: "", 下一步时间: "" } as 项目卡).话).not.toContain("不收");
  });
  it("负责人记：下一步照报已填好，不说不收", () => {
    const { 话 } = 卡上实情(沟通 as 项目卡);
    expect(话).not.toContain("点确认时会核对必填"); // 记沟通没有这一核
    expect(填好(话)).toContain("下一步计划 寄样品；下一步时间 2000-01-02 08:30");
    expect(话).not.toContain("不收");
  });
  it("几个候选有的收下一步、有的不收：写明选了哪个就不收；全不收的同一张", () => {
    const 选 = (甲: boolean, 乙: boolean) => ({ ...沟通, targetId: "", targetName: "", 候选: [{ id: "1", 名: "甲", 补: { 组员记: 甲 } }, { id: "2", 名: "乙", 补: { 组员记: 乙 } }] }) as 项目卡;
    expect(卡上实情(选(true, false)).话).toContain("选「甲」的话这张卡不收下一步");
    expect(填好(卡上实情(选(true, false)).话)).not.toContain("寄样品");
    expect(卡上实情(选(true, true)).话).toContain("。这张卡不收下一步");
    expect(填好(卡上实情(选(false, false)).话)).toContain("寄样品");
  });
  it("签约日期：卡上要才报已填好，不要的说不收", () => {
    const 推 = { ...底, kind: "project_node", 目标: "转订单", 原因: "", 异常类别: "", 到: { phase: "订单", node: "签约" }, 从阶段: "商机", 签约日期: "2000-01-02" };
    expect(填好(卡上实情({ ...推, 要签约日期: true } as 项目卡).话)).toContain("签约日期 2000-01-02");
    const { 话 } = 卡上实情(推 as 项目卡);
    expect(填好(话)).not.toContain("签约日期");
    expect(话).toContain("这张卡不收签约日期");
  });
  it("加卡点报影响等级；回款报回款时间", () => {
    expect(填好(卡上实情({ ...沟通, 要卡点: true, 卡点类型: "重要卡点", 影响等级: "可能丢单", 阻碍原因: ["预算"] } as 项目卡).话)).toContain("影响等级 可能丢单");
    expect(填好(卡上实情({ ...底, kind: "payment_add", paidAt: "2000-01-02", currency: "CNY", amount: 5 } as 项目卡).话)).toContain("回款时间 2000-01-02");
  });
  it("线索验证：说明、无效原因、计划内容照报；判定空着不写成「负责人判定：…」", () => {
    const 验 = { ...底, kind: "lead_verify", 步: "初判", 判: "", 说明: "", 无效原因: "", 下一步时间: "", 计划内容: "" };
    const 空 = 卡上实情(验 as 项目卡);
    expect(空.话).not.toContain("…");
    expect(空.还缺).toEqual(["判定"]);
    expect(卡上实情({ ...验, 计划内容: "发资料" } as 项目卡).话).not.toMatch(/不收|发资料/);
    expect(填好(卡上实情({ ...验, 判: "无效", 说明: "没预算", 无效原因: "预算不足" } as 项目卡).话)).toMatch(/负责人判定：无效；无效原因 预算不足；说明 没预算$/);
    expect(填好(卡上实情({ ...验, 判: "还需培育", 下一步时间: "2000-01-02", 计划内容: "发资料" } as 项目卡).话)).toContain("下一步时间 2000-01-02；计划内容 发资料");
  });
});

describe("阻碍原因：中文键、英文键写成一句话时拆法一样", () => {
  it.each(["blockers", "blockReasons"])("%s", (英) => {
    const 收 = (a: Record<string, unknown>) => buildProjectProposal({ id: "x", customerId: "", customerName: "", reason: "r" }, "project_followup", { ...归一参数键("propose_blocker_add", a), content: "聊了", 要卡点: true });
    const 句 = "接口对不上，等对方排期";
    const 中 = 收({ 阻碍原因: 句 });
    expect(中).toMatchObject({ ok: true, proposal: { 阻碍原因: ["接口对不上", "等对方排期"] } });
    expect(收({ [英]: 句 })).toEqual(中);
  });
});
