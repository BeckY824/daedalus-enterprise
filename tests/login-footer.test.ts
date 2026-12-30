/** 登录页商业版页脚（10.1）：只企业版且非托管才有；读授权出错显示「—」；页面里用的就是这个条件 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { 登录页页脚 } from "@/lib/license-view";
import type { 授权状态 } from "@/lib/license";

const 缺失: 授权状态 = { 状态: "缺失", 原因: "没有授权文件" };

describe("登录页页脚", () => {
  it("非企业版或托管版（要显示=false）：没有页脚，也不读授权", () => {
    let 读过 = false;
    expect(登录页页脚(false, () => ((读过 = true), 缺失))).toBeUndefined();
    expect(读过).toBe(false);
  });
  it("企业版非托管：有页脚，没有有效授权时有效期写「—」", () => {
    expect(登录页页脚(true, () => 缺失)).toBe("商业版 · 有效期至 —");
  });
  it("读授权抛错：不抛，显示「—」", () => {
    expect(登录页页脚(true, () => { throw new Error("boom"); })).toBe("商业版 · 有效期至 —");
  });
  it("page.tsx 用的条件与「居中」一致：企业版() && !multiTenant()", () => {
    const src = readFileSync("src/app/login/page.tsx", "utf8");
    expect(src).toContain('const 居中卡 = 有规矩("部署") && !multiTenant();');
    expect(src).toContain("登录页页脚(居中卡, 读授权)");
    expect(src).toContain("居中={居中卡}");
  });
});
