import { describe, expect, it, afterEach, beforeEach } from "vitest";
import { 造用法回答, 点到的开关 } from "@/lib/agent/usage-guide";
import { 认意图 } from "@/lib/agent/intents";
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
  it("不相干的问句不命中", () => {
    开(true);
    for (const q of ["张三是什么级别", "这个月谁签得最多", "帮我记一笔跟进"]) expect(认意图(q)?.名).not.toBe("系统用法");
  });
});
