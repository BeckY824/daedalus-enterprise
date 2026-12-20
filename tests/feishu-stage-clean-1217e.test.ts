import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// 1217e：用例跑完不在仓库里留 prisma/feishu-stage（暂存目录）：全局收尾清掉，并且进 .gitignore 兜底
describe("飞书暂存目录不留在仓库里", () => {
  it("globalSetup 开头和收尾都清 prisma/feishu-stage", () => {
    const s = readFileSync("tests/setup-db.ts", "utf8");
    expect(s).toContain("feishu-stage");
    expect(s).toMatch(/return\s*(\(\)|async\s*\(\))\s*=>|export\s+(async\s+)?function\s+teardown/);
  });
  it(".gitignore 忽略它", () => {
    expect(readFileSync(".gitignore", "utf8")).toMatch(/^\/prisma\/feishu-stage\/?$/m);
  });
});
