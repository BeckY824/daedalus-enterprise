/** 撞号确认卡点「是」前的材料检查（E-850）：渠道、联系人、聊了什么缺哪样说哪样，齐了放行 */
import { describe, it, expect } from "vitest";
import { 录入材料缺的, 材料没填话 } from "@/lib/enterprise/repeat-material";
import { readFileSync } from "node:fs";

describe("录入材料缺的", () => {
  it("三样都没填：全列出来", () => {
    expect(录入材料缺的({ 渠道: null, 联系人: "", 原文: "  " })).toEqual(["渠道", "联系人", "聊了什么"]);
    expect(录入材料缺的(undefined)).toEqual(["渠道", "联系人", "聊了什么"]);
  });
  it("缺哪样说哪样；齐了是空", () => {
    expect(录入材料缺的({ 渠道: "展会", 联系人: "王", 原文: "" })).toEqual(["聊了什么"]);
    expect(录入材料缺的({ 渠道: "展会", 联系人: "王", 原文: "问了报价" })).toEqual([]);
  });
  it("撞上的号码对得上联系人（服务端给 联系人免填）：联系人不算缺，别的照旧", () => {
    expect(录入材料缺的({ 渠道: "展会", 联系人: "", 原文: "问了报价" }, true)).toEqual([]);
    expect(录入材料缺的({ 渠道: "", 联系人: "", 原文: "" }, true)).toEqual(["渠道", "聊了什么"]);
  });
  it("提示话写明缺的项", () => {
    expect(材料没填话(["渠道", "聊了什么"])).toContain("渠道、聊了什么");
  });
  it("向导三处撞号确认卡（号码撞号两处 + 名称撞号一处）都带材料必填，卡里「是」先查再交", () => {
    const w = readFileSync("src/app/(app)/projects/new/ProjectWizard.tsx", "utf8");
    expect((w.match(/取材料=\{取录入材料\} 材料必填/g) ?? []).length).toBe(3);
    const a = readFileSync("src/app/(app)/projects/new/AttachEntry.tsx", "utf8");
    expect(a.indexOf("录入材料缺的(材料, 露出.联系人免填)")).toBeGreaterThan(0);
    expect(a.indexOf("录入材料缺的(材料, 露出.联系人免填)")).toBeLessThan(a.indexOf("确认重复咨询(露出.撞号id!"));
  });
});
