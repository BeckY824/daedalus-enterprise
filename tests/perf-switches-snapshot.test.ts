import { describe, expect, it } from "vitest";
// @ts-expect-error 纯 mjs 工具，无类型
import { 解析快照, 两组 } from "../scripts/perf/switches-snapshot.mjs";

describe("enterprise-p95 --switches 快照解析（T-0607）", () => {
  const 文本 = ['enterprise.cap.a = true', 'enterprise.cap.b = false', 'entDay = "x-day"', "entList = 长度30", "entFlag.v1 = true", "废话行"].join("\n");
  it("只认 true / false 的键", () => {
    expect(解析快照(文本)).toEqual({ "enterprise.cap.a": true, "enterprise.cap.b": false, "entFlag.v1": true });
  });
  it("两组：现值保原样，全关全 false", () => {
    const [甲, 乙] = 两组(解析快照(文本));
    expect(甲.名).toBe("现值");
    expect(甲.值["enterprise.cap.a"]).toBe(true);
    expect(乙.名).toBe("全关");
    expect(Object.values(乙.值).every((v) => v === false)).toBe(true);
    expect(Object.keys(乙.值)).toEqual(Object.keys(甲.值));
  });
});
