/** 真回车（T-1001）：React 合成事件和原生事件都认；选字那下不算 */
import { expect, it } from "vitest";
import { 真回车 } from "@/lib/enter-key";

it("只有不在选字、keyCode 不是 229 的 Enter 算", () => {
  expect(真回车({ key: "Enter", keyCode: 13, nativeEvent: { isComposing: false } })).toBe(true);
  expect(真回车({ key: "Enter", keyCode: 13, isComposing: false })).toBe(true);
  expect(真回车({ key: "Enter", keyCode: 229, isComposing: false })).toBe(false);
  expect(真回车({ key: "Enter", keyCode: 13, isComposing: true })).toBe(false);
  expect(真回车({ key: "Enter", keyCode: 13, nativeEvent: { isComposing: true } })).toBe(false);
  expect(真回车({ key: "a", keyCode: 65 })).toBe(false);
});
