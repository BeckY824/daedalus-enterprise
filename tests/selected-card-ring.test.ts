import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { 去注释, 源 } from "./css-read";

/**
 * 选中＝铺一层淡蓝底（用户 12-26，换掉 12-25 的只用边框）：卡片 / 选项块类的选中态一律 --sel-bg，不描边、不另起颜色、不画底条。
 * 认法：选择器最后一段的类名带 card / opt，且带选中记号（.on / .is-on / -on / aria-*="true"）。
 * 左栏、分段滑块、列表筛选胶囊、表格行、菜单不是卡片，不归这里管。
 * 复盘页的数字条（公用件 MetricStrip，12-25 用户一轮审看换掉四张数字卡）除外：同一天用户改口「点击逾期、今天到期这些不用蓝色边框」，只加粗卡名
 */
const 全部样式 = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true })
  .flatMap((e) => e.isDirectory() ? 全部样式(path.join(d, e.name)) : e.name.endsWith(".css") ? [path.join(d, e.name)] : []);

const 是选中卡 = (选择器: string) => {
  const 末 = 选择器.replace(/:not\([^()]*\)/g, "").trim().split(/[\s>+~]+/).pop() ?? "";
  return /\.[\w-]*(card|opt)(?![a-z])[\w-]*/.test(末)
    && /\.(on|is-on)(?![\w-])|\.[\w-]*(card|opt)-on(?![\w-])|\[aria-(pressed|checked|selected)="?true"?\]/.test(末);
};

const 规则 = 全部样式(源).flatMap((f) => [...去注释(fs.readFileSync(f, "utf8")).matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .flatMap((m) => m[1].split(/,(?![^()]*\))/).map((s) => ({ 文件: path.relative(源, f), 选择器: s.trim(), 体: m[2] })))
  .filter((r) => 是选中卡(r.选择器)));

const 值们 = (体: string, 属性: RegExp) => 体.split(";").map((x) => x.trim()).filter((x) => 属性.test(x.split(":")[0].trim())).map((x) => x.slice(x.indexOf(":") + 1).trim());

describe("卡片类选中只铺 --sel-bg", () => {
  it.each([".appr-opt.on", ".dl-card-on"])("%s 铺底", (类) => {
    expect(规则.some((r) => r.选择器.includes(类) && 值们(r.体, /^background$/).includes("var(--sel-bg)"))).toBe(true);
  });
  it("复盘数字卡选中不画框", () => {
    const 中 = 全部样式(源).flatMap((f) => [...去注释(fs.readFileSync(f, "utf8")).matchAll(/([^{}]+)\{([^{}]*)\}/g)])
      .filter((m) => /\.kit-metric\[data-on\]/.test(m[1]));
    expect(中.length).toBeGreaterThan(0);
    expect(中.flatMap((m) => 值们(m[2], /^box-shadow$/)).filter((v) => v !== "none")).toEqual([]);
  });
  it.each([".csq-chip[aria-checked", ".cp-chip.btn.on", ".cp-btn.on"])("单选小块 %s 只铺底，不描边、字不变色", (类) => {
    const 中 = 全部样式(源).flatMap((f) => [...去注释(fs.readFileSync(f, "utf8")).matchAll(/([^{}]+)\{([^{}]*)\}/g)])
      .filter((m) => m[1].includes(类));
    expect(中.some((m) => 值们(m[2], /^background$/).includes("var(--sel-bg)"))).toBe(true);
    expect(中.flatMap((m) => 值们(m[2], /^(box-shadow|color)$/))).toEqual([]);
  });
  it("选中态只有这一种底，不写影子、不画底条", () => {
    /* transparent / 卡本来的底色只是盖住悬停那层灰，不算铺底 */
    const 坏 = 规则.filter((r) =>
      /::(after|before)/.test(r.选择器)
        /* 带 mask 的伪元素是图标（外观选项右下的圆头对勾），background 是图标的墨色，不是铺底或底条 */
        ? 值们(r.体, /^background$/).some((v) => v !== "var(--sel-bg)") && !/(^|;)\s*(-webkit-)?mask(-image)?\s*:\s*url\(/.test(r.体)
        : 值们(r.体, /^background(-color|-image)?$/).some((v) => v !== "transparent" && v !== "var(--shell-card-bg)" && v !== "var(--sel-bg)")
          || 值们(r.体, /^box-shadow$/).some((v) => v !== "none")
    ).map((r) => `${r.文件} ${r.选择器}`);
    expect(坏).toEqual([]);
  });
  it("描边环两个旧令牌不再有人用", () => {
    expect(全部样式(源).filter((f) => /--ring-(select|chip)/.test(去注释(fs.readFileSync(f, "utf8"))))).toEqual([]);
  });
  it("勾中的行悬停：钉住列的渐隐和底色块同两层颜色，不露一截发白", () => {
    const 找 = (文件: string, 含: string[]) => [...去注释(fs.readFileSync(path.join(源, "app/styles", 文件), "utf8")).matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter((m) => 含.every((x) => m[1].includes(x))).flatMap((m) => 值们(m[2], /^background$/));
    const 块 = 找("06-visual-system.css", ["ant-table-row-selected:hover", "::before"]);
    expect(块).toHaveLength(1);
    expect(找("15-cust-list-la-lb.css", ["ant-table-row-selected:hover", "::after"])).toEqual(块);
  });
});
