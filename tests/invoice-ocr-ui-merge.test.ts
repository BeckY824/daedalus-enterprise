import { describe, expect, it } from "vitest";
import { 认出的值, 填进去, 清上次, 认出说明, 失败话, 摆着的格, type 草稿格 } from "@/lib/invoice-ocr/ui-merge";
import { 空字段 } from "@/lib/invoice-ocr/fields";

const 币 = (c: string) => ["CNY", "USD"].includes(c);
const 空 = (): 草稿格 => ({ 号: "", 数: null, 币: "CNY", 日: null });
const 字段 = (x: object = {}) => ({ ...空字段(), 发票号码: "24000000000000000001", 金额: 123.456, 币种: "USD", 开票日期: "2001-02-03", ...x });

describe("发票识别合并规矩", () => {
  it("认出的值：金额取两位、币种要在币种表里、日期要合法、口径 ① 不给金额", () => {
    expect(认出的值(字段(), true, 币)).toEqual({ 号: "24000000000000000001", 数: 123.46, 币: "USD", 日: "2001-02-03" });
    expect(认出的值(字段({ 币种: "XYZ", 开票日期: "2001-13-40", 金额: -1 }), true, 币)).toEqual({ 号: "24000000000000000001" });
    expect(认出的值(字段(), false, 币).数).toBeUndefined();
  });
  it("只填空着的格子：财务已填的不覆盖；动过的（含清空）不填", () => {
    const r = 填进去({ ...空(), 号: "手填号" }, 认出的值(字段(), true, 币), new Set(["号"]));
    expect(r.草稿.号).toBe("手填号");
    expect(r.填了.sort()).toEqual(["币", "数", "日"].sort());
    const 清空过 = 填进去(空(), 认出的值(字段(), true, 币), new Set(["日", "币"]));
    expect(清空过.草稿.日).toBeNull();
    expect(清空过.草稿.币).toBe("CNY");
    expect(清空过.填了.sort()).toEqual(["号", "数"].sort());
  });
  it("币种没有「空」：没动过就按识别的来", () => {
    expect(填进去(空(), { 币: "USD" }, new Set()).草稿.币).toBe("USD");
  });
  it("换文件：系统填的清掉，币种回默认", () => {
    const 填了 = 填进去(空(), 认出的值(字段(), true, 币), new Set()).草稿;
    expect(清上次(填了, new Set(["号", "数", "币", "日"]), "CNY")).toEqual(空());
    expect(清上次(填了, new Set(["号"]), "CNY")).toEqual({ ...填了, 号: "" });
  });
  it("上方那一句", () => {
    expect(认出说明([], 摆着的格(true))).toBe("没认出来，请手动填写");
    expect(认出说明(["号", "币"], 摆着的格(true))).toBe("认出了 2 样：发票号码、币种；没认出：发票金额、开票日期，请手填");
    expect(认出说明(["号", "币", "日"], 摆着的格(false))).toBe("认出了 3 样：发票号码、币种、开票日期，请逐格核对");
  });
  it("各种失败都有话", () => {
    for (const s of [403, 413, 415, 429, "断网", "超时", 500] as const) expect(失败话(s)).toMatch(/手动填写/);
  });
});
