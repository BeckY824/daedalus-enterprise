/**
 * T-0205「为什么？」纯函数：按看的人裁剪 + 脱敏（每行规则一条用例）、各角色范围、AI 失败退回模板。
 * 钟全部是注入的固定毫秒，不碰真实今天；模型是桩，不调真模型。
 */
import { describe, it, expect, vi } from "vitest";
import { 裁剪脱敏, 讲的范围of, 模板句, 讲为什么, 用户提示, 系统提示, 没有经过话, 角色裁空话, type 原始事件 } from "@/lib/enterprise/why-qa-core";

const 基 = 1_000_000_000_000; // 注入的固定毫秒，不对应任何真实「今天」
const 日 = (n: number) => new Date(基 + n * 86400_000);
// 故意把 id 起成像真名 / 号码 / 邮箱的样子：它们要是漏进输出就能测出来
const 前任 = "张某甲", 我 = "李某乙", 后任 = "王某丙", 再后 = "赵某丁", 市场 = "钱某戊", 经理 = "孙某己";
const 敏感们 = [前任, 我, 后任, 再后, 市场, 经理, "13800000000", "a@b.cn", "某某科技有限公司"];

const 链: 原始事件[] = [
  { 链: "customer", at: 日(0), 种: "market-assign", 操作人: 经理, 从: 市场, 到: 前任 },
  { 链: "customer", at: 日(1), 种: "assign", 操作人: 前任, 从: 前任, 到: 我 },
  { 链: "customer", at: 日(2), 种: "state", 操作人: null, 从: null, 到: null, 状态: "沉睡", 方式: "自动" },
  { 链: "customer", at: 日(3), 种: "assign", 操作人: 我, 从: 我, 到: 后任 },
  { 链: "customer", at: 日(4), 种: "assign", 操作人: 后任, 从: 后任, 到: 再后 },
  { 链: "customer", at: 日(5), 种: "state", 操作人: null, 从: null, 到: null, 状态: "待回收", 方式: "自动" },
];

describe("销售：只讲到自己那一段", () => {
  const 出 = 裁剪脱敏(链, 我, "自己那段");
  it("之前的经手人只留「上一位同事把它转给了你」，更早的丢掉", () => {
    expect(出[0].句).toBe("上一位同事把它转给了你");
    expect(出.some((e) => e.句.includes("市场"))).toBe(false);
  });
  it("我手里发生的系统动作（状态）保留", () => { expect(出[1].句).toBe("状态记为「沉睡」（方式：自动）"); });
  it("我转出去的只说转给了下一位同事", () => { expect(出[2].句).toBe("你把它转给了下一位同事"); });
  it("之后接手的事件（后任转给再后、之后的状态）一律丢弃", () => { expect(出).toHaveLength(3); });
  it("输出不含任何原名 / 号码 / 邮箱 / 客户名", () => {
    const 全 = JSON.stringify(出);
    for (const x of 敏感们) expect(全).not.toContain(x);
  });
  it("不是我经手的链条整条没有", () => { expect(裁剪脱敏(链, "路人", "自己那段")).toEqual([]); });
  it("别人替我转走的（操作人不是我）说「它被转给了下一位同事」", () => {
    const 来 = 裁剪脱敏([{ 链: "customer", at: 日(0), 种: "assign", 操作人: 经理, 从: 我, 到: 后任 }], 我, "自己那段");
    expect(来.map((e) => e.句)).toEqual(["它被转给了下一位同事"]);
  });
  it("我进公海 / 我被放回公海：只说放回，不说去向的人", () => {
    const 来 = 裁剪脱敏([{ 链: "customer", at: 日(0), 种: "pool-release", 操作人: "system", 从: 我, 到: "占位" }], 我, "自己那段", new Set(["占位"]));
    expect(来.map((e) => e.句)).toEqual(["它被放回了公海"]);
  });
  it("我从公海领的：说「你从公海领取了它」", () => {
    const 来 = 裁剪脱敏([{ 链: "customer", at: 日(0), 种: "claim", 操作人: 我, 从: "占位", 到: 我 }], 我, "自己那段", new Set(["占位"]));
    expect(来.map((e) => e.句)).toEqual(["你从公海领取了它"]);
  });
  it("我之前没有收到过，但状态在别人名下的，不讲", () => {
    expect(裁剪脱敏([链[0], 链[1], 链[2]], 前任, "自己那段").map((e) => e.句)).toContain("你把它转给了下一位同事");
    const 路人状态 = 裁剪脱敏([{ 链: "customer", at: 日(0), 种: "state", 操作人: null, 从: null, 到: null, 状态: "活跃", 方式: "自动" }], 我, "自己那段");
    expect(路人状态).toEqual([]);
  });
});

describe("销售管理 / 总管理 / 系统管理员：整条链，只用「第 N 位负责人」", () => {
  const 出 = 裁剪脱敏(链, 经理, "整条链");
  it("六条都在，按时间排", () => { expect(出.map((e) => e.序)).toEqual([1, 2, 3, 4, 5, 6]); expect(出.map((e) => e.日)).toEqual([...出.map((e) => e.日)].sort()); });
  it("负责人按首次出现编号", () => {
    expect(出[0].句).toBe("一位同事把它从市场分给了第 2 位负责人");
    expect(出[1].句).toBe("第 2 位负责人把它转给了第 3 位负责人");
    expect(出[4].句).toBe("第 4 位负责人把它转给了第 5 位负责人");
  });
  it("输出不含任何原名 / 号码 / 邮箱", () => {
    const 全 = JSON.stringify(出);
    for (const x of 敏感们) expect(全).not.toContain(x);
  });
  it("公海占位叫「公海」、不占编号；系统动作叫系统", () => {
    const 来 = 裁剪脱敏([
      { 链: "customer", at: 日(0), 种: "assign", 操作人: 经理, 从: 前任, 到: 我 },
      { 链: "customer", at: 日(1), 种: "pool-release", 操作人: "system", 从: 我, 到: "占位" },
      { 链: "customer", at: 日(2), 种: "claim", 操作人: 后任, 从: "占位", 到: 后任 },
    ], 经理, "整条链", new Set(["占位"]));
    expect(来.map((e) => e.句)).toEqual([
      "一位同事把它从第 1 位负责人转给了第 2 位负责人",
      "系统把它放回了公海（原负责人：第 2 位负责人）",
      "第 3 位负责人从公海领取了它",
    ]);
  });
  it("多条链：项目前缀按链序编号，各链各自编号", () => {
    const 来 = 裁剪脱敏([
      { 链: "customer", at: 日(0), 种: "assign", 操作人: 前任, 从: 前任, 到: 我 },
      { 链: "项目甲", at: 日(1), 种: "assign", 操作人: 我, 从: 我, 到: 后任 },
      { 链: "项目甲", at: 日(2), 种: "node", 操作人: 后任, 从: null, 到: null },
    ], 经理, "整条链");
    expect(来.map((e) => e.句)).toEqual(["第 1 位负责人把它转给了第 2 位负责人", "项目1：第 1 位负责人把它转给了第 2 位负责人", "项目1：第 2 位负责人把它推进了一个节点"]);
  });
  it("没有客户链事件时项目也从 1 起，两个项目依次 1、2", () => {
    const 来 = 裁剪脱敏([
      { 链: "项目甲", at: 日(0), 种: "node", 操作人: 前任, 从: null, 到: null },
      { 链: "项目乙", at: 日(1), 种: "node", 操作人: 前任, 从: null, 到: null },
    ], 经理, "整条链");
    expect(来.map((e) => e.句.slice(0, 4))).toEqual(["项目1：", "项目2："]);
  });
  it("同日跨链按发生时刻排，不按日", () => {
    const 来 = 裁剪脱敏([
      { 链: "customer", at: new Date(基 + 5 * 3600_000), 种: "assign", 操作人: 前任, 从: 前任, 到: 我 },
      { 链: "项目甲", at: new Date(基 + 1 * 3600_000), 种: "node", 操作人: 前任, 从: null, 到: null },
    ], 经理, "整条链");
    expect(来.map((e) => e.链)).toEqual(["项目甲", "customer"]);
  });
  it("状态 / 方式不在白名单的写「其他」，不原样带出", () => {
    const 来 = 裁剪脱敏([{ 链: "customer", at: 日(0), 种: "state", 操作人: null, 从: null, 到: null, 状态: "13800000000", 方式: "某某科技有限公司" }], 经理, "整条链");
    expect(来[0].句).toBe("状态记为「其他」（方式：其他）");
  });
});

describe("各角色讲多少", () => {
  it.each([
    [["sales"], "自己那段"], [["marketing_mgr"], "自己那段"], [["channel_ops"], "自己那段"], [["project_ops"], "自己那段"],
    [["admin"], "自己那段"], [["coach"], "自己那段"], [[], "自己那段"],
    [["sales_mgr"], "整条链"], [["director"], "整条链"], [["sales", "sales_mgr"], "整条链"],
  ] as const)("%j → %s", (角色, 范围) => { expect(讲的范围of(角色)).toBe(范围); });
});

describe("AI 讲 / 失败退回模板", () => {
  const 事 = 裁剪脱敏(链, 我, "自己那段");
  it("提示词只含脱敏句，不含任何原名", () => {
    const 全 = 系统提示 + 用户提示(事, "自己那段");
    for (const x of 敏感们) expect(全).not.toContain(x);
  });
  it("正常：用 AI 的话", async () => {
    const 问 = vi.fn(async () => "  它先转给了你，后来你转给了下一位同事。 ");
    expect(await 讲为什么(事, "自己那段", 问)).toEqual({ 来源: "AI", 文: "它先转给了你，后来你转给了下一位同事。" });
    expect(问).toHaveBeenCalledTimes(1);
  });
  it("报错退回模板、不抛", async () => {
    const r = await 讲为什么(事, "自己那段", async () => { throw new Error("中转站 502"); });
    expect(r).toEqual({ 来源: "模板", 文: 模板句(事, "自己那段") });
    for (const x of 敏感们) expect(r.文).not.toContain(x);
  });
  it("超时退回模板（注入很短的超时，模型永不返回）", async () => {
    const r = await 讲为什么(事, "自己那段", () => new Promise<string>(() => {}), 20);
    expect(r.来源).toBe("模板");
  });
  it("AI 没开（抛未启用）退回模板", async () => {
    expect((await 讲为什么(事, "整条链", async () => { throw new Error("AI 未启用"); })).来源).toBe("模板");
  });
  it("AI 回空、或回了号码 / 邮箱：退回模板", async () => {
    expect((await 讲为什么(事, "自己那段", async () => "   ")).来源).toBe("模板");
    expect((await 讲为什么(事, "自己那段", async () => "请打 13800000000")).来源).toBe("模板");
    expect((await 讲为什么(事, "自己那段", async () => "联系 a@b.cn")).来源).toBe("模板");
  });
  it("只因角色裁剪而为空：提示按角色只讲经手部分；真无记录仍用原句", async () => {
    const 问 = vi.fn(async () => "x");
    expect(await 讲为什么([], "自己那段", 问, 1000, true)).toEqual({ 来源: "模板", 文: 角色裁空话 });
    expect(await 讲为什么([], "整条链", 问, 1000, true)).toEqual({ 来源: "模板", 文: 没有经过话 });
    expect(await 讲为什么([], "自己那段", 问, 1000, false)).toEqual({ 来源: "模板", 文: 没有经过话 });
  });
  it("没有可讲的事件：不调模型，回固定话", async () => {
    const 问 = vi.fn(async () => "x");
    expect(await 讲为什么([], "自己那段", 问)).toEqual({ 来源: "模板", 文: 没有经过话 });
    expect(问).not.toHaveBeenCalled();
  });
});
