/**
 * 有效沟通二期（P-沟通-16）：新加三条无效判定，放行能存、对客户状态不生效，判定同拨钟 / 重置额度一个函数。
 *   ① 同一个字反复凑字数  ② 只有敷衍短句（词表后台可改）  ③ 24 小时内和自己上一条一字不差（同作者、同客户）
 * 现有几条（空、太短）照拦，P-沟通-15 不动。
 */
import { describe, it, expect } from "vitest";
import {
  有内容的沟通, 无效沟通原因of, 判沟通无意义, 是重复上一条, 默认敷衍词, 短沟通话of, 醒目无效话, 规整占位词,
} from "@/lib/enterprise/tri-state-quota";

describe("① 同一个字反复凑字数", () => {
  it.each(["哈哈哈哈哈哈", "好好好好好", "。。。哦哦哦哦", "ok ok ok ok"])("%s 判无效", (s) => {
    expect(无效沟通原因of(s)).toBe("凑字");
    expect(有内容的沟通(s)).toBe(false);
  });
  it("两个不同字交替、正常内容不误判", () => {
    expect(无效沟通原因of("客户确认下周来厂验货")).toBeNull();
    expect(无效沟通原因of("哈哈哈嘻嘻嘻")).toBeNull();
  });
  it("放行能存：不算无意义（不拦）", () => {
    const 判 = 判沟通无意义("哈哈哈哈哈哈", "PHONE");
    expect(判.无意义).toBe(false);
    expect(判.种).toBe("凑字");
  });
});

describe("② 只有敷衍短句", () => {
  it.each(["好的收到", "好的好的谢谢", "收到，知道了", "OK, thanks"])("%s 判无效", (s) => {
    expect(无效沟通原因of(s)).toBe("敷衍短句");
    expect(有内容的沟通(s)).toBe(false);
  });
  it("夹在正常内容里不判", () => {
    expect(无效沟通原因of("好的，客户同意周五签合同")).toBeNull();
  });
  it("词表后台可改：传了自己的词表按自己的判，传空表不认任何敷衍词", () => {
    const 表 = Object.assign([] as string[], { 敷衍: ["没问题没问题"] });
    expect(无效沟通原因of("没问题没问题没问题没问题", { 占位词: 表 })).toBe("敷衍短句");
    expect(无效沟通原因of("好的收到谢谢", { 占位词: Object.assign([] as string[], { 敷衍: [] }) })).toBeNull();
    expect(默认敷衍词.length).toBeGreaterThan(5);
    expect(规整占位词(["好的", "好的"])).toEqual(["好的"]);
  });
  it("AI 起草的以生成结果判，不按敷衍短句卡", () => {
    expect(有内容的沟通("好的收到", { AI生成: true })).toBe(true);
  });
});

describe("③ 24 小时内和自己上一条一字不差", () => {
  const t = (h: number) => new Date(Date.UTC(2026, 10, 1, 0, 0, 0) + h * 3600_000);
  it("同样内容、24 小时内算重复；超过 24 小时不算；内容有一字之差不算", () => {
    expect(是重复上一条("客户要求下周报价", { 内容: "客户要求下周报价", 时刻: t(0) }, t(23))).toBe(true);
    expect(是重复上一条("客户要求下周报价", { 内容: "客户要求下周报价", 时刻: t(0) }, t(24))).toBe(true);
    expect(是重复上一条("客户要求下周报价", { 内容: "客户要求下周报价", 时刻: t(0) }, t(25))).toBe(false);
    expect(是重复上一条("客户要求下周报价。", { 内容: "客户要求下周报价", 时刻: t(0) }, t(1))).toBe(false);
    expect(是重复上一条("客户要求下周报价", null, t(1))).toBe(false);
  });
  it("首尾空白不算差异", () => {
    expect(是重复上一条(" 客户要求下周报价\n", { 内容: "客户要求下周报价", 时刻: t(0) }, t(1))).toBe(true);
  });
  it("判成重复：原因 重复上一条，不算有效沟通；不拦", () => {
    expect(无效沟通原因of("客户要求下周报价", { 重复上一条: true })).toBe("重复上一条");
    expect(有内容的沟通("客户要求下周报价", { 重复上一条: true })).toBe(false);
    expect(有内容的沟通("客户要求下周报价")).toBe(true);
    expect(判沟通无意义("客户要求下周报价", "PHONE", { 重复上一条: true }).无意义).toBe(false);
  });
});

describe("现有判定照旧：空、太短仍拦；占位词、只有链接仍放行", () => {
  it("原因不变", () => {
    expect(无效沟通原因of("")).toBe("空");
    expect(无效沟通原因of("加微信")).toBe("太短");
    expect(无效沟通原因of("跟进跟进跟进跟进")).toBe("占位词");
    expect(判沟通无意义("加微信", "PHONE").无意义).toBe(true);
    expect(判沟通无意义("跟进跟进跟进跟进", "PHONE").无意义).toBe(false);
  });
});

describe("保存时醒目提示", () => {
  it("新三条的提示里带用户定的那句原话", () => {
    for (const k of ["凑字", "敷衍短句", "重复上一条"] as const) {
      expect(短沟通话of({ 短沟通: k })).toContain(醒目无效话);
    }
    expect(醒目无效话).toBe("这条不算有效沟通，也不会重置超时计时");
  });
});
