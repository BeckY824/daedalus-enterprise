/**
 * 1213A 小改包 3：待办卡标题数 / 公海提醒回避说明 / 转让框与编辑弹窗报错条滚进视野 / 打分弹窗 Esc。
 * 纯函数 + 源码结构，不连库、不依赖今天的日期。
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { 回海文字, 回避说明 } from "@/lib/enterprise/tri-state-notice";
import { 原负责人冷却天数 } from "@/lib/enterprise/pool-cooldown";

const 读 = (p: string) => fs.readFileSync(p, "utf8");
const 条 = (id: string, 次 = 1) => ({ x: { id, name: id, shortName: null, customerNo: 1, 原负责人: "u1", 第几次: 次, bizLine: "内贸" } as never, 负责人: "u1" });
const 名 = () => "甲";

describe("件1 待办卡标题数 = 我的待办 + 同事计划", () => {
  const rv = 读("src/app/(app)/customers/[id]/RecordView.tsx");
  it("标题三处（右栏卡、项目模式两处节）都用 标题待办数，不再用只算我的 待办数", () => {
    expect(rv).toContain("const 标题待办数 = 待办数 + 同事组数;");
    expect(rv).toContain("<span>待办 {标题待办数 > 0 && 标题待办数}</span>");
    expect(rv).toContain("节(客户详情待办, 标题待办数, null");
    expect(rv).toContain('节(去项目跟进 ? 客户详情待办 : "待办", 标题待办数, null');
    expect(rv).not.toMatch(/节\([^)]*待办[^,]*, 待办数, null/);
  });
  it("「我的待办」组头仍只带我的数（组内数 = 组内行）", () => {
    expect(rv).toContain('组头("我的待办", 待办数,');
  });
});

describe("件2 已回公海提醒：只给原负责人本人那份补回避说明", () => {
  it("1 位：正文带「这位…暂不…」和天数（读 原负责人冷却天数，不写死）", () => {
    const { body } = 回海文字("本人", [条("a")], 名);
    expect(body).toContain("这位你暂时看不到也领不回");
    expect(body).toContain(`${原负责人冷却天数} 天内`);
  });
  it("第 2 次被收回：次数句在前、回避句在后，各占一行", () => {
    const { body } = 回海文字("本人", [条("a", 2)], 名);
    expect(body.split("\n")).toEqual(["这位客户第 2 次被自动收回", 回避说明(1)]);
  });
  it("多位：列表最后一行是「这几位…」", () => {
    const { body } = 回海文字("本人", [条("a"), 条("b")], 名);
    expect(body.split("\n").at(-1)).toBe(回避说明(2));
    expect(回避说明(2)).toContain("这几位");
  });
  it("代收（停用账号的上级）、抄送上级的那份不加", () => {
    for (const 种 of ["代收", "抄送"] as const) {
      expect(回海文字(种, [条("a")], 名).body).not.toContain("领不回");
      expect(回海文字(种, [条("a"), 条("b")], 名).body).not.toContain("领不回");
    }
  });
});

describe("件3 报错条滚进视野（共用一处）", () => {
  const 钩 = 读("src/lib/use-scroll-err.ts");
  it("共用 hook：底边让位写在元素上、按「减弱动态」选滚法", () => {
    expect(钩).toContain("scrollMarginBottom");
    expect(钩).toContain('block: "nearest"');
    expect(钩).toContain("滚法()");
  });
  it("转让框、客户编辑弹窗的报错条都挂这个 hook", () => {
    const tb = 读("src/app/(app)/customers/[id]/TransferBox.tsx");
    expect(tb).toContain("useScrollErr<HTMLDivElement>(错)");
    expect(tb).toContain('<div ref={错条} className="csq-err" role="alert">{错}</div>');
    const cf = 读("src/app/(app)/customers/CustomerForm.tsx");
    expect(cf).toContain("useScrollErr<HTMLDivElement>(成话?.错 ? 成话.话 : null)");
    expect(cf).toContain("ref={成话条}");
    expect(cf).toContain("ref={挂靠条}");
  });
});

describe("件4 能力打分弹窗 Esc：说明浮层是 antd Tooltip，Esc 先收最上层是通用行为，不改", () => {
  it("说明按钮走 InfoTip（antd Tooltip），打分弹窗没有自己的 Esc 处理", () => {
    expect(读("src/components/SchemeC.tsx")).toContain("<Tooltip title={text}");
    expect(读("src/app/(app)/skill-score/ScoreEditor.tsx")).not.toMatch(/Escape|keyboard=|onKeyDown/);
  });
});
