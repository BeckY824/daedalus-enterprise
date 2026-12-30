/**
 * 发票识别规则收口（白名单）：只有写法完全认得的才取，别的一律给空。
 * 每条是审查给的一个反例；认错比认不出严重。公司名、号码全是编的，不写近期日期。
 */
import { describe, expect, it, beforeAll } from "vitest";
import { 认字段, 像有两张票 } from "@/packs/finance/lib/invoice-ocr/fields";
import { 成行, type 文字块 } from "@/lib/file-ocr/blocks";
import { 备好解析线程, 文字层PDF } from "./helpers/invoice-pdf-worker";
import { 开PDF } from "@/lib/file-ocr/pdf";

const 号 = (...行: string[]) => 认字段(行).发票号码;
const 额 = (...行: string[]) => 认字段(行).金额;
const 币 = (...行: string[]) => 认字段(行).币种;
const N20 = "12345678901234567890";
const M20 = "09876543210987654321";

describe("1 号码：只认标签正好是 发票号码 / 发票号", () => {
  it("红冲 / 蓝字 / 数电 在前、正经的发票号码在后：取后者", () => {
    expect(号(`红冲蓝字数电发票号码：${M20}`, `发票号码：${N20}`)).toBe(N20);
  });
  it("只有 红冲 / 原数电 / 对应正数 的号码：给空", () => {
    expect(号(`红冲蓝字数电发票号码：${M20}`)).toBeNull();
    expect(号(`原数电发票号码：${M20}`)).toBeNull();
    expect(号(`对应正数发票号码：${M20}`)).toBeNull();
    expect(号(`数电发票号码：${M20}`)).toBeNull();
  });
  it("20 位被换行 / 连字符断成 8+12：给空", () => {
    expect(号("发票号码：12345678", "901234567890")).toBeNull();
    expect(号("发票号码：12345678-901234567890")).toBeNull();
    expect(号("发票号码：12345678 -901234567890")).toBeNull();
  });
  it("20 位数旁写 银行账户 / 帐号 / 卡号 / 交易流水号 / 运单号，或标签在上一行：给空", () => {
    for (const 标 of ["银行账户", "帐号", "卡号", "交易流水号", "运单号"]) expect(号(`${标}：${N20}`)).toBeNull();
    expect(号("发票号码：", N20)).toBeNull();
    expect(号(`发票号码`, `${N20}`)).toBeNull();
    expect(号(N20)).toBeNull();
  });
  it("英文号码：标签下一行是日期 / 值是日期：给空", () => {
    expect(号("Invoice No.:", "2023-03-08")).toBeNull();
    expect(号("Invoice No.: 2023-03-08")).toBeNull();
    expect(号("Invoice Number: 08/03/2023")).toBeNull();
    expect(号("Invoice No.: ABCDEFG")).toBeNull();
  });
  it("Order / Contract / PO / 合同 的号不算，也不抢在正经英文发票号前", () => {
    expect(号("Order No. 12345678")).toBeNull();
    expect(号("Contract No 12345678")).toBeNull();
    expect(号("PO No. 12345678")).toBeNull();
    expect(号("合同 No. 12345678")).toBeNull();
    expect(号("Order No. 12345678", "Contract No 87654321", "Invoice No. INV-2023-77")).toBe("INV-2023-77");
  });
  it("没有标签的「No 12345678」、全文唯一 20 位：都不取", () => {
    expect(号("No 12345678")).toBeNull();
    expect(号(`校验码 1 ${N20}`)).toBeNull();
  });
  it("正规写法照常取", () => {
    expect(号(`发票号码：${N20}`)).toBe(N20);
    expect(号("发票号码：12345678 开票日期：2019年03月08日")).toBe("12345678");
    expect(号("发票号：12345678")).toBe("12345678");
    expect(号("Invoice No.: INV-2023-77")).toBe("INV-2023-77");
  });
  it("像有两张票只按认得的号码判", () => {
    expect(像有两张票([`发票号码：${N20}`, `红冲蓝字数电发票号码：${M20}`])).toBe(false);
    expect(像有两张票([`发票号码：${N20}`, `Order No. 12345678`])).toBe(false);
    expect(像有两张票([`发票号码：${N20}`, `发票号码：${M20}`])).toBe(true);
  });
});

describe("3 金额：数字格式和值后面只认正规写法", () => {
  it("（小写）下一行 ¥6.00、再下一行 ¥106.00：给空", () => {
    expect(额("价税合计（大写）壹佰零陆元整 （小写）", "¥6.00", "¥106.00")).toBeNull();
  });
  it("价税合计 税额 ¥6.00 合计 106.00：给空", () => {
    expect(额("价税合计 税额 ¥6.00 合计 106.00")).toBeNull();
  });
  it("价税合计（不含税金额 ¥100.00）106.00：给空", () => {
    expect(额("价税合计（不含税金额 ¥100.00）106.00")).toBeNull();
    expect(额("价税合计（小写）¥100.00 不含税")).toBeNull();
  });
  it("数字写法不正规：给空", () => {
    for (const v of ["¥106,00", "¥1'000.00", "¥1O6.00", "¥1.000.00", "¥1,00.00", "¥1,0000.00", "¥,106.00", "¥106.", "¥106.000"]) expect(额(`价税合计（小写）${v}`), v).toBeNull();
  });
  it("值后面不是 空白 / 行尾 / 元 / 圆 / 右括号：给空", () => {
    for (const 后 of ["万元", "-", "CR", "%", "整数", "美元", "元元"]) expect(额(`价税合计（小写）¥106.00${后}`), 后).toBeNull();
    expect(额("价税合计（小写）¥70.00 CR")).toBeNull();
  });
  it("命中行有 税额 / 不含税 / excl / before tax / net：给空", () => {
    expect(额("价税合计（小写）¥106.00 税额")).toBeNull();
    expect(额("Total Amount 100.00 excl. tax")).toBeNull();
    expect(额("Total Amount 100.00 before tax")).toBeNull();
    expect(额("Total Amount 100.00 net")).toBeNull();
  });
  it("英文 Past Due / Previous / Subtotal 不算", () => {
    expect(额("Past Due 50.00")).toBeNull();
    expect(额("Past Due Amount Due 50.00")).toBeNull();
    expect(额("Total Past Due 50.00")).toBeNull();
    expect(额("Previous Total Due 50.00")).toBeNull();
    expect(额("Subtotal Total Amount 50.00")).toBeNull();
  });
  it("Total 后出现 Incl / 另一个总计且数不同：给空", () => {
    expect(额("Total Amount 100.00 excl. tax", "Total incl. tax 106.00")).toBeNull();
    expect(额("Total Amount 100.00", "Total incl. tax 106.00")).toBeNull();
    expect(额("Grand Total 100.00", "Total Due 106.00")).toBeNull();
    expect(额("Grand Total 106.00", "Total Due 106.00")).toBe(106);
  });
  it("正规写法照常取", () => {
    expect(额("价税合计（大写）壹佰零陆元整 （小写）¥106.00")).toBe(106);
    expect(额("价税合计（大写）壹仟壹佰零陆元整 （小写）¥1,106.00")).toBe(1106);
    expect(额("价税合计（大写）壹佰零陆元整 （小写）¥106")).toBe(106);
    expect(额("价税合计（大写）壹佰零陆元整 （小写）¥106.00元")).toBe(106);
    expect(额("价税合计（大写）壹佰零陆元整 （小写）", "¥106.00")).toBe(106);
    expect(额("价税合计（小写）（¥106.00）")).toBe(106);
    expect(额("Total Amount USD 1,106.00")).toBe(1106);
  });
});

describe("4 币种：金额行有 ¥ 以外的币符又没写币种代码：给空", () => {
  it("Amount Due $100.00 同页有 发票号码 / 税额：给空，不落到 CNY", () => {
    expect(币("Amount Due $100.00", "发票号码：12345678")).toBeNull();
    expect(币("Amount Due $100.00", "税额 ¥6.00")).toBeNull();
    expect(币("发票号码：12345678", "价税合计（小写）$106.00")).toBeNull();
  });
  it("€ / £ 没写代码：给空；写了代码：认", () => {
    expect(币("Total Amount €100.00", "发票号码：12345678")).toBeNull();
    expect(币("Total Amount £100.00", "税额 ¥6.00")).toBeNull();
    expect(币("Amount Due USD 100.00", "发票号码：12345678")).toBe("USD");
    expect(币("Amount Due US$100.00")).toBe("USD");
  });
  it("¥ 的税票照常 CNY", () => {
    expect(币("发票号码：12345678", "价税合计（小写）¥106.00")).toBe("CNY");
  });
});

describe("2 购方：竖排标签（购 / 买 / 方 / 信 / 息 一字一块）走真解析线程的文字层 PDF", () => {
  beforeAll(async () => { await 备好解析线程(); }, 60_000);
  const 买字 = ["购", "买", "方", "信", "息"];
  const 销字 = ["销", "售", "方", "信", "息"];
  async function 取(项们: Parameters<typeof 文字层PDF>[0]): Promise<文字块[]> {
    const f = await 开PDF(文字层PDF(项们));
    try { return await f.取字(); } finally { f.关(); }
  }
  // 版面：左边竖排「购买方信息」(x=30)，名称在 x=60；中间竖排「销售方信息」(x=330)，名称在 x=360。五行，名称放第 k 行
  const 版 = (行: number, 买名: string | null, 销名: string | null) => {
    const 出: Parameters<typeof 文字层PDF>[0] = [{ text: "发票号码：12345678", x: 60, y: 40 }];
    买字.forEach((c, i) => 出.push({ text: c, x: 30, y: 100 + i * 20 }));
    销字.forEach((c, i) => 出.push({ text: c, x: 330, y: 100 + i * 20 }));
    if (买名) 出.push({ text: `名称：${买名}`, x: 60, y: 100 + 行 * 20 });
    if (销名) 出.push({ text: `名称：${销名}`, x: 360, y: 100 + 行 * 20 });
    return 出;
  };
  for (let 行 = 0; 行 < 5; 行++) {
    it(`名称放在第 ${行 + 1} 行：购方名不带 购买方信息 / 销售方信息 的字`, async () => {
      const 块们 = await 取(版(行, "甲方示例公司", "乙方示例公司"));
      const f = 认字段(成行(块们), 块们);
      expect(f.购方名).toBe("甲方示例公司");
      expect(f.发票号码).toBe("12345678");
    }, 20_000);
    it(`名称放在第 ${行 + 1} 行：购方缺失给空、不取销方`, async () => {
      const 块们 = await 取(版(行, null, "乙方示例公司"));
      expect(认字段(成行(块们), 块们).购方名).toBeNull();
    }, 20_000);
  }
  it("销方名在左、购方名在右（版面反）：竖排标签说了算", async () => {
    const 出: Parameters<typeof 文字层PDF>[0] = [];
    销字.forEach((c, i) => 出.push({ text: c, x: 30, y: 100 + i * 20 }));
    买字.forEach((c, i) => 出.push({ text: c, x: 330, y: 100 + i * 20 }));
    出.push({ text: "名称：乙方示例公司", x: 60, y: 160 }, { text: "名称：甲方示例公司", x: 360, y: 160 });
    const 块们 = await 取(出);
    expect(认字段(成行(块们), 块们).购方名).toBe("甲方示例公司");
  }, 20_000);
});
