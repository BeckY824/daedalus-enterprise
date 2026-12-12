/**
 * 只读创建人（E-846）打开自己建、已分给销售的客户：客户页传给浏览器的项目行（page.tsx 的 项目们）不带任何金额和币种。
 * 界面不显示不等于数据里没有（RSC payload）。预计成交金额、合同金额各带币种一起清；非只读创建人原样。
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { 清创建人只读金额 } from "@/app/(app)/customers/[id]/project-zone";

const 行 = { id: "p1", name: "项目", amount: 987654, currency: "USD", contractAmount: 123457, contractCurrency: "EUR" };

describe("清创建人只读金额", () => {
  it("只读创建人：预计成交金额、合同金额和各自币种全清", () => {
    const [r] = 清创建人只读金额([行], true)!;
    expect(r.amount).toBe(0);
    expect(r.currency).toBe("");
    expect(r.contractAmount).toBeNull();
    expect(r.contractCurrency).toBeNull();
    expect(r.id).toBe("p1");
    expect(JSON.stringify(r)).not.toMatch(/987654|123457|USD|EUR/);
  });
  it("不是只读创建人：原样；null 原样", () => {
    expect(清创建人只读金额([行], false)![0]).toEqual(行);
    expect(清创建人只读金额(null, true)).toBeNull();
  });
  it("结算开着多带的结算金额、币种、状态也不留：整行序列化后找不到尾号", () => {
    const 带结算 = { ...行, settleAmount: 555551, settleCurrency: "JPY", settleStatus: "已确认" };
    const [r] = 清创建人只读金额([带结算], true)! as Record<string, unknown>[];
    expect(JSON.stringify(r)).not.toMatch(/555551|JPY|已确认/);
  });
});

describe("客户页接线", () => {
  it("page.tsx 传给客户详情的 项目们 过 清创建人只读金额，不再裸传", () => {
    const src = readFileSync("src/app/(app)/customers/[id]/page.tsx", "utf8");
    expect(src).toMatch(/项目们=\{清创建人只读金额\(项目们, 仅创建\)\}/);
    expect(src).not.toMatch(/项目们=\{项目们\}/);
  });
});
