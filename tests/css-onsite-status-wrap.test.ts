import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// 防回退：驻场暂缓状态句（整句约 450px）在 390 宽不能整句 nowrap，只有日期各包一层 nowrap
const tsx = readFileSync("src/app/(app)/settings/RecycleTab.tsx", "utf8");

describe("驻场暂缓状态行", () => {
  it("onsite-status 那层不带 nowrap，日期各自 nowrap", () => {
    expect(tsx).toMatch(/<span data-testid="onsite-status">/);
    expect(tsx).not.toMatch(/className="nowrap" data-testid="onsite-status"/);
    expect((tsx.match(/<span className="nowrap">\{概\.(起日|到期日)\}<\/span>/g) ?? []).length).toBeGreaterThanOrEqual(5);
  });
});
