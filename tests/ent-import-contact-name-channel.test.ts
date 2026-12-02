/**
 * E-698：导入时联系人姓名里夹带的渠道词（「/ 微信」「/微信」「（微信）」）去掉，原名并进联系人备注；
 * 名字去完会空的原样留；没夹带的不动备注；已有数据不动（这里只测清洗，不碰库）。
 */
import { describe, it, expect } from "vitest";
import { 去联系人名渠道词 } from "@/lib/enterprise-import/contact-name";
import { 清洗, 空索引 } from "@/lib/enterprise-import/clean";
import type { 原始记录, 映射 } from "@/lib/enterprise-import/types";

describe("去联系人名渠道词", () => {
  it.each([
    ["张三 / 微信", "张三"],
    ["张三/微信", "张三"],
    ["张三（微信）", "张三"],
    ["张三(微信)", "张三"],
    ["张三 / WeChat", "张三"],
    ["张三/微信/QQ", "张三"],
    ["Tom Lee / WhatsApp", "Tom Lee"],
  ])("%s → %s，原文留着", (原, 新) => {
    expect(去联系人名渠道词(原)).toEqual({ 名: 新, 原文: 原.trim() });
  });

  it("没夹带的、名字就是渠道词的、空的：原样不动，没有原文", () => {
    for (const 名 of ["张三", "王微信", "微信", "张/三", "李四/采购", "", null, undefined]) {
      expect(去联系人名渠道词(名)).toEqual({ 名, 原文: null });
    }
  });
});

describe("导入清洗", () => {
  const 映: 映射 = {
    列: {
      customer: { 外部: "id", 名称: "name", 电话: "phone", 负责人: "owner" },
      contact: { 外部: "id", 客户ID: "customerRef", 姓名: "name", 手机: "phone", 备注: "remark" },
      lead: { 外部: "id", 名称: "name", 联系人: "contact", 电话: "phone", 备注: "remark" },
    },
    负责人: { 张伟: "u-zhang" },
    值: {},
    默认负责人Id: "u-default",
  } as unknown as 映射;
  let 行 = 0;
  const 条 = (实体: 原始记录["实体"], 字段: Record<string, string>): 原始记录 => ({ 实体, 外部ID: 字段.外部, 字段, 行号: ++行 + 1, 出处: "测试.xlsx" });
  const 客户 = 条("customer", { 外部: "c1", 名称: "甲公司", 电话: "13800000001", 负责人: "张伟" });

  it("联系人：名字去渠道词，原名进备注，原有备注保留", () => {
    const { 待写 } = 清洗([客户, 条("contact", { 外部: "p1", 客户ID: "c1", 姓名: "张三 / 微信", 手机: "13800000002", 备注: "老板" })], 映, 空索引());
    const 人 = 待写.find((w) => w.实体 === "contact")!;
    expect(人.值.name).toBe("张三");
    expect(人.值.remark).toBe("老板\n联系人名原文：张三 / 微信");
  });

  it("联系人：名字干净的不动、备注不多一句", () => {
    const { 待写 } = 清洗([客户, 条("contact", { 外部: "p2", 客户ID: "c1", 姓名: "李四", 手机: "13800000003" })], 映, 空索引());
    const 人 = 待写.find((w) => w.实体 === "contact")!;
    expect(人.值.name).toBe("李四");
    expect(人.值.remark ?? null).toBeNull();
  });

  it("线索带的联系人名同样去渠道词，原名进线索备注", () => {
    const { 待写 } = 清洗([条("lead", { 外部: "l1", 名称: "乙公司", 联系人: "王五（微信）", 电话: "13800000004" })], 映, 空索引());
    const 线 = 待写.find((w) => w.实体 === "lead")!;
    expect(线.值.contact).toBe("王五");
    expect(String(线.值.remark)).toContain("联系人名原文：王五（微信）");
  });
});
