import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { 搜设置, 设置项们, 注册表按id } from "@/lib/enterprise/settings-registry";
import { 字典种类们, 字典定义 } from "@/lib/enterprise/dict-kinds";
import { 字典锚种类 } from "@/lib/enterprise/settings-jump";

const 根 = path.join(__dirname, "../src/app/(app)/settings");
const 全段 = new Set(设置项们.map((x) => x.段));

describe("E-1026 设置搜索覆盖企业选项字典的每一类", () => {
  it("每个字典类别都有一条注册项，由 字典定义 生成（名 = 类别名）", () => {
    for (const k of 字典种类们) {
      const 项 = 注册表按id.get(`dict.${k}`);
      expect(项, k).toBeTruthy();
      expect(项!.名).toBe(字典定义[k].名);
      expect(项!.锚).toBe(`dict.${k}`);
      expect(项!.别名).toEqual(expect.arrayContaining(["选项", "下拉", "自定义"]));
      expect(项!.企业版专属).toBe(true);
    }
  });

  it("按类别名搜、按「X选项」「自定义X」搜，都能搜到那一类", () => {
    for (const k of 字典种类们) {
      const 名 = 字典定义[k].名;
      for (const 词 of [名, `${名}选项`, `自定义${名}`]) {
        expect(搜设置(词, 全段).some((h) => h.项.id === `dict.${k}`), `${k} 搜 ${词}`).toBe(true);
      }
    }
    expect(搜设置("客户类型", 全段)[0].项.id).toBe("dict.custType");
    expect(搜设置("客户属性", 全段).some((h) => h.项.id === "dict.custAttr")).toBe(true);
  });

  it("团队版（非企业版）搜不到", () => {
    expect(搜设置("客户类型", 全段, { 企业版: false }).some((h) => h.项.id.startsWith("dict."))).toBe(false);
  });

  it("跳转后选中对应类别：锚 → 种类一一对应，EntDictSeg 听地址栏和跳转事件", () => {
    for (const k of 字典种类们) expect(字典锚种类(`dict.${k}`)).toBe(k);
    expect(字典锚种类("dict.不存在")).toBeNull();
    expect(字典锚种类("project.dict_tabs")).toBeNull();
    const src = fs.readFileSync(path.join(根, "seg/EntDictSeg.tsx"), "utf8");
    expect(src).toContain("字典锚种类");
    expect(src).toContain("window.location.hash");
    expect(src).toContain("addEventListener(跳到项事件");
    expect(src).toContain("data-set-id={`dict.${种类}`}");
    const v = fs.readFileSync(path.join(根, "SettingsView.tsx"), "utf8");
    expect(v).toContain("dispatchEvent(new CustomEvent(跳到项事件");
  });

  it("E-1026 第 2 项：企业选项卡归「下拉选项」段（T-1089）；旧锚（#project.dict_tabs 等）认路到下拉选项；项目模式那几段不摆它", () => {
    expect(注册表按id.get("project.dict_tabs")!.段).toBe("dicts");
    // T-1090：分配方式·谁能用挪进线索分配第③步
    for (const id of ["dict.assign", "project.assign_use", "project.act.projectsettingstab1"]) expect(注册表按id.get(id)!.段, id).toBe("lead");
    for (const id of ["project.dict_new", "project.dict_rename"]) expect(注册表按id.get(id)!.段, id).toBe("dicts");
    for (const k of 字典种类们.filter((k) => k !== "assign")) expect(注册表按id.get(`dict.${k}`)!.段).toBe("dicts");
    const 视 = fs.readFileSync(path.join(根, "SettingsView.tsx"), "utf8");
    expect(视).toMatch(/key: "dicts"[^\n]*EntDictSection value=\{企业选项块\}/);
    const 项目栏 = fs.readFileSync(path.join(根, "ProjectSettingsTab.tsx"), "utf8");
    expect(项目栏).not.toContain("<EntDictCard");
    // 读数不再挂在项目模式开关（项目设置底）下：只看能不能进设置
    const 体 = fs.readFileSync(path.join(根, "SettingsBody.tsx"), "utf8");
    expect(体).toContain("const 企业选项读 = !只个人 ? 全部企业字典() : null;");
    expect(体).not.toContain("项目设置底 && (await 全部企业字典())");
    // 谁能改仍是「后台设置谁能改」字典那一行（挡("字典")），没另起判定
    expect(体).toContain('挡: 挡("字典")');
  });
});

describe("T-0355 搜节标题连写词", () => {
  it("「字段选项」「字段 选项」「选项」都能搜到字典项", () => {
    for (const 词 of ["字段选项", "字段 选项", "选项"]) {
      expect(搜设置(词, 全段).some((h) => h.项.id.startsWith("dict.")), 词).toBe(true);
    }
  });
});
