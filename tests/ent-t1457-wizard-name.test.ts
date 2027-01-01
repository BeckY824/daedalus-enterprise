import { describe, it, expect } from "vitest";
import { 跟名, 撤跟名, 跟名写稿, 待补全名, 重跟 } from "@/app/(app)/projects/new/wizard-name";
import type { 稿 } from "@/app/(app)/projects/new/wizard-draft-type";
import { 项目名上限 } from "@/lib/project-core/wizard";

const 造 = (客: string, 项: string) => ({ 客户: { name: 客 }, 项目: { name: 项 } }) as unknown as 稿;
const 打 = (o: 稿, 客: string) => 跟名(o, { ...o, 客户: { ...o.客户, name: 客 } });

describe("T-1457 项目名跟客户名", () => {
  it("没碰过项目名：一路跟", () => {
    expect(打(打(造("", ""), "编"), "编造公司").项目.name).toBe("编造公司");
  });
  it("人改过不动，清空后下一次改名重新跟", () => {
    const 改过 = 造("编造公司", "二期扩建");
    expect(打(改过, "编造公司甲").项目.name).toBe("二期扩建");
    expect(打(造("编造公司", ""), "编造公司甲").项目.name).toBe("编造公司甲");
  });
  it("超上限截短，截过的继续算在跟", () => {
    const 长 = "编".repeat(项目名上限 + 5);
    const 一 = 打(造("", ""), 长);
    expect(一.项目.name).toHaveLength(项目名上限);
    expect(打(一, "编造公司").项目.name).toBe("编造公司");
  });
  it("存过草稿的两种状态靠现值认得出", () => {
    expect(打(JSON.parse(JSON.stringify(造("甲公司", "甲公司"))), "乙公司").项目.name).toBe("乙公司");
    expect(打(JSON.parse(JSON.stringify(造("甲公司", "自定名"))), "乙公司").项目.name).toBe("自定名");
  });
  it("同一步自己定了项目名的（重来、带老客户名）不盖", () => {
    expect(跟名(造("甲公司", "甲公司"), 造("", "老客户名")).项目.name).toBe("老客户名");
  });
  it("挑老客户：跟出来的清掉，人改过的留", () => {
    expect(撤跟名(造("编", "编")).项目.name).toBe("");
    expect(撤跟名(造("编", "二期扩建")).项目.name).toBe("二期扩建");
  });
  it("写稿包装：函数式和整份两种写法都跟", () => {
    let s = 造("", "");
    const 写 = 跟名写稿((f) => { s = f(s); }, true);
    写((o) => ({ ...o, 客户: { ...o.客户, name: "编造公司" } }));
    expect(s.项目.name).toBe("编造公司");
    写(造("", ""));
    expect(s.项目.name).toBe("");
  });
});

describe("T-1457 暂时不知道", () => {
  const 址 = (o: ReturnType<typeof 造>, 省: string | null, 市: string | null) => ({ ...o, 客户: { ...o.客户, 地址: { addrCountry: null, addrProvince: 省, addrCity: 市 } } });
  it("占位名带省市；直辖市不重复", () => {
    expect(待补全名(undefined)).toBe("名称待补");
    expect(待补全名({ addrCountry: null, addrProvince: "广东省", addrCity: "广州市" })).toBe("名称待补 广东广州");
    expect(待补全名({ addrCountry: null, addrProvince: "北京", addrCity: "北京市" })).toBe("名称待补 北京");
  });
  it("后选省市跟着补，项目名同步；人改过就不动；重跟补回项目名", () => {
    let s = 造("名称待补", "名称待补");
    const 写 = 跟名写稿((f) => { s = f(s); }, true);
    写((o) => 址(o, "广东省", "广州市"));
    expect([s.客户.name, s.项目.name]).toEqual(["名称待补 广东广州", "名称待补 广东广州"]);
    写((o) => ({ ...o, 客户: { ...o.客户, name: "编造公司" } }));
    写((o) => 址(o, "浙江省", "杭州市"));
    expect([s.客户.name, s.项目.name]).toEqual(["编造公司", "编造公司"]);
    expect(重跟(造("编造公司", "")).项目.name).toBe("编造公司");
    expect(重跟(造("编造公司", "二期")).项目.name).toBe("二期");
  });
});
