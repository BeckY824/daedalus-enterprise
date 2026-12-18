import { describe, it, expect } from "vitest";
import { 名单下一步 } from "@/lib/project/roster-next";

const 基准 = 1_700_000_000_000;
const 天 = 86_400_000;

describe("F-085 客户名单下一步：客户计划与项目下一步取最早", () => {
  it("客户没计划、项目有下一步：名单有值（本周要跟不再空）", () => {
    const v = 名单下一步(null, [new Date(基准 + 天)]);
    expect(v).not.toBeNull();
    expect(new Date(v!).getTime()).toBeGreaterThan(基准);
  });
  it("都没有：null", () => {
    expect(名单下一步(null, [])).toBeNull();
    expect(名单下一步(null, [null])).toBeNull();
  });
  it("只有客户计划：原样返回", () => {
    const p = new Date(基准 + 3 * 天).toISOString();
    expect(名单下一步(p, [])).toBe(p);
  });
  it("两边都有：取更早的", () => {
    const 计划 = new Date(基准 + 5 * 天).toISOString();
    const 项目 = new Date(基准 + 2 * 天);
    expect(名单下一步(计划, [项目])).toBe(项目.toISOString());
    const 早计划 = new Date(基准 + 1 * 天).toISOString();
    expect(名单下一步(早计划, [项目])).toBe(早计划);
  });
  it("多个项目取最早", () => {
    const a = new Date(基准 + 4 * 天), b = new Date(基准 + 2 * 天);
    expect(名单下一步(null, [a, b])).toBe(b.toISOString());
  });
});
