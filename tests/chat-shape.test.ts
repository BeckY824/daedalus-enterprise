import { describe, expect, it } from "vitest";
import { 像一段聊天, 要问聊天 } from "@/lib/chat-shape";
import { 改写粘贴聊天 } from "@/lib/ask-chat-file";

const 微信段 = "阿甲:\n这个型号的样品能不能先寄两个过来试一下？\n\n小乙:\n可以，我这边安排一下，您把收件地址发我。\n\n阿甲:\n好的，下午发你，价格也一起报一下吧。";
const 导出 = "[2031/3/5 10:01:00] 阿甲: 样品收到了\n[2031/3/5 10:02:00] 小乙: 好的";
const 安卓 = "31/3/2031, 10:01 - 阿甲: 样品收到了\n31/3/2031, 10:02 - 小乙: 好的";
const 普通 = "刚和对方通了电话，他担心交期，想先小批量试一单，下周再定数量和付款方式，我回头把报价单和交期表一起发过去给他确认。";
const 可用 = { aiEnabled: true, 已用完: false, 视图中: false, 只读: false };

describe("认聊天（T-1643）", () => {
  it("微信多选复制的一段、WhatsApp 两种导出认得出", () => {
    for (const s of [微信段, 导出, 安卓]) expect(像一段聊天(s)).toBe(true);
  });
  it("普通一段话、两行短句不认", () => {
    expect(像一段聊天(普通)).toBe(false);
    expect(像一段聊天("回电\n下周再说")).toBe(false);
  });
  it("没开 AI、次数用完、切换视图、只读不问", () => {
    expect(要问聊天(微信段, 可用)).toBe(true);
    for (const 改 of [{ aiEnabled: false }, { 已用完: true }, { 视图中: true }, { 只读: true }])
      expect(要问聊天(微信段, { ...可用, ...改 })).toBe(false);
  });
  it("WhatsApp 日期按文件里写的读", () => {
    expect(改写粘贴聊天(安卓, undefined).问).toContain("2031-03-31 10:01 - 阿甲: 样品收到了");
  });
});
