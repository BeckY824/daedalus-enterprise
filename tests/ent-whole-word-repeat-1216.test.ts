/** T-0460 审后修 1：整词重复只判短单元反复凑字，长句 / 一遍就够门槛的不误伤。时钟注入。 */
import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { 提醒未计入, 提醒超时未计入 } from "@/components/NotCountedTag";
import { 看未计入, 知道了, 内容摘要 } from "@/lib/not-counted-dialog";
import { 无效沟通原因of, 默认占位词, 判沟通无意义, 首条状态of, type 判定词表 } from "@/lib/enterprise/tri-state-quota";

const 起 = new Date(1_000_000_000_000);
const 之后 = new Date(起.getTime() + 60_000);
const 表: 判定词表 = (() => {
  const t = [...默认占位词] as unknown as 判定词表;
  Object.defineProperty(t, "整词起", { value: 起, enumerable: false });
  Object.defineProperty(t, "首条", { value: { 起: new Date(0), 字: 10, 词: 5 }, enumerable: false }); // 正式系统门槛已启用：10 字 / 5 词
  return t;
})();
const 判 = (s: string) => 无效沟通原因of(s, { 占位词: 表, 写入: 之后 });

// P-沟通-23
describe("整词重复不误伤正常话", () => {
  it.each(["客户已确认样品\n客户已确认样品", "明天上午十点半明天上午十点半", "保湿精华液保湿精华液"])("%s 有效", (s) => {
    expect(判(s)).toBeNull();
  });
  it("旧门槛下一遍就够（4 字）的不判，新门槛下 4 字单元仍判", () => {
    const 旧 = [...默认占位词] as unknown as 判定词表;
    Object.defineProperty(旧, "整词起", { value: 起, enumerable: false });
    expect(无效沟通原因of("跟进客户".repeat(3), { 占位词: 旧, 写入: 之后 })).toBeNull();
    expect(判("跟进客户".repeat(3))).toBe("整词重复");
  });
  it.each(["测试".repeat(5), "跟进客户".repeat(3), "test ".repeat(5), "test-test-test-test-test"])("%s 仍判整词重复", (s) => {
    expect(判(s)).toBe("整词重复");
  });
});

describe("审后修 5：灰字提示认整词已启用（照二期敷衍词的做法）", () => {
  const 门槛 = { 字: 10, 词: 5 };
  it("客户端带 整词已启用 才在填写时判整词重复；没带不判", () => {
    const 内容 = "测试".repeat(6);
    expect(判沟通无意义(内容, "PHONE", { 门槛, 整词已启用: true }).种).toBe("整词重复");
    expect(判沟通无意义(内容, "PHONE", { 门槛 }).种).toBeNull();
  });
  it("状态行：整词重复说「同一个词反复凑数」，不再误说成复制", () => {
    const 状 = 首条状态of("测试".repeat(6), "PHONE", { 门槛, 整词已启用: true, AI已配置: true });
    expect(状.算).toBe(false);
    expect(状.话).toBe("同一个词反复凑数，保存后由 AI 复核");
  });
});

describe("审后修 6：弹窗每条带内容前 12 个字", () => {
  it("摘要：≤12 字原样，超出加…，按字不按字节，空白折叠", () => {
    expect(内容摘要("聊了报价")).toBe("聊了报价");
    expect(内容摘要("一二三四五六七八九十甲乙")).toBe("一二三四五六七八九十甲乙");
    expect(内容摘要("一二三四五六七八九十甲乙丙")).toBe("一二三四五六七八九十甲乙…");
    expect(内容摘要("  a\n b  ")).toBe("a b");
    expect(内容摘要("   ")).toBeUndefined();
  });
  it("连存两条：条目里各带自己的摘要", () => {
    知道了();
    提醒未计入({ ok: true, 短沟通: "整词重复" }, undefined, "测试测试测试测试测试测试测试测试测试测试测试测试测试");
    提醒未计入({ ok: true, 短沟通: "整词重复" }, undefined, "哈哈哈哈哈哈");
    expect(看未计入().map((c) => c.内容)).toEqual(["测试测试测试测试测试测试…", "哈哈哈哈哈哈"]);
    知道了();
  });
});

describe("审后修 7：SwapBar 同一行的按钮（含重试、取消）手机上都 ≥40", () => {
  it("手机宽度规则覆盖该行全部按钮，不只是「一起换 / 只换这一张」", () => {
    const css = readFileSync("src/app/styles/07-dashboard.css", "utf8");
    const 行 = css.split("\n").find((l) => l.includes("max-width: 767px") && l.includes(".pbat-swap-note > button"));
    expect(行).toBeTruthy();
    expect(行).toMatch(/\.pbat-swap-note > button \{ min-height: 40px;/);
    expect(行).toMatch(/min-width: 40px/);
  });
});

describe("238 乙1：回收预警入口记了不算有效的沟通一律弹（E-1358 第 4 条）", () => {
  it("三态那句 / 未计入也弹；带超时短沟通的照旧；没有原因不弹", () => {
    知道了();
    expect(提醒超时未计入({ ok: true })).toBe(false);
    expect(提醒超时未计入({ ok: true, 短沟通: "整词重复" }, undefined, "测试测试测试")).toBe(true);
    expect(提醒超时未计入({ ok: true, 未计入: "凑字" }, undefined, "啊啊啊啊")).toBe(true);
    expect(提醒超时未计入({ ok: true, 超时短沟通: "整词重复" }, undefined, "测试测试测试")).toBe(true);
    const 条们 = 看未计入();
    expect(条们.map((c) => c.内容)).toEqual(["测试测试测试", "啊啊啊啊", "测试测试测试"]);
    // 不在超时计时中的两条标「不提超时」，在计时中的不标
    expect(条们.map((c) => !!c.不提超时)).toEqual([true, true, false]);
    知道了();
  });
  it("弹窗文案：不在超时计时中的去掉「也不会重置超时计时」半句，在计时中的保留", () => {
    const 源 = readFileSync("src/components/NotCountedDialog.tsx", "utf8");
    expect(源).toMatch(/不提超时/);
  });
  it("回收预警入口源码用的是专用函数", () => {
    expect(readFileSync("src/packs/board/ui/overview/BoardTodos.tsx", "utf8")).toMatch(/提醒超时未计入\(r, undefined, 内容\)/);
  });
});

describe("238 乙2：整词重复——一遍不够门槛、又重复 3 遍以上的也判凑字", () => {
  it.each(["跟进一下客户".repeat(5), "已联系客户".repeat(3), "follow up client ".repeat(4)])("%s 判整词重复", (s) => {
    expect(判(s)).toBe("整词重复");
  });
  it("一遍就够门槛的照旧不判；不够门槛只重复 2 遍的照旧不判", () => {
    expect(判("客户已确认样品\n客户已确认样品")).toBeNull();
    expect(判("跟进一下客户".repeat(2))).toBeNull();
    expect(判("follow up client ".repeat(2))).toBeNull();
  });
});
