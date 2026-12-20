/** 有效沟通按聊天原文判（242-1）：附件里有聊天原文时，纪要字数不算、「聊天记录」附件不自动算有效；重算结果不变 */
import { describe, it, expect } from "vitest";
import { 无效沟通原因of, 去说话人, 有内容的沟通 } from "@/lib/enterprise/tri-state-quota";
import { 北京日 } from "./helpers/beijing-date";
import { 是聊天原文附件, 读聊天原文们 } from "@/lib/enterprise/feishu-raw-judge";

const 长原文 = "客户：想要三台设备，预算十万以内\n我：好的，我下周三带方案过来";
const 纪要短 = "报价";
const 在吗 = "客户：在吗";
const 纪要长 = "谈了什么：客户问候，销售回应并确认有什么可以帮忙。\n下一步：等客户说明需求。";
const 起 = new Date(0);

// P-沟通-22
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

/** 279：微信压缩包的原文每行是「HH:MM 名字：内容」，前面还有日期行；时间、名字、日期都是格式，不算字数 */
const 日行 = `—— ${北京日(起)} ——`;
describe("微信包格式的聊天原文：时间、名字、日期行不算字数", () => {
  const 判 = (原文: string) => 无效沟通原因of(纪要长, { 附件: { 聊天记录文件: true, 原文 } });
  it("去说话人：日期行去掉，时间和名字（含空格、外文名）去掉，内容里的冒号留着", () => {
    expect(去说话人(`${日行}\n19:03 欧阳测试员甲：在吗\n19:04 John Smith：hello\n9:05:06 销售乙:报价：十万`).split("\n").filter(Boolean)).toEqual(["在吗", "hello", "报价：十万"]);
    expect(去说话人("19:03 [语音 12 秒，微信没有导出声音]")).toBe("[语音 12 秒，微信没有导出声音]");
    expect(去说话人("19:03 甲：[图片]\n19:04 甲：[图片文字] 场地八米").trim()).toBe("[图片文字] 场地八米");
    expect(去说话人("客户：在吗")).toBe("在吗");
  });
  it("没有名字的行（单条转发、手打时间、图片文字、链接）：正文里的冒号不当名字切", () => {
    for (const 话 of ["想要三台六座的设备，预算：十万以内", "客户到店看了六座设备很满意，要求：下周出方案", "[图片文字] 场地长八米宽六米 备注：可改", "[链接] https://example.com/a"])
      expect(去说话人(`19:03 ${话}`)).toBe(话);
    expect(判("19:03 想要三台六座的设备，预算：十万")).toBeNull();
  });
  it("两个长名字各说一句极短的话 → 仍是无效", () => {
    expect(判(`${日行}\n19:03 欧阳测试员甲：在吗\n19:04 上官测试员乙：嗯`)).not.toBeNull();
  });
  it("真聊了内容 → 有效", () => {
    expect(判("19:03 欧阳测试员甲：六座的设备多少钱，交期要多久\n19:04 上官测试员乙：九万八，含安装")).toBeNull();
  });
});
