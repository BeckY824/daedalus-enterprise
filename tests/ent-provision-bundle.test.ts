/**
 * 开通脚本随部署包带的单文件（scripts/build-ent-provision.mjs → ent-provision.cjs）：客户服务器包是 .next/standalone，
 * 没有 src、scripts、tsx，所以产物必须自己带齐代码，只许 require node 内置模块和包里已有的 ./src/generated/prisma。
 */
import { afterAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const 出 = fs.mkdtempSync(path.join(os.tmpdir(), "ent-provision-bundle-"));
afterAll(() => fs.rmSync(出, { recursive: true, force: true }));

describe("开通脚本打包产物", () => {
  it("打得出来，不 require 任何 src / scripts / tsx 路径，只留 node 内置和 prisma 客户端", () => {
    execFileSync(process.execPath, [path.resolve("scripts/build-ent-provision.mjs"), "--out", 出], { stdio: "pipe" });
    const 文件 = path.join(出, "ent-provision.cjs");
    expect(fs.existsSync(文件)).toBe(true);
    const 源 = fs.readFileSync(文件, "utf8");
    const 引用 = [...源.matchAll(/require\(\s*"([^"]+)"\s*\)/g)].map((m) => m[1]);
    expect(引用.length).toBeGreaterThan(0);
    const 内置 = new Set(["fs", "path", "crypto", "url"]);
    const 不对 = 引用.filter((s) => !(s.startsWith("node:") || 内置.has(s) || s === "./src/generated/prisma"));
    expect(不对).toEqual([]);
    expect(源).not.toMatch(/from\s+["']@\//);
    expect(源).not.toMatch(/import\s*\(\s*["']@\//);
    expect(源).not.toMatch(/["']tsx["']/);
  });
});
