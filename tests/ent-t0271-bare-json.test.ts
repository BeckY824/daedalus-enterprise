/**
 * T-0271（12-11）：首页历史对话气泡里直出粗体裸 JSON。
 * 钉的是：整段是 JSON（外套 ** 或代码块）→ 取正文字段或摊成「键：值」行；正文里夹的 **{…}** 摊成一行；普通文字原样；历史成屏 走这条
 */
import { describe, it, expect } from "vitest";
import { 去裸JSON, 认不出的说明 } from "@/lib/bare-json";
import { 历史成屏 } from "@/lib/agent/thread-history";

describe("去裸JSON", () => {
  it("普通文字、普通粗体、坏 JSON 原样", () => {
    expect(去裸JSON("本月签约 **3** 单")).toBe("本月签约 **3** 单");
    expect(去裸JSON("**{不是json}**")).toBe("**{不是json}**");
    expect(去裸JSON("")).toBe("");
  });
  it("整段 JSON 带 text 字段：取正文", () => {
    expect(去裸JSON('{"text":"已记下","x":1}')).toBe("已记下");
    expect(去裸JSON('**{"answer":"好的"}**')).toBe("好的");
    expect(去裸JSON('```json\n{"reply":"收到"}\n```')).toBe("收到");
  });
  it("整段 JSON 没有正文字段：摊成键：值行", () => {
    expect(去裸JSON('**{"客户":"甲","金额":100}**')).toBe("- 客户：甲\n- 金额：100");
    expect(去裸JSON('["a","b"]')).toBe("- a\n- b");
  });
  it("正文里夹的 **{…}** 摊成一行，前后文字保留", () => {
    expect(去裸JSON('已建好 **{"名称":"乙","级别":"A"}** 请确认')).toBe("已建好 名称：乙；级别：A 请确认");
  });
});

describe("认不出的 JSON：给一句说明，不画花括号", () => {
  it("整段被截断 / 括号不配", () => {
    expect(去裸JSON('{"客户":"甲","金额":')).toBe(认不出的说明);
    expect(去裸JSON('**{"客户":"甲"**')).toBe(认不出的说明);
  });
  it("正文里夹的一段里面再套对象：照样摊开", () => {
    expect(去裸JSON('已建 **{"名称":"乙","联系":{"电话":"1"}}** 请确认')).toBe("已建 名称：乙；联系：电话 1 请确认");
  });
  it("夹在正文里的一段不配平：原样（不吞后面的字）", () => {
    expect(去裸JSON('前 **{"a":1 后')).toBe('前 **{"a":1 后');
  });
  it("多段都转", () => {
    expect(去裸JSON('**{"a":1}** 和 **{"b":2}**')).toBe("a：1 和 b：2");
  });
});

describe("历史成屏 走去裸JSON", () => {
  it("assistant 的 text 和 answer.text 都转", () => {
    const { jobs } = 历史成屏([
      { id: "u", role: "user", text: "问", model: null, ms: null, steps: null, refs: null, createdAt: "1970-01-01T00:00:00.000Z" },
      { id: "a", role: "assistant", text: '**{"answer":"答案"}**', model: null, ms: null, steps: null, refs: null, createdAt: "1970-01-01T00:00:01.000Z" },
    ]);
    expect(jobs[0].value.text).toBe("答案");
    expect(jobs[0].value.answer?.text).toBe("答案");
  });
});
