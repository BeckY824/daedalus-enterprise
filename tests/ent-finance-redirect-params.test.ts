import { describe, expect, it } from "vitest";
import { 带通知参数 } from "@/lib/project/customer-detail-href"; import { 客户页项目地址 } from "@/lib/biz-core/customer-detail-link";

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
    for (const 坏 of ["x", "project-attachments-fold", "", "project-price&a=1"]) expect(带通知参数(到, { card: 坏 })).toBe(到);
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

it("财务消息带的落点（到卡）转到客户页都带得过去（T-1549）", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const 目 = "src/packs/finance/lib/board/";
  const 名们 = [...new Set(readdirSync(目).filter((n) => n.endsWith(".ts")).flatMap((n) => [...readFileSync(目 + n, "utf8").matchAll(/到卡\([^,]+, (\S+落点)\)/g)].map((m) => m[1])))];
  const 值: Record<string, string> = { ...(await import("@/lib/biz-core/proof-card")), ...(await import("@/lib/project/contract-card")), ...(await import("@/lib/project/finance-board/states")) } as never;
  expect(名们.sort()).toEqual(["发货卡落点", "发票卡落点", "变更卡落点", "开票申请落点", "退款卡落点", "金额总览落点", "回款落点", "合同补充落点", "交付落点", "提成落点", "付款阶段落点"].sort());
  for (const 名 of 名们) expect(带通知参数("/customers/c?project=p", { card: 值[名] }), 名).toBe(`/customers/c?project=p&card=${值[名]}`);
});

it("教练点评的消息（T-1566）：转到客户页也带得过去", async () => {
  const { 到卡, 点评落点 } = await import("@/lib/biz-core/proof-card");
  expect(到卡("p", 点评落点)).toBe("/projects/p?card=coach-topics#coach-topics");
  expect(带通知参数("/customers/c?project=p", { card: 点评落点 })).toBe("/customers/c?project=p&card=coach-topics");
});

it("财务待办每一种「打开」用到的落点，转到客户页都带得过去；不认识的照丢", async () => {
  const { readFileSync } = await import("node:fs");
  const 名们 = [...new Set([...readFileSync("src/packs/finance/lib/board/board-todo.ts", "utf8").matchAll(/\.\.\.头\([^()]*, (\S+落点)\)/g)].map((m) => m[1]))];
  const 值: Record<string, string> = { ...(await import("@/lib/biz-core/proof-card")), ...(await import("@/lib/project/contract-card")), ...(await import("@/lib/project/finance-board/states")) } as never;
  expect(名们.sort()).toEqual(["到账落点", "发货卡落点", "变更卡落点", "退款卡落点", "金额总览落点"].sort());
  for (const 名 of 名们) expect(带通知参数("/customers/c?project=p", { card: 值[名] }), 名).toBe(`/customers/c?project=p&card=${值[名]}`);
  expect(带通知参数("/customers/c?project=p", { card: "别的" })).toBe("/customers/c?project=p");
});

it("首页待回复「去联系」的沟通卡落点：项目页转客户页后还在（T-1564）", async () => {
  const { 到卡, 沟通卡落点 } = await import("@/lib/biz-core/proof-card");
  expect(到卡("p", "project-follow")).toBe("/projects/p?card=project-follow#project-follow");
  expect(带通知参数("/customers/c?project=p", { card: 沟通卡落点 ?? "project-follow" })).toBe("/customers/c?project=p&card=project-follow");
});

it("要人办事的消息带的落点（T-1589）：转到客户页都带得过去", async () => {
  const c = await import("@/lib/biz-core/proof-card");
  for (const 落 of [c.提成落点, c.合同补充落点, c.付款阶段落点, c.交付落点, c.项目组落点, c.验证落点, c.沟通卡落点, c.回款落点]) expect(带通知参数("/customers/c?project=p", { card: 落 })).toBe(`/customers/c?project=p&card=${落}`);
});
