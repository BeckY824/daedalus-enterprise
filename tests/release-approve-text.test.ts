import { describe, it, expect } from "vitest";
import { 批准结果话 } from "@/app/(app)/pool/approvals/result-text";

describe("批准退回公海的结果话", () => {
  it("批成了写已放进公海", () => {
    expect(批准结果话(2, [])).toBe("已批准 2 条，已放进公海");
    expect(批准结果话(1, [{ 原因: "编造原因" }])).toBe("已批准 1 条，已放进公海；1 条没退成：编造原因");
  });
  it("批了 0 条不写已放进公海", () => {
    expect(批准结果话(0, [{ 原因: "编造原因" }])).toBe("已批准 0 条；1 条没退成：编造原因");
    expect(批准结果话(0, [])).toBe("已批准 0 条");
  });
});
