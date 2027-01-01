/**
 * T-1751「保存后回读」：帮手自己的用例，加两个真动作（改客户资料、改项目资料）。固定注入时钟，不写日期。
 */
import { describe, expect, it } from "vitest";
import { 保存后回读, 值一样 } from "./helpers/save-readback";

const 钟 = 1_700_020_000_000;

describe("帮手自己", () => {
  const 交 = { name: "QA甲", remark: "备注", amount: 12.5, at: new Date(钟).toISOString(), note: "" };
  const 库 = { name: "QA甲", remark: "备注", amount: { toNumber: () => 12.5 }, at: new Date(钟), note: null };

  it("全对过，回比了哪些", async () => {
    expect(await 保存后回读(交, async () => 库)).toEqual(["name", "remark", "amount", "at", "note"]);
  });
  it("丢一个字段要红，报字段名", async () => {
    await expect(保存后回读(交, async () => ({ ...库, remark: null }))).rejects.toThrow("对不上 1 项（remark）");
    const { note: _, ...少一列 } = 库;
    await expect(保存后回读(交, async () => 少一列)).rejects.toThrow("（note）");
  });
  it("放过没写理由要红；放过没交的字段要红；写了理由才不比", async () => {
    const 丢了 = async () => ({ ...库, remark: null });
    await expect(保存后回读(交, 丢了, { remark: " " })).rejects.toThrow("没写理由");
    await expect(保存后回读(交, async () => 库, { 别的: "理由" })).rejects.toThrow("提交里没有");
    expect(await 保存后回读(交, 丢了, { remark: "示例理由" })).not.toContain("remark");
  });
  it("读不到记录、一个字段都没比要红", async () => {
    await expect(保存后回读(交, async () => null)).rejects.toThrow("读不到");
    await expect(保存后回读({}, async () => 库)).rejects.toThrow("一个字段都没比");
  });
  it("比法：空值、日期、小数", () => {
    expect([值一样("", null), 值一样(0, null), 值一样(" ", ""), 值一样("1", 1)]).toEqual([true, false, false, false]);
    const 日 = new Date(钟 + 8 * 3600 * 1000).toISOString().slice(0, 10);
    expect([值一样(日, new Date(钟)), 值一样(new Date(钟).toISOString(), new Date(钟 + 1))]).toEqual([true, false]);
    expect([值一样(0.1 + 0.2, 0.3), 值一样(1.01, 1.02)]).toEqual([true, false]);
  });
});
