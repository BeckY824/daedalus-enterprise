/**
 * 「恢复写」（src/lib/team-scope.ts）只许 pool-mark-actions.ts 和 soft-delete.ts 两处用（只读管理员当回收站副手恢复时放行写）。
 * 它会让只读身份的写放行，多一个调用点就多一条绕开只读的路，所以按文件钉住。
 * 这个函数在 feat/1214a-overdue-handover 分支里新加，main 上还没有：team-scope.ts 里没有它就不查（等分支合进来自动生效）。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const 仓库 = path.resolve(__dirname, "..");
const 函数名 = "恢复写";
const 定义文件 = "src/lib/team-scope.ts";
const 允许 = ["src/actions/pool-mark-actions.ts", "src/lib/enterprise/soft-delete.ts"];

function 列文件(目录: string): string[] {
  return fs.readdirSync(目录, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(目录, e.name);
    if (e.isDirectory()) return e.name === "generated" || e.name === "node_modules" ? [] : 列文件(p);
    return /\.(ts|tsx|mts|js|mjs)$/.test(e.name) ? [p] : [];
  });
}
/** 去掉注释再找：注释里提到函数名不算调用 */
const 去注释 = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const 用到 = (s: string) => new RegExp(`(?<![\\p{L}\\p{N}_])${函数名}(?![\\p{L}\\p{N}_])`, "u").test(去注释(s));

/** 根目录下 src 里，除定义文件和允许的两处外，还有谁用到了 恢复写 */
export function 违规处(根: string): string[] {
  return 列文件(path.join(根, "src"))
    .map((f) => path.relative(根, f).split(path.sep).join("/"))
    .filter((f) => f !== 定义文件 && !允许.includes(f))
    .filter((f) => 用到(fs.readFileSync(path.join(根, f), "utf8")));
}

describe("恢复写只许两处调用", () => {
  const 有这个函数 = fs.existsSync(path.join(仓库, 定义文件)) && /export\s+(async\s+)?function\s+恢复写\b/.test(fs.readFileSync(path.join(仓库, 定义文件), "utf8"));

  it.skipIf(!有这个函数)("除 pool-mark-actions.ts 和 soft-delete.ts 外没有别处用", () => {
    expect(违规处(仓库)).toEqual([]);
  });

  it.skipIf(!有这个函数)("那两处自己确实还在用（防文件改名后守卫悄悄变空）", () => {
    for (const f of 允许) expect(用到(fs.readFileSync(path.join(仓库, f), "utf8")), f).toBe(true);
  });

  it("扫描本身认得出：多一处调用要报、注释里提到不报、允许的两处不报", () => {
    const 根 = fs.mkdtempSync(path.join(os.tmpdir(), "restore-write-"));
    try {
      const 写 = (rel: string, body: string) => {
        fs.mkdirSync(path.dirname(path.join(根, rel)), { recursive: true });
        fs.writeFileSync(path.join(根, rel), body);
      };
      写(定义文件, `export function ${函数名}() {}`);
      写(允许[0], `import { ${函数名} } from "x"; ${函数名}(() => 1);`);
      写(允许[1], `${函数名}(() => 1);`);
      写("src/a.ts", `// 只在注释里提到 ${函数名}\n/* ${函数名}( */ export const a = 1;`);
      expect(违规处(根)).toEqual([]);
      写("src/b/c.ts", `import { ${函数名} } from "@/lib/team-scope";\nexport const c = () => ${函数名}(async () => 1);`);
      写("src/generated/x.ts", `${函数名}(1)`);
      expect(违规处(根)).toEqual(["src/b/c.ts"]);
    } finally {
      fs.rmSync(根, { recursive: true, force: true });
    }
  });
});
