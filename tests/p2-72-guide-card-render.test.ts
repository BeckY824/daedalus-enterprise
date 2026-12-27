/** 7.2 引导卡渲染：有片才出「看 30 秒视频」，没片页面与之前一致；抽屉宽度不超过视口。无日期、不碰库。 */
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const 视频 = vi.hoisted(() => ({ 值: null as null | { 标题: string; 地址: string } }));
vi.mock("next/navigation", () => ({ usePathname: () => "/customers" }));
vi.mock("@/app/(app)/guide-actions", () => ({ 跳过引导: vi.fn(async () => {}) }));
vi.mock("@/lib/enterprise/guide-core", async (orig) => ({ ...(await orig<object>()), 选节点: () => "import" }));
vi.mock("@/lib/enterprise/guide-video", () => ({ 取引导视频: () => 视频.值 }));

async function 渲染() {
  const { default: GuideCard } = await import("@/components/guide/GuideCard");
  const 身份 = {} as never;
  const 事实 = {} as never;
  return renderToStaticMarkup(createElement(GuideCard, { 身份, 事实, 已跳过: [] }));
}

describe("7.2 GuideCard 有片 / 无片", () => {
  beforeEach(() => { 视频.值 = null; });
  it("无片：只有跳过，没有视频入口", async () => {
    const h = await 渲染();
    expect(h).toContain("跳过");
    expect(h).not.toContain("看 30 秒视频");
  });
  it("有片：多出视频入口，跳过仍在", async () => {
    视频.值 = { 标题: "导入", 地址: "/videos/import.mp4" };
    const h = await 渲染();
    expect(h).toContain("看 30 秒视频");
    expect(h).toContain("跳过");
  });
  it("抽屉宽度封顶视口（375 不撑破）", () => {
    expect(readFileSync("src/components/guide/GuideCard.tsx", "utf8")).toMatch(/<SideDrawer /);
    expect(readFileSync("src/components/kit/SideDrawer.tsx", "utf8")).toContain("min(${宽}px, calc(100vw - 16px))");
  });
});
