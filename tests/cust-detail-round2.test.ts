import { describe, it, expect } from "vitest";
import { 已立项天数 } from "@/lib/project/project-fields";
import { 停留字 } from "@/app/(app)/projects/[id]/ProjectStages";
import { 行是空的 } from "@/app/(app)/projects/[id]/OnlyFilled";
import fs from "node:fs";
import path from "node:path";

/** 客户详情二轮（12-07）：当前节点停留天数按自然日数，时钟由参数注入，期望值跟着输入日期算 */
describe("节点停留天数", () => {
  // 起点取现在往前 60 天当地 23:30（不写死日历日期），终点按天数推到当地 00:05
  const 基 = new Date(Date.now() - 60 * 864e5);
  const 进 = new Date(基.getFullYear(), 基.getMonth(), 基.getDate(), 23, 30);
  const 过 = (天: number) => new Date(基.getFullYear(), 基.getMonth(), 基.getDate() + 天, 0, 5);
  it.each([0, 1, 3, 40])("进节点后第 %i 天", (天) => {
    expect(已立项天数(进, 过(天))).toBe(天);
  });
  it("时钟早于起点不出负数", () => expect(已立项天数(进, 过(-2))).toBe(0));
  it("文案", () => {
    expect(停留字(0)).toBe("今天刚进");
    expect(停留字(5)).toBe("已停留 5 天");
  });
});

/** 只显已填：判空只看行的结构（没有 DOM 环境，用最小替身）；常显三类不管填没填都不藏 */
type 替身 = { keep?: boolean; 内含?: boolean; 值们: string[]; 有空标?: boolean };
const 行 = (x: 替身) => ({
  hasAttribute: (n: string) => n === "data-keep" && !!x.keep,
  querySelector: (q: string) => (q.includes("data-keep") || q.includes("data-required") ? (x.内含 ? {} : null) : q === "[data-empty]" ? (x.有空标 ? {} : null) : null),
  children: [{ textContent: "标签" }, ...x.值们.map((t) => ({ textContent: t }))],
}) as unknown as Element;
describe("只显已填：哪些行算没填", () => {
  it("值是「—」且带空标记 = 没填（藏）", () => expect(行是空的(行({ 值们: ["—"], 有空标: true }))).toBe(true));
  it("填了的不藏", () => expect(行是空的(行({ 值们: ["张三"], 有空标: false }))).toBe(false));
  it("节点点名必填的项（data-required）常显", () => expect(行是空的(行({ 值们: ["—"], 有空标: true, 内含: true }))).toBe(false));
  it("身份项（data-keep）常显", () => expect(行是空的(行({ 值们: ["—"], 有空标: true, keep: true }))).toBe(false));
  it("带操作入口的项（「—」外还有别的字，如标为待核）常显", () => expect(行是空的(行({ 值们: ["—", "标为待核"], 有空标: true }))).toBe(false));
});

describe("横线定稿：模块标题下不画线，同类多条统一最浅细线 --line-soft", () => {
  const css = fs.readFileSync(path.resolve("src/app/globals.css"), "utf8");
  const 尾 = css.slice(css.lastIndexOf("横线定稿（12-07）"));
  it("卡头不再有 inset 影线和下边框", () => {
    expect(css).toMatch(/\.proj-fold > \.ant-card > \.ant-card-head \{(?=[^}]*border-bottom: 0;)(?=[^}]*box-shadow: none;)[^}]*\}/);
  });
  it("待办条与条之间用 --line-soft", () => expect(尾).toMatch(/\.rec-task \+ \.rec-task \{ border-top: 1px solid var\(--line-soft\); \}/));
  it("沟通、联系人条间线也是 --line-soft", () => {
    expect(css).toMatch(/\.rec-tl-item \{[^}]*border-bottom: 1px solid var\(--line-soft\)/);
    expect(css).toMatch(/\.rec-cg \+ \.rec-cg::before[^{]*\{[^}]*background: var\(--line-soft\)/);
  });
});
