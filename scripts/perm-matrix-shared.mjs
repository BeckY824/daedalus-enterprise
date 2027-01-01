/**
 * 权限矩阵的「哪些文件算权限相关」判断，生成器（perm-matrix-gen.mjs）、PR 选单测（ci/related-tests.mjs）、推送前钩子共用这一份，别写第二份。
 * matrix.test.ts 按变量路径动态 import 入口，依赖图看不到，所以改到下面几类文件时，两份矩阵测试要固定选中。
 */
import fs from "node:fs";
import path from "node:path";

/** 认人 / 判角色的调用与字眼：文件里出现任一，算「有权限判断」。中文字眼不能套 \b（JS 里中文不算单词字符，\b业务角色\b 永远对不上，B2-8 修复前 assign-use.ts / flow-line-core.ts 因此漏掉） */
export const 判断特征 = /\b(requireUser|requireAdmin|getCurrentUser|getSessionUser|bizRole|isAdmin)\b|是系统管理员|是销售管理|业务角色|role\s*(===|!==)\s*["'](ADMIN|MANAGER|SALES)["']/;
export const 是动作文件 = (s) => /^(\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*["']use server["']/.test(s);

/** 库文件：底座的 src/lib/，和各功能包自己的 src/packs/<包名>/lib/ */
export const 是库文件 = (rel) => rel.startsWith("src/lib/") || /^src\/packs\/[^/]+\/lib\//.test(rel);

/** 固定要选中的两份矩阵测试 */
export const 矩阵用例 = ["tests/permissions/matrix.test.ts", "tests/permissions/matrix-generated.test.ts"];

/** 仓库内路径（不含 generated 目录）是否算「矩阵相关」：route.ts、"use server" 文件、src/lib 下命中判断特征的文件 */
export function 矩阵相关(root, rel) {
  if (!/^src\/.+\.tsx?$/.test(rel) || rel.includes("/generated/")) return false;
  if (/(^|\/)route\.ts$/.test(rel)) return true;
  const f = path.join(root, rel);
  // 文件已删（无内容可读）：src/app/、src/actions/ 或 src/lib/ 下任何 .ts/.tsx 被删都算矩阵相关（route.ts 上面已按路径判）；宁多选不漏选
  if (!fs.existsSync(f)) return /^src\/(app|actions|lib|packs)\//.test(rel);
  const s = fs.readFileSync(f, "utf8");
  return 是动作文件(s) || (是库文件(rel) && 判断特征.test(s));
}

/** 改动文件们命中矩阵相关 → 两份矩阵测试；否则空 */
export function 矩阵牵连用例(root, 文件们) {
  return 文件们.some((f) => 矩阵相关(root, f)) ? [...矩阵用例] : [];
}
