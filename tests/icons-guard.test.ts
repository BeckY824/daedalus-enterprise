/** 图标守门：业务代码只从 @/components/icons 引；不许拿打出来的字符当按钮 / 状态符号 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import CloseAnt from "@ant-design/icons/lib/icons/CloseOutlined";
import "@/components/icons/antd";
import { CloseOutlined, LoadingOutlined } from "@/components/icons";

const 全部: string[] = [];
(function 走(d: string) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) 走(p);
    else if (/\.(tsx?|css)$/.test(e.name)) 全部.push(p);
  }
})("src");
const 代码行 = (f: string) => fs.readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").split("\n").map((l) => l.replace(/(^|\s)\/\/.*$/, ""));

describe("图标守门", () => {
  it("不直接从 @ant-design/icons 引（src/components/icons 除外）", () => {
    const 违 = 全部.filter((f) => !f.startsWith(path.join("src", "components", "icons") + path.sep) && 代码行(f).some((l) => /["']@ant-design\/icons(\/|["'])/.test(l)));
    expect(违).toEqual([]);
  });
  it("标签里、三元里、CSS content 里不拿字符当符号", () => {
    const 符 = "[▾▴▸▼✓✔✕✗›‹←↑↓×⌄]";
    const 形 = [
      new RegExp(`>\\s*${符}\\s*<`), // <button>×</button>
      new RegExp(`^\\s*${符}\\s*$`), // 单独一行
      new RegExp(`${符}\\s*</(Link|button|Button|a|SchemeAct|RowLink)>|${符}<LinkPending`), // 行尾 ›
      new RegExp(`[?:]\\s*["']${符}["']`), // 开 ? "▴" : "▾"
      new RegExp(`content:\\s*["']${符}`),
    ];
    // 符号和字写在一起的：「✓ 已存草稿」「← 返回」「收起 ‹」「已领取 ✓」，只查界面文件
    const 连 = [
      /(?:>|["'`]|^\s*)[▾▴▸▼✓✔✕✗›‹←→⌄]\s*[\u4e00-\u9fa5]/,
      /[\u4e00-\u9fa5]\s*[▾▴▸▼✓✔✕✗›‹←→⌄]\s*(?:["'`]|<\/|$)/,
      // 对错号挨着变量也算：「✓ {n} 条」「{名} ✓」（箭头挨着变量是「旧 → 新」这类文字，不拦）
      /(?:>|["'`]|^\s*)[✓✔✕✗]\s*\{/,
      /\}\s*[✓✔✕✗]\s*(?:["'`]|<\/|$)/,
    ];
    for (const 反 of ['<span>✓ 已存草稿</span>', '"已领取 ✓"', '      ← 返回', '>收起 ‹</button>', '      我的反馈 ›', '<span>✓ {n} 条</span>', '<Tag>{名} ✓</Tag>']) expect(连.some((r) => r.test(反)), 反).toBe(true);
    // 拼路径、整句流程是文字，不拦
    for (const 正 of ['const s = `设置 › ${名}`;', '"线索 → 商机 → 订单"', '<span>{栏名} › {项}</span>']) expect(连.some((r) => r.test(正)), 正).toBe(false);
    // 已知误拦：字符串相加拼路径、一行正好断在箭头后面。遇到了改用模板字符串 / 换个断行处，不放宽守门
    for (const 误 of ['"设置 › " + 名', '        商机 →']) expect(连.some((r) => r.test(误)), 误).toBe(true);
    // 键名（Alt ↑ / ↓）、朗读名里的升降序、会签那串纯文字：是文字，不是按钮符号
    const 违 = 全部.flatMap((f) => 代码行(f).filter((l) => !/Alt键|ArrowUp|键:|const 箭 =|会签 /.test(l) && (形.some((r) => r.test(l)) || (f.endsWith(".tsx") && 连.some((r) => r.test(l))))).map((l) => `${f}: ${l.trim()}`));
    expect(违).toEqual([]);
  });
  it("自家图标和 antd 自带的都是圆头线条，类名、朗读名照旧", () => {
    for (const h of [renderToStaticMarkup(createElement(CloseOutlined)), renderToStaticMarkup(createElement(CloseAnt))]) {
      expect(h).toContain("anticon-close");
      expect(h).toContain('aria-label="close"');
      expect(h).toContain('stroke-linecap="round"');
      expect(h).toContain('viewBox="0 0 24 24"');
    }
    expect(renderToStaticMarkup(createElement(LoadingOutlined))).toMatch(/^<span[^>]*anticon-spin[^>]*><svg(?![^>]*anticon-spin)/);
  });
});
