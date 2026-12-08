/**
 * 授权信息只读卡的数据（2.2）：
 *   - 试验田 / 按授权 / 无有效授权三种显示；席位 null = 不限
 *   - 到期原样显示，没有 = 「—」
 *   - 守卫：拨钟到很远的将来（注入时钟），内容与行为都不变；源码里不读时钟
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { 整理授权信息 } from "@/lib/license-view";
import { 北京日 } from "./helpers/beijing-date";
import { 试验田授权 } from "@/lib/license";
import type { 授权, 授权状态 } from "@/lib/license";

afterEach(() => { vi.useRealTimers(); });

// 注入的固定时钟（毫秒数，不写年月日）：基准、授权里的到期、很远的将来都由它算出
const 日 = 86_400_000;
const 基准 = 0;
const 签发 = new Date(基准).toISOString();
const 到期值 = new Date(基准 + 30 * 日).toISOString();
const 很远 = 基准 + 100_000 * 日;

const 有效 = (a: Partial<授权> = {}): 授权状态 => ({
  状态: "有效",
  授权: { 版本: 1, 客户: "测试", 席位: 30, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: ["project", "lead"], 签发时间: 签发, ...a },
});

describe("整理授权信息", () => {
  it("试验田授权：全开、不限席位", () => {
    const v = 整理授权信息({ 状态: "有效", 授权: 试验田授权("测试", 签发) }, 12);
    expect(v.类型).toContain("试验田授权");
    expect(v.功能说明).toBe("全部功能");
    expect(v.功能们.length).toBeGreaterThan(20);
    expect(v.席位已用).toBe(12);
    expect(v.席位上限).toBe("不限");
    expect(v.有效期至).toBe("—");
    expect(v.功能们.find((f) => f.key === "scene-pack")?.名).toBe("场景包");
  });
  it("按授权：只列启用的功能，用中文名；席位数字", () => {
    const v = 整理授权信息(有效(), 3);
    expect(v.功能们).toEqual([{ key: "project", 名: "项目" }, { key: "lead", 名: "线索" }]);
    expect(v.席位上限).toBe("30");
    expect(v.版本).toBe("v1");
  });
  it("到期换成北京日期显示（只转格式）", () => {
    expect(整理授权信息(有效({ 到期: 到期值 }), 0).有效期至).toBe(北京日(new Date(到期值)));
    expect(整理授权信息(有效({ 到期: 到期值 }), 0).有效期至).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
  it("到期为乱字符串：有效期至「—」、不抛错，其他字段照常", () => {
    const v = 整理授权信息(有效({ 到期: "不是时刻" }), 4);
    expect(v.有效期至).toBe("—");
    expect(v.席位上限).toBe("30");
    expect(v.席位已用).toBe(4);
    expect(v.版本).toBe("v1");
  });
  it("启用功能为空数组：功能们为空（卡片显示「—」）", () => {
    expect(整理授权信息(有效({ 启用功能: [] }), 0).功能们).toEqual([]);
  });
  it("原因不带服务器路径", () => {
    const v = 整理授权信息({ 状态: "缺失", 原因: "没有授权文件：/srv/data/license.json" }, 0);
    expect(v.原因).toBe("没有授权文件");
    expect(v.原因).not.toContain("/");
    expect(整理授权信息({ 状态: "读不了", 原因: "授权文件读不了（EACCES）：/a/b" }, 0).原因).toBe("授权文件读不了（EACCES）");
  });
  it("无有效授权：现状能力、上限「—」、带原因", () => {
    const v = 整理授权信息({ 状态: "缺失", 原因: "没有授权文件：x" }, 5);
    expect(v.有效).toBe(false);
    expect(v.原因).toBe("没有授权文件：x");
    expect(v.席位上限).toBe("—");
    expect(v.功能们.some((f) => f.key === "scene-pack")).toBe(false);
  });
  it("守卫：拨钟到很远的将来，结果完全不变（带过期值的授权也一样）", () => {
    const 状 = 有效({ 到期: 到期值 });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(基准));
    const 近 = JSON.stringify(整理授权信息(状, 4));
    vi.setSystemTime(new Date(很远));
    const 远 = JSON.stringify(整理授权信息(状, 4));
    expect(远).toBe(近);
    expect(JSON.parse(远).有效).toBe(true);
  });
  it("守卫：视图源码不读时钟、不比较时间", () => {
    for (const f of ["src/lib/license-view.ts", "src/app/(app)/settings/LicenseTab.tsx"]) {
      const 源 = fs.readFileSync(path.resolve(__dirname, "..", f), "utf8").split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");
      expect(源, f).not.toMatch(/Date\.now|new Date\(\s*\)|setTimeout|setInterval|performance\.now/);
    }
  });
});
