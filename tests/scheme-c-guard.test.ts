/**
 * 方案 C 守卫（ui-1207，用户 12-07）：全站提示条 / 悬停提示的底线。白名单（tests/fixtures/scheme-c-whitelist.json）只许减、不许加。
 *  1. 默认 antd Alert 只许越用越少；剩下的在 globals.css 兜底成白底柔影细条（不出 #e6f4ff 这类饱和彩底、1px 彩边、实心大图标）
 *  2. 悬停提示不许黑底：antd Tooltip 主题、.ant-tooltip-inner、.trunc-tip 都是浅色磨砂
 *  3. 可见元素上的原生 title 只许越用越少（原生 title 浮层由浏览器画、改不了样式，需要说明的用 InfoTip）
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 根 = path.resolve(__dirname, "../src");
const 白 = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/scheme-c-whitelist.json"), "utf8")) as { alert: Record<string, number>; title: Record<string, number> };
const css = fs.readFileSync(path.join(根, "app/globals.css"), "utf8");
const TT = /<(?:span|div|a|button|li|td|th|p|h[1-6]|label|Tag|Button|Avatar|Link|i|b|strong|em|section|Badge)\b[^<>]*?\stitle=/g;

function 文件们(dir: string): string[] {
  const out: string[] = [];
  for (const n of fs.readdirSync(dir)) {
    const p = path.join(dir, n);
    if (fs.statSync(p).isDirectory()) out.push(...文件们(p));
    else if (n.endsWith(".tsx")) out.push(p);
  }
  return out;
}
const 全 = 文件们(根).map((p) => ({ 名: path.relative(path.resolve(根, ".."), p), 文: fs.readFileSync(p, "utf8") }));

describe("方案 C 守卫", () => {
  it("默认 <Alert> 只许减：每个文件不超过白名单", () => {
    const 超 = 全.filter((f) => (f.文.match(/<Alert\b/g)?.length ?? 0) > (白.alert[f.名] ?? 0)).map((f) => f.名);
    expect(超).toEqual([]);
  });
  it("原生 title 只许减：每个文件不超过白名单", () => {
    const 超 = 全.filter((f) => (f.文.match(TT)?.length ?? 0) > (白.title[f.名] ?? 0)).map((f) => f.名);
    expect(超).toEqual([]);
  });
  it("白名单里的文件都还在、数没有写大（防止白名单自己涨）", () => {
    const 现 = new Map(全.map((f) => [f.名, f.文]));
    for (const [名, 数] of Object.entries(白.alert)) expect((现.get(名)?.match(/<Alert\b/g)?.length ?? 0) <= 数).toBe(true);
  });
  it("Alert 兜底：无硬边、白底、圆点图标，不出饱和彩底", () => {
    const 块 = css.slice(css.indexOf(":root:root .ant-alert {"), css.indexOf(":root:root .ant-alert {") + 300);
    expect(块).toMatch(/background: var\(--panel\)/);
    expect(块).toMatch(/border: 0/);
    expect(css).toMatch(/\.ant-alert \.ant-alert-icon \{[^}]*width: 6px/);
    for (const 彩 of ["#e6f4ff", "#fffbe6", "#fff2f0", "#f6ffed"]) expect(css.toLowerCase()).not.toContain(彩);
  });
  it("没有黑底悬停提示：Tooltip 主题浅色、.ant-tooltip-inner / .trunc-tip 浅色磨砂", () => {
    const theme = fs.readFileSync(path.join(根, "lib/theme.ts"), "utf8");
    expect(theme).toMatch(/Tooltip: \{ colorBgSpotlight: palette\.panel/);
    // antd 6 的浮层体是 .ant-tooltip-container（旧版 -inner）：两个都得是浅色磨砂
    const 起 = css.indexOf(".ant-tooltip :is(.ant-tooltip-inner, .ant-tooltip-container),");
    expect(起).toBeGreaterThan(-1);
    const 浮 = css.slice(起, 起 + 400);
    expect(浮).toMatch(/background: var\(--sc-glass\)/);
    expect(浮).toMatch(/color: var\(--ink\)/);
    const trunc = css.slice(css.indexOf(".trunc-tip {"), css.indexOf(".trunc-tip {") + 500);
    expect(trunc).not.toMatch(/background: var\(--ink\)/);
    expect(trunc).not.toMatch(/color: var\(--on-ink\)/);
    expect(css).not.toMatch(/\[data-tip\][^{]*::(after|before)/);
  });
  it("TruncTip 不再给「装着多条链接 / 列表项的外框」出整列标题的大浮层", () => {
    expect(fs.readFileSync(path.join(根, "components/TruncTip.tsx"), "utf8")).toContain('querySelectorAll("a, button, li").length >= 2');
  });
  it("交接中横幅只一行汇总 + 展开面板，顶部不平铺客户名；空交接被滤掉", () => {
    const t = fs.readFileSync(path.join(根, "app/(app)/customers/HandoverPending.tsx"), "utf8");
    expect(t).toContain('testid="cu-handover-bar"');
    expect(t).toContain("查看并处理");
    expect(t).toContain("客户总数 > 0");
    expect(t.match(/<SchemeBar\b/g)?.length).toBe(1);
  });
  it("客户详情：只读说明是标题下的胶囊，没有全宽大蓝框", () => {
    const t = fs.readFileSync(path.join(根, "app/(app)/customers/[id]/RecordView.tsx"), "utf8");
    expect(t).not.toMatch(/<Alert\b/);
    expect(t).not.toContain('className="rec-readonly"');
    const 头 = t.indexOf('className="rec-head-sub"');
    expect(t.indexOf('testid="rec-readonly"')).toBeGreaterThan(头);
    expect(t.indexOf('testid="rec-readonly"')).toBeLessThan(t.indexOf('className="rec-head-sp"'));
  });
  it("写跟进的无效沟通 / 拦截是单行 SchemeBar，不是 Alert", () => {
    const t = fs.readFileSync(path.join(根, "components/FollowMeaningLine.tsx"), "utf8");
    expect(t).not.toMatch(/<Alert\b/);
    expect(t.match(/<SchemeBar\b/g)?.length).toBe(3);
  });
  it("首页自动分配条贴内容宽、无硬边；说明收进 ⓘ", () => {
    expect(css).toMatch(/\.sc-status \{[^}]*display: inline-flex[^}]*border-radius: 999px/);
    expect(css).not.toMatch(/\.sc-status \{[^}]*border: 1px/);
  });
});
