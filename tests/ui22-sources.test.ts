// 依据：用户 12-25 一轮审看（跟进计划换公用清单件）：组换公用 Section，空话写在组头右边。
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { 更多操作菜单 } from "@/app/(app)/projects/[id]/project-menu";
const 读 = (p: string) => fs.readFileSync(p, "utf8");

describe("T-0278 每页条数记本机：项目页 / 线索页 / 公海也接上", () => {
  it("三个列表各给记每页键，键互不相同", () => {
    expect(读("src/app/(app)/projects/ProjectsView.tsx")).toContain('新线索 ? "leads" : 基址 === "/projects" || 项目视图 ? "projects" : undefined)');
    expect(读("src/app/(app)/pool/PoolView.tsx")).toContain('useUrlFilters("/pool", filters, pageSize, undefined, "pool")');
  });
});

describe("T-0278 详情页各区收起 / 展开记本机", () => {
  it("ProjectFold 给了 id 就记（键 fold:<id>），沟通 / 卡点由页面管也走同一个钩子", () => {
    const f = 读("src/app/(app)/projects/[id]/ProjectFold.tsx");
    expect(f).toContain("export function useFoldMemo");
    expect(f).toContain("`fold:${id ?? \"-\"}`");
    const d = 读("src/app/(app)/projects/[id]/ProjectDetail.tsx");
    expect(d).toContain('useFoldMemo("project-follow", true)');
    expect(d).toContain('useFoldMemo("project-blockers", false)');
  });
});

describe("T-0257 删除项目上方有分隔线", () => {
  // 依据：用户 12-25 一轮审看「删除项目不要顶头」→ 危险项放所属那一组最后、红字、细线隔开
  it("更多操作菜单：删除项目在项目组末尾、红字、前面一条细线，不顶头", () => {
    const 菜单 = 更多操作菜单({
      项目: { 当前名: "甲", 能建: false, 忙: false, 项们: [{ key: "delete", 字: "删除项目", 危险: true }, { key: "transfer", 字: "项目转让" }] },
      客户: [],
    });
    const 组 = 菜单[0] as { type: string; children: { type?: string; key?: string; danger?: boolean }[] };
    expect(组.type).toBe("group");
    expect(组.children.map((x) => x.type ?? x.key)).toEqual(["transfer", "divider", "delete"]);
    expect(组.children.at(-1)!.danger).toBe(true);
  });
});

describe("T-0261 空分组压成一行", () => {
  it("没有内容时不另起 plan-empty 行，空话进表头右边", () => {
    const s = 读("src/app/(app)/follow-ups/plans/PlanGroup.tsx");
    expect(s).not.toContain("plan-empty");
    expect(s).toContain('动作={件 === 0 ? <span className="plans-sec-t">{空话}</span>');
    expect(s).toContain("件 === 0 && 行.length === 0 ? null");
  });
});
