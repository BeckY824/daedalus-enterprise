/**
 * 静态守门：所有 "use client" 文件的引用链都不能到达 src/lib/capability.ts、capability-store.ts、prisma.ts
 * （到了会把服务端代码带进浏览器包，3.2 构建修复的教训）。
 * 做法：用仓库自带 esbuild 按 browser 平台逐个打包，"use server" 文件换成空导出，CSS 当空，只看打包产物里有没有这三个文件。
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

describe("客户端文件不许引到服务端能力 / 数据库", () => {
  const 客户端们 = 源文件("src").filter((p) => 指令(p) === "client");

  it("客户端文件数合理（防扫描路径写错而空过）", () => {
    expect(客户端们.length).toBeGreaterThan(100);
  });

  it("所有 use client 文件打包后都没有 capability / capability-store / prisma", async () => {
    const 坏: string[] = [];
    for (const e of 客户端们) {
      const r = await build({
        entryPoints: [path.join(根, e)], bundle: true, write: false, metafile: true, platform: "browser", format: "esm",
        packages: "external", plugins: [换空导出], logLevel: "silent", jsx: "automatic", loader: { ".css": "empty" },
      });
      const 中 = Object.keys(r.metafile.inputs).filter((x) => 禁.test(x));
      if (中.length) 坏.push(`${e} -> ${中.join(", ")}`);
    }
    expect(坏).toEqual([]);
  }, 300_000);
});
