/**
 * T-0760（E-1511 第 01 条、E-1513 第 10 条）：「仅记录用」取消，设置里没有这个选项、也打不开；已有的旧项目照旧算（见 ent-record-only.test.ts）。
 *   - 组织规则：库里存着开也读成关；改成开被拒绝；「仅记录用也回收」存着什么读什么，改别的项不动它
 *   - 开关表、设置注册表、场景包、首页 AI 读的开关值里都没有这两项；设置卡片上不出
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/actions/project-rule-actions", () => ({ 改组织规则: async () => ({ ok: true }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

import { 默认组织规则, 规整组织规则, 合上改动, type 组织规则 } from "@/lib/project-core/org-rules";
import { 开关表 } from "@/lib/enterprise/switch-table";
import { 设置项们, 开关项id } from "@/lib/enterprise/settings-registry";
import { 包开关值 } from "@/lib/enterprise/scene-packs";
import StageRuleCard from "@/app/(app)/settings/seg/StageRule";
import TimeoutCard from "@/app/(app)/settings/seg/Timeout";

const 键们 = ["record_only", "record_only_recall"];
const 存着开: 组织规则 = 规整组织规则({ 阶段: { 仅记录用: true }, 超时回收: { 开: true, 仅记录用也回收: true } });

describe("组织规则", () => {
  it("库里 阶段.仅记录用 存着开：读出来当关；仅记录用也回收 存着开照读开", () => {
    expect(存着开.阶段.仅记录用).toBe(false);
    expect(存着开.超时回收.仅记录用也回收).toBe(true);
  });

  it("改成开：拒绝；旧页面交关：不报错", () => {
    expect(合上改动(默认组织规则, { 阶段: { 仅记录用: true } })).toMatchObject({ error: expect.stringContaining("仅记录用") });
    expect(合上改动(默认组织规则, { 阶段: { 仅记录用: false } })).toMatchObject({ 阶段: { 仅记录用: false } });
  });

  it("改别的项：仅记录用也回收 的现值原样留着（开的还开、关的还关）", () => {
    for (const 现 of [存着开, 默认组织规则]) {
      const 新 = 合上改动(现, { 阶段: { 前两节点要沟通: true }, 超时回收: { 开: false } });
      if ("error" in 新) throw new Error(新.error);
      expect(新.超时回收.仅记录用也回收).toBe(现.超时回收.仅记录用也回收);
    }
  });
});

describe("界面和各张表里都没有", () => {
  it("开关表、场景包、设置注册表", () => {
    expect(开关表.filter((s) => 键们.includes(s.k) || s.名.includes("仅记录用"))).toEqual([]);
    expect(Object.keys(包开关值).filter((k) => 键们.includes(k))).toEqual([]);
    expect(设置项们.filter((x) => [x.名, x.说明, ...x.别名].some((t) => t.includes("仅记录"))).map((x) => x.id)).toEqual([]);
    expect(键们.map((k) => 开关项id(k))).toEqual([undefined, undefined]);
  });

  it("阶段规则卡、超时回收卡：不出「仅记录用」，别的开关照旧在", () => {
    const 跑 = async () => true;
    const 阶段 = renderToStaticMarkup(createElement(StageRuleCard, { 规则: 存着开.阶段, 挡: null, 忙: false, 跑, 存: (async () => ({ ok: true })) as never }));
    expect(阶段).toContain("隐藏潜客培育");
    expect(阶段).not.toContain("仅记录用");
    const 超时 = renderToStaticMarkup(createElement(TimeoutCard, { 规则: 存着开.超时回收, 挡: null, 范围: "全部", 忙: false, 跑 }));
    expect(超时).toContain("计时起算日");
    expect(超时).not.toContain("仅记录用");
  });
});
