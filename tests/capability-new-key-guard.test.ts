/**
 * 守卫：「新增」类能力 key（不在 二阶段前已有）只许经 `新功能开着("<key>")` 读。
 * 为什么：`能力()` 把「没设」当不干预，「按授权」模式授权含 * 且未设值时会默认开——新功能就会在 c2 / 客户处悄悄亮出来
 * （12-08 三次审查撞到：8.3、冷项目、复盘卡）。`新功能开着()` = 能力() 且开关显式 true，没设 = 关。
 *
 * 扫法：从 capability-data.ts 取 能力表（名 -> key），减去 二阶段前已有，得到新增类；再扫 src/ 下
 * `能力(` 的调用（排除 capability.ts / capability-data.ts 自身），参数是字符串字面量 key 或 `能力表.<名>`，命中新增类就红，报文件:行。
 * 反向一条：经 `新功能开着("<key>")` 读的 key 不许进 能力表——进表又不在 二阶段前已有 就是「新增」，现状模式（c2 无授权文件）`能力()` 对新增项直接 false，
 * 开关写 true 也永远打不开（12-08 8.3 ai-rate-limit、冷项目 cold-rhythm 撞到）。这类 key 写成模块内常量，不进 能力表。
 * 注释行不算。已有的违例列进下面的基线白名单（待迁），白名单里的项一旦消失也要红，逼着删条目。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { 能力表, 现状放行新增 } from "@/lib/capability-data";
import { 二阶段前已有 } from "@/lib/capability";

const 新增 = Object.entries(能力表).filter(([, k]) => !二阶段前已有.includes(k));

/** 基线白名单（待迁）：「文件:key」。main 上已有的 能力(新增类) 读取，不在本守卫里改业务代码。 */
const 基线白名单: readonly string[] = [
  // 待迁：场景包入口按「现状模式关」设计，门只看 能力()；scene-pack-actions.ts 里两处
  "src/app/(app)/settings/scene-pack-actions.ts:scene-pack",
];

function 全部源码(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) 全部源码(p, out);
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

function 扫描(): { 文件: string; 行: number; key: string }[] {
  const 命中: { 文件: string; 行: number; key: string }[] = [];
  for (const f of 全部源码(path.resolve("src"))) {
    const rel = path.relative(process.cwd(), f).split(path.sep).join("/");
    if (rel === "src/lib/capability.ts" || rel === "src/lib/capability-data.ts") continue;
    fs.readFileSync(f, "utf8").split("\n").forEach((line, i) => {
      if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
      for (const m of line.matchAll(/(?<![\w一-龥])能力\(\s*(?:"([^"]+)"|'([^']+)'|能力表\.([\w一-龥]+))/g)) {
        const key = m[1] ?? m[2] ?? (m[3] ? (能力表 as Record<string, string>)[m[3]] : undefined);
        if (key) 命中.push({ 文件: rel, 行: i + 1, key });
      }
    });
  }
  return 命中;
}

describe("新增类能力 key 只许经 新功能开着()", () => {
  const 新增key = new Set<string>(新增.map(([, k]) => k));
  const 违例 = 扫描().filter((h) => 新增key.has(h.key));

  it("新增类清单非空（防止清单取空、守卫形同虚设）", () => {
    expect(新增key.size).toBeGreaterThan(0);
  });

  it("没有基线之外的 能力(<新增 key>) 读取", () => {
    const 新违例 = 违例.filter((h) => !基线白名单.includes(`${h.文件}:${h.key}`));
    expect(新违例.map((h) => `${h.文件}:${h.行} 能力("${h.key}") 应改用 新功能开着("${h.key}")`)).toEqual([]);
  });

  it("基线白名单没有过期条目（迁完就删）", () => {
    const 实有 = new Set(违例.map((h) => `${h.文件}:${h.key}`));
    expect(基线白名单.filter((x) => !实有.has(x))).toEqual([]);
  });

  it("经 新功能开着(<key>) 读的 key 不许出现在 能力表，除非已列进 现状放行新增（否则现状模式永远关）", () => {
    const 放行 = new Set<string>(现状放行新增);
    const 表内 = new Set((Object.values(能力表) as string[]).filter((k) => !放行.has(k)));
    const 违例2: string[] = [];
    for (const f of 全部源码(path.resolve("src"))) {
      const rel = path.relative(process.cwd(), f).split(path.sep).join("/");
      if (rel === "src/lib/capability.ts" || rel === "src/lib/capability-data.ts") continue;
      fs.readFileSync(f, "utf8").split("\n").forEach((line, i) => {
        if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
        for (const m of line.matchAll(/(?<![\w一-龥])新功能开着\(\s*(?:"([^"]+)"|'([^']+)'|能力表\.([\w一-龥]+))/g)) {
          const key = m[1] ?? m[2] ?? (m[3] ? (能力表 as Record<string, string>)[m[3]] : undefined);
          if (key && 表内.has(key)) 违例2.push(`${rel}:${i + 1} 新功能开着("${key}") 的 key 在 能力表 里：现状模式永远关，请移出 能力表（写成模块内常量），或列进 现状放行新增`);
        }
      });
    }
    expect(违例2).toEqual([]);
  });
});
