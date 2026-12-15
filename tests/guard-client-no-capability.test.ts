/**
 * 静态守门：所有 "use client" 文件的引用链都不能到达 src/lib/capability.ts、capability-store.ts、prisma.ts
 * （到了会把服务端代码带进浏览器包，3.2 构建修复的教训）。
 * 做法：用仓库自带 esbuild 按 browser 平台一次打包全部入口（原来几百个逐个打，机器忙时超 5 分钟），"use server" 文件换成空导出，CSS 当空；
 * 读进来的文件里有这三个之一，再顺着引用图报是哪个入口带进去的。
 * 不连库、不依赖日期。
 */
import { describe, it, expect } from "vitest";
import { build, type Plugin } from "esbuild";
import fs from "node:fs";
import path from "node:path";

const 根 = path.resolve(__dirname, "..");

function 源文件(目录: string): string[] {
  const 出: string[] = [];
  for (const e of fs.readdirSync(path.join(根, 目录), { withFileTypes: true })) {
    const p = `${目录}/${e.name}`;
    if (e.isDirectory()) {
      if (e.name === "generated" || e.name === "node_modules") continue;
      出.push(...源文件(p));
    } else if (/\.(ts|tsx)$/.test(e.name)) 出.push(p);
  }
  return 出;
}
const 文头 = /^\s*(\/\*[\s\S]*?\*\/\s*|\/\/.*\n\s*)*["']use (client|server)["']/;
const 读 = (p: string) => fs.readFileSync(path.join(根, p), "utf8");
const 指令 = (p: string) => 读(p).match(文头)?.[2];

const 换空导出: Plugin = {
  name: "server-stub",
  setup(b) {
    b.onResolve({ filter: /^@\// }, (a) => b.resolve("./" + a.path.slice(2), { resolveDir: path.join(根, "src"), kind: a.kind }));
    b.onLoad({ filter: /\/src\/.*\.tsx?$/ }, (a) => {
      const rel = path.relative(根, a.path);
      if (指令(rel) !== "server") return undefined;
      const s = fs.readFileSync(a.path, "utf8");
      const 名 = [...s.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|var)\s+([^\s(=:<,]+)/g)].map((m) => m[1]);
      const 再 = [...s.matchAll(/export\s*\{([^}]*)\}/g)]
        .flatMap((m) => m[1].split(",").map((x) => x.trim().split(/\s+as\s+/).pop()!).filter(Boolean))
        .filter((n) => n !== "type" && !n.startsWith("type "));
      return { contents: [...new Set([...名, ...再])].map((n) => `export const ${n}=()=>{};`).join("\n") + (/export\s+default/.test(s) ? "\nexport default ()=>{};" : ""), loader: "js" };
    });
  },
};

const 禁 = /(^|\/)src\/lib\/(capability|capability-store|prisma)\.ts$/;

/** 入口 → 引用链上碰到的禁用文件（没有就不列） */
async function 带进去的(入口: string[]): Promise<string[]> {
  const r = await build({
    entryPoints: 入口.map((e) => path.join(根, e)), bundle: true, write: false, metafile: true, platform: "browser", format: "esm",
    splitting: true, outdir: path.join(根, "node_modules/.guard-client"), outbase: 根, absWorkingDir: 根,
    packages: "external", plugins: [换空导出], logLevel: "silent", jsx: "automatic", loader: { ".css": "empty" },
  });
  const 图 = r.metafile.inputs;
  for (const e of 入口) if (!图[e]) throw new Error(`入口没进引用图：${e}`);
  if (!Object.keys(图).some((x) => 禁.test(x))) return [];
  return 入口.flatMap((e) => {
    const 见 = new Set([e]);
    for (const x of 见) for (const y of 图[x]?.imports ?? []) if (!y.external) 见.add(y.path);
    const 中 = [...见].filter((x) => 禁.test(x));
    return 中.length ? [`${e} -> ${中.join(", ")}`] : [];
  });
}

describe("客户端文件不许引到服务端能力 / 数据库", () => {
  const 客户端们 = 源文件("src").filter((p) => 指令(p) === "client");

  it("客户端文件数合理（防扫描路径写错而空过）", () => {
    expect(客户端们.length).toBeGreaterThan(100);
  });

  it("所有 use client 文件打包后都没有 capability / capability-store / prisma", async () => {
    expect(await 带进去的(客户端们)).toEqual([]);
  }, 300_000);

  it("自测：和干净入口一起打，只报真引到的那个", async () => {
    const 坏 = "src/lib/capability-store.ts";
    const 报 = await 带进去的([客户端们[0], 坏]);
    expect(报).toHaveLength(1);
    expect(报[0].startsWith(`${坏} -> `)).toBe(true);
  }, 60_000);
});
