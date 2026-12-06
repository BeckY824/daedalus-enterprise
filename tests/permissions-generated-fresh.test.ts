/**
 * 权限矩阵「没过期」的静态检查（B2-8）：不连库、不起 vitest。
 * 入口文件（route.ts / "use server" 文件）或共享权限判定文件（lib/auth.ts、lib/enterprise 下 perm / role / visib / scope / guard / rules 类）改了，
 * 而 tests/permissions/matrix.generated.json 没重新生成，就红。重新生成：node scripts/perm-matrix-gen.mjs。
 * 推送前钩子固定跑（hooks/static-guards.txt）。
 */
import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import path from "node:path";

describe("权限矩阵生成文件没过期", () => {
  it("perm-matrix-gen --check", () => {
    const r = spawnSync("node", ["scripts/perm-matrix-gen.mjs", "--check"], { cwd: path.resolve(__dirname, ".."), encoding: "utf8" });
    expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
  });
});
