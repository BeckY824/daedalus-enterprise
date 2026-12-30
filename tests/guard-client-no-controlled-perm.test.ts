/**
 * 静态守门（3.2）：带 "use client" 的文件、以及它们在浏览器包里能走到的非服务端文件，都不许直接 import「受控判定」。
 *
 * 受控判定 = permissions.ts / permissions-delete.ts 里按「策略表开关」（policy-table）走表或走旧逻辑的函数，
 * 加上调用它们的函数（取闭包，由本用例从 permissions.ts 源码里算，不手写）。
 * 为什么：开关打开后，服务端渲染走表，浏览器里 新功能开着 恒为 false 走旧逻辑，同一个按钮两边结论不同 → 显隐不一致 + 水合警告。
 * 正确写法：在所在页的服务端组件 / loader / "use server" 动作里算好布尔值，当 props（或动作返回值）传给客户端。
 * 白名单为空。"use server" 文件在浏览器里只是动作引用，不往里追。不连库、不依赖日期。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 根 = path.resolve(__dirname, "..");
const 读 = (p: string) => fs.readFileSync(path.join(根, p), "utf8");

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
const 指令 = (p: string) => 读(p).match(文头)?.[2];
const 去注释 = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

/** 受控判定的根：直接读 新功能开着 / 查表 的那几个（permissions.ts、permissions-delete.ts 里按 新功能开着(策略表开关) 分叉的） */
const 判定文件 = ["src/lib/enterprise/permissions.ts", "src/lib/enterprise/permissions-delete.ts"];
const 不往里追 = new Set([...判定文件, "src/lib/enterprise/policy-table.ts", "src/lib/new-feature-gate.ts"]);

/**
 * 把源码切成「顶层函数 / 常量」块：名 -> 去注释后的源码。
 * 不导出的辅助函数也单独成块（不并进上一个导出块），这样「导出函数 -> 辅助函数 -> 受控判定」的链闭包得出来
 */
function 切块(源: string): Map<string, string> {
  const s = 去注释(源);
  const 头 = [...s.matchAll(/^(?:export )?(?:async )?(?:function|const) ([^\s(=:<]+)/gm)];
  const 出 = new Map<string, string>();
  头.forEach((m, i) => 出.set(m[1], s.slice(m.index!, i + 1 < 头.length ? 头[i + 1].index : s.length)));
  return 出;
}
const 导出块 = (p: string) => 切块(读(p));

/** 一个块里有没有引用名 n：调用 n( ，或不带括号的别名 `export const A = n`（整块就是这一句） */
function 引用(块: string, k: string, n: string): boolean {
  const 体 = 块.replace(new RegExp(`^(?:export )?(?:async )?(?:function|const) ${k}`), "");
  if (new RegExp(`(^|[^\\w\\u4e00-\\u9fa5])${n}\\(`).test(体)) return true;
  return new RegExp(`^\\s*=\\s*${n}\\s*;?\\s*$`).test(体);
}

function 算受控(全: Map<string, string>): Set<string> {
  // 根：块里直接出现 新功能开着( 或 查表(
  const 受控 = new Set<string>();
  for (const [k, v] of 全) if (/(新功能开着|查表)\(/.test(v)) 受控.add(k);
  // 闭包：调用了（或直接别名了）受控函数的
  for (let 变 = true; 变; ) {
    变 = false;
    for (const [k, v] of 全) {
      if (受控.has(k)) continue;
      if ([...受控].some((n) => 引用(v, k, n))) {
        受控.add(k);
        变 = true;
      }
    }
  }
  // 辅助导出（查表、老 等是工具不是判定），不进名单
  for (const 工具 of ["查表", "老", "老板", "有"]) 受控.delete(工具);
  return 受控;
}

function 受控名们(): Set<string> {
  const 全 = new Map<string, string>();
  for (const f of 判定文件) for (const [k, v] of 导出块(f)) 全.set(k, (全.get(k) ?? "") + v);
  return 算受控(全);
}

function 解析(from: string, 说: string): string | null {
  let 基: string;
  if (说.startsWith("@/")) 基 = "src/" + 说.slice(2);
  else if (说.startsWith(".")) 基 = path.posix.normalize(path.posix.join(path.posix.dirname(from), 说));
  else return null;
  for (const c of [基, 基 + ".ts", 基 + ".tsx", 基 + "/index.ts", 基 + "/index.tsx"]) {
    if (/\.(ts|tsx)$/.test(c) && fs.existsSync(path.join(根, c)) && fs.statSync(path.join(根, c)).isFile()) return c;
  }
  return null;
}

/** 一个文件里 import / re-export 的 [路径, 名们] */
function 引用们(p: string): { 路径: string; 名们: string[] }[] {
  return 引用们of(读(p));
}
function 引用们of(源: string): { 路径: string; 名们: string[] }[] {
  const s = 去注释(源);
  const 出: { 路径: string; 名们: string[] }[] = [];
  for (const m of s.matchAll(/(?:import|export)\s+(type\s+)?(?:([^'";]*?)\s+from\s+)?["']([^"']+)["']/g)) {
    if (m[1]) continue;
    // `export * from "…"`：整个模块都转出去，当 * 处理（带 as 的在下面的正则里已按 * 记）
    if ((m[2] ?? "").trim() === "*") { 出.push({ 路径: m[3], 名们: ["*"] }); continue; }
    const 名们 = [...(m[2] ?? "").matchAll(/(?:\{([^}]*)\}|(\*\s+as\s+\w+))/g)].flatMap((x) =>
      x[1] ? x[1].split(",").map((n) => n.trim()).filter((n) => n && !n.startsWith("type ")).map((n) => n.split(/\s+as\s+/)[0]) : ["*"],
    );
    出.push({ 路径: m[3], 名们 });
  }
  for (const m of s.matchAll(/import\(\s*["']([^"']+)["']\s*\)/g)) 出.push({ 路径: m[1], 名们: ["*"] });
  return 出;
}

describe("客户端不许直接调受控判定（服务端算好布尔值再传）", () => {
  const 受控 = 受控名们();
  const 全部 = 源文件("src");
  const 客户端们 = 全部.filter((p) => 指令(p) === "client");

  it("受控名单算得出来（防解析失效而空过）", () => {
    for (const 名 of ["能管公海", "能分配线索", "能领公海", "能新建和领取", "能删一些", "能真删", "能看公海小标", "能拨参与暂停", "能转出自己的", "是经理", "能转让项目", "能继续持有三态"]) {
      expect(受控.has(名), 名).toBe(true);
    }
    expect(客户端们.length).toBeGreaterThan(100);
  });

  it("所有 use client 文件及其浏览器包里的文件，都没有 import 受控判定（白名单为空）", () => {
    const 坏: string[] = [];
    for (const 入口 of 客户端们) {
      const 见 = new Set<string>();
      const 栈 = [入口];
      while (栈.length) {
        const f = 栈.pop()!;
        if (见.has(f)) continue;
        见.add(f);
        for (const { 路径, 名们 } of 引用们(f)) {
          const 到 = 解析(f, 路径);
          if (!到) continue;
          if (判定文件.includes(到)) {
            const 中 = 名们.filter((n) => n === "*" || 受控.has(n));
            if (中.length) 坏.push(`${f} import ${中.join("、")}（经 ${入口}）`);
            continue;
          }
          if (不往里追.has(到) || 指令(到) === "server") continue;
          栈.push(到);
        }
      }
    }
    expect([...new Set(坏)]).toEqual([]);
  });
});

describe("5 个客户端组件的受控判定都在服务端算好再传（读源码）", () => {
  const 含 = (f: string, re: RegExp) => expect(re.test(去注释(读(f))), `${f} 应匹配 ${re}`).toBe(true);
  it("客户页：能新建和领取、能分配公海、能删由 customers/page.tsx 算好传给 CustomersView", () => {
    含("src/app/(app)/customers/page.tsx", /能新建和领取=\{能新建和领取\(me,/);
    含("src/app/(app)/customers/page.tsx", /能新建=\{能新建\(me,/); // 1212A-71：新建另一把，领取仍是上一条
    含("src/app/(app)/customers/page.tsx", /能分配公海=\{能管公海\(me,/);
    expect(去注释(读("src/app/(app)/customers/CustomersView.tsx"))).not.toMatch(/(能新建和领取|能新建|能管公海|能删一些)\(/);
  });
  it("项目页 / 线索页：能新建、能新建客户由 board-page.tsx / leads/page.tsx 的服务端算好传给 ProjectsView", () => {
    含("src/app/(app)/projects/board-page.tsx", /能新建\(/);
    含("src/app/(app)/leads/page.tsx", /能新建\(/);
    expect(去注释(读("src/app/(app)/projects/ProjectsView.tsx"))).not.toMatch(/(能新建和领取|能新建|能管公海)\(/);
  });
  it("项目详情：放回的是我由 load.ts 服务端算，ProjectDetail 不调 能领公海", () => {
    含("src/app/(app)/projects/[id]/load.ts", /放回的是我:/);
    expect(去注释(读("src/app/(app)/projects/[id]/ProjectDetail.tsx"))).not.toMatch(/能领公海\(/);
  });
  it("回收站：能彻底删除由 trash-actions.ts（use server）算好随列表返回，TrashTab 只存布尔", () => {
    含("src/app/(app)/settings/trash-actions.ts", /能彻底删除:\s*await 能彻底删除\(me\)/);
    expect(去注释(读("src/app/(app)/settings/TrashTab.tsx"))).not.toMatch(/(?<![\w\u4e00-\u9fa5])能真删\(/);
  });
  it("首页超上限标记：名单由 dashboard/page.tsx 服务端取，CapOverMark 只收数据", () => {
    含("src/app/(app)/dashboard/page.tsx", /超上限们\s*=\s*有规矩\("[^"]+"\)\s*\?\s*await 名下超上限的人\(user\)/);
    expect(去注释(读("src/app/(app)/dashboard/CapOverMark.tsx"))).not.toMatch(/能管公海\(/);
  });
});

describe("守卫自身的解析（预防性漏网写法，小用例）", () => {
  it("export * from 判定文件：识别成 * 引用", () => {
    expect(引用们of(`export * from "@/lib/enterprise/permissions";`)).toEqual([{ 路径: "@/lib/enterprise/permissions", 名们: ["*"] }]);
    expect(引用们of(`export { 能管公海 } from "./permissions";`)[0].名们).toEqual(["能管公海"]);
    expect(引用们of(`export * as P from "./permissions";`)[0].名们).toEqual(["*"]);
  });
  it("非导出辅助函数单独成块：导出函数 -> 辅助函数 -> 受控判定 的链进名单", () => {
    const 全 = 切块(`export function 根(me) { if (新功能开着(k)) return 查表("a", me); return false; }
function 辅助(me) { return 根(me); }
export function 外层(me) { return 辅助(me); }
export function 无关(me) { return 1; }`);
    expect([...全.keys()]).toEqual(["根", "辅助", "外层", "无关"]);
    const 受 = 算受控(全);
    expect(受.has("辅助")).toBe(true);
    expect(受.has("外层")).toBe(true);
    expect(受.has("无关")).toBe(false);
  });
  it("不带括号的别名导出 export const A = B：B 受控则 A 也受控；别的别名不受控", () => {
    const 全 = 切块(`export function 根(me) { return 新功能开着(k); }
export const 别名 = 根;
export const 二层别名 = 别名;
export const 无关别名 = 老管;
export function 老管(me) { return 1; }`);
    const 受 = 算受控(全);
    expect(受.has("别名")).toBe(true);
    expect(受.has("二层别名")).toBe(true);
    expect(受.has("无关别名")).toBe(false);
  });
});
