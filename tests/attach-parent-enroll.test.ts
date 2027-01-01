/** 认附件父记录的登记口（T-1798）：没登记时一律不给看、不给改、不给删 */
import { describe, it, expect, vi } from "vitest";
import { 登记认附件父记录, 认父记录, 认附件父记录 } from "@/lib/biz-core/attach-parent-enroll";

describe("附件权限没接上", () => {
  it("看、改、删都按认不出回，打日志", async () => {
    登记认附件父记录(null);
    const 日志 = vi.spyOn(console, "warn").mockImplementation(() => {});
    const a = { opportunityId: null, leadId: null, contactId: null, projectId: "p" };
    for (const 要改 of [false, true, "删"] as const) {
      expect(await 认附件父记录(a, 要改)).toMatchObject({ 状态: 404 });
      expect(await 认父记录({ projectId: "p" }, 要改)).toMatchObject({ 状态: 404 });
    }
    expect(日志).toHaveBeenCalled();
    日志.mockRestore();
  });
});
