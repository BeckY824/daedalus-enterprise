/** T-0920 乙：每人每月限额关着，场景包处、开关说明、X³ 讲用法都不写「配额」；开着照设置页的原文 */
import { describe, it, expect, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "antd";
vi.mock("@/app/(app)/settings/scene-pack-actions", () => ({}));
vi.mock("@/app/(app)/settings/switch-overview-actions", () => ({}));

import ScenePackTab from "@/app/(app)/settings/ScenePackTab";
import { 全览, type 全览入参 } from "@/lib/enterprise/switch-overview";
import { 开关表, 开关of, 开关话, type 开关键 } from "@/lib/enterprise/switch-table";
import { 规则名话 } from "@/lib/enterprise/rules-table";
import { 组们 } from "@/lib/enterprise/settings-groups";
import { 造用法回答 } from "@/lib/agent/usage-guide";

const 看 = (限额开: boolean) => 全览({
  值: Object.fromEntries(开关表.map((s) => [s.k, s.默认])) as Record<开关键, boolean | string>,
  上次: {}, 最近包: null, 持有上限: 9, 节点范围: "全部", 字段权限表改过: false,
  三态: { 内贸: { 沉睡: 1, 待回收: 2, 进公海: 3 }, 外贸: { 沉睡: 1, 待回收: 2, 进公海: 3 } },
  能力: { "lead-quota": { 有效: 限额开, 授权允许: true, 库值: 限额开 } },
} satisfies 全览入参);

describe("限额关着，不写「配额」", () => {
  it("场景包三张卡", () => {
    const 页 = renderToStaticMarkup(createElement(App, null, createElement(ScenePackTab)));
    expect(页).toContain("强管控");
    expect(页).not.toContain("配额");
  });
  it("场景包下面的开关清单：线索分配叫法同设置页，不设配额那行跟设置页一样收起", () => {
    const 关 = 看(false);
    expect(关.filter((x) => x.名.includes("配额"))).toEqual([]);
    expect(关.find((x) => x.键 === "lead_assign")!.名).toBe(规则名话("线索分配", true));
    expect(关.some((x) => x.键 === "no_quota")).toBe(false);
    const 开 = 看(true);
    expect(开.find((x) => x.键 === "lead_assign")!.名).toBe(规则名话("线索分配"));
    expect(开.find((x) => x.键 === "no_quota")!.名).toBe(开关of.no_quota.名);
  });
  it("套用预览里的名和说明：关着换成限额，开着一字不变", () => {
    for (const s of 开关表) for (const 话 of [s.名, s.what, s.off ?? "", s.开后果 ?? ""]) {
      expect(开关话(话, true)).not.toContain("配额");
      expect(开关话(话, false)).toBe(话);
    }
  });
  it("限额开关自己的说明（关着也看得到）和设置分组说明", () => {
    expect(开关of.lead_quota.what + 开关of.lead_quota.开后果).not.toContain("配额");
    expect(组们.map((g) => g.说明 ?? "").join("")).not.toContain("配额");
  });
  it("X³ 讲「线索分配」这个开关", () => {
    const 答 = (没限额: boolean) => 造用法回答({ 问题: "线索分配和配额是什么", 角色们: ["director"], 能看开关: true, 开关值: {}, 场景包可用: false, 没限额 }).文;
    expect(答(true)).toContain("「线索分配」");
    expect(答(true)).not.toContain("配额");
    expect(答(false)).toContain("「线索分配和配额」");
  });
});
