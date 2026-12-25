/** 每日汇总放不下 2000 字（notify.ts 截断）时按行收（T-1155 第 3 条）：不留半截行，收成一句「另有 N 家，点开看全部」 */
import { describe, expect, it } from "vitest";
import { 汇总文字 } from "@/lib/enterprise/tri-state-notice";

type 条 = Parameters<typeof 汇总文字>[0][number];
const 长 = "编".repeat(90);
const 条们 = (n: number): 条[] => Array.from({ length: n }, (_, i) => ({ 客户: `c${i}`, 名: `${长}${"甲".repeat((i % 3) + 1)}`, 负责人: "u1", 事由: "进入沉睡" as const }));
const 名 = () => "张三";

describe("每日汇总 · 字数上限", () => {
  for (const n of [25, 45]) {
    it(`${n} 家长名字：总字数不超 2000，列几家 + 没列的家数 = ${n}`, () => {
      const { body } = 汇总文字(条们(n), 名);
      expect(body.length).toBeLessThanOrEqual(2000);
      const 行 = body.split("\n");
      const 列了 = 行.filter((l) => l.startsWith("「"));
      expect(列了.every((l) => l.endsWith("负责人 张三"))).toBe(true);
      expect(行.at(-1)).toBe(`另有 ${n - 列了.length} 家，点开看全部`);
    });
  }
  it("负责人已停用那句放最前、不丢", () => {
    const 们 = 条们(45).map((x) => ({ ...x, 可交接人: new Set<string>() }));
    const { body } = 汇总文字(们, 名);
    expect(body.length).toBeLessThanOrEqual(2000);
    expect(body.split("\n")[0]).toContain("负责人已停用");
  });
  it("放得下的照旧", () => {
    expect(汇总文字(条们(3), 名).body.split("\n")).toHaveLength(3);
  });
});
