import { readFileSync } from "node:fs";
import { it, expect } from "vitest";

// 只读角色（permissions.ts 只读角色，同「新建计划」「添加联系人」那一道）：剩下两处写入口也不摆
const 读 = (p: string) => readFileSync(p, "utf8");

it("联系人页：只读角色点未归属联系人不开编辑框", () => {
  expect(读("src/app/(app)/contacts/ContactsView.tsx")).toContain("行点击={只能看 ? undefined : (r) => set在改(r)}");
});

// 计划页那一处改成真渲染核（每个分组、抽屉、手机宽）：tests/ent-plans-colleague-row.ui.test.ts「只读角色」
