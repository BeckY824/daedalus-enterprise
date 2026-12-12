/**
 * 守卫（12-12）：界面用例打包时 "use server" 动作文件自动换桩的兜底（tests/setup-ui-server-actions.ts）必须挂着。
 * 没挂的话，客户端组件一新引动作文件，几十个界面用例会整文件红在「Could not resolve node:stream」上（1212A 班车一次红 35 个）。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 读 = (f: string) => fs.readFileSync(path.resolve(f), "utf8");

describe("界面用例的 use server 自动桩", () => {
  it("vitest 配置挂了 setup-ui-server-actions", () => {
    expect(读("vitest.config.ts")).toMatch(/setupFiles:\s*\[[^\]]*tests\/setup-ui-server-actions\.ts/);
  });
  it("兜底认的是 use server 首条语句，且排在用例自己的桩后面（追加到 plugins 末尾）", () => {
    const s = 读("tests/setup-ui-server-actions.ts");
    expect(s).toContain("use server");
    expect(s).toMatch(/plugins:\s*\[\.\.\.\(o\.plugins \?\? \[\]\),\s*兜底\]/);
  });
});
