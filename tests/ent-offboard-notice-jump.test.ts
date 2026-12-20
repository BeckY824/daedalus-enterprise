import { describe, expect, it } from "vitest";
import { 只代收一位停用者, 通知兜底链接, 离职交接链接, 离职交接看板 } from "@/lib/enterprise/offboard-notice-link";
import { 沉默天数, 超了, 折最近有效, 交接沉默筛选天数 } from "@/lib/enterprise/handover-silence";

// 固定注入的时钟（毫秒常量），期望值全跟着它算，不依赖真实今天
const 现在 = new Date(1_950_000_000_000);
const 天前 = (n: number, 时 = 0) => 现在.getTime() - n * 86_400_000 - 时 * 3_600_000;

describe("E-945 二：已停用同事名下的通知跳离职交接", () => {
  it("新通知带看板链接，给了停用同事 id 就带定位参数", () => {
    expect(离职交接链接()).toBe(离职交接看板);
    expect(离职交接链接("u 1")).toBe(`${离职交接看板}?focus=u%201`);
  });
  it("老通知没有链接、或只链到 /projects：按标题兜底去看板", () => {
    expect(通知兜底链接({ kind: "分配", title: "小张 把已停用同事名下的 76 条改分给了别人", link: null })).toBe(离职交接看板);
    expect(通知兜底链接({ kind: "分配", title: "小张 把已停用同事名下的 76 条改分给了别人", link: "/projects" })).toBe(离职交接看板);
    expect(通知兜底链接({ kind: "三态", title: "停用账号名下 3 位客户待交接超过 15 个工作日", link: undefined })).toBe(离职交接看板);
  });
  it("B42 老通知：标题「已停用同事名下 76 个项目」、link 空、去重键 b42-stopped-owner:<id>，兜底带定位", () => {
    const 原样 = { kind: "交接", title: "已停用同事名下 76 个项目，需你代为安排", link: null };
    expect(通知兜底链接({ ...原样, dedupeKey: "b42-stopped-owner:u9" })).toBe(离职交接链接("u9"));
    expect(通知兜底链接({ ...原样, dedupeKey: "别的键" })).toBe(离职交接看板);
    expect(通知兜底链接({ ...原样, dedupeKey: null })).toBe(离职交接看板);
  });
  it("待认领提醒只涉及一位停用同事的代收行：链接指向看板并定位", () => {
    const 空 = new Map<string, number>();
    expect(只代收一位停用者({ 自己: 0, 渠运: 空, 抄: 空, 代收: new Map([["u9", 1]]) })).toBe("u9");
    expect(只代收一位停用者({ 自己: 0, 渠运: 空, 抄: 空, 代收: new Map([["u9", 1], ["u8", 1]]) })).toBeNull();
    expect(只代收一位停用者({ 自己: 2, 渠运: 空, 抄: 空, 代收: new Map([["u9", 1]]) })).toBeNull();
    expect(只代收一位停用者({ 自己: 0, 渠运: 空, 抄: new Map([["u7", 1]]), 代收: new Map([["u9", 1]]) })).toBeNull();
  });
  it("已有别的链接的、别的通知不动", () => {
    expect(通知兜底链接({ kind: "分配", title: "把已停用同事名下的 2 条改分给了别人", link: "/projects/handover?focus=a" })).toBe("/projects/handover?focus=a");
    expect(通知兜底链接({ kind: "分配", title: "小张 把你名下的 2 条改分给了别人", link: "/projects" })).toBe("/projects");
    expect(通知兜底链接({ kind: "分配", title: "别的通知", link: null })).toBeNull();
  });
});

// P-转-62
describe("E-945 二：多少天没有有效沟通", () => {
  it("按北京自然日算天数；没有有效沟通是 null（页面显示「—」）", () => {
    expect(沉默天数(null, 现在)).toBeNull();
    expect(沉默天数(undefined, 现在)).toBeNull();
    expect(沉默天数(天前(0), 现在)).toBe(0);
    expect(沉默天数(天前(91), 现在)).toBe(91);
  });
  it("超 90 天：严格大于；没有天数的不算超", () => {
    expect(交接沉默筛选天数).toBe(90);
    expect(超了(90)).toBe(false);
    expect(超了(91)).toBe(true);
    expect(超了(null)).toBe(false);
    expect(超了(undefined)).toBe(false);
  });
  it("折最近有效：无效沟通、任务提醒、同号留痕、未来的都不算，取最近一条有效的", () => {
    const 词 = ["跟进", "已联系"] as const as never;
    const 行 = (内容: string, 前: number, 额外: Record<string, unknown> = {}) => ({ 内容, f: { content: 内容, occurredAt: null, createdAt: new Date(天前(前)), type: "PHONE", title: "沟通", ...额外 } });
    const r = 折最近有效([
      { 键: "a", f: 行("客户确认下周来公司签合同，已发报价单", 100).f },
      { 键: "a", ...行("客户确认下周来公司签合同，再约时间", 200) },
      { 键: "a", ...行("跟进", 5) },
      { 键: "a", ...行("客户说下周再看看报价和方案细节", 3, { type: "TASK" }) },
      { 键: "a", ...行("客户说下周再看看报价和方案细节", 2, { title: "同号再次录入" }) },
      { 键: "a", ...行("客户确认下周来公司签合同，未来才到的一条", -3) },
      { 键: "b", ...行("嗯嗯", 1) },
    ], 词, 现在);
    expect(r.get("a")).toBe(天前(100));
    expect(r.has("b")).toBe(false);
    expect(沉默天数(r.get("a"), 现在)).toBe(100);
    expect(超了(沉默天数(r.get("a"), 现在))).toBe(true);
  });
});
