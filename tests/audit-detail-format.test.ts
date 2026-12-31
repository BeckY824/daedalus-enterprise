import { dayjs } from "@/lib/utils";
import { describe, it, expect } from "vitest";
import { 明细文字 } from "@/lib/audit-detail";
import { 金额 } from "@/lib/currency";

describe("操作记录明细显示层（11-29）", () => {
  it("对象逐键一行，无花括号 / 引号；金额键按币种格式，别的数值不动", () => {
    const t = 明细文字(JSON.stringify({ 清掉条数: 2, 清掉金额合计: 8000, 币种: "CNY" }));
    expect(t.split("\n")).toEqual(["清掉条数：2", `清掉金额合计：${金额(8000, "CNY")}`]);
    expect(t).not.toMatch(/[{}"]/);
  });
  it("没有币种键保留原数字；USD 用美元", () => {
    expect(明细文字('{"金额":5}')).toBe("金额：5");
    expect(明细文字('{"金额":5,"币种":"USD"}')).toBe(`金额：${金额(5, "USD")}`);
  });
  it("数组用「、」连，嵌套对象内联无花括号，顶层数组一元素一行", () => {
    expect(明细文字('{"字段":["备注","电话"],"范围":{"状态":"进行中","数量":3}}')).toBe("字段：备注、电话\n范围：状态：进行中，数量：3");
    const t = 明细文字('[{"字段":"备注","原值":"旧","新值":"新"}]');
    expect(t).toBe("字段：备注，原值：旧，新值：新");
    expect(t).not.toMatch(/[{}[\]"]/);
  });
  it("AI 建议卡的内部编号不显示；对象、理由照旧", () => {
    expect(明细文字(JSON.stringify({ 对象: "编造公司甲", 理由: "重复建档", 卡: "delete_customer-0-abc" }))).toBe("对象：编造公司甲\n理由：重复建档");
  });
  it("空对象显示「—」；空 / 非法 JSON 不崩，原文照旧", () => {
    expect(明细文字("{}")).toBe("—");
    expect(明细文字(null)).toBe("");
    expect(明细文字("{坏")).toBe("{坏");
    expect(明细文字("纯文字")).toBe("纯文字");
  });
  const cuid = (n: number) => `c${String(n).padStart(24, "0")}`;
  it("长数组：全 cuid 只显示 N 个；其他超 5 个显示前 5 个 + 等 N 个", () => {
    expect(明细文字(JSON.stringify({ 客户: Array.from({ length: 1000 }, (_, i) => cuid(i)) }))).toBe("客户：1000 个");
    expect(明细文字('{"字段":["a","b","c","d","e","f","g"]}')).toBe("字段：a、b、c、d、e 等 7 个");
  });
  it("布尔 是 / 否；空值 —", () => {
    expect(明细文字('{"查重领取":true,"强制":false,"备注":"","x":null}')).toBe("查重领取：是\n强制：否\n备注：—\nx：—");
  });
  it("数组元素是对象只显示 N 条", () => {
    expect(明细文字(JSON.stringify({ 原负责人: [{ id: cuid(1), salesOwnerId: cuid(2) }, { id: cuid(3) }] }))).toBe("原负责人：2 条");
  });
  it("币种行：有金额键隐藏；没有金额键转中文名", () => {
    expect(明细文字('{"amount":5,"currency":"USD"}')).toBe(`金额：${金额(5, "USD")}`);
    expect(明细文字('{"币种":"USD","条数":1}')).toBe("币种：美元\n条数：1");
  });
  it("键名映射；id 结尾的 cuid 键整行隐藏，隐藏后为空显示 —", () => {
    expect(明细文字(JSON.stringify({ signedAt: dayjs("2026-11-01T00:00:00").toISOString(), counted: true, revertTo: "a" }))).toMatch(/^签约时间：2026-11-01\n计入统计：是\n改回到：a$/);
    expect(明细文字(JSON.stringify({ 操作人id: cuid(1), 投入ids: [cuid(2), cuid(3)] }))).toBe("—");
    expect(明细文字(JSON.stringify({ salesOwnerId: "手填" }))).toBe("salesOwnerId：手填");
  });
  it("ISO 时间：零点只留日期，其余到分钟", () => {
    const d = dayjs("2026-11-02T10:30:45").toISOString();
    expect(明细文字(JSON.stringify({ t: d }))).toBe("t：2026-11-02 10:30");
    expect(明细文字(JSON.stringify({ t: dayjs("2026-11-02T00:00:00").toISOString() }))).toBe("t：2026-11-02");
  });
  it("总闸：真实形状输出不含括号 / 引号 / true / false / cuid，且短", () => {
    const raw = JSON.stringify({
      客户: Array.from({ length: 1000 }, (_, i) => cuid(i)),
      原负责人: [{ id: cuid(1), salesOwnerId: cuid(2) }, { id: cuid(3), salesOwnerId: null }, { id: cuid(4), salesOwnerId: cuid(5) }],
      查重领取: true, amount: 8000, currency: "CNY", signedAt: dayjs("2026-11-02T10:30:45").toISOString(), 操作人id: cuid(9),
    });
    const t = 明细文字(raw);
    expect(t).not.toMatch(/[[\]{}"]/);
    expect(t).not.toMatch(/true|false/);
    expect(t).not.toMatch(/c[a-z0-9]{20,}/);
    expect(t.length).toBeLessThan(500);
  });
  it("X³ 卡认写没写成用的几格不显示（T-1559）", () => {
    expect(明细文字(JSON.stringify({ 对象: "编造客户", 卡号: "u-1", 撤: "客:followStatus:X", 删除只是申请: true }))).toBe("对象：编造客户");
  });
});

describe("确认接手交接的明细：渠道名展开看得见（T-1613）", () => {
  it("写着渠道名、主渠道名的列出名字（照存着的打码样子）；旧记录没有就不出这两行", () => {
    const 旧 = { 渠道: 1, 渠道清单: ["c000000000000000000000001"] };
    const t = 明细文字(JSON.stringify({ ...旧, 渠道名: ["甲渠道 138****0000"], 主渠道名: ["乙主渠道"] }));
    expect(t).toContain("渠道名：甲渠道 138****0000");
    expect(t).toContain("主渠道名：乙主渠道");
    expect(明细文字(JSON.stringify(旧))).not.toContain("渠道名");
  });
});
