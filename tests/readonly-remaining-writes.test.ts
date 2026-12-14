import { readFileSync } from "node:fs";
import { it, expect } from "vitest";

// 只读角色（permissions.ts 只读角色，同「新建计划」「添加联系人」那一道）：剩下两处写入口也不摆
const 读 = (p: string) => readFileSync(p, "utf8");

it("联系人页：只读角色点未归属联系人不开编辑框", () => {
  expect(读("src/app/(app)/contacts/ContactsView.tsx")).toContain("行点击={只能看 ? undefined : (r) => set在改(r)}");
});

it("计划页：只读角色行上的完成 / 改 / 删都不摆（四个分组都传）", () => {
  const s = 读("src/app/(app)/follow-ups/plans/PlansView.tsx");
  expect(s).toContain("const 同事的 = 只能看 || 公海行 ||");
  expect(s.match(/只能看=\{只能看\}/g)?.length).toBe(4);
});
