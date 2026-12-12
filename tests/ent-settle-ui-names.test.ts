/**
 * 金额第一刀·界面（1212A-67D）的纯函数和叫法守卫（不连库、不起浏览器）：
 *   - 开票%：分母空 / 0 / 币种不同 = 空，超过 100% 照实，不封顶
 *   - 叫法只放 lib/project/settle-names.ts 一处：关着「财务管理」仍叫原来的「项目底价」「金额」；src 里别处不许再写死「结算底价」
 *   - 填结算前端校验的话和 C 单一致
 * 没有日历日期、不依赖真实今天。
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { 开票百分比, 开票比字, 填结算前端问题, 清看到的 } from "@/lib/project/settle-view";
import { 底价名, 预计金额名, 结算底价名, 原底价名, 预计成交金额名, 原预计金额名, 预计金额置灰原因, 撤销确认后果话 } from "@/lib/project/settle-names";
import { 订单预计金额只读话, 撤销要原因话, 已确认过话 } from "@/lib/project/settle-words";
import { 源 } from "./css-read";

describe("开票%", () => {
  it("分母空 / 0 / 已开票空 = 空（界面「—」）", () => {
    expect(开票百分比(100, null, "CNY", "CNY")).toBeNull();
    expect(开票百分比(100, undefined, "CNY", "CNY")).toBeNull();
    expect(开票百分比(100, 0, "CNY", "CNY")).toBeNull();
    expect(开票百分比(null, 100, "CNY", "CNY")).toBeNull();
    expect(开票比字(null)).toBe("—");
  });
  it("币种不同不算（比数没有意义）；相同或有一边没写就算", () => {
    expect(开票百分比(100, 200, "USD", "CNY")).toBeNull();
    expect(开票百分比(100, 200, "CNY", "CNY")).toBe(50);
    expect(开票百分比(100, 200)).toBe(50);
    expect(开票百分比(100, 200, "CNY", null)).toBe(50);
  });
  it("一位小数；超过 100% 照实、不封顶；0 已开票 = 0%", () => {
    expect(开票百分比(455, 1000)).toBe(45.5);
    expect(开票百分比(1, 3)).toBe(33.3);
    expect(开票百分比(150, 100)).toBe(150);
    expect(开票百分比(0, 100)).toBe(0);
    expect(开票比字(150)).toBe("150%");
    expect(开票比字(100000)).toBe("100,000%");
    expect(开票比字(45.5)).toBe("45.5%");
    expect(开票比字(0)).toBe("0%");
  });
});

describe("叫法一处定", () => {
  it("关着 = 原叫法，开着 = 新叫法", () => {
    expect(底价名(false)).toBe("项目底价");
    expect(底价名(undefined)).toBe("项目底价");
    expect(底价名(true)).toBe(结算底价名);
    expect(结算底价名).toBe("结算底价");
    expect(原底价名).toBe("项目底价");
    expect(预计金额名(false)).toBe("金额");
    expect(预计金额名(null)).toBe("金额");
    expect(预计金额名(true)).toBe(预计成交金额名);
    expect(预计成交金额名).toBe("预计成交金额");
    expect(原预计金额名).toBe("金额");
  });
  it("话术：置灰原因写明以结算金额为准；撤销话写明提成一起退回、重新确认后再算", () => {
    expect(预计金额置灰原因).toContain("以结算金额为准");
    expect(撤销确认后果话).toBe("这次确认固定的提成会一起退回，重新确认后再算");
    // 服务端拦的话（C 单）和界面置灰原因各是各的，但都得写到「结算金额」
    expect(订单预计金额只读话).toContain("结算金额");
    expect(撤销要原因话).toBe("撤销确认要写原因");
    expect(已确认过话).toBe("结算已经确认过了");
  });
  it("填结算前端校验：空 / 0 / 负 / 没选币种先挡一道", () => {
    expect(填结算前端问题({ 金额: null, 币种: "CNY" })).toBe("请填结算金额");
    expect(填结算前端问题({ 金额: 0, 币种: "CNY" })).toBe("结算金额要大于 0");
    expect(填结算前端问题({ 金额: -1, 币种: "CNY" })).toBe("结算金额要大于 0");
    expect(填结算前端问题({ 金额: 5, 币种: "" })).toBe("请选结算币种");
    expect(填结算前端问题({ 金额: 5, 币种: "USD" })).toBeNull();
  });
});

/** 去掉注释，免得注释里的字当真 */
const 去注释 = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/[^\n]*/g, "$1");
function 所有源码(dir: string): string[] {
  const out: string[] = [];
  for (const n of fs.readdirSync(dir)) {
    const p = path.join(dir, n);
    if (fs.statSync(p).isDirectory()) { if (n !== "generated") out.push(...所有源码(p)); } else if (/\.(ts|tsx)$/.test(n)) out.push(p);
  }
  return out;
}

it("守卫：「结算底价」只写在 settle-names.ts（搜索关键词表里的别名除外），别处用常量；改一处全改", () => {
  const 搜索词文件 = new Set(["lib/enterprise/switch-table.ts", "lib/enterprise/settings-registry.ts"]);
  const 违规: string[] = [];
  for (const f of 所有源码(源)) {
    const 相对 = path.relative(源, f).replaceAll("\\", "/");
    if (相对 === "lib/project/settle-names.ts") continue;
    // 函数名「读结算底价」是标识符，不是叫法
    const 正文 = 去注释(fs.readFileSync(f, "utf8")).replaceAll("读结算底价", "").replaceAll("结算底价名", "");
    正文.split("\n").forEach((行, i) => {
      if (!行.includes("结算底价")) return;
      // 搜索关键词（别名）里必须同时能搜到：留着
      if (搜索词文件.has(相对) && /alias:|"别名"/.test(行)) return;
      违规.push(`${相对}:${i + 1}`);
    });
  }
  expect(违规, `这些地方写死了「结算底价」，改成引用 lib/project/settle-names.ts 的常量：\n${违规.join("\n")}`).toEqual([]);
});

it("守卫：财务管理关着时详情页只在有「结算」数据才摆结算块（没传 = 不摆），叫法一律经 预计金额名 / 底价名 取", () => {
  const 详情 = fs.readFileSync(path.join(源, "app/(app)/projects/[id]/ProjectDetail.tsx"), "utf8");
  expect(详情).toContain("p.结算?.订单 && <ProjectSettle");
  expect(详情).toContain("预计金额名(!!p.结算)");
  expect(详情).toContain("底价名(!!p.结算)");
  const 载 = fs.readFileSync(path.join(源, "app/(app)/projects/[id]/load.ts"), "utf8");
  // 创建人只读视图不给结算；关着时 结算格of 返回 undefined
  expect(载).toContain("...(!创建只读 ? { 结算: await 结算格of(");
  const 卡 = fs.readFileSync(path.join(源, "lib/project/settle-card.ts"), "utf8");
  expect(卡).toMatch(/if \(!结算开着\(\)\) return undefined;/);
});

describe("确认结算入参「看到的」的服务端校验（清看到的）", () => {
  it("对象 + 有限数 + 字符串币种才放行；其余都是 null（按没传，服务端回对不上）", () => {
    expect(清看到的({ 结算金额: 1341200, 币种: "CNY" })).toEqual({ 结算金额: 1341200, 币种: "CNY" });
    for (const 坏 of [null, undefined, 1, "x", [], {}, { 结算金额: "100", 币种: "CNY" }, { 结算金额: Number.NaN, 币种: "CNY" }, { 结算金额: Infinity, 币种: "CNY" }, { 结算金额: 100, 币种: 1 }, { 结算金额: 100 }])
      expect(清看到的(坏)).toBeNull();
  });
  it("不放行多余字段", () => {
    expect(清看到的({ 结算金额: 5, 币种: "USD", 别的: 1 })).toEqual({ 结算金额: 5, 币种: "USD" });
  });
});
