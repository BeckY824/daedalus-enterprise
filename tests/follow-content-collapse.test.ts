import { describe, it, expect, vi } from "vitest";
vi.mock("@/lib/llm", () => ({ chatJSON: async () => ({}), getLlmConfig: async () => null }));
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FollowContent } from "@/components/FollowContent";
import { 按总结文组 } from "@/lib/enterprise/feishu-summary";

const 渲 = (c: string, 词?: string) => renderToStaticMarkup(createElement(FollowContent, { content: c, 命中词: 词 }));
describe("跟进正文：聊天原文默认收起", () => {
  const 正文 = 按总结文组("谈了什么：报价", "客户：多少钱\n我：9.8 万");
  it("有分隔线：总结外露，原文在收起的 details 里", () => {
    const h = 渲(正文);
    expect(h).toContain("<details");
    expect(h).not.toMatch(/<details[^>]*\sopen/);
    expect(h).toContain("谈了什么：报价");
    expect(h).toContain("客户：多少钱");
  });
  it("老跟进（没分隔线）照旧整段显示，无 details", () => {
    const h = 渲("电话聊了半小时");
    expect(h).toBe("电话聊了半小时");
  });
  it("搜索命中原文自动展开；命中只在总结里不展开", () => {
    expect(渲(正文, "9.8")).toMatch(/<details[^>]*\sopen/);
    expect(渲(正文, "报价")).not.toMatch(/<details[^>]*\sopen/);
  });
  it("空内容显示占位", () => { expect(渲("")).toBe("—"); });
});
