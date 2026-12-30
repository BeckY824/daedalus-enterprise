import { describe, it, expect } from "vitest";
import { 本页参数 } from "@/lib/agent/page-args";
import { 声称有卡片 } from "@/lib/agent/run";
import { 操作步骤表 } from "@/lib/agent/howto";
import type { 页面范围 } from "@/lib/agent/intents";

const 页: 页面范围 = { 表: "客户", 工具: "search_customers", 参数: "query", 名字: [], 筛选: { salesOwnerId: "u1" } };

describe("问这一页时不让模型丢掉页面筛选（T-0728）", () => {
  it("search_customers 多带的「我的」范围和负责人拿掉，别的参数留着", () => {
    expect(本页参数("这一页有几条", 页, "search_customers", { mine: true, scope: "mine", ownerName: "某某", followStatus: "待跟进" }))
      .toEqual({ followStatus: "待跟进" });
  });
  it("query_records 多加的负责人条件拿掉", () => {
    const 状态 = { 字段: "跟进状态", 运算: "等于", 值: "待跟进" };
    expect(本页参数("当前页有多少", 页, "query_records", { 表: "客户", 条件: [{ 字段: "负责人", 运算: "等于", 值: "某某" }, 状态] }))
      .toEqual({ 表: "客户", 条件: [状态] });
  });
  it.each(["这一页里我负责的有几条", "这页下属的有几条", "这一页公海里的有几条", "我有几个客户", "这一页有几条是我跟的", "这一页我手上有几位", "这一页他负责的有几位", "这页谁跟的最多"])("%s：照模型给的", (问) => {
    const a = { scope: "mine" };
    expect(本页参数(问, 页, "search_customers", a)).toBe(a);
  });
  it("问句点了名的负责人留着；页面没筛、没有页面都不动", () => {
    expect(本页参数("这一页里某某的有几条", 页, "search_customers", { ownerName: "某某" })).toEqual({ ownerName: "某某" });
    const a = { mine: true };
    expect(本页参数("这一页有几条", { ...页, 筛选: {} }, "search_customers", a)).toBe(a);
    expect(本页参数("这一页有几条", undefined, "search_customers", a)).toBe(a);
  });
  it("「帮我看看」不算提到人；只叫名不带姓算点了名", () => {
    expect(本页参数("帮我看看这一页有几条", 页, "search_customers", { mine: true })).toEqual({});
    expect(本页参数("这一页小甲的有几位", 页, "search_customers", { ownerName: "编造小甲" })).toEqual({ ownerName: "编造小甲" });
  });
  it("公海页带筛选同样处理", () => {
    expect(本页参数("这一页有几条", { ...页, 表: "公海", 筛选: undefined, 公海筛选: { q: "x" } as never }, "search_customers", { scope: "mine" })).toEqual({});
  });
});

describe("到账怎么算确认（T-0728）", () => {
  it("步骤表里有财务确认的入口", () => {
    expect(操作步骤表).toContain("待确认到账");
  });
  it("讲财务的操作里说「点确认」不算声称有卡片", () => {
    expect(声称有卡片("财务在「待确认到账」里核对后点确认，这笔才算已到。")).toBe(false);
  });
  it("叫用户自己点确认、或提卡片，照旧算", () => {
    expect(声称有卡片("到账记录给财务前，你点确认才写入。")).toBe(true);
    expect(声称有卡片("财务那笔在卡片上确认一下。")).toBe(true);
  });
});
