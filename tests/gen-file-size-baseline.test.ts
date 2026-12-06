/** gen-file-size-baseline.mjs 只收紧不放大（临时目录 + 假基线）。不连库。 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const 脚本 = path.resolve(__dirname, "../scripts/gen-file-size-baseline.mjs");
let 目录 = "";
const 写源码 = (rel: string, n: number) => {
  const p = path.join(目录, "src", rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, "x\n".repeat(n));
};
const 写基线 = (o: Record<string, number>) => {
  fs.mkdirSync(path.join(目录, "tests"), { recursive: true });
  fs.writeFileSync(path.join(目录, "tests/file-size-baseline.json"), JSON.stringify(o, null, 2) + "\n");
};
const 读基线 = () => JSON.parse(fs.readFileSync(path.join(目录, "tests/file-size-baseline.json"), "utf8"));
const 跑 = (...a: string[]) => spawnSync("node", [脚本, "--root", 目录, ...a], { encoding: "utf8" });

beforeEach(() => { 目录 = fs.mkdtempSync(path.join(os.tmpdir(), "fsb-")); });
afterEach(() => { fs.rmSync(目录, { recursive: true, force: true }); });

describe("gen-file-size-baseline", () => {
  it("变长：不放大基线并 exit 1", () => {
    写源码("a.ts", 800); 写基线({ "src/a.ts": 700 });
    const r = 跑();
    expect(r.status).toBe(1);
    expect(读基线()).toEqual({ "src/a.ts": 700 });
  });
  it("基线外新大文件：不收录并 exit 1", () => {
    写源码("b.ts", 900); 写基线({});
    const r = 跑();
    expect(r.status).toBe(1);
    expect(读基线()).toEqual({});
  });
  it("变短：收紧", () => {
    写源码("a.ts", 650); 写基线({ "src/a.ts": 700 });
    expect(跑().status).toBe(0);
    expect(读基线()).toEqual({ "src/a.ts": 650 });
  });
  it("降到 ≤600 或文件已删：移除", () => {
    写源码("a.ts", 600); 写基线({ "src/a.ts": 700, "src/gone.ts": 800 });
    expect(跑().status).toBe(0);
    expect(读基线()).toEqual({});
  });
  it("--rename 挪键，值取 min(旧值, 新文件行数)", () => {
    写源码("b.ts", 650); 写基线({ "src/a.ts": 700, "src/z.ts": 650 });
    expect(跑("--rename", "src/a.ts", "src/b.ts").status).toBe(0);
    expect(读基线()).toEqual({ "src/b.ts": 650, "src/z.ts": 650 });
    expect(Object.keys(读基线())).toEqual(["src/b.ts", "src/z.ts"]);
  });
  it("--rename 绕过：旧文件还在（哪怕 100 行）、新 900 行 → exit 1 且基线不动", () => {
    写源码("old.ts", 100); 写源码("new.ts", 900); 写基线({ "src/old.ts": 1500 });
    expect(跑("--rename", "src/old.ts", "src/new.ts").status).toBe(1);
    expect(读基线()).toEqual({ "src/old.ts": 1500 });
  });
  it("--rename 真改名：旧文件已不存在、新 900 行，基线 1500 → 值取 900", () => {
    写源码("new.ts", 900); 写基线({ "src/old.ts": 1500 });
    expect(跑("--rename", "src/old.ts", "src/new.ts").status).toBe(0);
    expect(读基线()).toEqual({ "src/new.ts": 900 });
  });
  it("--rename：旧文件还在、或新文件不存在：exit 1 且基线不动", () => {
    写源码("old.ts", 800); 写源码("new.ts", 800); 写基线({ "src/old.ts": 800 });
    expect(跑("--rename", "src/old.ts", "src/new.ts").status).toBe(1);
    expect(跑("--rename", "src/old.ts", "src/nonexist.ts").status).toBe(1);
    expect(读基线()).toEqual({ "src/old.ts": 800 });
  });
  it("--rename：新文件 ≤600 行就删键", () => {
    写源码("new.ts", 300); 写基线({ "src/old.ts": 900 });
    expect(跑("--rename", "src/old.ts", "src/new.ts").status).toBe(0);
    expect(读基线()).toEqual({});
  });
});
