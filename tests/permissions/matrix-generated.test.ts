/**
 * 权限矩阵契约测试（B2-8）：读 tests/permissions/matrix.generated.json，按和 matrix.test.ts 同一套调用逐格断言
 * 「入口 × 身份 → 现行代码的判定」。生成文件由 node scripts/perm-matrix-gen.mjs 录出（不手写、不凭总表）。
 *
 * 做法：设 PERM_EXPECT=generated 后加载 matrix.test.ts，它的扫描、调用、逐格比对全部复用，只把期望表换成生成文件。
 * 临时放宽某个动作的角色判断 → 这里和 matrix.test.ts 一起红；重生成后变化的格子要逐条过一遍再提交。
 * 用例名 = 入口键，逐格测试 ID = perm:<键>@<身份>。
 */
import { afterAll } from "vitest";

process.env.PERM_EXPECT = "generated";
// 用完还原：不让这个环境变量漏给同一进程里后面的用例（B2-8）
afterAll(() => {
  delete process.env.PERM_EXPECT;
});
await import("./matrix.test");
export {};
