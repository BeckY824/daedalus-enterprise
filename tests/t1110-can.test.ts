/** 「我能做什么」：和真实权限对得上，话不自相矛盾 */
import { describe, it, expect } from "vitest";
import { 我能做什么 } from "@/lib/enterprise/settings-scope-data";

describe("我能做什么的话", () => {
  it("只读管理员：写明回收站副手能恢复", () => {
    const 行 = 我能做什么(["admin"], "只读管理员", false).find((x) => x.事 === "改任何数据")!;
    expect(行.能).toBe(false);
    expect(行.注).toBe("管理员只读；被设为回收站副手的可以恢复删掉的记录");
  });

  it("兼教练：不再一边看全部、一边说看不到的客户", () => {
    const 全 = 我能做什么(["sales", "coach"], "成员", false);
    expect(全.map((x) => x.注).join()).not.toContain("看不到的客户");
  });
});
