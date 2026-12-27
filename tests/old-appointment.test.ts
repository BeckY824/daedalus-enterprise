// 约好的日子不再被悄悄清掉（T-1315）：灰字、沿用、清掉后的那句话。时钟固定注入
import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { 原约提示, 带清约, 清掉约话 } from "@/components/OldAppointment";
import { dayjs } from "@/lib/utils";

const 此刻 = new Date(700 * 30 * 86_400_000);
beforeAll(() => { vi.useFakeTimers(); vi.setSystemTime(此刻); });
afterAll(() => { vi.useRealTimers(); });

const 墙 = (天: number) => `${dayjs(此刻).add(天, "day").format("YYYY-MM-DD")} 10:00`;
const 叫 = (天: number) => dayjs(墙(天)).format("M 月 D 日 HH:mm");
const iso = (天: number) => dayjs(墙(天)).toISOString();
const 画 = (原: string | null, 值: string | null) => renderToStaticMarkup(createElement(原约提示, { 原, 值, 沿用: () => {} }));
function 找钮(n: ReactNode): ReactElement<{ onClick: () => void }> | null {
  if (Array.isArray(n)) return n.map(找钮).find(Boolean) ?? null;
  if (!isValidElement<{ onClick?: () => void; children?: ReactNode }>(n)) return null;
  return n.props.onClick ? (n as ReactElement<{ onClick: () => void }>) : 找钮(n.props.children);
}

describe("新建沟通框下面的原约", () => {
  it("有未来的约、日期留空：说原来约的，留空就不再提醒", () => {
    expect(画(墙(7), null)).toContain(`原来约的是 ${叫(7)}，留空就不再提醒`);
  });
  it("默认填了 3 天后：说原来约的，带「沿用」，不说留空", () => {
    const h = 画(墙(7), 墙(3));
    expect(h).toContain(`原来约的是 ${叫(7)}`);
    expect(h).toContain("沿用");
    expect(h).not.toContain("留空");
  });
  it("点「沿用」填回原日期", () => {
    const 沿用 = vi.fn();
    找钮(原约提示({ 原: 墙(7), 值: 墙(3), 沿用 }))!.props.onClick();
    expect(沿用).toHaveBeenCalledWith(墙(7));
  });
  it("已经是原日期：不摆钮", () => expect(画(墙(7), 墙(7))).not.toContain("沿用"));
  it("约已过期、没约：不出", () => {
    expect(画(墙(-2), null)).toBe("");
    expect(画(null, 墙(3))).toBe("");
  });
});

describe("节点推进清掉约后的那句", () => {
  const 原 = (时间: string | null) => ({ 下一步时间: 时间 });
  it("完成节点清掉未到期的约：接一句", () => {
    expect((带清约({ ok: true, 变了: true, 原: 原(iso(7)) }, "已推进到 甲", true) as { 成了话?: string }).成了话).toBe(`已推进到 甲；原来约的 ${叫(7)} 已清掉，记得再约`);
  });
  it("没约、过期、没改成、不是企业版：原样", () => {
    for (const [r, 企] of [[{ ok: true, 变了: true, 原: 原(null) }, true], [{ ok: true, 变了: true, 原: 原(iso(-2)) }, true], [{ ok: true, 变了: false, 原: 原(iso(7)) }, true], [{ ok: true, 变了: true, 原: 原(iso(7)) }, false]] as const) expect(带清约(r, "已推进到 甲", 企)).toBe(r);
  });
  it("记沟通自动推进用同一句", () => {
    expect(清掉约话(iso(7))).toBe(`原来约的 ${叫(7)} 已清掉，记得再约`);
    expect(清掉约话(null)).toBeNull();
  });
});
