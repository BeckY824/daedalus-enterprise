/**
 * 块和块的界线（解耦，T-1703）：两块代码互相引用，就拆不成能单独装的包。
 * 一块 = src/lib/<目录>、src/app/(app)/<板块>、src/components；lib 下散着的单个文件算「lib/(根)」。
 * 拦三件事：① 新冒出一对互相引用的块 ② 已有的一对里，引用少的那个方向又多了 ③ 减少了却没把基线调小（不然以后能悄悄涨回去）。
 * 红了怎么办：把要共用的那段挪到更底下的块，或改成由调用方传进来；不许把基线调大。
 * 调小：BLOCK_BOUNDARY_WRITE=1 跑一次本文件会重写基线，提交前看 diff，只能有变小和删掉的行。
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import 基线们 from "./block-boundary-baseline.json";

const 基线: Record<string, number> = 基线们;

type 文件 = { 路径: string; 正文: string };

/** 文件（src/ 开头的路径）属于哪一块 */
export function 归块(p: string): string {
  const q = p.split("/");
  if (q[1] === "lib") return q.length > 3 ? `lib/${q[2]}` : "lib/(根)";
  if (q[1] === "app") {
    if (q[2] !== "(app)") return `app/${q.length > 3 ? q[2] : "(根)"}`;
    return q.length > 4 ? `app/${q[3]}` : "app/(根)";
  }
  return q.length > 2 ? q[1] : "(根)";
}

/** 每对互相引用的块 → 引用少的那个方向有几处。只数 import … from、export … from、import("…") 里写死的路径 */
export function 互相引用(们: readonly 文件[]): Record<string, number> {
  const 数 = new Map<string, number>();
  for (const { 路径, 正文 } of 们) {
    const 我 = 归块(路径);
    for (const m of 正文.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g)) {
      const 到 = m[1].startsWith("@/") ? `src/${m[1].slice(2)}` : m[1].startsWith(".") ? path.posix.normalize(path.posix.join(path.posix.dirname(路径), m[1])) : null;
      if (!到?.startsWith("src/")) continue;
      const 它 = 归块(目录们.has(到) ? `${到}/index` : 到);
      if (它 !== 我) 数.set(`${我} → ${它}`, (数.get(`${我} → ${它}`) ?? 0) + 1);
    }
  }
  const 出: Record<string, number> = {};
  for (const [k, n] of 数) {
    const [甲, 乙] = k.split(" → ");
    const 反 = 数.get(`${乙} → ${甲}`);
    if (甲 < 乙 && 反) 出[`${甲} ↔ ${乙}`] = Math.min(n, 反);
  }
  return Object.fromEntries(Object.entries(出).sort(([a], [b]) => (a < b ? -1 : 1)));
}

const 目录们 = new Set<string>();
function 全部(d: string): 文件[] {
  目录们.add(d);
  return readdirSync(d, { withFileTypes: true }).flatMap((x) => {
    const p = `${d}/${x.name}`;
    if (x.isDirectory()) return p === "src/generated" ? [] : 全部(p);
    return /\.tsx?$/.test(x.name) ? [{ 路径: p, 正文: readFileSync(p, "utf8") }] : [];
  });
}

export function 差(现: Record<string, number>, 基: Record<string, number>): { 新的: string[]; 多了: string[]; 少了: string[] } {
  const 键 = [...new Set([...Object.keys(现), ...Object.keys(基)])];
  return {
    新的: 键.filter((k) => 现[k] && !基[k]),
    多了: 键.filter((k) => 基[k] && (现[k] ?? 0) > 基[k]).map((k) => `${k}：${基[k]} → ${现[k]}`),
    少了: 键.filter((k) => 基[k] && (现[k] ?? 0) < 基[k]).map((k) => `${k}：${基[k]} → ${现[k] ?? 0}`),
  };
}

describe("块和块的界线", () => {
  it("没有新的互相引用，已有的只减不增", () => {
    const 现 = 互相引用(全部("src"));
    if (process.env.BLOCK_BOUNDARY_WRITE === "1") return writeFileSync("tests/block-boundary-baseline.json", JSON.stringify(现, null, 2) + "\n");
    const d = 差(现, 基线);
    expect(d.新的, "这几对块原来不互相引用，现在互相引用了：把共用的那段挪到更底下的块，或由调用方传进来").toEqual([]);
    expect(d.多了, "这几对块之间引用少的那个方向又多了").toEqual([]);
    expect(d.少了, "拆掉了几处，把 tests/block-boundary-baseline.json 里的数一起调小（归 0 就删掉那行）").toEqual([]);
  });

  it("会红：新的一对、多一处、少一处都认得出；单向引用不管", () => {
    const f = (路径: string, ...到: string[]): 文件 => ({ 路径, 正文: 到.map((x) => `import { a } from "${x}";`).join("\n") });
    const 单向 = [f("src/lib/甲/a.ts", "@/lib/乙/b")];
    expect(互相引用(单向)).toEqual({});
    const 互 = [...单向, f("src/lib/乙/b.ts", "../甲/a")];
    expect(互相引用(互)).toEqual({ "lib/乙 ↔ lib/甲": 1 });
    expect(差(互相引用(互), {}).新的).toEqual(["lib/乙 ↔ lib/甲"]);
    expect(差({ x: 2 }, { x: 1 }).多了).toEqual(["x：1 → 2"]);
    expect(差({}, { x: 1 }).少了).toEqual(["x：1 → 0"]);
    expect(互相引用([f("src/lib/甲/a.ts", "@/lib/乙/b"), { 路径: "src/lib/乙/b.ts", 正文: 'const x = await import("@/lib/甲/a");' }])).toEqual({ "lib/乙 ↔ lib/甲": 1 });
  });
});
