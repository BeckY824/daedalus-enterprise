/**
 * 客户页 / 受限客户页右上角「更多操作 ▾」的菜单结构（教练点评改版 PR1，11-21，projects/[id]/project-menu.tsx 更多操作菜单）：
 *   项目组（小标题「项目 · 名字（节点）」，设计语言 D2 · M1-b）→ 分隔线 → 客户组（小标题「客户」）
 *   12-25 改版（乙第 4 条，UI-1226-我们的样子「菜单」）：危险项（删除、退回公海）放所属那一组最后、危险色、和上一项隔细线，不再单独顶头放最后
 *   - 哪组一项都没有就连小标题一起不出；只剩「删除项目」时它就在项目组里（带小标题）
 *   - 一项都没有 = 空数组（页头不摆这颗）
 *   - 项目区忙：当前项目那几项、删除项目都灰着；新建项目、客户组不受影响
 * 不开浏览器，只看返回的 items 结构。
 */
import { describe, expect, it } from "vitest";
import { 更多操作菜单, 项目忙说法, 项目菜单项们, 并进说明, type 项目菜单项 } from "@/app/(app)/projects/[id]/project-menu";

type 项 = { type?: string; key?: string; disabled?: boolean; danger?: boolean; children?: 项[] };
/** 摊成一串：组写「#key」，组里的项接着排；分隔线「—」；灰着的前面加 ⊘、危险的加 ! */
const 摊 = (items: unknown[]): string[] => (items as 项[]).flatMap((x) =>
  x.type === "divider" ? ["—"]
    : x.type === "group" ? [`#${x.key}`, ...摊(x.children ?? [])]
      : [`${x.disabled ? "⊘" : ""}${x.danger ? "!" : ""}${x.key}`]);

const 转 = { key: "transfer", 字: "项目转让" } as const satisfies 项目菜单项;
const 退 = { key: "pool", 字: "项目退回公海" } as const satisfies 项目菜单项;
const 删 = { key: "delete", 字: "删除项目", 危险: true } as const satisfies 项目菜单项;
const 客户 = [{ key: "cust-transfer", label: "客户转让" }, { key: "cust-pool", danger: true, label: "客户退回公海" }];
const 项目 = (x: Partial<NonNullable<Parameters<typeof 更多操作菜单>[0]["项目"]>> = {}) =>
  ({ 当前名: "项目一", 能建: true, 开建: () => {}, 项们: [转, 退, 删], 忙: false, ...x });

describe("更多操作菜单", () => {
  it("全有：项目组（危险项在组末）→ 客户组（危险项在组末）", () => {
    expect(摊(更多操作菜单({ 项目: 项目(), 客户 }))).toEqual(["#g-project", "new", "transfer", "—", "!pool", "!delete", "—", "#g-customer", "cust-transfer", "—", "!cust-pool"]);
  });

  it("项目组只剩「删除项目」：带小标题、组里只有它，不摆组内细线", () => {
    expect(摊(更多操作菜单({ 项目: 项目({ 能建: false, 项们: [删] }), 客户: [] }))).toEqual(["#g-project", "!delete"]);
  });

  it("哪组一项都没有就不出那组；全没有 = 空数组（页头不摆这颗）", () => {
    const 客户组 = ["#g-customer", "cust-transfer", "—", "!cust-pool"];
    expect(摊(更多操作菜单({ 项目: null, 客户 }))).toEqual(客户组);
    expect(摊(更多操作菜单({ 项目: 项目({ 能建: false, 项们: [] }), 客户 }))).toEqual(客户组);
    expect(摊(更多操作菜单({ 项目: 项目(), 客户: [] }))).toEqual(["#g-project", "new", "transfer", "—", "!pool", "!delete"]);
    expect(更多操作菜单({ 项目: null, 客户: [] })).toEqual([]);
    expect(更多操作菜单({ 项目: 项目({ 能建: false, 项们: [] }), 客户: [] })).toEqual([]);
  });

  it("没有当前项目：小标题只写「项目」；有就写「项目 · 名字（节点）」，没节点只写名字", () => {
    const 题 = (items: unknown[]) => JSON.stringify((items[0] as { label: unknown }).label);
    expect(题(更多操作菜单({ 项目: 项目({ 当前名: null, 项们: [] }), 客户: [] }))).toContain("\"项目\"");
    expect(题(更多操作菜单({ 项目: 项目(), 客户: [] }))).toContain("\"项目 · 项目一\"");
    expect(题(更多操作菜单({ 项目: 项目({ 当前节点: "线索验证" }), 客户: [] }))).toContain("\"项目 · 项目一（线索验证）\"");
    expect(题(更多操作菜单({ 项目: 项目({ 当前节点: "线索验证" }), 客户: [] }))).not.toContain("当前：");
  });

  it("项目区忙：当前项目那几项、删除项目灰着；新建项目、客户组照常；给了 点 才挂 onClick", () => {
    const 点了: string[] = [];
    const items = 更多操作菜单({ 项目: 项目({ 忙: true, 点: (k) => 点了.push(k) }), 客户 });
    expect(摊(items)).toEqual(["#g-project", "new", "⊘transfer", "—", "⊘!pool", "⊘!delete", "—", "#g-customer", "cust-transfer", "—", "!cust-pool"]);
    expect(JSON.stringify((items as 项[])[0].children)).toContain(项目忙说法);
    const 转让项 = (items as (项 & { onClick?: () => void })[])[0].children![1] as { onClick?: () => void };
    转让项.onClick?.();
    expect(点了).toEqual(["transfer"]);
    // 不给 点（受限页在 Dropdown menu.onClick 里按 key 接）：项上不挂 onClick
    const 无 = 更多操作菜单({ 项目: 项目(), 客户: [] }) as (项 & { onClick?: unknown })[];
    expect(无[0].children!.slice(1).every((x) => !("onClick" in x))).toBe(true);
  });
});

describe("项目菜单项们 · 并进另一个项目（合并客户第二批 2a）", () => {
  type 参 = Parameters<typeof 项目菜单项们>[0];
  const 项目了 = (改: object) => 项目菜单项们({ p: { 企业版: true, pooled: false, 能删: true, ...改 } as unknown as 参["p"], 候选: [] });
  it("服务端给了 并进 才摆，排在换客户后、删除项目前；能点的悬停看说明、灰着的写原因", () => {
    expect(项目了({}).some((x) => x.key === "merge")).toBe(false);
    expect(项目了({ 并进: null }).some((x) => x.key === "merge")).toBe(false);
    const 们 = 项目了({ 能换客户: true, 并进: {} });
    expect(们.map((x) => x.key)).toEqual(["move", "merge", "delete"]);
    expect(们[1]).toEqual({ key: "merge", 字: "并进另一个项目", 注: 并进说明, 灰: undefined });
    const 灰 = 项目了({ 并进: { 灰: "在商机阶段，只有线索阶段的项目能并进另一个项目" } }).find((x) => x.key === "merge")!;
    expect(灰.灰).toBe("在商机阶段，只有线索阶段的项目能并进另一个项目");
    // 进「更多操作 ▾」：灰着的 disabled、下面一行写原因
    const 菜单 = 更多操作菜单({ 项目: 项目({ 项们: [灰] }), 客户: [] }) as { children?: { key: string; disabled?: boolean }[] }[];
    expect(菜单[0].children?.find((x) => x.key === "merge")?.disabled).toBe(true);
  });
});
