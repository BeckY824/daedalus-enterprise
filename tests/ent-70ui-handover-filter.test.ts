/**
 * 1212A-70ui 离职交接筛选加「业务线」一项（内贸 / 外贸 / 未标，单选，约定见 ~/CRM/wt/70-接口.md）：纯函数部分，浏览器和服务端共用一份。
 *   - 整理筛选 认「业务线」，只留 内贸 / 外贸 / 未标 三个取值，其余丢掉
 *   - 筛选了 认业务线一项
 *   - 业务线中：内贸 / 外贸 只留这条线的；「未标」留判不出线的；没选 = 全在
 *   - 筛中 不判业务线（它不带组织、判不出线）：数组那五项照旧
 */
import { describe, expect, it } from "vitest";
import { 业务线中, 整理筛选, 筛中, 筛选了, 筛选键们 } from "@/lib/enterprise/handover-filter";

describe("业务线筛选", () => {
  it("数组型的五项不变，业务线不在里面", () => { expect(筛选键们).toEqual(["国家", "省", "市", "区", "级别"]); });
  it("整理筛选：只认三个取值，别的丢掉", () => {
    expect(整理筛选({ 业务线: "内贸" })).toEqual({ 业务线: "内贸" });
    expect(整理筛选({ 业务线: " 未标 ", 省: ["北京"] })).toEqual({ 业务线: "未标", 省: ["北京"] });
    expect(整理筛选({ 业务线: "乱写" })).toBeNull();
    expect(整理筛选({ 业务线: ["内贸"] })).toBeNull();
  });
  it("筛了：只有业务线一项也算筛了", () => { expect(筛选了({ 业务线: "外贸" })).toBe(true); expect(筛选了({})).toBe(false); });
  it("业务线中：内贸 / 外贸 / 未标 / 没选", () => {
    expect(业务线中("内贸", { 业务线: "内贸" })).toBe(true);
    expect(业务线中("外贸", { 业务线: "内贸" })).toBe(false);
    expect(业务线中(null, { 业务线: "未标" })).toBe(true);
    expect(业务线中(undefined, { 业务线: "未标" })).toBe(true);
    expect(业务线中("内贸", { 业务线: "未标" })).toBe(false);
    expect(业务线中(null, { 业务线: "外贸" })).toBe(false);
    expect(业务线中("外贸", {})).toBe(true);
    expect(业务线中(null, null)).toBe(true);
  });
  it("筛中不判业务线：只选业务线时每位都算中；和省一起时省照判", () => {
    expect(筛中({ 省: "北京" }, { 业务线: "外贸" })).toBe(true);
    expect(筛中({ 省: "上海" }, { 业务线: "外贸", 省: ["北京"] })).toBe(false);
  });
});
