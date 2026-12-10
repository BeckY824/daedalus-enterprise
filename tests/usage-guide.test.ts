import { describe, expect, it, afterEach, beforeEach } from "vitest";
import { 造用法回答, 点到的开关 } from "@/lib/agent/usage-guide";
import { 认意图 } from "@/lib/agent/intents";
import { 这一家的工具 } from "@/lib/agent/run";
import { explain_system_usage, 用法工具说明 } from "@/lib/agent/usage-tool";
import { 注入授权读取, 注入开关读取 } from "@/lib/capability";

describe("7.3 系统用法：造回答", () => {
  const 基 = { 角色们: ["sales"] as const, 场景包可用: false };
  it("点开关名：总管理看得到现值，带去设置", () => {
    const r = 造用法回答({ ...基, 问题: "超时未跟进自动转是什么开关", 角色们: ["director"], 能看开关: true, 开关值: { reply_overdue: false } });
    expect(r.命中开关).toEqual(["reply_overdue"]);
    expect(r.文).toContain("现在：关着");
    expect(r.按钮.map((b) => b.文)).toEqual(["去设置"]);
  });
  it("销售看不到现值，只给用法和「我能做什么」", () => {
    const r = 造用法回答({ ...基, 问题: "超时未跟进自动转是什么开关", 能看开关: false, 开关值: { reply_overdue: true } });
    expect(r.文).not.toContain("现在：");
    expect(r.文).toContain("销售成员");
    expect(r.按钮.map((b) => b.文)).toEqual(["我能做什么"]);
  });
  it("场景包可用且是总管理才出「启用场景包」", () => {
    const 总 = 造用法回答({ ...基, 问题: "系统怎么用", 角色们: ["director"], 能看开关: true, 场景包可用: true });
    expect(总.按钮.map((b) => b.文)).toEqual(["去设置", "启用场景包"]);
    const 销 = 造用法回答({ ...基, 问题: "系统怎么用", 能看开关: false, 场景包可用: true });
    expect(销.按钮.map((b) => b.文)).not.toContain("启用场景包");
  });
  it("无权限的人不给现值，读不到现值时说读不到、不拿默认值顶", () => {
    const 无权 = 造用法回答({ ...基, 问题: "超时未跟进自动转是什么开关", 能看开关: false, 开关值: { reply_overdue: true } });
    expect(无权.文).not.toContain("现在：");
    const 读不到 = 造用法回答({ ...基, 问题: "超时未跟进自动转是什么开关", 角色们: ["director"], 能看开关: true });
    expect(读不到.文).toContain("现在：暂时读不到");
  });
  it("字符串值不露内部键", () => {
    const r = 造用法回答({ ...基, 问题: "往前推权限", 角色们: ["director"], 能看开关: true, 开关值: { push_perm: "internal_x" } });
    expect(r.文).not.toContain("internal_x");
  });
  it("泛问不乱点开关", () => {
    expect(点到的开关("系统怎么用")).toEqual([]);
  });
});

describe("7.3 系统用法：意图只在开关显式 true 时命中", () => {
  let 还原: (() => void)[] = [];
  let 旧环境: string | undefined;
  beforeEach(() => { 旧环境 = process.env.CRM_ENTERPRISE; process.env.CRM_ENTERPRISE = "1"; });
  afterEach(() => {
    还原.forEach((f) => f()); 还原 = [];
    if (旧环境 === undefined) delete process.env.CRM_ENTERPRISE; else process.env.CRM_ENTERPRISE = 旧环境;
  });
  const 开 = (v: boolean | undefined) => {
    还原.push(注入授权读取(() => ({ 状态: "有效", 授权: { 版本: 1, 客户: "t", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: ["*"], 签发时间: "x" } })));
    还原.push(注入开关读取(() => v));
  };
  it("没设 = 不命中", () => {
    开(undefined);
    expect(认意图("系统怎么用")).toBeNull();
  });
  it("开关显式 true 才命中", () => {
    开(true);
    expect(认意图("系统怎么用")?.调用[0].name).toBe("explain_system_usage");
    expect(认意图("我能做什么")?.名).toBe("系统用法");
  });
  it("「X 是什么」前半截不是开关名就不命中", () => {
    开(true);
    for (const q of ["张三在系统里是什么", "李四是什么", "这单在哪改"]) expect(认意图(q)?.名).not.toBe("系统用法");
    expect(认意图("超时未跟进自动转是什么开关")?.名).toBe("系统用法");
  });
  it("开关没设时工具表里没有 explain_system_usage，显式 true 才有", () => {
    const 配 = { projectMode: true } as Parameters<typeof 这一家的工具>[0];
    开(undefined);
    expect(这一家的工具(配, true).TOOLS.map((t) => t.name)).not.toContain("explain_system_usage");
    开(true);
    expect(这一家的工具(配, true).TOOLS.map((t) => t.name)).toContain("explain_system_usage");
  });
  it("不相干的问句不命中", () => {
    开(true);
    for (const q of ["张三是什么级别", "这个月谁签得最多", "帮我记一笔跟进"]) expect(认意图(q)?.名).not.toBe("系统用法");
  });
});

describe("7.3 系统用法：不对模型承诺按钮", () => {
  it("工具说明和补充说明里都不含「按钮」（首页 AI 只出文字）", () => {
    expect(explain_system_usage.description).not.toContain("按钮");
    expect(用法工具说明).not.toContain("按钮");
    expect(用法工具说明).toContain("文字");
  });
});

describe("7.3 系统用法：固定问句对照", () => {
  let 还原: (() => void)[] = [];
  let 旧环境: string | undefined;
  beforeEach(() => {
    旧环境 = process.env.CRM_ENTERPRISE; process.env.CRM_ENTERPRISE = "1";
    还原.push(注入授权读取(() => ({ 状态: "有效", 授权: { 版本: 1, 客户: "t", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: ["*"], 签发时间: "x" } })));
    还原.push(注入开关读取(() => true));
  });
  afterEach(() => {
    还原.forEach((f) => f()); 还原 = [];
    if (旧环境 === undefined) delete process.env.CRM_ENTERPRISE; else process.env.CRM_ENTERPRISE = 旧环境;
  });
  it.each(["系统有哪些功能", "我能干什么", "我能做什么", "这个系统怎么用", "系统有哪些开关", "超时未跟进自动转是什么开关"])("命中：%s", (q) => {
    expect(认意图(q)?.名).toBe("系统用法");
  });
  it.each(["公海上限在哪改", "张三在系统里是什么", "这个月谁签得最多", "帮我记一笔跟进", "谁提到过预算"])("不命中：%s", (q) => {
    expect(认意图(q)?.名).not.toBe("系统用法");
  });
});
