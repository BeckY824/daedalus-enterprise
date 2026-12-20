/** T-0423 接收设置分档的界面：总开关没开 = 和原来一样（两个开关）；开着 + 标准版 = 只有「接收新线索」；开着 + 付费 = 接收开关 + 日历。无日期、不碰库。 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { 北京日期 } from "./helpers/beijing-date";

const 今天 = 北京日期(0);
const 月话 = `${今天.slice(0, 4)} 年 ${+今天.slice(5, 7)} 月`;

vi.mock("@/app/(app)/settings/actions", () => ({ 改我的接收设置: vi.fn(async () => ({ ok: true })) }));
vi.mock("@/app/(app)/settings/receive-actions", () => ({
  读我的接收月历: vi.fn(async () => ({ ok: false, error: "x" })), 设我的日例外: vi.fn(), 加我的请假: vi.fn(), 删我的请假: vi.fn(), 改我的接收时段: vi.fn(),
}));

async function 渲染(档: { 付费: boolean; 今天: string } | null, 接收 = true) {
  const { default: ReceiveBlock } = await import("@/app/(app)/settings/ReceiveBlock");
  return renderToStaticMarkup(createElement(ReceiveBlock, { 初值: { 接收, 周末假日接收: true, 管理员暂停: false }, 档 }));
}
describe("接收设置分档", () => {
  it("没有档（总开关没开）：原来的两个开关，没有日历", async () => {
    const h = await 渲染(null);
    expect(h).toContain('data-testid="receive-main"');
    expect(h).toContain('data-testid="receive-weekend"');
    expect(h).not.toContain("receive-calendar");
  });
  it("总开关开 + 标准版：只有「接收新线索」，没有周末假日开关、没有日历", async () => {
    const h = await 渲染({ 付费: false, 今天 });
    expect(h).toContain('data-testid="receive-main"');
    expect(h).not.toContain('data-testid="receive-weekend"');
    expect(h).not.toContain("receive-calendar");
  });
  it("总开关开 + 付费：有日历和设置键，没有老的周末假日开关", async () => {
    const h = await 渲染({ 付费: true, 今天 });
    expect(h).toContain('data-testid="receive-calendar"');
    expect(h).toContain('data-testid="receive-cal-gear"');
    expect(h).toContain(月话);
    expect(h).not.toContain('data-testid="receive-weekend"');
  });
  it("付费但本人关了接收：不画日历（关着就是整体停表）", async () => {
    expect(await 渲染({ 付费: true, 今天 }, false)).not.toContain("receive-calendar");
  });
});
