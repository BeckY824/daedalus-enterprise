/**
 * UI-08 1211c：联系电话列宽要放得下「号码文字 + 复制键 + 格子左右留白」（真实默认字体下最长那行曾被截 2–3px）。
 * 留白、复制键尺寸按 theme.ts / CSS 的真实值写，不跟实现里的常量走。
 */
import { it, expect } from "vitest";
import { 电话列宽, 号码文字估宽 } from "@/app/(app)/customers/phone-col-width";

const 格留白 = 14 * 2; // theme.ts Table.cellPaddingInline 14，左右各一
const 键加间隙 = 20 + 2; // .copy-val-b 20 + .copy-val gap 2

it.each(["+8613800138000", "+971 50 123 4567", "+1 (415) 555-0123", "8613800138000123", "+86 138 0013 8000 转 8888"])(
  "号码形态 %# 列宽 ≥ 估算文字宽 + 留白 + 复制键（不压在 150 的下限上）",
  (号) => {
    const 宽 = 电话列宽([号]);
    const 需 = Math.ceil(号码文字估宽(号)) + 格留白 + 键加间隙;
    // 260 封顶的（超长）才允许放不下，那种靠省略号 + 悬停
    if (需 <= 260) expect(宽).toBeGreaterThanOrEqual(需 + 6);
    else expect(宽).toBe(260);
  },
);

it("一页里最长的号码定宽、空号不影响、最短不低于 150", () => {
  expect(电话列宽([])).toBe(150);
  expect(电话列宽([null, ""])).toBe(150);
  expect(电话列宽(["+8613800138000", "+86138"])).toBe(电话列宽(["+8613800138000"]));
});
