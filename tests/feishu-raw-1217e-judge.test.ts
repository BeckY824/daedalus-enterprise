/** 1217e 第 1 件 a：飞书没读出文字的占位句不算内容；旧占位句的旧记录结果不变 */
import { describe, it, expect } from "vitest";
import { 无效沟通原因of } from "@/lib/enterprise/tri-state-quota";
import { 没读出占位句, 去占位句 } from "@/lib/enterprise/feishu-raw-note";

const 起 = new Date(0);
// 首条新门槛：10 字 / 5 词，写入时刻在启用之后
const 词 = Object.assign([], { 首条: { 起, 字: 10, 词: 5 } }) as never;
const 写入 = new Date(起.getTime() + 3600_000);
const 判 = (内容: string, 附件?: object) => 无效沟通原因of(内容, { 占位词: 词, 写入, 附件 });
const 旧占位句 = "聊天没有读出来，原文件见附件";

describe("新占位句不算内容", () => {
  it("占位句本身正好够 10 个字：没有这一步会被当成真内容", () => {
    expect([...没读出占位句.replace(/[，。]/g, "")].length).toBeGreaterThanOrEqual(10);
  });
  it("整句等于占位句（含首尾空白）= 没有内容：配图片、普通文件、视频都不算有效", () => {
    expect(判(没读出占位句, { 图片: true })).toBe("空");
    expect(判(`  ${没读出占位句}\n`, { 图片: true })).toBe("空");
    expect(判(没读出占位句, { 其它: true })).toBe("空");
    expect(判(没读出占位句)).toBe("空");
  });
  it("录音 / 通话记录照旧直接算有效（占位句不影响）", () => {
    expect(判(没读出占位句, { 录音通话: true })).toBeNull();
  });
  it("聊天记录文件（压缩包 / txt）照旧算有效", () => {
    expect(判(没读出占位句, { 聊天记录文件: true })).toBeNull();
  });
  it("同事在后面补了字：按补的字判（占位句不计字数）", () => {
    expect(判(`${没读出占位句}\n客户想周三来看场地，预算十万`, { 图片: true })).toBeNull();
    expect(判(`${没读出占位句}\n好的`, { 图片: true })).not.toBeNull();
    expect(判(`${没读出占位句}\n收到收到`, { 图片: true })).not.toBeNull();
  });
  it("去占位句：不含占位句的原样返回", () => {
    expect(去占位句(" 普通内容 ")).toBe(" 普通内容 ");
    expect(去占位句(null)).toBeNull();
    expect(去占位句(没读出占位句)).toBe("");
  });
});

describe("旧占位句不加进判定：旧记录重算结果不变", () => {
  it("旧占位句 14 个字照旧被当成内容（有效），带图片也一样", () => {
    expect(去占位句(旧占位句)).toBe(旧占位句);
    expect(判(旧占位句)).toBeNull();
    expect(判(旧占位句, { 图片: true })).toBeNull();
  });
});
