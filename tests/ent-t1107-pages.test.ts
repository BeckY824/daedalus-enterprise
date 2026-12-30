/** T-1107：话术库、教练台没打开 / 没权限分开说，不再回「没有找到这条记录」；给人看的「主管工作台」改叫「销售管理工作台」。 */
import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";

const 态 = vi.hoisted(() => ({ 开: false, 数据: null as unknown }));
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: () => 态.开 }));
vi.mock("@/lib/enterprise/org", async (原) => ({ ...(await 原<object>()), 读组织: async () => ({}) }));
vi.mock("@/packs/coach/lib/script-roles", async (原) => ({ ...(await 原<object>()), 能进话术库: async () => false }));
vi.mock("@/packs/coach/lib/recording-star", async (原) => ({ ...(await 原<object>()), 能进待确认: async () => false }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "u1", role: "SALES" }) }));
vi.mock("@/packs/coach/lib/coach-desk-config", () => ({ 教练台开着: async () => 态.开 }));
vi.mock("@/packs/coach/lib/coach-desk-db", () => ({ 读教练台: async () => (态.开 ? 态.数据 : null) }));
vi.mock("@/packs/coach/ui/coach-desk/CoachDeskView", () => ({ default: () => null }));

import Page from "@/app/(app)/coach-desk/page";
import NoAccessPage from "@/components/NoAccessPage";
import ScriptPage from "@/app/(app)/script-library/page";
import NoScriptAccess from "@/packs/coach/ui/script-library/NoScriptAccess";

beforeEach(() => { 态.开 = false; 态.数据 = null; });
const 出 = async () => { const el = (await Page()) as { type: unknown; props: { 类型?: string; 数据?: unknown } }; return el; };

it("没打开 → 这个功能还没打开", async () => {
  const el = await 出();
  expect(el.type).toBe(NoAccessPage);
  expect(el.props.类型).toBe("未打开");
});
it("开着但没资格 → 没有权限", async () => {
  态.开 = true;
  const el = await 出();
  expect(el.type).toBe(NoAccessPage);
  expect(el.props.类型).toBe("无权限");
});
it("开着且有资格 → 照旧出工作台", async () => {
  态.开 = true; 态.数据 = { 行们: [] };
  expect((await 出()).props.数据).toEqual({ 行们: [] });
});
const 话术页 = async () => (await ScriptPage({ searchParams: Promise.resolve({}) })) as { type: unknown; props: { 类型?: string } };
it("话术库没打开 → 这个功能还没打开", async () => {
  const el = await 话术页();
  expect(el.type).toBe(NoAccessPage);
  expect(el.props.类型).toBe("未打开");
});
it("话术库开着但不在名单 → 照旧的没权限说明", async () => {
  态.开 = true;
  expect((await 话术页()).type).toBe(NoScriptAccess);
});
it("给人看的字里没有「主管工作台」（注释和搜索别名除外）", () => {
  const 文件 = ["packs/coach/ui/settings/CoachDeskCard.tsx", "packs/coach/ui/coach-desk/CoachDeskView.tsx", "packs/coach/ui/coach-desk/coach-desk-actions.ts", "lib/enterprise/nav.ts", "packs/coach/lib/coach-preview.ts", "lib/enterprise/settings-registry.ts", "packs/coach/lib/coach-desk-config.ts"];
  for (const f of 文件) {
    const 文 = readFileSync(`src/${f}`, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/"别名":\[[^\]]*\]/g, "").replace(/能力表\.主管工作台/g, ""); // 能力表的键是代码里的键，不改名
    expect(文, f).not.toContain("主管工作台");
    expect(文, f).toContain("销售管理");
  }
});
