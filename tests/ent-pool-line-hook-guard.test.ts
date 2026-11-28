/**
 * E-494 静态守门：公海看领范围里的「测试里默认不拦」钩子只认 vitest 自己设的 VITEST，生产进程不可能走到。
 * 只读源码，不碰库。
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const 源 = readFileSync("src/lib/enterprise/pool-line.ts", "utf8");
const 函数体 = 源.slice(源.indexOf("export function 公海看领范围"), 源.indexOf("/** 范围里一行看得见"));

const 全部源码 = (目录: string): string[] => readdirSync(目录).flatMap((n) => {
  const p = join(目录, n);
  return statSync(p).isDirectory() ? 全部源码(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
});

describe("公海按线的测试钩子只在 vitest 里生效", () => {
  it("钩子那一行同时要求 VITEST === 'true' 和测试自己打开的全局标记", () => {
    const 行 = 函数体.split("\n").filter((l) => l.includes("__公海按线测试"));
    expect(行).toHaveLength(1);
    expect(行[0]).toContain('process.env.VITEST === "true"');
    expect(行[0]).toMatch(/&& !\(globalThis as \{ __公海按线测试\?: boolean \}\)\.__公海按线测试\) return 放;/);
  });
  it("范围函数里除钩子外，只有「不是企业版 / 没组织」一处不拦，且不认 NODE_ENV", () => {
    expect(函数体).not.toContain("NODE_ENV");
    const 放行们 = 函数体.split("\n").filter((l) => /return 放;/.test(l));
    expect(放行们).toHaveLength(2);
    expect(放行们[0]).toContain("!企业版() || !org");
    expect(函数体.match(/放行: true/g) ?? []).toHaveLength(1);
  });
  it("源码里没有别处认这个全局标记，也没有人在源码里设 VITEST", () => {
    for (const f of 全部源码("src")) {
      const t = readFileSync(f, "utf8");
      if (f !== "src/lib/enterprise/pool-line.ts") expect(t, f).not.toContain("__公海按线测试");
      expect(t, f).not.toMatch(/process\.env\.VITEST\s*=[^=]/);
    }
  });
});
