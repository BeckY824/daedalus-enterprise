/** 接收设置：主开关关时「周末、节假日也接收」整行灰掉（淡字 + 灰开关 + disabled），原值保留；主开关开时恢复。无日期、不碰库。 */
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/actions/member-admin-actions", () => ({ 改我的接收设置: vi.fn(async () => ({ ok: true })) }));

async function 渲染(接收: boolean, 周末假日接收: boolean) {
  const { default: ReceiveBlock } = await import("@/app/(app)/settings/ReceiveBlock");
  return renderToStaticMarkup(createElement(ReceiveBlock, { 初值: { 接收, 周末假日接收, 管理员暂停: false } }));
}
const 第二行 = (h: string) => h.slice(h.indexOf("周末、节假日也接收") - 200);

describe("接收设置第二行灰掉", () => {
  it("主开关关 + 原值开：第二行带灰掉类名、开关 disabled 且仍 checked（原值保留）", async () => {
    const h = 第二行(await 渲染(false, true));
    expect(h).toContain("receive-row-off");
    expect(h).toContain("receive-weekend-sw-off");
    expect(h).toMatch(/data-testid="receive-weekend"[^>]*disabled|disabled[^>]*data-testid="receive-weekend"/);
    expect(h).toContain("ant-switch-checked");
  });
  it("主开关关 + 原值关：同样灰掉", async () => {
    expect(第二行(await 渲染(false, false))).toContain("receive-row-off");
  });
  it("主开关开：不带灰掉标记，开关可点", async () => {
    const h = 第二行(await 渲染(true, true));
    expect(h).not.toContain("receive-row-off");
    expect(h).not.toContain("receive-weekend-sw-off");
    expect(h).not.toMatch(/data-testid="receive-weekend"[^>]*disabled/);
  });
  it("样式：灰掉时用 muted 色与 --toggle-off，不用 !important", () => {
    const css = readFileSync("src/app/(app)/settings/settings.css", "utf8");
    expect(css).toMatch(/\.receive-row-off[^{]*\{[^}]*var\(--text-muted\)/);
    expect(css).toMatch(/receive-weekend-sw-off[^{]*\{[^}]*var\(--toggle-off\)/);
    expect(css.match(/receive[^\n]*!important/)).toBeNull();
  });
});
