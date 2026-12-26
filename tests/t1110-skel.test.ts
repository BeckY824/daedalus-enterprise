/**
 * 整页打开时正文的占位：外框不动，内容处只放几条细线，不满屏灰卡片。
 */
import { describe, it, expect, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard" }));

import SlotSkeleton from "@/components/SlotSkeleton";

describe("首页 / 切页占位", () => {
  it("没有卡片、不超过 3 条", () => {
    const html = renderToStaticMarkup(createElement(SlotSkeleton));
    expect(html).toContain('data-testid="page-skeleton"');
    expect(html).not.toContain("ant-card");
    expect(html).not.toContain("ant-skeleton");
    expect(html.match(/class="skel-bar"/g)).toHaveLength(3);
  });
});
