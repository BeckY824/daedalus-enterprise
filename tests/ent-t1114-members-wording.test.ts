/** T-1114：设置里那一页叫「成员与部门」，指路的话不再写「设置 → 团队成员」（找回密码页、登录页侧栏、改职位被拒） */
import fs from "node:fs";
import { expect, it } from "vitest";

it("给人看的指路话写「设置 → 成员与部门」", () => {
  for (const f of ["src/app/forgot/page.tsx", "src/app/login/AuthSide.tsx", "src/app/(app)/settings/actions.ts"]) {
    const s = fs.readFileSync(f, "utf8");
    expect(s, f).toContain("「设置 → 成员与部门」");
    expect(s, f).not.toContain("设置 → 团队成员");
  }
});
