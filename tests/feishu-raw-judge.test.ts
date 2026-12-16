/** 有效沟通按聊天原文判（242-1）：附件里有聊天原文时，纪要字数不算、「聊天记录」附件不自动算有效；重算结果不变 */
import { describe, it, expect } from "vitest";
import { 无效沟通原因of, 有内容的沟通 } from "@/lib/enterprise/tri-state-quota";
import { 是聊天原文附件, 读聊天原文们 } from "@/lib/enterprise/feishu-raw-judge";

const 长原文 = "客户：想要三台设备，预算十万以内\n我：好的，我下周三带方案过来";
const 纪要短 = "报价";
const 在吗 = "客户：在吗";
const 纪要长 = "谈了什么：客户问候，销售回应并确认有什么可以帮忙。\n下一步：等客户说明需求。";
const 起 = new Date(0);

describe("按聊天原文判有效沟通", () => {
  it("原文够长、纪要很短 -> 有效", () => {
    expect(无效沟通原因of(纪要短, { 附件: { 聊天记录文件: true, 原文: 长原文 } })).toBeNull();
    expect(有内容的沟通(纪要短, { 附件: { 原文: 长原文 } })).toBe(true);
  });
  it("原文只有「在吗」、纪要较长（还挂着聊天记录附件）-> 不算有效", () => {
    expect(无效沟通原因of(纪要长, { 附件: { 聊天记录文件: true, 原文: 在吗 } })).not.toBeNull();
    expect(有内容的沟通(纪要长, { AI生成: true, 附件: { 聊天记录文件: true, 原文: "我：在吗" } })).toBe(false);
  });
  it("启用首条新门槛后，聊天原文.txt 挂着也不让「在吗」变有效", () => {
    const 词 = Object.assign([], { 首条: { 起, 字: 10, 词: 5 } }) as never;
    expect(无效沟通原因of(纪要长, { 占位词: 词, 附件: { 聊天记录文件: true, 原文: 在吗 } })).not.toBeNull();
    expect(无效沟通原因of(纪要短, { 占位词: 词, 附件: { 聊天记录文件: true, 原文: 长原文 } })).toBeNull();
  });
  it("重算一遍结果不变（同输入同输出，与纪要无关）", () => {
    const a = 无效沟通原因of(纪要短, { 附件: { 原文: 长原文 } });
    const b = 无效沟通原因of("完全不同的另一份很长很长的纪要内容", { 附件: { 原文: 长原文 } });
    expect(a).toBe(b);
    const c = 无效沟通原因of(纪要长, { 附件: { 原文: 在吗 } });
    expect(无效沟通原因of("别的纪要", { 附件: { 原文: 在吗 } })).toBe(c);
  });
  it("没有原文时照旧（纪要判；聊天记录附件仍直接算有效）", () => {
    const 词 = Object.assign([], { 首条: { 起, 字: 10, 词: 5 } }) as never;
    expect(无效沟通原因of("", { 占位词: 词, 附件: { 聊天记录文件: true } })).toBeNull();
    expect(无效沟通原因of("在吗", { 写入: 起 })).not.toBeNull();
  });
  it("认聊天原文附件：名字 + 是飞书挂的", () => {
    expect(是聊天原文附件("聊天原文.txt")).toBe(true);
    expect(是聊天原文附件("别的.txt")).toBe(false);
  });
  it("读聊天原文们：按跟进取原文，没有的不出", async () => {
    const m = await 读聊天原文们(
      [{ followUpId: "f1", id: "a1", name: "聊天原文.txt" }, { followUpId: "f2", id: "a2", name: "x.txt" }],
      async (id) => (id === "a1" ? Buffer.from(长原文) : null),
    );
    expect(m.get("f1")).toBe(长原文);
    expect(m.has("f2")).toBe(false);
  });
});
