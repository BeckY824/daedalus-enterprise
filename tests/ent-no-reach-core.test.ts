import { describe, expect, it } from "vitest";
import { 顺延判断, 顺延次数默认 } from "@/lib/enterprise/no-reach-core";

describe("没联系上：次数上限", () => {
  it("默认只有一次，第 2 次不再加并说明", () => {
    expect(顺延次数默认).toBe(1);
    expect(顺延判断(0, 顺延次数默认)).toEqual({ 顺延: true });
    expect(顺延判断(1, 顺延次数默认)).toEqual({ 顺延: false, 话: "已经多给过 1 次半小时，这次记了也不再加" });
  });
});
