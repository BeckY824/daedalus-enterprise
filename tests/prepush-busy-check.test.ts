/** hooks/busy-check.sh：同副本已有 vitest / 另一个 pre-push 在跑就拦（12-07）。用假的 ps 输出自测，不真推、不真起 vitest。 */
import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const 副本 = "/work/copy-a";
function 跑(ps: string) {
  const f = join(mkdtempSync(join(tmpdir(), "busy-")), "ps.txt");
  writeFileSync(f, ps);
  return spawnSync("sh", ["hooks/busy-check.sh", 副本], { cwd: process.cwd(), env: { ...process.env, BUSY_CHECK_PS_FILE: f }, encoding: "utf8" });
}

describe("pre-push 开头查同副本在跑", () => {
  it("本副本有 vitest 在跑：exit 1 并说明原因", () => {
    const r = 跑(`4001 node ${副本}/node_modules/vitest/vitest.mjs run\n`);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("已有 vitest");
  });
  it("本副本有另一个 pre-push 在跑：exit 1", () => {
    expect(跑(`4002 sh ${副本}/hooks/pre-push origin url\n`).status).toBe(1);
  });
  it("别的副本在跑 vitest / 本副本只有无关进程：放行", () => {
    expect(跑(`4003 node /work/copy-b/node_modules/vitest/vitest.mjs run\n4004 node ${副本}/node_modules/.bin/next dev\n`).status).toBe(0);
    expect(跑(`4005 node /work/copy-a-other/node_modules/vitest/vitest.mjs run\n`).status).toBe(0);
  });
  it("排除自己的祖先进程（git push 本身）", () => {
    const r = 跑(`${process.pid} node ${副本}/node_modules/vitest/vitest.mjs run\n`);
    expect(r.status).toBe(0);
  });
  it("pre-push 最前面调用它，且在分档逻辑之前", () => {
    const s = readFileSync("hooks/pre-push", "utf8");
    expect(s.indexOf("busy-check.sh")).toBeGreaterThan(0);
    expect(s.indexOf("busy-check.sh")).toBeLessThan(s.indexOf("STATIC_GUARDS="));
  });
});
