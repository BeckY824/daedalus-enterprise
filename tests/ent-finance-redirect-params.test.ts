import { describe, expect, it } from "vitest";
import { 带通知参数, 客户页项目地址 } from "@/lib/project/customer-detail-href";

/** 财务的链接 /projects/<id>?bj= / ?askId= 跳去客户页项目页签时，参数要跟着过去 */
const 到 = 客户页项目地址("c1", "p1");

describe("项目页转客户页：财务参数", () => {
  it("bj：币种代码带过去", () => {
    expect(带通知参数(到, { bj: "USD" })).toBe(`${到}&bj=USD`);
    expect(带通知参数(到, { bj: "USD,CNY" })).toBe(`${到}&bj=USD,CNY`);
  });
  it("bj：不是币种代码的丢掉、去重、限个数", () => {
    expect(带通知参数(到, { bj: "usd,ZZZ,<x>,USD,USD&a=1" })).toBe(`${到}&bj=USD`);
    expect(带通知参数(到, { bj: "x" })).toBe(到);
    expect(带通知参数(到, { bj: ["USD"] })).toBe(到);
    const 多 = "USD,CNY,EUR,GBP,JPY,HKD,SGD,AUD,CAD,CHF,SEK,NOK";
    expect(带通知参数(到, { bj: 多 }).split("bj=")[1].split(",")).toHaveLength(10);
  });
  it("askId：只认编号格式", () => {
    expect(带通知参数(到, { askId: "cm_abc-123" })).toBe(`${到}&askId=cm_abc-123`);
    for (const 坏 of ["a b", "a&x=1", "a#b", "", "x".repeat(65)]) expect(带通知参数(到, { askId: 坏 })).toBe(到);
    expect(带通知参数(到, { askId: ["a1"] })).toBe(到);
  });
  it("card：只认登记过的几张卡", () => {
    for (const 卡 of ["project-price", "project-shipment"]) expect(带通知参数(到, { card: 卡 })).toBe(`${到}&card=${卡}`);
    for (const 坏 of ["x", "project-payments-fold", "", "project-price&a=1"]) expect(带通知参数(到, { card: 坏 })).toBe(到);
    expect(带通知参数(到, { card: ["project-price"] })).toBe(到);
  });
  it("focus：只认 next、plan:<编号>，锚点在后（T-1117）", () => {
    for (const 位 of ["next", "plan:abc_1-2"]) expect(带通知参数(到, { focus: 位 })).toBe(`${到}&focus=${位}`);
    for (const 坏 of ["x", "plan:", "next&a=1", "plan:a#b", `plan:${"a".repeat(65)}`]) expect(带通知参数(到, { focus: 坏 })).toBe(到);
    expect(带通知参数(到, { focus: ["next"] })).toBe(到);
    expect(带通知参数(`${到}#project-price`, { focus: "next" })).toBe(`${到}&focus=next#project-price`);
  });
  it("锚点留在最后，别的参数照丢", () => {
    expect(带通知参数(`${到}#project-price`, { bj: "USD", other: "1" } as never)).toBe(`${到}&bj=USD#project-price`);
  });
});

it("财务待办每一种「打开」用到的落点，转到客户页都带得过去；不认识的照丢", async () => {
  const { readFileSync } = await import("node:fs");
  const 名们 = [...new Set([...readFileSync("src/lib/project/finance-board/board-todo.ts", "utf8").matchAll(/\.\.\.头\([^()]*, (\S+落点)\)/g)].map((m) => m[1]))];
  const 值: Record<string, string> = { ...(await import("@/lib/project/proof-card")), ...(await import("@/lib/project/contract-card")), ...(await import("@/lib/project/finance-board/states")) } as never;
  expect(名们.sort()).toEqual(["到账落点", "发货卡落点", "变更卡落点", "退款卡落点", "金额总览落点"].sort());
  for (const 名 of 名们) expect(带通知参数("/customers/c?project=p", { card: 值[名] }), 名).toBe(`/customers/c?project=p&card=${值[名]}`);
  expect(带通知参数("/customers/c?project=p", { card: "别的" })).toBe("/customers/c?project=p");
});
