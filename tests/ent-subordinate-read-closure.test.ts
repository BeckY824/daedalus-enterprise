/**
 * 上下级第一步「只改看」（E-1228，1212A-12）：混合链（实线下属的虚线下属、虚线下属的实线下属的虚线下属……）算下级，只放大「看」。
 * 纯函数用例，组织在内存里造，不碰库、不用时钟。
 *
 * 图（实线 -> 、虚线 ~>）：
 *   A -> B（实线下属）；B ~> C（B 的虚线下属：A 看 C 是混合链，原来看不到）
 *   A -> G（纯实线下属）
 *   A ~> D（直接虚线下属）；D -> E（D 的实线下属）；E ~> F（混合链第二跳，原来看不到）
 *   H 无关人；X <-> Y 实线成环（不能转圈）
 */
import { describe, it, expect } from "vitest";
import { 建组织, 全部下级 } from "@/lib/project-core/org-core";
import { 组织范围of } from "@/lib/enterprise/visibility";
import { 看得到下属的, 能看项目, 能转让项目, 能编辑项目, 能代选三态 } from "@/lib/enterprise/permissions";
import { 发起身份of } from "@/packs/coach/lib/coach-topic";
import { 按线范围of, 条线范围of } from "@/lib/enterprise/line-viewer";
import { 只读原因of } from "@/lib/enterprise/readonly-reason";
import { 复盘负责人of } from "@/lib/project/board-member";
import { 我的下属们, 我的下属们_改 } from "@/lib/project/blocker";

process.env.CRM_ENTERPRISE = "1";
type 成 = { userId: string; deptId: null; bizRole: string; line: string | null; managerId: string | null; dottedManagerId: string | null };
const 员 = (userId: string, bizRole: string, o: { 实?: string; 虚?: string; 线?: string } = {}): 成 => ({ userId, deptId: null, bizRole, line: o.线 ?? null, managerId: o.实 ?? null, dottedManagerId: o.虚 ?? null });
const 号 = (id: string) => ({ id, role: "SALES", active: true });
const 造 = (成们: 成[]) => 建组织(成们.map((m) => 号(m.userId)), 成们, []);
const 基础 = [
  员("A", "sales_mgr"), 员("B", "sales", { 实: "A" }), 员("C", "sales", { 虚: "B" }), 员("G", "sales", { 实: "A" }),
  员("D", "sales", { 虚: "A" }), 员("E", "sales", { 实: "D" }), 员("F", "sales", { 虚: "E" }), 员("H", "sales"),
];
const org = 造(基础);
const 排 = (s: Iterable<string>) => [...s].sort();
const 项目 = (ownerId: string) => ({ ownerId });

describe("全部下级：混合闭包", () => {
  it("实线只顺直属链；经虚线 = 路上至少过一条虚线边（含混合链）", () => {
    const r = 全部下级(org, "A");
    expect(排(r.实线)).toEqual(["B", "G"]);
    expect(排(r.经虚线)).toEqual(["C", "D", "E", "F"]);
  });
  it("最下级只有自己（两边都空）；无关人看不到别人", () => {
    for (const id of ["C", "F", "G", "H"]) expect([id, 排(全部下级(org, id).实线), 排(全部下级(org, id).经虚线)]).toEqual([id, [], []]);
  });
  it("B 的下属里只有 C（虚线）", () => {
    expect(排(全部下级(org, "B").经虚线)).toEqual(["C"]);
  });
  it("成环不转圈、不含自己", () => {
    const 环 = 造([员("X", "sales", { 实: "Y" }), 员("Y", "sales", { 实: "X" }), 员("Z", "sales", { 虚: "Y" })]);
    expect(排(全部下级(环, "X").实线)).toEqual(["Y"]);
    expect(全部下级(环, "X").经虚线.has("X")).toBe(false);
    expect(排(全部下级(环, "Y").经虚线)).toEqual(["Z"]);
  });
  it("虚线上级同时是自己的实线下属（成环）：实线下属不被当成经虚线，看和发主题的范围都不变大", () => {
    // A -> B（实线），A 的虚线上级设成 B：B ~> A
    const 环 = 造([员("A", "sales_mgr", { 虚: "B" }), 员("B", "sales", { 实: "A" }), 员("C", "sales", { 实: "A" }), 员("D", "sales", { 虚: "A" })]);
    const r = 全部下级(环, "A");
    expect(排(r.实线)).toEqual(["B", "C"]);
    expect(排(r.经虚线)).toEqual(["D"]);
    expect(排(我的下属们(环, "A"))).toEqual(["B", "C", "D"]);
    const 无环 = 造([员("A", "sales_mgr"), 员("B", "sales", { 实: "A" }), 员("C", "sales", { 实: "A" }), 员("D", "sales", { 虚: "A" })]);
    for (const id of ["B", "C", "D"]) expect([id, 发起身份of({ id: "A" }, 项目(id), 环)]).toEqual([id, 发起身份of({ id: "A" }, 项目(id), 无环)]);
    expect(发起身份of({ id: "A" }, 项目("B"), 环)).toBe("实线上级");
    expect(排(全部下级(无环, "A").经虚线)).toEqual(排(r.经虚线));
  });
  it("虚线成环也收得住", () => {
    const 环 = 造([员("X", "sales", { 虚: "Y" }), 员("Y", "sales", { 虚: "X" })]);
    expect(排(全部下级(环, "X").经虚线)).toEqual(["Y"]);
  });
});

describe("看的范围放大，写的范围没变（组织范围of）", () => {
  const 范围 = 组织范围of(org, null, "A")!;
  it("写 = 自己 + 实线下属（和原来一样，不含任何虚线链上的人）", () => {
    expect(排(范围.写)).toEqual(["A", "B", "G"]);
  });
  it("读 = 写 + 虚线下属和他的实线下属 + 混合链（C、F 是新增）", () => {
    expect(排(范围.读!)).toEqual(["A", "B", "C", "D", "E", "F", "G"]);
  });
  it("没有虚线关系的人：范围和原来一样（只有写）", () => {
    expect(组织范围of(org, null, "G")).toEqual({ 写: ["G"] });
    expect(组织范围of(org, null, "H")).toEqual({ 写: ["H"] });
  });
  it("B 只多看到自己的虚线下属 C，写不变", () => {
    const r = 组织范围of(org, null, "B")!;
    expect(排(r.写)).toEqual(["B"]);
    expect(排(r.读!)).toEqual(["B", "C"]);
  });
  it("实线下属按业务线滤、经虚线到的不滤（原口径不变）：外线实线下属不在读写里，外线混合链下属在读里", () => {
    const o = 造([
      员("A", "sales_mgr", { 线: "内贸" }), 员("B", "sales", { 实: "A", 线: "外贸" }), 员("C", "sales", { 虚: "B", 线: "外贸" }), 员("G", "sales", { 实: "A", 线: "内贸" }),
    ]);
    const r = 组织范围of(o, null, "A")!;
    expect(排(r.写)).toEqual(["A", "G"]);
    expect(排(r.读!)).toEqual(["A", "C", "G"]);
  });
  it("复盘 / 首页卡 / 看板选人跟着读范围走（统计口径一致）", () => {
    expect(排(复盘负责人of(org, "A")!)).toEqual(["A", "B", "C", "D", "E", "F", "G"]);
  });
});

describe("各处读判定一致", () => {
  it("看得到下属的：C、F 现在看得到；H 看不到", () => {
    for (const id of ["B", "C", "D", "E", "F", "G"]) expect([id, 看得到下属的(org, "A", id)]).toEqual([id, true]);
    expect(看得到下属的(org, "A", "H")).toBe(false);
  });
  it("项目详情能看项目：C、F 名下的看得到，H 的看不到", () => {
    for (const id of ["C", "F"]) expect([id, 能看项目({ id: "A" }, 项目(id), org)]).toEqual([id, true]);
    expect(能看项目({ id: "A" }, 项目("H"), org)).toBe(false);
  });
  it("教练发主题（虚线上级）：混合链上的人负责的项目也能发；无关人的不能", () => {
    expect(发起身份of({ id: "A" }, 项目("C"), org)).toBe("虚线上级");
    expect(发起身份of({ id: "A" }, 项目("F"), org)).toBe("虚线上级");
    expect(发起身份of({ id: "A" }, 项目("B"), org)).toBe("实线上级");
    expect(发起身份of({ id: "A" }, 项目("H"), org)).toBeNull();
  });
  it("卡点我的下属们：实线按业务线滤，经虚线的全部算（E-1226：不过滤）；_改 口径不变", () => {
    expect(排(我的下属们(org, "A"))).toEqual(["B", "C", "D", "E", "F", "G"]);
    const o = 造([
      员("A", "sales_mgr", { 线: "内贸" }), 员("B", "sales", { 实: "A", 线: "外贸" }), 员("C", "sales", { 虚: "B", 线: "外贸" }), 员("G", "sales", { 实: "A", 线: "内贸" }),
    ]);
    expect(排(我的下属们(o, "A"))).toEqual(["C", "G"]);
    expect(排(我的下属们_改(o, "A"))).toEqual(["G"]);
  });
  it("只读原因：混合链上的人 = 虚线（横幅），实线下属 = 下属", () => {
    expect(只读原因of(org, "A", "C", false)).toBe("虚线");
    expect(只读原因of(org, "A", "F", false)).toBe("虚线");
    expect(只读原因of(org, "A", "B", false)).toBe("下属");
    expect(只读原因of(org, "A", "H", false)).toBeNull();
  });
});

describe("条线总管理：看放大，写（转让 / 发主题）不放大", () => {
  const o = 造([员("L", "director", { 线: "内贸" }), 员("B", "sales", { 实: "L", 线: "内贸" }), 员("C", "sales", { 虚: "B", 线: "外贸" }), 员("D", "sales", { 虚: "L", 线: "外贸" })]);
  it("人们（看）含混合链的 C；写人们（改）不含 C，含原虚线圈的 D", () => {
    const x = 条线范围of(o, "L")!;
    expect(x.人们).toContain("C");
    expect(x.写人们).not.toContain("C");
    expect(x.写人们).toContain("D");
    expect(按线范围of(o, "L")).toBeNull();
  });
  it("转让：条线总管理转不了混合链上的人（C）和别线虚线下属（D，1213A：E-1226 虚线上级只读）名下的，实线下属 B 不变", () => {
    expect(能转让项目({ id: "L" }, 项目("C"), o)).toBe(false);
    expect(能转让项目({ id: "L" }, 项目("B"), o)).toBe(true);
    expect(能转让项目({ id: "L" }, 项目("D"), o)).toBe(false);
    const x = 条线范围of(o, "L")!;
    expect(x.转让人们).toContain("B");
    expect(x.转让人们).not.toContain("C");
    expect(x.转让人们).not.toContain("D");
  });
});

describe("改的入口一律没变：混合链上的人名下，上级仍不能改 / 转 / 代选 / 编辑", () => {
  it("能转让项目 / 能编辑项目 / 能代选三态：C、F 全拒；实线直属 B、G 的原结果不变", () => {
    for (const id of ["C", "F", "D", "E"]) {
      expect([id, 能转让项目({ id: "A" }, 项目(id), org)]).toEqual([id, false]);
      expect([id, 能编辑项目({ id: "A" }, 项目(id), org)]).toEqual([id, false]);
      expect([id, 能代选三态({ id: "A" }, { salesOwnerId: id }, org)]).toEqual([id, false]);
    }
    expect(能转让项目({ id: "A" }, 项目("B"), org)).toBe(true);
    expect(能转让项目({ id: "A" }, 项目("G"), org)).toBe(true);
    expect(能代选三态({ id: "A" }, { salesOwnerId: "B" }, org)).toBe(true);
  });
});
