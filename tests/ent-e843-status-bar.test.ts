/**
 * E-843 状态条（说结果）挂到所有记沟通入口：拦截那句和状态条并存；只传了截图没写字也说「还差 N 个字」；录音 / 通话记录 / 聊天记录文件算有效。
 * 服务端渲染成 html 看文字（不开浏览器）
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import FollowMeaningLine, { 首条状态条要出 } from "@/components/FollowMeaningLine";
import { 附件认法, 默认占位词 } from "@/lib/enterprise/tri-state-quota";

const 判定 = { 拦: true, 占位词: 默认占位词, 敷衍词: ["好的", "收到"], 门槛: { 字: 10, 词: 5 } };
const 画 = (p: Record<string, unknown>) => renderToStaticMarkup(createElement(FollowMeaningLine, { 判定, 类型: "PHONE", ...p } as never));

describe("状态条挂入口", () => {
  it("服务端会拦的入口（说结果、不是只提示）：拦的原因和状态条同一个原因，只出一句（标签「不能保存」+ 正文「还差 N 个字，暂不算」）", () => {
    const h = 画({ 内容: "开店的事", 说结果: true });
    expect(h).toContain('data-testid="follow-meaning"');
    expect(h).toContain("还差 6 个字，暂不算");
    expect(h).not.toContain("暂不算，不能保存");
    expect(h).not.toContain("follow-first-status");
    expect(h).not.toContain("这样写会被判为无意义");
    expect(h.match(/还差 6 个字/g)?.length).toBe(1);
  });
  it("拦的开关关着：只有状态条，没有「不能保存」", () => {
    const h = 画({ 内容: "开店的事", 说结果: true, 判定: { ...判定, 拦: false } });
    expect(h).not.toContain("不能保存");
    expect(h).toContain("还差 6 个字");
  });
  it("只提示的入口：只有状态条，testid 照旧 follow-meaning", () => {
    const h = 画({ 内容: "开店的事", 说结果: true, 只提示: true });
    expect(h).toContain('data-testid="follow-meaning"');
    expect(h).not.toContain("follow-first-status");
    expect(h).not.toContain("不能保存");
  });
  it("够字数：拦的没有，状态条说算有效", () => {
    const h = 画({ 内容: "客户在忙回头联系下周再约时间", 说结果: true });
    expect(h).toContain("算有效");
    expect(h).not.toContain("不能保存");
  });
  it("只传了截图没写字：状态条也出，说还差 10 个字；通话记录的图片同样按图片", () => {
    expect(首条状态条要出("", "PHONE", { 图片: true })).toBe(true);
    expect(首条状态条要出("", "PHONE", {})).toBe(false);
    expect(画({ 内容: "", 说结果: true, 附件: { 图片: true } })).toContain("还差 10 个字");
    expect(附件认法({ mime: "image/png", tag: "通话记录" })).toBe("图片");
    expect(附件认法({ mime: "image/png", tag: "聊天记录" })).toBe("图片");
    expect(附件认法({ mime: "application/pdf", tag: "通话记录" })).toBe("录音通话");
    expect(附件认法({ mime: "audio/mp4", tag: null })).toBe("录音通话");
    expect(附件认法({ mime: "text/plain", tag: "聊天记录" })).toBe("聊天记录文件");
  });
  it("带录音：「好的」+ 录音，拦的没有、状态条说带录音 ✓", () => {
    const h = 画({ 内容: "好的", 说结果: true, 附件: { 录音通话: true } });
    expect(h).toContain("已带录音");
    expect(h).not.toContain("不能保存");
  });
  it("任务 / 提醒不出", () => {
    expect(画({ 内容: "开店的事", 类型: "TASK", 说结果: true })).toBe("");
  });
});
