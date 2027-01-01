/**
 * 底层不许单向引上层（T-1708）。层次照 docs/插口标准.md「层次：谁能引谁」；互相引用归 block-boundary 管。
 * import type 也算。表里没排层的目录（含装配层 src/packs、src/flows-boot、src/instrumentation-node.ts 这些接线处）不管。
 * 红了怎么办：把要共用的那段挪到更底下，或由调用方传进来；不许往基线里加行。
 * 收紧：LAYER_DIRECTION_WRITE=1 跑一次本文件，只删基线里已经没有的行，新增的写不进去。
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { 引用 } from "./helpers/import-scan";
import 基线 from "./layer-direction-baseline.json";

type 文件 = { 路径: string; 正文: string };

const 层们: [RegExp, number][] = [
  [/^src\/lib\/project-core(\/|$)/, 1],
  [/^src\/lib\/biz-core(\/|$)/, 2],
  [/^src\/lib\/(enterprise|agent)(\/|$)/, 3],
  [/^src\/lib\/flows(\/|$)/, 4],
  [/^src\/actions(\/|$)/, 5],
  [/^src\/components(\/|$)/, 6],
  [/^src\/app(\/|$)/, 7],
];
const 是目录 = (p: string) => existsSync(p) && statSync(p).isDirectory() && !existsSync(`${p}.ts`) && !existsSync(`${p}.tsx`);
/** 第几层；null = 没排层 */
function 层(p: string): number | null {
  const 排了 = 层们.find(([式]) => 式.test(p));
  if (排了) return 排了[1];
  return /^src\/lib\/[^/]+$/.test(p) && !是目录(p) ? 0 : null; // lib 根下的单个文件
}
/** enterprise 和 agent 同层，只许 agent 引 enterprise */
const 倒了 = (从: string, 到: string) => {
  const a = 层(从);
  const b = 层(到);
  if (a === null || b === null) return false;
  return a < b || (/^src\/lib\/enterprise\//.test(从) && /^src\/lib\/agent(\/|$)/.test(到));
};

/** 一处倒引 = 「文件 → 目标」加行号 */
function 倒引(们: readonly 文件[]) {
  return 引用(们).filter(([从, 到]) => 倒了(从, 到)).map(([从, 到, 行]) => ({ 键: `${从} → ${到}`, 处: `${从}:${行} → ${到}` }));
}

/** 按条数比：同一个文件引同一个目标两次，基线里就要有两行 */
function 比(现: ReturnType<typeof 倒引>, 基: readonly string[]) {
  const 剩 = [...基];
  const 留: string[] = [];
  const 新的: string[] = [];
  for (const { 键, 处 } of 现) {
    const i = 剩.indexOf(键);
    if (i < 0) 新的.push(处);
    else 留.push(...剩.splice(i, 1));
  }
  return { 新的, 没了: 剩, 留: 留.sort() };
}

function 全部(d: string): 文件[] {
  return readdirSync(d, { withFileTypes: true }).flatMap((x) => {
    const p = `${d}/${x.name}`;
    if (x.isDirectory()) return p === "src/generated" ? [] : 全部(p);
    return /\.tsx?$/.test(x.name) ? [{ 路径: p, 正文: readFileSync(p, "utf8") }] : [];
  });
}

describe("层次：下层不引上层", () => {
  it("没有新的倒引；基线只减不增", () => {
    expect(基线.length, "基线的条数只许调小：拆掉几处就把这个数改小几").toBeLessThanOrEqual(5);
    const d = 比(倒引(全部("src")), 基线);
    if (process.env.LAYER_DIRECTION_WRITE === "1") return writeFileSync("tests/layer-direction-baseline.json", JSON.stringify(d.留, null, 2) + "\n");
    expect(d.新的, "下层引了上层：把共用的那段挪到更底下，或由调用方传进来").toEqual([]);
    expect(d.没了, "这几处倒引已经拆掉了，收紧基线：LAYER_DIRECTION_WRITE=1 跑一次本文件").toEqual([]);
  });

  const f = (路径: string, ...行: string[]): 文件 => ({ 路径, 正文: 行.join("\n") });
  const 引 = (到: string) => `import { a } from "${到}";`;

  it("会红：引上层报文件和行，只引类型、动态引入、相对路径也算", () => {
    const 现 = 倒引([
      f("src/lib/biz-core/a.ts", "// 头", 引("@/actions/x")),
      f("src/lib/project-core/b.ts", 'import type { B } from "@/lib/biz-core/y";'),
      f("src/lib/enterprise/c.ts", 引("../agent/z")),
      f("src/lib/d.ts", 'const m = await import("./project-core/k");'),
      f("src/actions/e.ts", 引("@/components/k")),
    ]);
    expect(比(现, []).新的).toEqual([
      "src/lib/biz-core/a.ts:2 → src/actions/x",
      "src/lib/project-core/b.ts:1 → src/lib/biz-core/y",
      "src/lib/enterprise/c.ts:1 → src/lib/agent/z",
      "src/lib/d.ts:1 → src/lib/project-core/k",
      "src/actions/e.ts:1 → src/components/k",
    ]);
  });

  it("往下引、agent 引 enterprise、没排层的目录和接线处不算", () => {
    expect(
      倒引([
        f("src/app/p/page.tsx", 引("@/components/k"), 引("@/lib/d")),
        f("src/lib/agent/a.ts", 引("@/lib/enterprise/x")),
        f("src/lib/biz-core/b.ts", 引("@/lib/auth"), 引("@/packs/assembly"), 引("@/lib/project/db")),
        f("src/lib/project/c.ts", 引("@/actions/x")),
        f("src/lib/d.ts", 引("./e"), 引("@/lib/project")),
        f("src/instrumentation-node.ts", 引("@/lib/flows/x")),
        f("src/flows-boot/g.ts", 引("@/lib/flows/x")),
        f("src/packs/h.ts", 引("@/actions/x")),
      ]),
    ).toEqual([]);
  });

  it("基线里的拆掉一处要提示收紧；同一目标多引一次算新增", () => {
    const 现 = 倒引([f("src/lib/a.ts", 引("@/lib/biz-core/y"), 引("@/lib/biz-core/y"))]);
    const 键 = "src/lib/a.ts → src/lib/biz-core/y";
    expect(比(现, [键]).新的).toEqual(["src/lib/a.ts:2 → src/lib/biz-core/y"]);
    expect(比(现, [键, 键, 键]).没了).toEqual([键]);
  });
});
