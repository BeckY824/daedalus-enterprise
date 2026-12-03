import { describe, expect, it } from "vitest";
import { 号码型名打码, 详情展示名, 抬头里的号码型名, 引号里的号码型名 } from "@/lib/pool-phone-mask";
import { 公海名打码 } from "@/lib/enterprise/phone-mask";
import { 客户抬头 } from "@/lib/enterprise/customer-title";

const 原 = "10000000001";
const 码 = "100****0001";

describe("号码型名打码", () => {
  it("空格、横杠、括号、加号去掉后整串是数字才打，留前 3 后 4", () => {
    expect(号码型名打码(原)).toBe(码);
    expect(号码型名打码("100 0000 0001")).toBe(码);
    expect(号码型名打码("(100) 0000-0001")).toBe(码);
    expect(号码型名打码("+86 100 0000 0001")).toBe("861****0001");
    expect(号码型名打码("１０００００００００１")).toBe(码);
  });
  it("不足 7 位、混了字母或汉字、空值，都原样", () => {
    expect(号码型名打码("100000")).toBe("100000");
    expect(号码型名打码("A10000000001")).toBe("A10000000001");
    expect(号码型名打码("张三 10000000001")).toBe("张三 10000000001");
    expect(号码型名打码("海客甲")).toBe("海客甲");
    expect(号码型名打码("")).toBe("");
    expect(号码型名打码(null)).toBeNull();
    expect(号码型名打码(undefined)).toBeUndefined();
  });
  it("7 位也打，两端会叠上中间的星", () => {
    expect(号码型名打码("1000001")).toBe("100****0001");
  });
  it("不在公海原样，在公海才打", () => {
    expect(公海名打码(原, false)).toBe(原);
    expect(公海名打码(原, true)).toBe(码);
    expect(公海名打码("海客甲", true)).toBe("海客甲");
  });
  it("详情标题：公海打码，不在公海原样；抬头里的一段号码也打", () => {
    const c = { id: "c1", name: 原, shortName: null as string | null, customerNo: 12 };
    expect(客户抬头(详情展示名(c, true), null)).toBe(码);
    expect(客户抬头(详情展示名(c, false), null)).toBe(原);
    expect(详情展示名(c, true).name).toBe(码);
    expect(详情展示名(c, false)).toBe(c);
    expect(抬头里的号码型名(`浙江|${原}`)).toBe(`浙江|${码}`);
    expect(抬头里的号码型名("浙江|海客甲")).toBe("浙江|海客甲");
  });
  it("引号里整段是号码才打，外面的字不动", () => {
    expect(引号里的号码型名(`把「${原}」并入「海客甲」`, true)).toBe(`把「${码}」并入「海客甲」`);
    expect(引号里的号码型名(`把「${原}」并入「海客甲」`, false)).toBe(`把「${原}」并入「海客甲」`);
  });
});
