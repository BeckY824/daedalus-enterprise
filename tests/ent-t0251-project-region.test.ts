/**
 * T-0251（12-11）：新建客户同时建项目 —— 项目所在地继承客户国家；右栏「区域 · 摘要」不重复拼接。
 * 钉的是：项目地址尾 去掉和区域同名的段（国外「印度 · 印度」、国内直辖市）；所在地继承客户 只在项目四格全空时抄、项目填了不动、客户全空不动
 */
import { describe, it, expect } from "vitest";
import { 项目地址尾, 所在地继承客户 } from "@/lib/project/profile-rules";

describe("项目地址尾", () => {
  it("国外：区域 = 国家，摘要 = 国家 + 城市，国家不再重复", () => {
    expect(项目地址尾("印度", "印度", null)).toBe("");
    expect(项目地址尾("印度 孟买", "印度", null)).toBe("孟买");
  });
  it("国内直辖市：区域 = 北京市，摘要里同名段去掉，再接详细地址", () => {
    expect(项目地址尾("北京市 朝阳区", "北京市", "某路 1 号")).toBe("朝阳区 某路 1 号");
  });
  it("没有区域时摘要原样、详细地址照接", () => {
    expect(项目地址尾("广东省 深圳市", "", "  ")).toBe("广东省 深圳市");
    expect(项目地址尾("", "", "某路")).toBe("某路");
  });
});

describe("所在地继承客户", () => {
  const 空 = { addrCountry: null, addrProvince: null, addrCity: null, addrDistrict: null, location: null };
  it("项目四格全空、客户填了国家：抄国家 / 省 / 市，详细地址不动", () => {
    const r = 所在地继承客户({ ...空, location: "某路" }, { addrCountry: "印度", addrProvince: null, addrCity: "孟买" });
    expect(r).toMatchObject({ addrCountry: "印度", addrCity: "孟买", location: "某路" });
  });
  it("项目所在地是 null 也能继承", () => {
    expect(所在地继承客户(null, { addrCountry: "印度" })).toMatchObject({ addrCountry: "印度" });
  });
  it("项目自己填了任何一格：不动", () => {
    const 项目 = { ...空, addrCity: "迪拜" };
    expect(所在地继承客户(项目, { addrCountry: "印度" })).toBe(项目);
  });
  it("客户地址全空：不动", () => {
    expect(所在地继承客户(空, { addrCountry: " ", addrCity: null })).toBe(空);
    expect(所在地继承客户(null, null)).toBeNull();
  });
});
