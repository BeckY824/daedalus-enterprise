/** 操作日志明细里的编号换成名字（T-1804） */
import { readFileSync } from "node:fs";
import { describe, it, expect, vi, beforeEach } from "vitest";

const id = (s: string) => `c${s.padStart(24, "0")}`;
const h = vi.hoisted(() => ({ 查: [] as string[], 库: {} as Record<string, { id: string; [k: string]: unknown }[]>, 行: [] as unknown[] }));
vi.mock("@/lib/prisma", () => {
  const 表 = (名: string) => ({ findMany: async ({ where }: { where: { id: { in: string[] } } }) => (h.查.push(名), (h.库[名] ?? []).filter((x) => where.id.in.includes(x.id))) });
  return { prisma: { user: 表("user"), channel: 表("channel"), entChannelMain: 表("main"), entHandover: 表("handover") } };
});
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "me", role: "SALES" }) }));
vi.mock("@/lib/biz-core/org", () => ({ 权限组织: async () => ({}) }));
vi.mock("@/lib/biz-core/permissions", () => ({ 能进设置: () => false }));
vi.mock("@/lib/enterprise/log-scope", () => ({ 日志范围of: () => ({ 全部: false, 人们: ["me"] }) }));
vi.mock("@/packs/project-steps", () => ({ 项目口: { 读可见费用日志页带扫到: async () => ({ 行们: h.行, 到上限: false, 扫到: null }), 遮日志底价: async (_m: unknown, _o: unknown, 行: unknown[]) => 行 } }));

import { 日志认名字 } from "@/lib/biz-core/audit-names";
import { 明细文字 } from "@/lib/audit-detail";
import { 加载更早费用日志Action } from "@/app/(app)/settings/audit-fee-more-actions";

const 行 = (d: unknown, action = "update") => ({ action, detail: JSON.stringify(d) });
const 出 = async (d: unknown, action?: string) => 明细文字((await 日志认名字([行(d, action)]))[0].detail);
beforeEach(() => {
  h.查.length = 0;
  h.库 = {
    user: [{ id: id("1"), name: "员工甲" }, { id: id("2"), name: "员工乙" }], // 离职的人行还在，照样查得到
    channel: [{ id: id("3"), name: "渠道丙 13800138000" }],
    handover: [{ id: id("4"), fromUserId: id("1"), toUserId: id("2") }],
  };
});

describe("日志认名字", () => {
  it("改负责人：显示名字", async () => {
    expect(await 出({ 原负责人: id("1"), 新负责人: id("2") })).toBe("原负责人：员工甲\n新负责人：员工乙");
    expect(await 出([{ 字段: "销售负责人", 原值: id("1"), 新值: "（空）" }])).toBe("字段：销售负责人，原值：员工甲，新值：（空）");
    expect(await 出({ from: id("1"), to: id("2") }, "handover")).toBe("从：员工甲\n到：员工乙");
  });
  it("交接单写成谁交给谁", async () => {
    expect(await 出({ 交接: id("4") }, "handover")).toBe("交接：员工甲交给员工乙的交接");
  });
  it("删掉的渠道 / 人带编号末 6 位", async () => {
    expect(await 出({ 渠道清单: [id("999999")], 负责人: id("888888") })).toBe("渠道清单：已删除的渠道（999999）\n负责人：已删除的用户（888888）");
  });
  it("渠道名里的号码不露；客户编号不换、不查", async () => {
    const t = await 出([{ 字段: "推荐渠道", 原值: id("3"), 新值: "（空）" }]);
    expect(t).toContain("渠道丙");
    expect(t).not.toContain("13800138000");
    expect(await 出({ 从: id("7"), 到: id("8") }, "project-move-customer")).toBe(`从：${id("7")}\n到：${id("8")}`);
  });
  it("别的字段里的长串、认不出的照旧", async () => {
    const d = 行({ 附言: id("1"), 对象: id("7") });
    expect((await 日志认名字([d]))[0]).toBe(d);
    const 坏 = { action: "update", detail: "{坏" };
    expect((await 日志认名字([坏]))[0]).toBe(坏);
  });
  it("查询次数不随行数涨", async () => {
    const 一 = 行({ 交接: id("4"), 负责人: id("1"), 渠道: id("3"), 主渠道: id("5") });
    await 日志认名字([一]);
    const 次 = h.查.length;
    h.查.length = 0;
    await 日志认名字(Array.from({ length: 200 }, () => 一));
    expect(h.查.length).toBe(次);
    expect(次).toBe(4);
  });
  it("加载更早的：新出来的行一样有名字", async () => {
    h.行 = [{ id: "x", at: new Date(1_700_000_000_000), userName: "员工甲", entity: "Project", summary: "s", ...行({ 负责人: id("2") }) }];
    const r = await 加载更早费用日志Action(new Date(1_700_000_000_000).toISOString(), "z");
    expect(r.ok && 明细文字(r.行们[0].detail)).toBe("负责人：员工乙");
  });
  it("首屏和导出记录也过这一步", () => {
    const s = readFileSync("src/app/(app)/settings/SettingsBody.tsx", "utf8");
    expect(s).toContain("日志认名字([...logs, ...(导出日志 ?? [])])");
    expect(s).toContain("logs={认过名.slice(0, logs.length).map(成日志行)}");
  });
});

describe("各处写日志的人员格子（审查复核 N1–N5）", () => {
  it("N1 登记岗位接任", async () => { expect(await 出({ from: id("1"), to: id("2"), 改挂: [id("1")], 新登记: true, 快照人数: 1 })).not.toContain(id("1")); });
  it("N2 改直属上级（岗位接任）", async () => { expect(await 出({ 直属上级: { 从: id("1"), 到: id("2") }, 来源: "岗位接任" })).not.toContain(id("1")); });
  it("N3 重复咨询录入人", async () => { expect(await 出({ 录入人: id("1"), 新负责人: id("2") })).not.toContain(id("1")); });
  it("N4 删除申请申请人", async () => { expect(await 出({ 申请人: id("1") })).not.toContain(id("1")); });
  it("N5 补建交的人", async () => { expect(await 出({ 交的人: id("1") })).not.toContain(id("1")); });
  it("其余放人员编号的格子也换名字；删了的不露编号", async () => {
    for (const k of ["前打分人", "客户主", "通知给", "留下负责人", "确认人id", "userId", "ownerId", "salesOwnerId", "managerId", "裁定人", "谁"]) {
      expect(await 出({ [k]: id("1") })).toContain("员工甲");
      expect(await 出({ [k]: id("888888") })).not.toContain(id("888888"));
    }
  });
  it("编号当键、整条明细就是编号清单的设置记录", async () => {
    expect(await 出({ [id("1")]: [id("2")] })).toBe("员工甲：员工乙");
    expect(await 出([id("1"), id("2")])).toBe("员工甲\n员工乙");
    expect(await 出(id("1"))).toBe("员工甲");
    const d = 行([id("7")]);
    expect((await 日志认名字([d]))[0]).toBe(d);
  });
});
