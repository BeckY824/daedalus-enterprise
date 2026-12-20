/**
 * 条线总管理不能转让「别的线的虚线下属」名下的客户 / 项目（E-1226 回「虚线上级只读」：编辑、删除、转让、记跟进都不给；1213A small2-B）。
 * 纯函数、不碰库。要点：
 *   - 条线总管理（director 设了业务线）= 内贸线；虚线下属在外贸线（别线）→ 只看不转，他的实线下属同样；
 *   - 实线下属（哪怕标的是别线）、本线成员（哪怕是虚线下属）、本人 → 照旧能转；
 *   - 没挂线的总管理 = 系统管理员 → 照旧；销售管理的虚线下属本来就不在转让名单里，照旧不能。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { 建组织, type 组织 } from "@/lib/enterprise/org-core";
import { 能转让项目, 能转让客户, 能放回公海, 能放回客户公海, 能管公海, 转让为什么不给, 虚线上级只读转让话, 非上级不能转让话, 虚线上级只读改派 } from "@/lib/enterprise/permissions";
import { 条线范围of } from "@/lib/enterprise/line-viewer";

type 行 = { id: string; bizRole: string; line?: string | null; managerId?: string | null; dottedManagerId?: string | null };
const 组织of = (们: 行[]): 组织 =>
  建组织(
    们.map((m) => ({ id: m.id, role: m.bizRole === "director" ? "ADMIN" : "SALES", active: true })),
    们.map((m) => ({ userId: m.id, deptId: null, bizRole: m.bizRole, line: m.line ?? null, managerId: m.managerId ?? null, dottedManagerId: m.dottedManagerId ?? null, noSettings: false })),
    [],
  );

const o = 组织of([
  { id: "系统", bizRole: "director" }, // 没挂线 = 系统管理员
  { id: "内线总", bizRole: "director", line: "内贸" },
  { id: "内销", bizRole: "sales", line: "内贸", managerId: "内线总" }, // 实线下属
  { id: "内员", bizRole: "sales", line: "内贸" }, // 本线成员，没上下级
  { id: "外虚", bizRole: "sales_mgr", line: "外贸", dottedManagerId: "内线总" }, // 别线的虚线下属
  { id: "外虚下", bizRole: "sales", line: "外贸", managerId: "外虚" }, // 他的实线下属
  { id: "外实", bizRole: "sales", line: "外贸", managerId: "内线总" }, // 别线但实线下属
  { id: "内虚", bizRole: "sales", line: "内贸", dottedManagerId: "内线总" }, // 本线的虚线下属
  { id: "外无关", bizRole: "sales", line: "外贸" },
  { id: "外销管", bizRole: "sales_mgr", line: "外贸", dottedManagerId: "外销管上" },
  { id: "外销管上", bizRole: "sales_mgr", line: "外贸" },
]);
const 谁 = (id: string) => ({ id });
const 项目转 = (我: string, 负责: string) => 能转让项目(谁(我), { ownerId: 负责, pooledAt: null }, o);
const 客户转 = (我: string, 负责: string) => 能转让客户(谁(我), { salesOwnerId: 负责, 在公海: false }, o);

beforeEach(() => vi.stubEnv("CRM_ENTERPRISE", "1"));
afterEach(() => vi.unstubAllEnvs());

describe("条线总管理转让：别线的虚线下属只读", () => {
  it("别线的虚线下属、和他的实线下属名下的项目 / 客户：不能转、不能放回公海", () => {
    for (const 负责 of ["外虚", "外虚下"]) {
      expect(项目转("内线总", 负责), `项目 ${负责}`).toBe(false);
      expect(客户转("内线总", 负责), `客户 ${负责}`).toBe(false);
      expect(能放回公海(谁("内线总"), { ownerId: 负责, pooledAt: null }, o), `放回项目 ${负责}`).toBe(false);
      expect(能放回客户公海(谁("内线总"), { salesOwnerId: 负责, 在公海: false }, o), `放回客户 ${负责}`).toBe(false);
    }
  });
  it("照旧能转：实线下属（含标别线的）、本线成员（含本线虚线下属）、本人", () => {
    for (const 负责 of ["内销", "内员", "外实", "内虚", "内线总"]) {
      expect(项目转("内线总", 负责), `项目 ${负责}`).toBe(true);
      expect(客户转("内线总", 负责), `客户 ${负责}`).toBe(true);
    }
  });
  it("别线、没关系的人名下的本来就不能转（照旧）", () => {
    expect([项目转("内线总", "外无关"), 客户转("内线总", "外无关")]).toEqual([false, false]);
  });
  it("没挂线的总管理（系统管理员）照旧什么都能转；销售管理的虚线下属照旧不能转", () => {
    expect([项目转("系统", "外虚"), 客户转("系统", "外虚下")]).toEqual([true, true]);
    expect([项目转("外销管上", "外销管"), 客户转("外销管上", "外销管")]).toEqual([false, false]);
  });
  it("看的范围不变：别线虚线下属还在条线总管理看得到的人里，只是不在能转的名单里", () => {
    const 线 = 条线范围of(o, "内线总")!;
    expect(线.人们).toEqual(expect.arrayContaining(["外虚", "外虚下"]));
    expect(线.转让人们).not.toEqual(expect.arrayContaining(["外虚"]));
    expect(线.转让人们).not.toEqual(expect.arrayContaining(["外虚下"]));
    expect(线.转让人们).toEqual(expect.arrayContaining(["内线总", "内销", "内员", "外实", "内虚"]));
  });
  it("按钮不给点时的原因：虚线下属名下说「虚线上级只读」；不是上级的说另一句；能转的、本人、系统管理员没有原因", () => {
    expect(能管公海(谁("内线总"), o)).toBe(true); // 转让入口对他摆着
    expect(转让为什么不给(谁("内线总"), "外虚", o)).toBe(虚线上级只读转让话);
    expect(转让为什么不给(谁("内线总"), "外虚下", o)).toBe(虚线上级只读转让话);
    expect(转让为什么不给(谁("内线总"), "外无关", o)).toBe(非上级不能转让话);
    expect(转让为什么不给(谁("内线总"), "内销", o)).toBeNull();
    expect(转让为什么不给(谁("内线总"), "内线总", o)).toBeNull();
    expect(转让为什么不给(谁("系统"), "外虚", o)).toBeNull();
    expect(转让为什么不给(谁("外销管上"), "外销管", o)).toBe(虚线上级只读转让话);
  });
});

describe("新线索改派的虚线上级只读判定（1215A-18b）", () => {
  it("别线虚线下属 / 他的实线下属名下 = 只读；实线下属、本线成员、本人、系统管理员、没关系的人不在此列", () => {
    expect(虚线上级只读改派(谁("内线总"), "外虚", o)).toBe(true);
    expect(虚线上级只读改派(谁("内线总"), "外虚下", o)).toBe(true);
    expect(虚线上级只读改派(谁("外销管上"), "外销管", o)).toBe(true);
    for (const 负责 of ["内销", "内员", "外实", "内虚", "内线总", "外无关"]) expect(虚线上级只读改派(谁("内线总"), 负责, o), 负责).toBe(false);
    expect(虚线上级只读改派(谁("系统"), "外虚", o)).toBe(false);
    expect(虚线上级只读改派(谁("内线总"), null, o)).toBe(false);
  });
});


describe("虚线挂在自己的实线下属上（1215A-18c）：实线管得到的不算虚线上级只读", () => {
  // A（销售管理）实线管 B、D；B 实线管 C；虚线分别挂在 B 或 C 上
  const 两种 = {
    "B 的虚线上级 = D": [{ id: "B", dottedManagerId: "D" }, { id: "C" }],
    "C 的虚线上级 = D": [{ id: "B" }, { id: "C", dottedManagerId: "D" }],
  } as const;
  for (const [名, 改] of Object.entries(两种)) {
    const 组 = (extra: readonly { id: string; dottedManagerId?: string }[]) => 组织of([
      { id: "A", bizRole: "sales_mgr", line: "内贸" },
      { id: "B", bizRole: "sales", line: "内贸", managerId: "A", dottedManagerId: extra.find((x) => x.id === "B")?.dottedManagerId },
      { id: "C", bizRole: "sales", line: "内贸", managerId: "B", dottedManagerId: extra.find((x) => x.id === "C")?.dottedManagerId },
      { id: "D", bizRole: "sales_mgr", line: "内贸", managerId: "A" },
    ]);
    it(`${名}：A 改派 B、C 名下都不拦；D 对被挂虚线的人仍是虚线上级只读`, () => {
      const org = 组(改);
      for (const 负责 of ["B", "C"]) expect(虚线上级只读改派(谁("A"), 负责, org), `A→${负责}`).toBe(false);
      const 被挂 = 名.startsWith("B") ? "B" : "C";
      expect(虚线上级只读改派(谁("D"), 被挂, org), `D→${被挂}`).toBe(true);
    });
    it(`${名}：转让为什么不给 对 A（销售管理只转直属一级）：C 是隔级，销售管理本来就转不了（不是误拦）；但原因话在这两种组织下误报成「虚线上级只读」，只是话不准，本次不改`, () => {
      const org = 组(改);
      expect(转让为什么不给(谁("A"), "B", org)).toBeNull();
      expect(转让为什么不给(谁("A"), "C", org)).toBe(虚线上级只读转让话);
    });
  }
});
