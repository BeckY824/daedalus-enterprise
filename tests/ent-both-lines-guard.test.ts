/** T-1755 丙：「两边都做」的人公海能领、能被指定、能接手；没设业务线的照旧拒；自动挑人照旧不给他们。查库用假库，不落数据 */
import { describe, it, expect } from "vitest";
import type { 组织 } from "@/lib/project-core/org-core";
import { 两边都做, 只留同线, 同线话, 接手人对线 } from "@/lib/enterprise/owner-same-line-core";
import { 客户跨线问题, 项目跨线问题, 批两线问题 } from "@/lib/enterprise/owner-same-line";
import { 接手线成员, 按线列人 } from "@/lib/enterprise/owner-same-line-pick";
import { 交接两线问题 } from "@/lib/enterprise/handover-line-filter";

const 人 = (id: string, line: string | null, 两边 = false) => [id, { userId: id, 角色们: ["销售"], line, 两边 }] as const;
const org = { 成员: new Map([人("两", null, true), 人("空", null), 人("内", "内贸"), 人("外", "外贸")]) } as unknown as 组织;
const 全员 = ["两", "空", "内", "外"].map((id) => ({ id }));
const 线们 = ["内贸", "外贸"] as const;

const 客 = (id: string, bizLine: string) => ({ id, name: "测试客户", bizLine, salesOwnerId: "占位", pool: { customerId: id }, ownerLogs: [] });
const 库 = (客户: unknown[], 项目: unknown[] = []) =>
  ({ customer: { findMany: async () => 客户 }, project: { findMany: async () => 项目 } }) as unknown as Parameters<typeof 客户跨线问题>[2];

describe.each(线们)("对象是%s线", (线) => {
  const 同 = 线 === "内贸" ? "内" : "外";
  const 异 = 线 === "内贸" ? "外" : "内";
  const 领 = (谁: string) => 客户跨线问题(谁, ["c1"], 库([客("c1", 线)]), org, undefined, undefined, false, {});
  const 接项目 = (谁: string) => 项目跨线问题(谁, ["p1"], 库([], [{ bizLine: 线, ownerId: "占位", pooledAt: new Date(0), logs: [] }]), org);

  it("两边都做的人从公海领、被指定：客户和项目都放", async () => {
    expect(接手人对线(org, "两", 线)).toBe(线);
    expect(await 领("两")).toBeNull();
    expect(await 接项目("两")).toBeNull();
  });
  it("没设业务线的人照旧拒，原话不变", async () => {
    expect(await 领("空")).toContain(同线话(线, null, "客户")!);
    expect(await 接项目("空")).toBe(同线话(线, null, "项目"));
  });
  it("同线放、不同线拒", async () => {
    expect(await 领(同)).toBeNull();
    expect(await 接项目(同)).toBeNull();
    expect(await 领(异)).not.toBeNull();
    expect(await 接项目(异)).not.toBeNull();
  });
  it("手动指定的名单两条线都有两边的人，自动挑人照旧不给", () => {
    expect(只留同线(全员, org, 线).map((x) => x.id)).toEqual(["两", 同]);
    expect(只留同线(全员, org, 线, true).map((x) => x.id)).toEqual([同]);
    expect(接手线成员(org, 线)).toEqual(["两", 同]);
  });
  it("判不出是哪条线时，自动挑人也不给两边都做的，没设的照旧在；手动的都在", () => {
    expect(只留同线(全员, org, null, true).map((x) => x.id)).toEqual(全员.map((x) => x.id).filter((id) => id !== "两"));
    expect(只留同线(全员, org, null)).toEqual([...全员]);
  });
});

describe("转让、交接和混批", () => {
  it("没设线但有业务角色的人，转让、交接的放行判定不变", () => {
    expect(两边都做(org, "空")).toBe(true);
    expect(两边都做(org, "两")).toBe(true);
  });
  it("内外贸混着一批：交给两边的人放行，交给别人或没指人照旧请分两次", async () => {
    const db = 库([客("c1", "内贸"), 客("c2", "外贸")]);
    expect(await 批两线问题(["c1", "c2"], db, org, "两")).toBeNull();
    for (const 谁 of ["空", "内", undefined]) expect(await 批两线问题(["c1", "c2"], db, org, 谁)).toContain("分两次");
    const 行 = 线们.map((bizLine) => ({ bizLine, salesOwnerId: "占位" })) as unknown as Parameters<typeof 交接两线问题>[0];
    expect(交接两线问题(行, null, org, "两")).toBeNull();
    expect(交接两线问题(行, null, org, "空")).toContain("分两次");
  });
  it("混批的名单只列两边的人；没有这样的人照旧给分开转那句", () => {
    expect(按线列人(org, { 内贸: 1, 外贸: 1 })).toMatchObject({ 可选: ["两"], 话: null });
    const 无两边 = { 成员: new Map([人("内", "内贸")]) } as unknown as 组织;
    const r = 按线列人(无两边, { 内贸: 1, 外贸: 1 });
    expect(r.可选).toEqual([]);
    expect(r.话).toContain("分开转");
  });
});
