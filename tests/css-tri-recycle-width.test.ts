/**
 * 设置 → 客户回收：.tri-recycle 是 grid，单列必须写 minmax(0, 1fr)，
 * 否则长说明会把轨道撑到内容宽（1280 宽下卡片撑到约 2150），右上角的开关点不到。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { 去注释 } from "./css-read";

const css = 去注释(fs.readFileSync(path.resolve(__dirname, "../src/app/(app)/tri-state-ui.css"), "utf8"));

describe("tri-recycle 不被长说明撑宽", () => {
  it(".tri-recycle 单列写 minmax(0, 1fr)", () => {
    const m = /(?:^|\})\s*\.tri-recycle\s*\{([^{}]*)\}/.exec(css);
    expect(m).not.toBeNull();
    expect(m![1].replace(/\s+/g, "")).toContain("grid-template-columns:minmax(0,1fr)");
  });
});
