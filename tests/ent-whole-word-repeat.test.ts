/**
 * T-0460（E-1358 选 A）：整词重复凑字数（「测试测试测试」）不算有效沟通，但可以保存；只对启用时刻以后写入的沟通生效，旧沟通不重判。
 * 时钟全部注入（毫秒偏移），不写日历日期、不读真实今天。
 */
import { readFileSync } from "node:fs";
import { describe, it, expect, beforeEach } from "vitest";
import { 无效沟通原因of, 有内容的沟通, 默认占位词, 未计入of, 无效原因话, 判沟通无意义, type 判定词表 } from "@/lib/enterprise/tri-state-quota";
import { 按行造词表 } from "@/lib/enterprise/tri-state-db";
import { 提醒未计入 } from "@/components/NotCountedTag";
import { 记未计入条, 看未计入, 知道了, 批开始, 批结束 } from "@/lib/not-counted-dialog";

const 起 = new Date(1_000_000_000_000);
const 之后 = new Date(起.getTime() + 60_000);
const 之前 = new Date(起.getTime() - 60_000);
const 表 = (含: { 二期?: boolean; 整词?: boolean }): 判定词表 => {
  const t = [...默认占位词] as unknown as 判定词表;
  Object.defineProperty(t, "二期起", { value: 含.二期 ? new Date(0) : null, enumerable: false });
  Object.defineProperty(t, "整词起", { value: 含.整词 ? 起 : null, enumerable: false });
  return t;
};
const 整词表 = 表({ 整词: true });
const 全表 = 表({ 二期: true, 整词: true });

describe("整词重复判无效、能保存", () => {
  it.each(["测试测试测试", "你好你好你好你好", "测试，测试，测试", "收到了收到了收到了", "跟单跟单跟单跟单", "test test test", "test-test-test", "OK了OK了OK了"])("%s", (s) => {
    for (const t of [整词表, 全表]) {
      const 因 = 无效沟通原因of(s, { 占位词: t, 写入: 之后 });
      expect(["整词重复", "凑字", "敷衍短句"]).toContain(因);
      expect(有内容的沟通(s, { 占位词: t, 写入: 之后 })).toBe(false);
    }
  });
  it("「测试测试测试」就是整词重复，且不拦保存", () => {
    expect(无效沟通原因of("测试测试测试", { 占位词: 整词表, 写入: 之后 })).toBe("整词重复");
    const 判 = 判沟通无意义("测试测试测试", "PHONE", { 占位词: 全表 });
    expect(判.无意义).toBe(false);
    expect(判.种).toBe("整词重复");
  });
  it("同字凑数 / 敷衍短句 / 重复上一条原来怎么判还怎么判", () => {
    expect(无效沟通原因of("哈哈哈哈哈哈", { 占位词: 全表, 写入: 之后 })).toBe("凑字");
    expect(无效沟通原因of("好的收到谢谢", { 占位词: 全表, 写入: 之后 })).toBe("敷衍短句");
    expect(无效沟通原因of("客户明天下午三点来看样", { 占位词: 全表, 重复上一条: true, 写入: 之后 })).toBe("重复上一条");
  });
});

describe("正常话不误伤（有效）", () => {
  it.each([
    "好的好的，明天下午三点来看样",
    "谢谢谢谢，合同收到了",
    "客户确认下周来厂验货",
    "报价 3 万，等他回复",
    "已发样品，对方说下周二回复",
    "电话联系，对方在开会，约周四再打",
    "对方嫌价格高，我说可以谈量大优惠",
    "确认了交期和付款方式，下周签合同",
    "Customer asked for a revised quote and sample",
    "Called twice, no answer, will retry tomorrow",
    "你好，我是小王，想了解一下你们的新品",
    "测试了三次，样品都通过，客户很满意",
    "哈哈，他说下个月来",
    "再见再见之前先约了下次拜访时间",
  ])("%s", (s) => {
    expect(无效沟通原因of(s, { 占位词: 全表, 写入: 之后 })).toBeNull();
    expect(有内容的沟通(s, { 占位词: 全表, 写入: 之后 })).toBe(true);
  });
});

describe("只对上线后新记的生效：旧记录不变", () => {
  it("写入早于启用时刻 = 不重判（拨钟、额度同一函数，所以计时不变）", () => {
    expect(无效沟通原因of("测试测试测试", { 占位词: 整词表, 写入: 之前 })).toBeNull();
    expect(有内容的沟通("测试测试测试", { 占位词: 整词表, 写入: 之前 })).toBe(true);
    expect(无效沟通原因of("测试测试测试", { 占位词: 整词表, 写入: 起 })).toBe("整词重复");
  });
  it("写入时间用 ISO 字符串 / 毫秒数也一样", () => {
    expect(无效沟通原因of("测试测试测试", { 占位词: 整词表, 写入: 之前.toISOString() })).toBeNull();
    expect(无效沟通原因of("测试测试测试", { 占位词: 整词表, 写入: 之后.getTime() })).toBe("整词重复");
  });
  it("没存启用时刻 = 不启用", () => {
    expect(无效沟通原因of("测试测试测试", { 占位词: 表({ 二期: true }), 写入: 之后 })).toBeNull();
    expect(无效沟通原因of("测试测试测试", { 写入: 之后 })).toBeNull();
  });
  it("按设置行造词表：读到启用时刻；存坏了 / 没存 = 不启用", () => {
    const 读 = (v?: string) => 按行造词表(v === undefined ? [] : [{ key: "entWholeWordRepeatStartAt", value: v }]);
    expect(读(JSON.stringify(起.toISOString())).整词起?.getTime()).toBe(起.getTime());
    expect(读("坏的").整词起).toBeNull();
    expect(读().整词起).toBeNull();
  });
});

describe("弹窗的数据与口径", () => {
  beforeEach(() => 知道了());
  it("未计入of 只认二期三条 + 整词重复，一期那几条（太短等）不弹", () => {
    expect(未计入of({ 短沟通: "整词重复" })).toBe("整词重复");
    expect(未计入of({ 超时短沟通: "凑字", 短沟通: "敷衍短句" })).toBe("凑字");
    expect(未计入of({ 未计入: "敷衍短句" })).toBe("敷衍短句");
    expect(未计入of({ 短沟通: "太短" })).toBeNull();
    expect(未计入of({ ok: true })).toBeNull();
    expect(未计入of(null)).toBeNull();
  });
  it("单条：交一条就是一条；点「知道了」才清", () => {
    expect(提醒未计入({ ok: true, 短沟通: "整词重复" })).toBe(true);
    expect(看未计入()).toEqual([{ 原因: "整词重复" }]);
    expect(提醒未计入({ ok: true, 短沟通: "太短" })).toBe(false);
    expect(看未计入()).toHaveLength(1);
    知道了();
    expect(看未计入()).toHaveLength(0);
  });
  it("批量确认：几条不算有效只出一份清单，批结束才出，列出是哪几条", () => {
    批开始();
    记未计入条({ 原因: "整词重复", 名: "卡一" });
    提醒未计入({ ok: true, 未计入: "凑字" }, "卡二");
    expect(看未计入()).toHaveLength(0);
    批结束();
    expect(看未计入().map((c) => c.名)).toEqual(["卡一", "卡二"]);
    expect(无效原因话["整词重复"]).toMatch(/同一个词/);
  });
  it("弹窗组件：固定标题、只有「知道了」、遮罩 / Esc / 叉都不关", () => {
    const 源 = readFileSync("src/components/NotCountedDialog.tsx", "utf8");
    expect(源).toContain('"这不是一次有效的跟进记录"'); // 标题只在「全是 AI 复核中」时换成「已保存」（T-0532 审后修 8）
    expect(源).toContain("mask={{ closable: false }}");
    expect(源).toContain("keyboard={false}");
    expect(源).toContain("closable={false}");
    expect(源.match(/<Button/g)).toHaveLength(1);
    expect(源).toContain("知道了");
    expect(源).not.toMatch(/onCancel|onClose/);
  });
  it("保存后不再是 8 秒自己消失的 message", () => {
    const 源 = readFileSync("src/components/NotCountedTag.tsx", "utf8");
    expect(源).not.toMatch(/message\.warning|duration: 8/);
  });
  it("全站挂了弹窗，记沟通的入口都交条目", () => {
    expect(readFileSync("src/app/layout.tsx", "utf8")).toContain("<NotCountedDialog />");
    for (const f of ["src/app/(app)/customers/[id]/FollowUpForm.tsx", "src/app/(app)/customers/[id]/useQuickSave.tsx", "src/app/(app)/customers/[id]/CompletePlanModal.tsx", "src/app/(app)/projects/[id]/ProjectDetail.tsx", "src/packs/board/ui/overview/BoardTodos.tsx", "src/components/ProposalCard.tsx"]) {
      expect(readFileSync(f, "utf8"), f).toMatch(/提醒(超时)?未计入\(/);
    }
    expect(readFileSync("src/components/ProposalBatch.tsx", "utf8")).toMatch(/批开始\(\)[\s\S]*批结束\(\)/);
  });
});

describe("T-0501 两个矮按钮（手机宽度 ≥40，电脑不变）", () => {
  it("手机媒体查询里给 swap-all / swap-one 的最小高度 40；电脑那段规则没动", () => {
    const css = readFileSync("src/app/styles/07-dashboard.css", "utf8");
    const m = css.match(/@media \(max-width: 767px\) \{ \.pbat-swap-note \{[^\n]*\}/);
    expect(m, "没找到手机段").not.toBeNull();
    // 审后修 7：从只点名这两个类，改成该行全部按钮（含重试、取消）
    expect(m![0]).toContain(".pbat-swap-note > button");
    expect(m![0]).toMatch(/min-height: 40px/);
    expect(css).toContain(".pbat-swap-note > button { flex: none; white-space: nowrap; }");
    const 按钮 = readFileSync("src/components/SwapBar.tsx", "utf8");
    expect(按钮).toContain('"prop-ok pbat-swap-all"');
    expect(按钮).toContain('"cli-link pbat-swap-undo"');
  });
});
