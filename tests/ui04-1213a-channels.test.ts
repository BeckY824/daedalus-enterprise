/* 1213A UI-04 渠道页视觉余项（静态守卫，不度量；度量在 ent-design-ca1-layout.ui.test.ts 末尾，以 PR CI 为准）：
   1-二-2 KPI 标签一行、说明进 ⓘ、副标题不留孤儿字；1-二-3 「未填属性」中性灰；
   2-一-2d 底表缩列（负责人入屏）、页底避让 AI 浮球（已有，钉住）；分段名原生 title 换 antd Tooltip，scheme-c 白名单收紧。 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 读 = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8");
const 面 = 读("src/app/(app)/channels/ChannelDash.tsx");
const 视图 = 读("src/app/(app)/channels/ChannelsView.tsx");
const 卡样式 = 读("src/app/(app)/channels/chan-kpi-cards.css");
const TT = /<(?:span|div|a|button|li|td|th|p|h[1-6]|label|Tag|Button|Avatar|Link|i|b|strong|em|section|Badge)\b[^<>]*?\stitle=/g;

describe("1-二-2 KPI 标签 / 说明 / 副标题", () => {
  it("六格标签都走同一个「标签」：文字一行省略 + ⓘ（antd Tooltip），不再手写两份", () => {
    expect(面).toContain('<span className="chan-dash-kk-t">{字}</span>');
    expect(面).not.toMatch(/<span className="chan-dash-kk">[^<{\s]/);
    for (const 字 of ['标签("总线索", (', '标签("商机"', '标签("订单"', '标签("成交额"', '标签("投入 / ROI")']) expect(面).toContain(字);
  });
  it("标签一行：nowrap + 文字省略号，ⓘ 不缩、与文字隔 6px（全 .chan-dash 内，不动 globals）", () => {
    expect(卡样式).toMatch(/\.chan-dash-kk \{[^}]*display: flex;[^}]*gap: 6px;[^}]*white-space: nowrap/);
    expect(卡样式).toMatch(/\.chan-dash-kk-t \{[^}]*text-overflow: ellipsis;[^}]*white-space: nowrap/);
    expect(卡样式).toMatch(/\.chan-dash-kk > \.chan-dash-q \{[^}]*flex: none/);
  });
  it("成交额「按进订单的时间」收进 ⓘ；副标题只在多币种时留，单币种不留一行", () => {
    expect(面).toContain('标签("成交额", "按进订单的时间算');
    expect(面).toMatch(/const 成交副行 = 成交段\.length > 1 \? `\+ \$\{成交段\.slice\(1\)\.join\(" · "\)\}` : "";/);
    expect(面).toContain("{成交副行 && <span");
  });
  it("副标题不用 overflow-wrap: anywhere（会把单字甩到下一行），改按词折 + text-wrap: pretty", () => {
    expect(卡样式).toMatch(/\.chan-dash-kpi \.chan-dash-ks \{[^}]*overflow-wrap: break-word;[^}]*text-wrap: pretty/);
  });
});

describe("1-二-3 未填属性中性灰", () => {
  it("环形图 / 图例里「未填属性」和「其他」一样走 chan-c-other（field-line 灰），不占彩色档", () => {
    expect(面).toContain('new Set(["其他", "未填属性"])');
    expect(面).toContain('中性段.has(名) ? "chan-c-other"');
    const 表 = 读("src/app/styles/08-lists.css");
    expect(表).toContain(".chan-dash-donut circle.chan-c-other { stroke: var(--field-line); }");
    expect(表).toContain(".chan-dash-legend i.chan-c-other { background: var(--field-line); }");
  });
});

describe("2-一-2d 底表", () => {
  it("按子渠道表：负责人 / 数字列写了最小宽，DataList 开缩列查询（768 以上放不下就一起收窄，负责人不被推到钉住列底下）", () => {
    expect(视图).toMatch(/key: "channelOwnerName",[^\n]*最小宽: 104/);
    expect(视图).toContain('缩列查询="(min-width: 768px)"');
    expect(视图).toMatch(/title: "渠道", key: "name",[^\n]*最小宽: 判开 \? 140 : 156/);
  });
  it("页底避让 AI 浮球已有：正文底留 --ai-room，渠道页不在例外里", () => {
    const 坞 = 读("src/app/styles/11-ai-dock.css");
    expect(坞).toContain(".has-ai-fab .app-content:not(:has(.cli-composer-sticky)) { padding-bottom: var(--main-pb, var(--ai-room)) !important; }");
    expect(坞).not.toMatch(/:has\(:is\([^)]*chan-/);
  });
});

describe("分段名原生 title → antd Tooltip + scheme-c 白名单", () => {
  it("环形图例的分段名用 Tooltip，不再带原生 title", () => {
    expect(面).toContain("<SegName 名={s.名} />");
    expect(面).toContain("<Tooltip title={截 ? 名 : null}>");
    expect(面).not.toContain("title={s.名}>{s.名}");
  });
  it("白名单里 ChannelDash.tsx 的数 = 现在的实数（收紧到底，不留空额）", () => {
    const 白 = JSON.parse(读("tests/fixtures/scheme-c-whitelist.json")).title["src/app/(app)/channels/ChannelDash.tsx"];
    expect(白).toBe(面.match(TT)?.length ?? 0);
  });
});
