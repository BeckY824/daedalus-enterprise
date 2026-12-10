/**
 * 公海 / 项目列表排序统一表头箭头（E-1095，12-09）：
 * - 公海不再有「按入池 / 跟进 / 创建时间」下拉，入池时间、最近跟进、创建时间三列表头带箭头；
 * - 服务端排序值走白名单（键 / 键-asc），认不出的回默认；升序时没有时间的仍排最后；
 * - 项目 / 线索列表「负责人」列无天然先后，不带排序箭头。
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { 规整排序, 默认排序 } from "@/lib/enterprise/unified-pool";
import { 取一段SQL, 拆排序 } from "@/lib/enterprise/unified-pool-sql";
import { 筛排, type 公海行 } from "@/lib/enterprise/unified-pool";

const 读 = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), "utf8");

describe("公海排序值白名单", () => {
  it("认键和键-asc，其余回默认", () => {
    for (const v of ["pooled", "follow", "created", "pooled-asc", "follow-asc", "created-asc"]) expect(规整排序(v)).toBe(v);
    for (const v of ["", "x", "follow-desc", "created; DROP TABLE", undefined, 3]) expect(规整排序(v)).toBe(默认排序);
    expect(拆排序("follow-asc")).toEqual({ 键: "follow", 升: true });
    expect(拆排序("created")).toEqual({ 键: "created", 升: false });
  });
  it("SQL：升序 NULL 垫底、降序保持原序", () => {
    const 筛 = { 商机: [], 订单: [], 排掉: [] } as Parameters<typeof 取一段SQL>[0];
    const 升 = 取一段SQL(筛, { 排序: "follow-asc", 跳过: 0, 取几: 10 }).sql;
    expect(升).toContain(`ORDER BY (c."lastFollowAt" IS NULL), c."lastFollowAt" ASC, c.id ASC`);
    expect(取一段SQL(筛, { 排序: "pooled-asc", 跳过: 0, 取几: 10 }).sql).toContain(`ORDER BY p."at" ASC, p."customerId" ASC`);
    expect(取一段SQL(筛, { 排序: "created", 跳过: 0, 取几: 10 }).sql).toContain(`ORDER BY c."createdAt" DESC, c.id ASC`);
    expect(取一段SQL(筛, { 排序: "pooled", 跳过: 0, 取几: 10 }).sql).toContain(`ORDER BY p."at" DESC, p."customerId" ASC`);
  });
});

describe("表头箭头取代单独排序控件", () => {
  it("公海页没有排序下拉，三列带箭头", () => {
    const s = 读("src/app/(app)/pool/PoolView.tsx");
    expect(s).not.toContain("pool-sort");
    expect(s).not.toMatch(/aria-label="排序"/);
    for (const k of ["pooled", "follow", "created"]) expect(s).toContain(`序列("${k}")`);
    expect(s).toContain("排序={点排序}");
  });
  it("项目 / 线索列表负责人列不排序", () => {
    const s = 读("src/app/(app)/projects/ProjectsView.tsx");
    for (const l of s.split("\n").filter((x) => x.includes('title: "负责人"') && x.includes('key: "owner"'))) expect(l).not.toContain("sorter");
    expect(s).not.toContain("owner: \"owner\"");
  });
});

describe("筛排 升序", () => {
  const 行 = (id: string, 跟: string | null): 公海行 => ({
    id, 种: "客户", customerId: id, projectId: null, 客户名: id, 项目名: null, 进程: null, 进程明细: null, 属性: "线索池",
    最后跟进: 跟, 入池时间: "2001-01-01T00:00:00Z", 创建时间: "2001-01-01T00:00:00Z",
    类: "主动退回", 累计: 1, 入池原因: "", 快捷: "首次退回", 原负责人是我: false,
  });
  const 全 = [行("a", "2001-03-01T00:00:00Z"), 行("b", null), 行("c", "2001-02-01T00:00:00Z"), 行("d", "2001-04-01T00:00:00Z")];
  it("没有时间的排最后，升降都一样", () => {
    expect(筛排(全, { 排序: "follow" }).行.map((r) => r.id)).toEqual(["d", "a", "c", "b"]);
    expect(筛排(全, { 排序: "follow-asc" }).行.map((r) => r.id)).toEqual(["c", "a", "d", "b"]);
  });
});
