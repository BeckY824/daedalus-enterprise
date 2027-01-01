/**
 * 读 src 源码文字的守卫，按 import 选用例选不中：文件一搬家就红，却要推上去才知道（T-1725）。
 * 所以不连库、非界面、不 import 业务代码的这类用例，要么在 hooks/static-guards.txt 里，要么在同一份清单里写一行「# 不进 tests/x.test.ts：理由」。
 * 三类按规则不要求逐份写：连库的（慢，且大多只有个别用例读源码）、界面用例（.ui.，见清单头注释）、
 * import 业务代码的（依赖图选得到，全放进来超时间预算）。
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

const 读调用 = /\b(readFileSync|readFile|readdirSync|readdir|globSync)\b/;
const 源码路径 = /["'`](?:\.\.\/|\.\/)?src(?:\/|["'`])/;
const 连库 = /from ["'](?:\.\.?\/)+reset["']|import\(["']\.\/reset|@\/lib\/prisma|new PrismaClient/;
const 引业务 = /^import (?!type)[^;]*?from ["']@\//m;
const 读源码 = (s: string) => 读调用.test(s) && 源码路径.test(s);

// 经 tests/helpers 里的读源码工具间接读的也算
const 读源码工具 = readdirSync("tests/helpers")
  .filter((f) => f.endsWith(".ts") && 读源码(readFileSync(`tests/helpers/${f}`, "utf8")))
  .map((f) => f.slice(0, -3));

function 该进清单(名: string, 文: string) {
  if (名.includes(".ui.") || 连库.test(文) || 引业务.test(文)) return false;
  return 读源码(文) || 读源码工具.some((h) => new RegExp(`helpers/${h}["']`).test(文));
}

const 行 = readFileSync("hooks/static-guards.txt", "utf8").split("\n").map((s) => s.trim());
const 清单 = new Set(行.filter((s) => s && !s.startsWith("#")));
const 不进 = new Map(行.flatMap((s) => {
  const m = /^# 不进 (tests\/\S+?)：(.*)$/.exec(s);
  return m ? [[m[1], m[2].trim()] as const] : [];
}));
const 全部 = (readdirSync("tests", { recursive: true }) as string[])
  .filter((f) => /\.test\.tsx?$/.test(f))
  .map((f) => `tests/${f}`);

describe("静态守门清单不漏读源码的守卫", () => {
  it("认得出直接读和经工具读的，连库、界面、引业务代码的不算", () => {
    const 直读 = 'readFileSync("src/a.ts")';
    expect(该进清单("tests/a.test.ts", 直读)).toBe(true);
    expect(该进清单("tests/a.test.ts", 'import { x } from "./helpers/action-stubs";')).toBe(true);
    expect(该进清单("tests/a.ui.test.ts", 直读)).toBe(false);
    expect(该进清单("tests/a.test.ts", `import { resetDb } from "./reset";\n${直读}`)).toBe(false);
    expect(该进清单("tests/a.test.ts", 'readFileSync("public/a.html")')).toBe(false);
    expect(该进清单("tests/a.test.ts", `import { x } from "@/lib/x";\n${直读}`)).toBe(false);
  });

  it("该进的要么在清单里，要么写了不进的理由", () => {
    const 漏 = 全部.filter((f) => !清单.has(f) && !不进.get(f) && 该进清单(f, readFileSync(f, "utf8")));
    expect(漏, "补进 hooks/static-guards.txt，或在里面写「# 不进 文件：理由」").toEqual([]);
  });

  it("不进的说明不过期：文件还在、没同时进清单", () => {
    expect([...不进.keys()].filter((f) => !existsSync(f) || 清单.has(f))).toEqual([]);
  });
});
