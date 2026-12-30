/** T-1409：发票号被回收站里的订单占着，提示先恢复订单。数据都是编的 */
import { describe, expect, it } from "vitest";
import { 判号 } from "@/packs/finance/lib/proof-number";

const 号行 = (在回收站: boolean, orderCount: number | null) => ({ projectId: "p1", noHead: 1, orderCount, invoiceTotal: orderCount ? 100 : null, currency: "CNY", amount: 10, 说: { 订单名: "示例甲", 登记人: "财务甲", 在回收站, 在公海: false } }) as unknown as Parameters<typeof 判号>[0][number];
const 录 = (行: ReturnType<typeof 号行>, orderCount: number | null = null) =>
  (判号([行], "p2", { invoiceNo: "T001", currency: "CNY", amount: 10, orderCount, invoiceTotal: null }, null) as { error: string }).error;

describe("占号的订单在回收站", () => {
  it("第一次没声明订单数：先恢复再作废", () => {
    expect(录(号行(true, null))).toContain("先请系统管理员恢复这个订单，再作废");
  });
  it("声明不能改：同样要先恢复", () => {
    expect(录(号行(true, 2), 3)).toContain("先请系统管理员恢复这个订单，再作废");
  });
  it("订单没删：原话不变", () => {
    expect(录(号行(false, null))).toContain("请把第一张作废后重新录");
    expect(录(号行(false, null))).not.toContain("恢复");
    expect(录(号行(false, 2), 3)).not.toContain("恢复");
  });
});
