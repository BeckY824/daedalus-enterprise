import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { 能力, 能力表, 注入授权读取, 注入开关读取, 当前授权, 试验田授权 } from "@/lib/capability";

const 还原: Array<() => void> = [];
let 旧环境: string | undefined;
beforeEach(() => {
  旧环境 = process.env.CRM_ENTERPRISE;
  process.env.CRM_ENTERPRISE = "1";
});
afterEach(() => {
  while (还原.length) 还原.pop()!();
  if (旧环境 === undefined) delete process.env.CRM_ENTERPRISE;
  else process.env.CRM_ENTERPRISE = 旧环境;
});

describe("能力注册表", () => {
  it("没有授权文件：按试验田授权，全开", () => {
    还原.push(注入授权读取(() => null));
    expect(当前授权()).toBe(试验田授权);
    for (const k of Object.values(能力表)) expect(能力(k)).toBe(true);
  });

  it("授权文件关了某能力：只关它，别的照开", () => {
    还原.push(注入授权读取(() => ({ 启用: Object.values(能力表).filter((k) => k !== "coach-rec") })));
    expect(能力(能力表.教练录音)).toBe(false);
    expect(能力(能力表.项目)).toBe(true);
  });

  it("授权文件没列的能力一律关", () => {
    还原.push(注入授权读取(() => ({ 启用: [能力表.项目] })));
    expect(能力(能力表.项目)).toBe(true);
    expect(能力(能力表.AI助手)).toBe(false);
  });

  it("开关关了某能力：只关它；开关没设 / 为 true 不干预", () => {
    还原.push(注入授权读取(() => null));
    还原.push(注入开关读取((k) => (k === "ai-research" ? false : k === "leads" ? true : undefined)));
    expect(能力(能力表.AI调研)).toBe(false);
    expect(能力(能力表.线索)).toBe(true);
    expect(能力(能力表.渠道)).toBe(true);
  });

  it("授权没启用时，开关打开也救不回来", () => {
    还原.push(注入授权读取(() => ({ 启用: [] })));
    还原.push(注入开关读取(() => true));
    expect(能力(能力表.项目)).toBe(false);
  });

  it("非企业版：全部 false", () => {
    delete process.env.CRM_ENTERPRISE;
    还原.push(注入授权读取(() => null));
    expect(能力(能力表.项目)).toBe(false);
  });

  it("能力表：key 值唯一、共 20 项", () => {
    const vs = Object.values(能力表);
    expect(vs.length).toBe(20);
    expect(new Set(vs).size).toBe(20);
  });
});
