/**
 * 规则映射生成物新鲜度（静态版，B2-12b）：rule-map.json 或 expected.json 改了没重新生成，
 * 或映射入口在 expected.json 里被删 / 改名、映射期望与 expected.json 同格冲突，这里红。
 * 不连库、不读总表（总表原文核对用 node scripts/rule-test-gen.mjs --check --text，本机跑）。推送前钩子固定跑它。
 */
import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import path from "node:path";

describe("rule-map 生成物", () => {
  it("--check 过", () => {
    const r = spawnSync(process.execPath, [path.resolve(__dirname, "../scripts/rule-test-gen.mjs"), "--check"], { encoding: "utf8" });
    expect(r.stderr + r.stdout).toContain("映射与生成物都是新的");
    expect(r.status).toBe(0);
  });
});
