/**
 * 大文件行数只减不增 + 新文件 ≤600 行（短板清单 Z11）。
 *
 *   1. file-size-baseline.json 里的文件：行数不许超过基线值
 *   2. 不在基线里的 src 下 .ts/.tsx（跳过 generated）：不许超过 600 行
 * 拆小了之后可以把基线改小（棘轮，可选）：node scripts/gen-file-size-baseline.mjs
 * 降到 600 行以内的文件会自动从基线里消失。不要用脚本把基线调大；真要超就先拆。
 * 不连库、不 import 业务代码。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import 基线 from "./file-size-baseline.json";

const 上限 = 600;
const 根 = path.resolve(__dirname, "..");

function 所有源码(dir: string, out: string[] = []): string[] {
  for (const n of fs.readdirSync(dir)) {
    const p = path.join(dir, n);
    if (fs.statSync(p).isDirectory()) {
      if (n !== "generated") 所有源码(p, out);
    } else if (/\.tsx?$/.test(n)) out.push(p);
  }
  return out;
}

function 行数(f: string): number {
  const s = fs.readFileSync(f, "utf8");
  return s.split("\n").length - (s.endsWith("\n") ? 1 : 0);
}

describe("文件行数守卫", () => {
  const 现状: Record<string, number> = {};
  for (const f of 所有源码(path.join(根, "src"))) {
    现状[path.relative(根, f).split(path.sep).join("/")] = 行数(f);
  }
  const 基线表 = 基线 as Record<string, number>;

  it("基线里的大文件行数只减不增", () => {
    const 超 = Object.entries(基线表)
      .filter(([f, n]) => (现状[f] ?? 0) > n)
      .map(([f, n]) => `${f}: ${现状[f]} > 基线 ${n}`);
    expect(超, "大文件变长了：先拆出去一部分再加").toEqual([]);
  });

  it("不在基线里的文件 ≤600 行", () => {
    const 超 = Object.entries(现状)
      .filter(([f, n]) => n > 上限 && !(f in 基线表))
      .map(([f, n]) => `${f}: ${n} 行`);
    expect(超, "新文件别超 600 行，拆成几个").toEqual([]);
  });

  it("基线里的文件都还存在且仍超 600 行（拆小了就更新基线）", () => {
    const 过期 = Object.keys(基线表).filter((f) => !(f in 现状) || 现状[f] <= 上限);
    expect(过期, "运行 node scripts/gen-file-size-baseline.mjs 更新基线").toEqual([]);
  });
});
