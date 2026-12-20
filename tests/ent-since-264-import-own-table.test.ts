/**
 * 264-2：是自家导出表整表只判一次；判定只认「客户编号 / 学员编号」列，别家表的「订单编号」里有 NO.00123 不算自家表。
 */
import { describe, it, expect } from "vitest";
import { 摊开 } from "@/lib/import/plan";
import { 字段表 } from "@/lib/import/fields";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

const 表 = 字段表(DEFAULT_BUSINESS);
const 建 = (表头: string[], 数据: string[][]) => ({ 表头, 数据, 映射: 表头.map(() => null) as never[], 字段表: 表, 认得的渠道: new Set<string>() });

class 计数表头 extends Array<string> {
  次数 = 0;
  override map<U>(...a: [(v: string, i: number, arr: string[]) => U, unknown?]): U[] {
    this.次数++;
    return Array.prototype.map.apply([...this], a as never) as U[];
  }
}

describe("导入：是自家导出表（264-2）", () => {
  it("整表只判一次：行数多也只扫一次表头", () => {
    const 头 = new 计数表头();
    头.push("姓名", "客户编号");
    const 数据 = Array.from({ length: 6 }, (_, i) => [`甲${i}`, `NO.0000${i}`]);
    摊开({ ...建(["姓名", "客户编号"], 数据), 表头: 头 });
    expect(头.次数).toBe(1);
  });

  it("别家表的「订单编号」里有 NO.00123 不算自家表：建档时间这一列照常并进备注", () => {
    const 行们 = 摊开(建(["姓名", "订单编号", "建档时间"], [["甲", "NO.00123", "2000-01-02 03:04"]]));
    expect(String(行们[0].值.remark ?? "")).toContain("建档时间");
  });

  it("客户编号 / 学员编号列里的自家号式判自家表：建档时间只读列不并进备注", () => {
    for (const 头 of ["客户编号", "学员编号"]) {
      const 行们 = 摊开(建(["姓名", 头, "建档时间"], [["甲", "NO.00123", "2000-01-02 03:04"]]));
      expect(String(行们[0].值.remark ?? "")).not.toContain("建档时间");
    }
  });
});
