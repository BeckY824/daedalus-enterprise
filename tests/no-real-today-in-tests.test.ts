/**
 * 时间守卫：测试里「真实今天」（new Date() / Date.now() / dayjs()，且文件里没有注入时钟）只许减不许增（12-12，C 项；出过多次时间炸弹）。
 *   - 存量记在 hooks/real-today-baseline.json（文件 → 次数）；某文件次数超过基线、或新文件有 → 红。
 *   - 新用例要时间：注入固定时钟（vi.useFakeTimers + vi.setSystemTime、page.clock.setFixedTime，或给被测函数传固定 now）。
 *   - 存量减少后运行 node scripts/real-today-baseline.mjs 压低基线；不要为了让新增过关而重生成。
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { 数, 统计 } from "../scripts/real-today-count.mjs";

const 基线: Record<string, number> = JSON.parse(readFileSync(path.resolve(__dirname, "../hooks/real-today-baseline.json"), "utf8"));

describe("测试里不新增「真实今天」", () => {
  it("没有文件的真实今天次数超过基线", () => {
    const 现 = 统计() as Record<string, number>;
    const 超 = Object.entries(现).filter(([f, n]) => n > (基线[f] ?? 0)).map(([f, n]) => `${f}：${n} 处（基线 ${基线[f] ?? 0}）`);
    expect(超, "新增的 new Date() / Date.now() / dayjs() 没注入时钟；改用固定时钟，别抬基线").toEqual([]);
  });
  it("自测：判定规则", () => {
    expect(数("const a = new Date(); const b = Date.now();")).toBe(2);
    expect(数("vi.useFakeTimers(); const a = new Date();")).toBe(0);
    expect(数("new Date(0)")).toBe(0);
    const 坏写法 = 'const 明天 = dayjs().add(1, "day");';
    expect(数(坏写法)).toBe(1);
    expect(数("dayjs(基).add(1, \"day\")")).toBe(0);
  });
});
