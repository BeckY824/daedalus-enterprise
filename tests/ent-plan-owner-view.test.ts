/** E-560 第 6 项：客户详情页计划块，别人名下的计划只读、淡显，标出负责人；自己的行为不变；系统管理员照旧能动 */
import { describe, expect, it } from "vitest";
import { 标计划归属, 计入待办数的计划, 滤同事项目计划, 待办可操作, 同事项目标签 } from "@/lib/enterprise/plan-owner-view";

const 计划 = (id: string, ownerId: string) => ({ id, subject: `主题${id}`, ownerId });
const 人 = { 甲: { name: "甲", bizRole: "marketing_mgr" }, 乙: { name: "乙", bizRole: "sales" } };

describe("标计划归属", () => {
  it("自己的计划：不淡显、不加标签、可操作", () => {
    const [r] = 标计划归属([计划("1", "乙")], "乙", false, { 乙: 人.乙 });
    expect(r).toMatchObject({ 他人: false, 可操作: true, 标签: null });
  });
  it("别人名下的：淡显、只读、标「角色 · 某人的计划」", () => {
    const [r] = 标计划归属([计划("1", "甲")], "乙", false, { 甲: 人.甲 });
    expect(r).toMatchObject({ 他人: true, 可操作: false, 标签: "市场管理 · 甲的计划" });
  });
  it("系统管理员：仍标出是谁的、仍淡显，但操作权限照旧", () => {
    const [r] = 标计划归属([计划("1", "甲")], "乙", true, { 甲: 人.甲 });
    expect(r).toMatchObject({ 他人: true, 可操作: true, 标签: "市场管理 · 甲的计划" });
  });
  it("查不到负责人或没业务角色：只写「某人的计划」，不崩", () => {
    const [a, b] = 标计划归属([计划("1", "丙"), 计划("2", "丁")], "乙", false, { 丁: { name: "丁", bizRole: null } });
    expect(a.标签).toBe("其他人的计划");
    expect(b.标签).toBe("丁的计划");
  });
  it("待办数只数自己的：别人的仍在列表里但不进数；系统管理员也只数本人的", () => {
    const 全 = [计划("1", "乙"), 计划("2", "甲"), 计划("3", "甲")];
    const 普通 = 标计划归属(全, "乙", false, 人);
    expect(普通).toHaveLength(3);
    expect(计入待办数的计划(普通).map((p) => p.id)).toEqual(["1"]);
    expect(计入待办数的计划(标计划归属(全, "乙", true, 人)).map((p) => p.id)).toEqual(["1"]);
  });
});

describe("E-1005 客户负责人看全、只能动自己的", () => {
  const 带项目 = (id: string, ownerId: string, projectId: string | null) => ({ id, ownerId, projectId });
  const 全 = [带项目("1", "乙", null), 带项目("2", "甲", "P甲"), 带项目("3", "甲", "P可见")];
  it("不是客户负责人：照旧藏掉看不到的同事项目上的计划，只留条数", () => {
    const r = 滤同事项目计划(全, new Set(["P可见"]), "乙");
    expect(r.留下.map((p) => p.id)).toEqual(["1", "3"]);
    expect(r.隐藏数).toBe(1);
  });
  it("客户负责人：全部留下、不藏、隐藏数 0（计划页、详情页、AI 查数同一把）", () => {
    const r = 滤同事项目计划(全, new Set(["P可见"]), "乙", true);
    expect(r.留下.map((p) => p.id)).toEqual(["1", "2", "3"]);
    expect(r.隐藏数).toBe(0);
    expect(r.隐藏).toEqual([]);
  });
  it("E-1011 看不到的同事项目上的计划：内容照显，标签写项目名 · 节点名，不再是占位，不露负责人名", () => {
    const [r] = 标计划归属([带项目("2", "甲", "P甲")], "乙", false, { 甲: 人.甲 }, new Map([["P甲", "春季班 · 方案报价"]]));
    expect(r).toMatchObject({ 他人: true, 可操作: false, 标签: "春季班 · 方案报价" });
    expect(r.标签).not.toContain("甲");
    expect(r.标签).not.toBe(同事项目标签);
  });
  it("没带名字的看不到的项目（查不到）兜底「同事在推的项目」", () => {
    const [r] = 标计划归属([带项目("2", "甲", "P甲")], "乙", false, { 甲: 人.甲 }, new Set(["P甲"]));
    expect(r).toMatchObject({ 他人: true, 可操作: false, 标签: 同事项目标签 });
  });
  it("看得到的项目上的同事计划：标签照旧「角色 · 某人的计划」", () => {
    const [r] = 标计划归属([带项目("3", "甲", "P可见")], "乙", false, { 甲: 人.甲 }, new Set(["P甲"]));
    expect(r.标签).toBe("市场管理 · 甲的计划");
  });
  it("待办可操作：本人、系统管理员、不是客户负责人的角色可动；客户负责人动同事的不可", () => {
    expect(待办可操作("乙", "乙", false, true)).toBe(true);
    expect(待办可操作("甲", "乙", true, true)).toBe(true);
    expect(待办可操作("甲", "乙", false, false)).toBe(true);
    expect(待办可操作("甲", "乙", false, true)).toBe(false);
  });
});

describe("客户详情待办块：标题数与列出行的口径（E-1005 实操）", () => {
  it("标题数只算本人计划（客户口径），别人的计划单独收进「同事计划」折叠组、带自己的数（2-二-2b）", async () => {
    const fs = await import("node:fs");
    const src = fs.readFileSync("src/app/(app)/customers/[id]/RecordView.tsx", "utf8");
    expect(src).toContain('组头("我的待办"');
    expect(src).toContain('组头("同事计划"');
    expect(src).toContain("计划行.filter((p) => !我的计划.includes(p))");
  });
});
