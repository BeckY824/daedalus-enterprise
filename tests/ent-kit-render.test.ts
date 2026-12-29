/** UI-1226 公用件（components/kit）：每个件一条渲染用例 */
import { createElement as h, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

const 抽屉: Record<string, unknown>[] = [];
vi.mock("antd", async (orig) => ({ ...(await orig<typeof import("antd")>()), Drawer: (p: Record<string, unknown>) => { 抽屉.push(p); return null; } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {}, push() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

import MetricStrip from "@/components/kit/MetricStrip";
import TaskRow, { GroupTitle, TaskList } from "@/components/kit/TaskRow";
import Section from "@/components/kit/Section";
import SideDrawer from "@/components/kit/SideDrawer";
import { PageHead } from "@/components/ui";

const 画 = (e: ReactElement) => renderToStaticMarkup(e);

it("数字条：链接 / 按钮 / 只读，0 自动变淡，选中不靠框", () => {
  const 出 = 画(h(MetricStrip, { 项: [
    { key: "a", 标签: "逾期", 数: 3, 语气: "逾期", href: "/x", 选中: true, 注: "本周" },
    { key: "b", 标签: "今天", 数: 0, 语气: "留意", 点: () => {} },
    { key: "c", 标签: "总数", 数: "12", 说明: "怎么算的" },
  ] }));
  expect(出).toContain('href="/x"');
  expect(出).toMatch(/data-tone="逾期" data-on="true"/);
  expect(出).toContain('data-tone="淡"');
  expect(出).toContain('aria-pressed="false"');
  expect(出).toContain("说明：怎么算的");
  expect(出).toContain("本周");
  // 数传节点时可点格子的读屏名靠 读数（UI-1226-癸）；不给就只念标签
  const 节 = 画(h(MetricStrip, { 项: [
    { key: "a", 标签: "已回款", 数: h("span", null, "¥ 2 万"), 读数: "¥ 2 万", href: "/x" },
    { key: "b", 标签: "待回款", 数: h("span", null, "5"), 读数: "5", 点: () => {} },
    { key: "c", 标签: "总数", 数: h("span", null, "7"), href: "/y" },
  ] }));
  expect(节).toContain('aria-label="已回款 ¥ 2 万"');
  expect(节).toContain('aria-label="待回款 5"');
  expect(节).toContain('aria-label="总数"');
});

it("清单行：能完成画圆圈、只能看画图标；客户 · 方式；逾期标在行上", () => {
  const 出 = 画(h(TaskList, null, h(GroupTitle, null, "逾期"),
    h(TaskRow, { 标题: "寄样品", 客户: { href: "/customers/c1", 名: "测试客户甲" }, 方式: "电话", 时间: { 短: "4 天前" }, 逾期: true, 完成: () => {} }),
    h(TaskRow, { 标题: "只能看", 图标: "跟" })));
  expect(出).toContain('aria-label="标完成：寄样品"');
  expect(出).toContain(" · 电话");
  expect(出).toContain('data-over="true"');
  expect(出).toContain('class="kit-row-ic">跟');
  expect(出.match(/kit-row-done/g)).toHaveLength(1);
  // 标题和客户名去同一处、键盘只停客户名；没有客户的标题就是字（T-1558）
  const 题 = [...出.matchAll(/class="kit-row-title">(.*?)<\/span>/g)].map((m) => m[1]);
  expect(题[0]).toMatch(/^<a [^>]*href="\/customers\/c1"/);
  expect(题[0]).toContain('tabindex="-1"');
  expect(题[1]).toBe("只能看");
});

it("页头：返回、标题、ⓘ、右侧动作", () => {
  const 出 = 画(h(PageHead, { title: "渠道", subtitle: "口径", 返回: { href: "/overview", 名: "复盘" }, extra: h("button", null, "新建") }));
  expect(出).toContain('href="/overview"');
  expect(出).toContain("返回复盘");
  expect(出).toContain("<h1>渠道</h1>");
  expect(出).toContain("说明：口径");
  expect(出).toContain("page-head-a");
});

it("纸面分组：小标题、数、动作", () => {
  const 出 = 画(h(Section, { 标题: "跟进记录", 数: 2, 动作: h("a", null, "全部") }, "内容"));
  expect(出).toContain("<h2>跟进记录</h2>");
  expect(出).toContain('class="kit-sec-n">2<');
  expect(出).toContain('class="kit-sec-a"');
});

it("抽屉壳：右侧、默认 400 档、贴边去内边距、带公用类名", () => {
  画(h(SideDrawer, { open: true, 贴边: true, rootClassName: "x" }));
  画(h(SideDrawer, { open: true, 宽: 640 }));
  expect(抽屉[0]).toMatchObject({ placement: "right", size: "min(400px, calc(100vw - 16px))", rootClassName: expect.stringMatching(/^side-drawer kit-drawer kit-flush (\S+ )?x$/), styles: { body: { padding: 0 } } });
  expect(抽屉[1]).toMatchObject({ size: "min(640px, calc(100vw - 16px))" });
});
