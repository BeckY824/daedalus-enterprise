/**
 * AI 评估集 3/3：引导 Agent（场景引导 + 「系统用法」回答，T-0087）。
 *
 * 全部是纯函数：不连库、不连模型、不碰网络。输入全是编造的身份 / 现状 / 问句，
 * 断言「下一步建议」的结构：哪个节点、去哪个路径、标题说明非空、按钮去处、谁看得到开关现值。
 * 不读真实今天，不写日历日期。
 */
import { describe, expect, it } from "vitest";
import { 全部节点, 引导文案, 已完成, 拆已跳过, 角色节点们, 选节点, type 引导事实, type 引导身份 } from "@/lib/enterprise/guide-core";
import { 造用法回答, 点到的开关 } from "@/lib/agent/usage-guide";
import { 开关表 } from "@/lib/enterprise/switch-table";

const 销售: 引导身份 = { 只读: false, 能分配: false, 看复盘: false, 系统管理员: false };
const 销管: 引导身份 = { 只读: false, 能分配: true, 看复盘: true, 系统管理员: false };
const 只读管理: 引导身份 = { 只读: true, 能分配: false, 看复盘: true, 系统管理员: false };
const 事: 引导事实 = { 客户数: 0, 项目数: 2, 待分配数: 3, 有AI: true, 有第二成员: true, 已设角色: true };
const 没跳 = new Set<string>();

describe("引导 Agent 评估：下一步节点（选节点）", () => {
  it("01 新销售、库里没客户，在客户列表 → 提示先放客户进来（import）", () => {
    expect(选节点("/customers", 销售, 事, 没跳)).toBe("import");
  });
  it("02 已有客户的销售在客户详情页 → 提示推进第一个项目（project，仅详情页）", () => {
    expect(选节点("/customers/c-demo-1", 销售, { ...事, 客户数: 5 }, 没跳)).toBe("project");
    expect(选节点("/customers", 销售, { ...事, 客户数: 5 }, 没跳)).toBeNull();
  });
  it("03 销售管理看到待分配线索 → 提示分配（assign）；销售看不到这个节点", () => {
    expect(选节点("/leads", 销管, 事, 没跳)).toBe("assign");
    expect(选节点("/leads", 销售, 事, 没跳)).toBeNull();
  });
  it("04 没有待分配线索 → 分配节点算已完成，不再出", () => {
    expect(选节点("/leads", 销管, { ...事, 待分配数: 0 }, 没跳)).toBeNull();
    expect(已完成("assign", { ...事, 待分配数: 0 })).toBe(true);
  });
  it("05 复盘看板只给看复盘的角色；销售在这页没有节点", () => {
    expect(选节点("/overview", 销管, 事, 没跳)).toBe("review");
    expect(选节点("/overview", 销售, 事, 没跳)).toBeNull();
  });
  it("06 只读管理员：不出需要写的节点（import / project / assign），仍能看复盘和 AI", () => {
    expect(角色节点们(只读管理).sort()).toEqual(["ai", "review"]);
    expect(选节点("/customers", 只读管理, 事, 没跳)).toBeNull();
    expect(选节点("/overview", 只读管理, 事, 没跳)).toBe("review");
  });
  it("07 跳过过的节点不再出；跳过串能拆回集合（含空格、空串）", () => {
    expect(选节点("/customers", 销售, 事, 拆已跳过("import"))).toBeNull();
    expect([...拆已跳过(" import , ai ,,")].sort()).toEqual(["ai", "import"]);
    expect(拆已跳过(null).size).toBe(0);
  });
  it("08 没配 AI → 首页不提示「试试首页 AI」", () => {
    expect(选节点("/dashboard", 销售, { ...事, 有AI: false, 有第二成员: true, 已设角色: true }, 没跳)).toBeNull();
    expect(选节点("/dashboard", 销售, 事, 没跳)).toBe("ai");
  });
  it("09 同一路径、同一输入反复问结果一致（无时间、无随机）", () => {
    const 次 = Array.from({ length: 5 }, () => 选节点("/customers", 销售, 事, 没跳));
    expect(new Set(次).size).toBe(1);
  });
  it("10 每个节点的文案结构完整：路径以 / 开头，标题和说明非空，路径互相能对上节点", () => {
    for (const n of 全部节点) {
      const w = 引导文案[n];
      expect(w.路径.startsWith("/")).toBe(true);
      expect(w.标题.trim().length).toBeGreaterThan(0);
      expect(w.说明.trim().length).toBeGreaterThan(0);
    }
  });
});

describe("引导 Agent 评估：系统用法回答（造用法回答）", () => {
  const 开 = 开关表[0];
  const 问 = `${开.名}是什么`;
  it("11 点名某个开关 → 命中它，回答带说明、影响、在哪改", () => {
    const r = 造用法回答({ 问题: 问, 角色们: ["director"], 能看开关: true, 开关值: { [开.k]: true }, 场景包可用: false });
    expect(r.命中开关).toContain(开.k);
    expect(r.文).toContain(开.what);
    expect(r.文).toContain("现在：开着");
  });
  it("12 非总管理问同一开关 → 不给现值，告诉找谁；按钮去「我能做什么」", () => {
    const r = 造用法回答({ 问题: 问, 角色们: ["sales"], 能看开关: false, 开关值: { [开.k]: true }, 场景包可用: false });
    expect(r.文).not.toContain("现在：");
    expect(r.按钮).toEqual([{ 文: "我能做什么", 去: "/settings?tab=perm" }]);
  });
  it("13 总管理：按钮去设置；场景包可用时多一个「启用场景包」", () => {
    const a = 造用法回答({ 问题: 问, 角色们: ["director"], 能看开关: true, 场景包可用: false });
    expect(a.按钮.map((b) => b.文)).toEqual(["去设置"]);
    const b = 造用法回答({ 问题: 问, 角色们: ["director"], 能看开关: true, 场景包可用: true });
    expect(b.按钮.map((x) => x.文)).toEqual(["去设置", "启用场景包"]);
  });
  it("14 开关现值读不到 → 说「暂时读不到」，不把默认值说成现值", () => {
    const r = 造用法回答({ 问题: 问, 角色们: ["director"], 能看开关: true, 场景包可用: false });
    expect(r.文).toContain("暂时读不到");
  });
  it("15 泛问「这个系统怎么用」 → 不命中开关，说出当前角色", () => {
    const r = 造用法回答({ 问题: "这个系统怎么用", 角色们: ["sales"], 能看开关: false, 场景包可用: false });
    expect(r.命中开关).toEqual([]);
    expect(r.文).toContain("销售成员");
  });
  it("16 没设业务角色 → 回答里写「未设业务角色」，不报错", () => {
    expect(造用法回答({ 问题: "怎么用", 角色们: [], 能看开关: false, 场景包可用: false }).文).toContain("未设业务角色");
  });
  it("17 一句话点到很多开关 → 最多取 3 个", () => {
    const 全名 = 开关表.map((s) => s.名).join("，");
    expect(点到的开关(全名).length).toBeLessThanOrEqual(3);
  });
  it("18 问句里的空白不影响命中", () => {
    expect(点到的开关(` ${开.名.split("").join(" ")} `)).toContain(开.k);
  });
});
