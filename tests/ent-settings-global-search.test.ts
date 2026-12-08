import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { 全局设置命中, 设置可进栏 } from "@/lib/enterprise/settings-global-search";
import { 只个人可见段, 设置项们 } from "@/lib/enterprise/settings-registry";

const 管理员 = { 可看: true, 只个人: false, 只读: false };
const 只读管理员 = { 可看: true, 只个人: false, 只读: true };
const 成员 = { 可看: false, 只个人: true, 只读: false };

describe("E-1026 顶部全局搜索的「设置」一组", () => {
  it("系统管理员搜客户类型：给 dict.custType，去处带栏和锚，点了落到业务配置栏那一类", () => {
    const r = 全局设置命中("客户类型", 管理员, true);
    const h = r.find((x) => x.id === "dict.custType");
    expect(h).toBeTruthy();
    expect(h!.去).toBe("/settings?tab=business#dict.custType");
    expect(h!.附注).toContain("业务与 AI");
  });

  it("每个字典类别都能在全局搜索里搜到", () => {
    for (const x of 设置项们.filter((y) => y.id.startsWith("dict."))) {
      expect(全局设置命中(x.名, 管理员, true).some((h) => h.id === x.id), x.id).toBe(true);
    }
  });

  it("按身份：成员搜不到后台栏（业务配置、成员、AI），只出个人那几栏", () => {
    expect(全局设置命中("客户类型", 成员, true)).toEqual([]);
    expect(全局设置命中("添加成员", 成员, true)).toEqual([]);
    expect(全局设置命中("本位币", 成员, true)).toEqual([]);
    const 栏 = new Set(设置可进栏(成员, true));
    for (const 栏k of 栏) expect(只个人可见段, 栏k).toContain(栏k);
    for (const 词 of ["密码", "快捷键", "名字", "放假"]) {
      const r = 全局设置命中(词, 成员, true);
      expect(r.length, 词).toBeGreaterThan(0);
      for (const h of r) expect(栏.has(new URL(h.去, "http://x").searchParams.get("tab") ?? ""), `${词} ${h.去}`).toBe(true);
    }
  });

  it("只读管理员搜得到，附注标「只能看」；项目模式没开时不出项目模式栏", () => {
    expect(全局设置命中("本位币", 只读管理员, true).find((h) => h.id === "business.currency")!.附注).toContain("只能看");
    expect(全局设置命中("本位币", 管理员, true).find((h) => h.id === "business.currency")!.附注).not.toContain("只能看");
    expect(设置可进栏(管理员, false)).not.toContain("project");
    expect(设置可进栏(管理员, true)).toContain("project");
  });

  it("每条结果的栏都在这个身份进得去的栏里；弹窗按钮（.act.）不进", () => {
    for (const 身份 of [管理员, 只读管理员, 成员]) {
      const 栏 = new Set(设置可进栏(身份, true));
      for (const 词 of ["客户", "选项", "回收", "上级", "角色", "密码"]) {
        for (const h of 全局设置命中(词, 身份, true)) {
          expect(栏.has(new URL(h.去, "http://x").searchParams.get("tab") ?? ""), `${词} ${h.去}`).toBe(true);
          expect(h.id).not.toContain(".act.");
        }
      }
    }
  });

  it("接线：服务端动作用设置页同一个 设置范围of，CommandBar 多一组「设置」", () => {
    const g = fs.readFileSync(path.join(__dirname, "../src/app/(app)/global-search.ts"), "utf8");
    expect(g).toContain("设置范围of(me,");
    expect(g).toContain("全局设置命中(");
    const c = fs.readFileSync(path.join(__dirname, "../src/components/CommandBar.tsx"), "utf8");
    expect(c).toContain('组("设置", 数据.设置 ?? [])');
  });
});
