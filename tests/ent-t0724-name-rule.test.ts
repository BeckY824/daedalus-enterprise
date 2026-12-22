/**
 * T-0724 客户名称三档判定（纯函数）+ 前端「看着像人名」问一次再存。口径：E-1516 第二节、E-1540 第 7 题。名字全是编的。
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const 框 = vi.hoisted(() => ({ 答: [] as boolean[], 问过: [] as string[] }));
vi.mock("@/components/dialog-host", () => ({
  问后果: async (p: { 后果: { 话: string }[]; 是: string; 否: string }) => { 框.问过.push(`${p.后果[0].话}|${p.是}|${p.否}`); return 框.答.shift() ?? false; },
}));

import { 判客户名, 核客户名, 确认过, 是待补名 } from "@/lib/enterprise/customer-name-rule";
import { 问单位名再存 } from "@/components/unit-name-confirm";

const 档 = (名: string, 联系人名们: string[] = []) => 判客户名({ 名, 联系人名们 }).档;

describe("三档（输入 → 期望）", () => {
  it.each(["巩测总", "巩总", "巩厂长", "巩测店长", "欧阳测女士", "欧阳总", "老巩总", "小佘姐", "巩工", "佘老师", "巩董事长", "巩总经理", "Mr Testman", "Dr.Testman", "miss testman", "　巩测总\u200b"])("拦：%s", (名) => {
    expect(档(名), 名).toBe("拦");
  });
  it.each(["测试市某某办公室佘测总", "测测总", "赵测试", "金海湾", "欧阳测试", "Zorv Testman", "Zorv Ab Testman", "赵测试｜测试国", "赵测试|测试国", "巩总｜测试国", "巩行", "佘园"])("提醒：%s", (名) => {
    expect(档(名), 名).toBe("提醒");
  });
  it.each([
    "赵测试个体户", "测试市某某局", "金海湾影城", "Testman Cinemas LLC", "Mr Testman Ltd", "Zorvex", "测", "测试市 星光招牌", "名称待补", "名称待补 测试市", "", "  ",
    "赵测试 13800000001", "测试市星光馆", "巩氏店", "Testman Universities", "木工", "Mr", "zorv testman",
  ])("放行：%s", (名) => {
    expect(档(名), 名).toBe("放行");
  });
  it("单字「行、园、馆…」只在末尾、全名至少 4 个汉字才算单位（3 个 / 4 个两侧）", () => {
    expect(档("巩测园")).toBe("提醒");
    expect(档("巩测试园")).toBe("放行");
  });
  it("和联系人姓名一模一样：去空白、全半角、大小写后比；带单位字样的照放行", () => {
    expect(判客户名({ 名: "赵测试", 联系人名们: ["赵 测试"] })).toMatchObject({ 档: "拦", 因: "和联系人同名", 话: expect.stringMatching(/改成单位名称.*联系人姓名改成真人姓名或留空/) });
    expect(档("Zorvex", ["ＺＯＲＶＥＸ"])).toBe("拦");
    expect(档("测", ["测"])).toBe("拦");
    expect(档("金海湾影城", ["金海湾影城"])).toBe("放行");
    expect(档("Zorvex", ["", "Other"])).toBe("放行");
  });
  it.each(["巩总 13800000001", "巩测总13800000001", "巩总(测试市)", "巩总（微信加的）", "巩总 杭州", "巩总浙江杭州", "巩总 墨西哥", "老巩总-测试市 13800000001", "巩工 13800000001", "巩 总 电话13800000001"])("称呼后面只跟号码 / 地名 / 括号备注 = 提醒：%s", (名) => {
    expect(判客户名({ 名 }), 名).toMatchObject({ 档: "提醒", 因: "称呼带备注" });
  });
  it.each(["巩总 投影咨询", "巩总 测试市 投影咨询", "巩总公司 13800000001", "测试市 13800000001"])("后面还有别的字、本来就是单位的照放行：%s", (名) => {
    expect(档(名), 名).toBe("放行");
  });
  it.each(["巩 总", "巩测　总", "巩 测 总", "欧阳 女士", "巩 工"])("称呼中间带空格照样拦：%s", (名) => {
    expect(判客户名({ 名 }), 名).toMatchObject({ 档: "拦", 因: "称呼" });
  });
  it.each(["ZORV TESTMAN", "ZORV AB TESTMAN", "Zorv·Testman", "Zorv.Testman", "ZORV.TESTMAN", "Z. Testman", "佐夫·测试曼", "ZORV TESTMAN|测试国"])("英文人名全大写、带间隔点 = 提醒：%s", (名) => {
    expect(档(名), 名).toBe("提醒");
  });
  it.each(["ZORVEX", "ZORV TESTMAN LTD", "ZORV TESTMAN CO.", "ZORV INC", "ZORV TESTMAN GMBH", "ZORV AG", "ZORV LED", "zorv.testman", "Z.T.M", "Zorvex.com", "ZORV TESTMAN SHOP"])("公司缩写、单个词、全小写不提醒：%s", (名) => {
    expect(档(名), 名).toBe("放行");
  });
  it("国名以「哥」结尾的不当称呼；人名照旧", () => {
    for (const 名 of ["测试展会墨西哥", "测试展会 摩洛哥", "测试展会|墨西哥", "石墨西哥"]) expect(档(名), 名).toBe("放行");
    expect(档("赵测试|墨西哥")).toBe("提醒");
    expect(档("巩测哥")).toBe("拦");
    expect(档("测试展会巩哥")).toBe("提醒");
  });
  it("英文尊称开头带店铺 / 公司类词 = 提醒，确认能存；没有的照拦", () => {
    for (const 名 of ["Mr Testman Shop", "Mr.Testman Bar", "Dr. Testman Store"]) {
      expect(档(名), 名).toBe("提醒");
      expect(核客户名(名, [], 名), 名).toBeNull();
    }
    expect(档("Mr Barman")).toBe("拦");
  });
  it("和联系人同名但带单位词 = 提醒；原来就算单位字样的照放行；没有单位词的照拦", () => {
    for (const 名 of ["测某装饰工程", "测某影视", "Zorvex Shop"]) expect(档(名, [名]), 名).toBe("提醒");
    for (const 名 of ["测某公司", "测某厂", "测某店", "测某集团", "测某学校"]) expect(档(名, [名]), 名).toBe("放行");
    for (const 名 of ["巩建设", "测工程师"]) expect(档(名, [名]), 名).toBe("拦");
  });
  it("待补名只认开头", () => {
    expect(是待补名("名称待补")).toBe(true);
    expect(是待补名("某某名称待补")).toBe(false);
  });
});

describe("确认：只认同一个名字，过不了拦", () => {
  it("提醒档带对名字放行，换名 / 形状不对的不放行；拦档带了也不放行", () => {
    expect(核客户名("金海湾", [])).toMatchObject({ ok: false, 名称确认: "金海湾" });
    expect(核客户名("金海湾", [], "金海湾")).toBeNull();
    expect(核客户名("金海湾", [], ["别的", "金海湾"])).toBeNull();
    expect(核客户名("金海岸", [], "金海湾")).toMatchObject({ 名称确认: "金海岸" });
    for (const 坏 of [true, 1, {}, [true], null]) expect(确认过("金海湾", 坏), String(坏)).toBe(false);
    const 拦 = 核客户名("巩测总", [], "巩测总");
    expect(拦).toMatchObject({ ok: false });
    expect(拦).not.toHaveProperty("名称确认");
  });
});

describe("前端：问一次再存", () => {
  beforeEach(() => { 框.答 = []; 框.问过 = []; });
  it("点「这是单位名称，保存」带着名字再交；名称、简称都要确认的逐个问、一起带上", async () => {
    框.答 = [true, true];
    const 交: unknown[] = [];
    const r = await 问单位名再存(async (确认?: string[]) => { 交.push(确认); return 核客户名("金海湾", [], 确认) ?? 核客户名("金湾", [], 确认) ?? { ok: true as const }; });
    expect(r).toEqual({ ok: true });
    expect(交).toEqual([undefined, ["金海湾"], ["金海湾", "金湾"]]);
    expect(框.问过[0]).toBe("「金海湾」看着像人名或带了联系人称呼。客户名称请写单位。|这是单位名称，保存|返回修改");
  });
  it("点「返回修改」不再交，把服务端那句交回去；拦的、别的错不问", async () => {
    框.答 = [false];
    let 次 = 0;
    expect(await 问单位名再存(async (确认?: string[]) => { 次++; return 核客户名("金海湾", [], 确认) ?? { ok: true as const }; })).toMatchObject({ ok: false, 名称确认: "金海湾" });
    expect(次).toBe(1);
    await 问单位名再存(async (确认?: string[]) => 核客户名("巩测总", [], 确认) ?? { ok: true as const });
    expect(框.问过).toHaveLength(1);
  });
});
