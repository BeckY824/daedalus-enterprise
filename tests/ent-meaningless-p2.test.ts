/**
 * 有效沟通二期（P-沟通-16）：新加三条无效判定，放行能存、对客户状态不生效，判定同拨钟 / 重置额度一个函数。
 *   ① 同一个字反复凑字数  ② 只有敷衍短句（词表后台可改）  ③ 24 小时内和自己上一条一字不差（同作者、同客户）
 * 现有几条（空、太短）照拦，P-沟通-15 不动。
 */
import { describe, it, expect } from "vitest";
import {
  有内容的沟通, 无效沟通原因of, 判沟通无意义, 是重复上一条, 默认敷衍词, 短沟通话of, 醒目无效话, 规整占位词, 带敷衍词, 默认占位词, 沟通意义提示, type 判定词表,
} from "@/lib/enterprise/tri-state-quota";

/** 二期已启用的词表（库里预写了启用时刻）。没挂启用时刻 = 二期未启用，新三条都不判（见最后的「未启用」用例） */
const 启用表 = Object.defineProperty([...默认占位词], "二期起", { value: new Date("2020-01-01T00:00:00Z"), enumerable: false }) as 判定词表;
const 启用 = { 占位词: 启用表 };

describe("① 同一个字反复凑字数", () => {
  it.each(["哈哈哈哈哈哈", "好好好好好", "。。。哦哦哦哦", "ok ok ok ok"])("%s 判无效", (s) => {
    expect(无效沟通原因of(s, 启用)).toBe("凑字");
    expect(有内容的沟通(s, 启用)).toBe(false);
  });
  it("两个不同字交替、正常内容不误判", () => {
    expect(无效沟通原因of("客户确认下周来厂验货", 启用)).toBeNull();
    expect(无效沟通原因of("哈哈哈嘻嘻嘻", 启用)).toBeNull();
  });
  it("中文正文里夹同一个英文缩写 ≥2 次不算凑字（急修 17k）", () => {
    const 句 = "客户这边打算下个月把车间的图纸都整理好，需要我们先出一版 CAD 方案，再对照 CAD 的尺寸报价，周三前给他们回复确认细节和交期安排。";
    expect(无效沟通原因of(句, 启用)).toBeNull();
    expect(有内容的沟通(句, 启用)).toBe(true);
    expect(无效沟通原因of("客户说 ok，我回 ok，下周来厂里谈价格和付款方式", 启用)).toBeNull();
    expect(无效沟通原因of("他们要求 CAD 图纸，我答应 CAD 周五前发过去，另外报价单也一起准备", 启用)).toBeNull();
  });
  it("纯同一个词反复仍算凑字（含大写、带链接）", () => {
    for (const s of ["ok ok ok", "OK OK", "哈哈哈哈", "ok, ok, ok!", "ok ok https://example.com/a"]) expect(无效沟通原因of(s, 启用)).toBe("凑字");
  });
  it("英文句里同一个词反复夹别的英文词不算凑字", () => {
    expect(无效沟通原因of("the client wants the drawing and the quote by friday", 启用)).toBeNull();
    expect(无效沟通原因of("ok ok sample ready tomorrow", 启用)).toBeNull();
  });
  it("放行能存：不算无意义（不拦）", () => {
    const 判 = 判沟通无意义("哈哈哈哈哈哈", "PHONE", 启用);
    expect(判.无意义).toBe(false);
    expect(判.种).toBe("凑字");
  });
});

describe("② 只有敷衍短句", () => {
  it.each(["好的收到", "好的好的谢谢", "收到，知道了", "OK, thanks"])("%s 判无效", (s) => {
    expect(无效沟通原因of(s, 启用)).toBe("敷衍短句");
    expect(有内容的沟通(s, 启用)).toBe(false);
  });
  it("夹在正常内容里不判", () => {
    expect(无效沟通原因of("好的，客户同意周五签合同", 启用)).toBeNull();
  });
  it("词表后台可改：传了自己的词表按自己的判，传空表不认任何敷衍词", () => {
    const 表 = Object.assign([] as string[], { 敷衍: ["没问题没问题"] });
    expect(无效沟通原因of("没问题没问题没问题没问题", { 占位词: Object.defineProperty(表, "二期起", { value: new Date("2020-01-01T00:00:00Z") }) })).toBe("敷衍短句");
    expect(无效沟通原因of("好的收到谢谢", { 占位词: Object.defineProperty(Object.assign([] as string[], { 敷衍: [] }), "二期起", { value: new Date("2020-01-01T00:00:00Z") }) })).toBeNull();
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
    expect(无效沟通原因of("客户要求下周报价", { ...启用, 重复上一条: true })).toBe("重复上一条");
    expect(有内容的沟通("客户要求下周报价", { ...启用, 重复上一条: true })).toBe(false);
    expect(有内容的沟通("客户要求下周报价")).toBe(true);
    expect(判沟通无意义("客户要求下周报价", "PHONE", { ...启用, 重复上一条: true }).无意义).toBe(false);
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

describe("二期只对启用时刻以后写入的沟通生效（总控 11-30 口径）", () => {
  const 起 = new Date("2026-12-01T00:00:00Z");
  const 词表 = Object.defineProperty([...默认占位词], "二期起", { value: 起, enumerable: false }) as 判定词表;
  const 前 = new Date("2026-11-30T23:59:59Z");
  const 后 = new Date("2026-12-01T00:00:00Z");

  it("历史沟通（写入早于启用时刻）凑字、敷衍短句、重复上一条都不判，照一期口径", () => {
    expect(无效沟通原因of("哈哈哈哈哈哈", { 占位词: 词表, 写入: 前 })).toBeNull();
    expect(无效沟通原因of("好的收到谢谢", { 占位词: 词表, 写入: 前 })).toBeNull();
    expect(无效沟通原因of("客户确认下周来厂验货", { 占位词: 词表, 写入: 前, 重复上一条: true })).toBeNull();
  });
  it("启用时刻当刻及以后的新沟通按新三条判", () => {
    expect(无效沟通原因of("哈哈哈哈哈哈", { 占位词: 词表, 写入: 后 })).toBe("凑字");
    expect(无效沟通原因of("好的收到谢谢", { 占位词: 词表, 写入: 后 })).toBe("敷衍短句");
    expect(无效沟通原因of("客户确认下周来厂验货", { 占位词: 词表, 写入: 后, 重复上一条: true })).toBe("重复上一条");
  });
  it("历史沟通一期那几条照判（太短、占位词不受启用时刻影响）", () => {
    expect(无效沟通原因of("加微信", { 占位词: 词表, 写入: 前 })).toBe("太短");
    expect(无效沟通原因of("跟进", { 占位词: 词表, 写入: 前 })).toBe("占位词");
    expect(有内容的沟通("客户确认下周来厂验货", { 占位词: 词表, 写入: 前 })).toBe(true);
  });
  it("没传写入（正在填的新内容）= 生效；词表上没挂启用时刻（库里没预写 / 存坏了）= 二期未启用，新三条都不判", () => {
    expect(无效沟通原因of("哈哈哈哈哈哈", { 占位词: 词表 })).toBe("凑字");
    expect(无效沟通原因of("哈哈哈哈哈哈", { 占位词: [...默认占位词], 写入: 前 })).toBeNull();
    expect(无效沟通原因of("哈哈哈哈哈哈")).toBeNull();
    expect(无效沟通原因of("好的收到谢谢", { 占位词: [...默认占位词] })).toBeNull();
    expect(无效沟通原因of("客户确认下周来厂验货", { 占位词: [...默认占位词], 重复上一条: true })).toBeNull();
    expect(无效沟通原因of("加微信")).toBe("太短");
  });
  it("字符串、数字形式的写入时间也认", () => {
    expect(无效沟通原因of("哈哈哈哈哈哈", { 占位词: 词表, 写入: 前.getTime() })).toBeNull();
    expect(无效沟通原因of("哈哈哈哈哈哈", { 占位词: 词表, 写入: 后.toISOString() })).toBe("凑字");
  });
});

describe("客户端灰字带上后台敷衍词（只有服务端判 ③）", () => {
  it("传了敷衍词用它判，没传敷衍词用默认词表", () => {
    expect(沟通意义提示("拿下了拿下了", "PHONE", { 占位词: [], 拦: true })).toBeNull();
    expect(沟通意义提示("拿下了拿下了", "PHONE", { 占位词: [], 敷衍词: ["拿下了"], 拦: true })).toMatch(/敷衍短句/);
    expect(沟通意义提示("好的收到谢谢", "PHONE", { 占位词: [], 敷衍词: [...默认敷衍词], 拦: true })).toMatch(/敷衍短句/);
    // 没带敷衍词 = 服务端说二期未启用：客户端不提示新三条
    expect(沟通意义提示("好的收到谢谢", "PHONE", { 占位词: [], 拦: true })).toBeNull();
    expect(沟通意义提示("哈哈哈哈哈哈", "PHONE", { 占位词: [], 拦: true })).toBeNull();
    expect(沟通意义提示("好的收到谢谢", "PHONE", { 占位词: [], 敷衍词: [], 拦: true })).toBeNull();
  });
  it("带敷衍词 把两个分开的数组并成一张判定词表", () => {
    const 表 = 带敷衍词(["跟进"], ["拿下了"]);
    expect([...表]).toEqual(["跟进"]);
    expect(表.敷衍).toEqual(["拿下了"]);
    expect(无效沟通原因of("拿下了拿下了", { 占位词: Object.defineProperty(表, "二期起", { value: new Date("2020-01-01T00:00:00Z") }) })).toBe("敷衍短句");
  });
  it("③ 客户端不判：同一句话客户端不出提示，服务端带重复标记才判", () => {
    expect(沟通意义提示("客户确认下周来厂验货", "PHONE", { 占位词: [], 拦: true })).toBeNull();
    expect(无效沟通原因of("客户确认下周来厂验货", { ...启用, 重复上一条: true })).toBe("重复上一条");
  });
});
