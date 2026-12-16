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
    const 状 = 首条状态of("测试".repeat(6), "PHONE", { 门槛, 整词已启用: true });
    expect(状.算).toBe(false);
    expect(状.话).toBe("同一个词反复凑数，不算");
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

describe("审后修 8：回收预警入口只认超时短沟通", () => {
  it("只有三态那句 / 未计入 = 不弹；有超时短沟通 = 弹", () => {
    知道了();
    expect(提醒超时未计入({ ok: true, 短沟通: "整词重复" })).toBe(false);
    expect(提醒超时未计入({ ok: true, 未计入: "凑字" })).toBe(false);
    expect(看未计入()).toHaveLength(0);
    expect(提醒超时未计入({ ok: true, 超时短沟通: "整词重复" }, undefined, "测试测试测试")).toBe(true);
    expect(看未计入().map((c) => c.内容)).toEqual(["测试测试测试"]);
    知道了();
  });
  it("回收预警入口源码用的是专用函数", () => {
    expect(readFileSync("src/app/(app)/overview/BoardTodos.tsx", "utf8")).toMatch(/提醒超时未计入\(r, undefined, 内容\)/);
  });
});
