/**
 * 大文件行数只减不增 + 基线外所有文件 ≤600 行（短板清单 Z11）。
 *
 *   1. file-size-baseline.json 里的文件：行数不许超过基线值。增长由动了该文件的 PR 负责：同 PR 手抬这一个文件的基线（评审可见），
 *      不依赖 git 历史，CI 可跑；别的分支合 main 时若基线冲突取较大值，所以 main 上别人的增长不会让本分支无故变红
 *   2. 不在基线里的 src 下 .ts/.tsx（跳过 generated，老文件也算）：不许超过 600 行
 *   3. 基线按文件名排序
 * 拆小了之后可以收紧基线（可选）：node scripts/gen-file-size-baseline.mjs（只收紧，不会调大、不新增）
 * 改名：node scripts/gen-file-size-baseline.mjs --rename 旧路径 新路径。真要超就先拆。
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
    expect(超.join("\n"), "大文件变长了：优先拆出去一部分，或删掉等量旧代码。确实要长：在同一个 PR 里手改 tests/file-size-baseline.json 里这个文件的数（只改自己动的文件，PR 说明理由）；合 main 冲突时取较大值，不要整体 --rebuild").toBe("");
  });

  it("不在大文件名单里的文件 ≤600 行", () => {
    const 超 = Object.entries(现状)
      .filter(([f, n]) => n > 上限 && !(f in 基线表))
      .map(([f, n]) => `${f}: ${n} 行`);
    expect(超.join("\n"), "这个文件不在大文件名单里，超过 600 行了：先拆出一部分；若是改名，跑 node scripts/gen-file-size-baseline.mjs --rename 旧 新").toBe("");
  });

  it("基线里的文件都还存在且仍超 600 行（拆小了就更新基线）", () => {
    const 过期 = Object.keys(基线表).filter((f) => !(f in 现状) || 现状[f] <= 上限);
    expect(过期.join("\n"), "拆小了或已删除：跑 node scripts/gen-file-size-baseline.mjs 收紧；若是改名，跑 node scripts/gen-file-size-baseline.mjs --rename 旧 新").toBe("");
  });

  it("基线按文件名排序", () => {
    const 键 = Object.keys(基线表);
    expect(键).toEqual([...键].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
  });
});
