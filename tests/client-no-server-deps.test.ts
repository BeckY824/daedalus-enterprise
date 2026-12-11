import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { builtinModules } from "node:module";

/**
 * 客户端组件（首个语句 "use client"）的运行时依赖图里，不许出现服务端专属模块。
 *
 * 背景：HandoverView（"use client"）直接 import 了带 prisma 的 lib 文件，浏览器用例打包失败，
 * 当时没跑到浏览器用例，问题没暴露。这里按源码先拦一道，只用 fs + 正则，不起 tsc。
 *
 * 规则：从每个 "use client" 文件出发，沿相对路径和 @/ 别名的 import / export from / 动态 import 递归；
 * `import type`、`export type`、全是 `type` 说明符的花括号 import 不算。
 * 走到的模块不许 import @/lib/prisma、@prisma/client、server-only、node 内建；
 * 遇到 "use server" 文件（server action 引用，Next 允许）就停在那里，不往下走。
 * 修法：把纯函数拆到 xxx-pure.ts，原文件再转出（参照 int-1207d）。
 */
const 源根 = "src";
const 全部文件 = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === "generated" ? [] : 全部文件(p);
    return /\.tsx?$/.test(p) ? [p] : [];
  });

const 首语句是 = (src: string, 指令: string) =>
  new RegExp(`^(\\s|//[^\\n]*\\n|/\\*[\\s\\S]*?\\*/)*["']${指令}["']`).test(src);

const 内建 = new Set(builtinModules.flatMap((m) => [m, `node:${m}`]));
const 禁用包 = new Set(["@prisma/client", "server-only"]);
/** 生成的 prisma 客户端（@/generated/prisma、@/generated/control 及其子路径）同样不许进浏览器包 */
const 禁用前缀 = ["@/generated/", "@prisma/client/"];

/** 白名单：「客户端文件 → ... → 违规 import」的完整链路。只许减不许增，写理由。 */
const 白名单: Record<string, string> = {};

/** 抽出运行时 import 的模块说明符（跳过类型导入） */
function 运行时导入(src: string): string[] {
  const 去注释 = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const 结果: string[] = [];
  const 静态 = /(?:^|[;\n])\s*(import|export)\s+(type\s+)?([^;"'`]*?)\s*(?:from\s*)?["']([^"']+)["']/g;
  for (const m of 去注释.matchAll(静态)) {
    const [, 关键字, 类型, 说明符, 模块] = m;
    if (类型) continue;
    if (关键字 === "export" && !/(^|\s)(\*|\{)/.test(说明符 + " ") && !/^\s*\*|^\s*\{/.test(说明符)) continue;
    const 花括号 = 说明符.match(/^\{([\s\S]*)\}$/);
    if (花括号) {
      const 项 = 花括号[1].split(",").map((s) => s.trim()).filter(Boolean);
      if (项.length > 0 && 项.every((s) => /^type\s/.test(s))) continue;
    }
    结果.push(模块);
  }
  // 动态 import()：前面是 : | & < , [ typeof keyof extends 的是类型位置（import("./x").T），不进运行时
  for (const m of 去注释.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g)) {
    const 前 = 去注释.slice(Math.max(0, m.index! - 12), m.index!).trimEnd();
    if (/[:|&<,[]$|\b(typeof|keyof|extends)$/.test(前)) continue;
    结果.push(m[1]);
  }
  return 结果;
}

function 解析(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = path.join(源根, spec.slice(2));
  else if (spec.startsWith(".")) base = path.join(path.dirname(from), spec);
  else return null;
  for (const c of [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts"), path.join(base, "index.tsx")]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile() && /\.tsx?$/.test(c)) return c;
  }
  return null;
}

const 是禁用 = (spec: string, 解析后: string | null) =>
  内建.has(spec) || 禁用包.has(spec) || 禁用前缀.some((p) => spec.startsWith(p)) || spec === "@/lib/prisma" || 解析后 === path.join(源根, "lib", "prisma.ts");

function 找违规(文件们 = 全部文件(源根)): string[] {
  const 缓存 = new Map<string, string>();
  const 读 = (f: string) => {
    if (!缓存.has(f)) 缓存.set(f, fs.readFileSync(f, "utf8"));
    return 缓存.get(f)!;
  };
  const 犯规 = new Set<string>();
  for (const 入口 of 文件们) {
    if (!首语句是(读(入口), "use client")) continue;
    const 已访问 = new Set<string>([入口]);
    const 走 = (f: string, 链: string[]) => {
      for (const spec of 运行时导入(读(f))) {
        const 目标 = 解析(f, spec);
        if (是禁用(spec, 目标)) {
          犯规.add([...链, spec].join(" → "));
          continue;
        }
        if (!目标 || 已访问.has(目标)) continue;
        已访问.add(目标);
        if (首语句是(读(目标), "use server")) continue;
        走(目标, [...链, 目标]);
      }
    };
    走(入口, [入口]);
  }
  return [...犯规].sort();
}

describe("客户端组件不许把服务端模块带进浏览器包", () => {
  const 违规 = 找违规();
  it("无白名单之外的违规链路", () => {
    const 新增 = 违规.filter((x) => !(x in 白名单));
    expect(新增, `"use client" 依赖图里出现服务端专属模块（拆成 xxx-pure.ts 再转出）：\n${新增.join("\n")}`).toEqual([]);
  });
  it("白名单只许减：已修的条目要删掉", () => {
    const 过期 = Object.keys(白名单).filter((k) => !违规.includes(k));
    expect(过期, `白名单里这些已不再违规，请删掉：\n${过期.join("\n")}`).toEqual([]);
  });
  it("守卫自己认得出违规（合成样例）", () => {
    const src = `"use client";\nimport type { A } from "@/lib/prisma";\nimport { type B } from "fs";\nimport { x } from "node:fs";`;
    expect(运行时导入(src)).toEqual(["node:fs"]);
    expect(运行时导入(`type T = { a: import("fs").X };\nconst m = await import("path");`)).toEqual(["path"]);
    expect(首语句是(`// c\n"use client"`, "use client")).toBe(true);
  });
  it("守卫认得 @/generated/prisma（含子路径）和 @prisma/client 子路径，类型导入不算", () => {
    for (const spec of ["@/generated/prisma", "@/generated/prisma/client", "@/generated/control", "@prisma/client/runtime/library"]) {
      expect(是禁用(spec, null), spec).toBe(true);
    }
    expect(是禁用("@/lib/format", null)).toBe(false);
    expect(运行时导入(`import { Prisma } from "@/generated/prisma";\nimport type { X } from "@/generated/prisma";`)).toEqual(["@/generated/prisma"]);
  });
});
