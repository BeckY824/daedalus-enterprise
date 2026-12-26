/** 「创建人」不共用负责人的手工对照（T-1155 第 1 条）：只认名字 / 邮箱对得上的在职账号，对不上记导入账号；负责人照手工对照 */
import { describe, expect, it } from "vitest";
import { 清洗, 空索引, type 本地索引 } from "@/lib/enterprise-import/clean";
import { 说明键 } from "@/lib/enterprise-import/mapping";
import type { 原始记录, 映射 } from "@/lib/enterprise-import/types";

const 候选 = [{ id: "u-li", name: "李娜", email: null }, { id: "u-wang", name: "王五", email: null }];
const 索引 = (): 本地索引 => ({ ...空索引(), 创建人候选: 候选 });
const m: 映射 = {
  列: { customer: { 外部: "id", 名称: "name", 电话: "phone", 负责人: "owner", 创建人: "creator" } },
  负责人: { 老张: "u-li", 王五: "u-li", 李娜: "u-li" },
  值: { 阶段: {}, 线索状态: {}, 跟进类型: {}, 跟进状态: {} },
  默认负责人Id: "",
  说明: { [说明键.人("老张")]: "手动", [说明键.人("王五")]: "手动", [说明键.人("李娜")]: "规则" },
};
const 条 = (n: number, 创建: string): 原始记录 => ({ 实体: "customer", 外部ID: `c${n}`, 字段: { 外部: `c${n}`, 名称: `编的展具${n}号厂`, 电话: `1380000000${n}`, 负责人: 创建, 创建人: 创建 }, 行号: n + 1, 出处: "测试.xlsx" });

describe("导入 · 创建人对照", () => {
  it("手工对照只管负责人：对不上在职账号的创建人记导入账号；名字本身对得上的认本人", () => {
    const { 待写 } = 清洗([条(1, "老张"), 条(2, "王五"), 条(3, "李娜")], m, 索引());
    const 找 = (id: string) => 待写.find((w) => w.外部ID === id)!;
    expect(待写.map((w) => w.值.salesOwnerId)).toEqual(["u-li", "u-li", "u-li"]);
    expect(找("c1").创建人).toBeUndefined();
    expect(找("c2").创建人).toBe("u-wang");
    expect(找("c3").创建人).toBe("u-li");
  });
});
