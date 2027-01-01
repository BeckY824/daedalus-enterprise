/**
 * 金额第一刀·界面（1212A-67D）的纯函数和叫法守卫（不连库、不起浏览器）：
 *   - 开票%：分母空 / 0 / 币种不同 = 空，超过 100% 照实，不封顶
 *   - 叫法只放 lib/project-core/settle-names.ts 一处：关着「财务管理」仍叫原来的「项目底价」「金额」；src 里别处不许再写死「结算底价」
 *   - 填结算前端校验的话和 C 单一致
 * 没有日历日期、不依赖真实今天。
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { 算式没看懂话, 开票百分比, 开票比分母, 开票超可开票, 开票超可开票话, 开票比字, 填结算前端问题, 清看到的, 底价预填, 底价重填话, 能补底价, 底价币种不同 } from "@/packs/finance/lib/settle-view";
import { 底价名, 预计金额名, 结算底价名, 原底价名, 预计成交金额名, 原预计金额名, 预计金额置灰原因, 撤销确认后果话, 默认结算币种 } from "@/lib/project-core/settle-names";
import { 订单预计金额只读话, 撤销要原因话, 已确认过话 } from "@/lib/project-core/settle-words";
import { 搜设置 } from "@/lib/enterprise/settings-registry";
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
    // 分母是可开票金额：合同金额减费用后不大于 0（算不出有意义的百分比）= 「—」
    expect(开票百分比(100, -50, "CNY", "CNY")).toBeNull();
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
  it("订单阶段才叫结算底价：开着 + 订单阶段才新叫法，商机阶段、关着都叫项目底价；不传阶段当订单阶段", () => {
    expect(底价名(true, true)).toBe("结算底价");
    expect(底价名(true, false)).toBe("项目底价");
    expect(底价名(true, undefined)).toBe(结算底价名);
    expect(底价名(false, true)).toBe("项目底价");
    expect(底价名(true)).toBe(结算底价名);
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
    // 框里是认不出的写法（100* / 1++2 / abc）：说是算式没看懂，不再说「请填」；真空值仍是「请填结算金额」
    expect(填结算前端问题({ 金额: null, 币种: "CNY", 认不出: true })).toBe("算式没看懂，请检查（例：100*0.9+50）");
    expect(算式没看懂话).toBe("算式没看懂，请检查（例：100*0.9+50）");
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
    if (相对 === "lib/project-core/settle-names.ts") continue;
    // 函数名「读结算底价」是标识符，不是叫法
    const 正文 = 去注释(fs.readFileSync(f, "utf8")).replaceAll("读结算底价", "").replaceAll("结算底价名", "");
    正文.split("\n").forEach((行, i) => {
      if (!行.includes("结算底价")) return;
      // 搜索关键词（别名）里必须同时能搜到：留着
      if (搜索词文件.has(相对) && /alias:|"别名"/.test(行)) return;
      违规.push(`${相对}:${i + 1}`);
    });
  }
  expect(违规, `这些地方写死了「结算底价」，改成引用 lib/project-core/settle-names.ts 的常量：\n${违规.join("\n")}`).toEqual([]);
});

it("守卫：财务管理关着时详情页只在有「结算」数据才摆结算块（没传 = 不摆），叫法一律经 预计金额名 / 底价名 取", () => {
  const 详情 = fs.readFileSync(path.join(源, "app/(app)/projects/[id]/ProjectDetail.tsx"), "utf8");
  // 1217A-179：结算块和预计成交金额行搬进 ProjectAmountCard.tsx
  const 总览 = fs.readFileSync(path.join(源, "packs/finance/ui/projects/id/ProjectAmountCard.tsx"), "utf8");
  expect(总览).toContain("!p.结算?.订单) return null;\n  return <ProjectSettle");
  expect(总览).toContain("预计金额名(!!p.结算)");
  expect(详情).toContain("底价名(!!p.结算, p.结算?.订单)");
  const 载 = fs.readFileSync(path.join(源, "app/(app)/projects/[id]/load.ts"), "utf8");
  // 创建人只读视图不给结算；关着时 结算格of 返回 undefined
  expect(载).toContain("const 结算 = 企业 && !钱遮 ? await 项目页口.结算格of(");
  const 卡 = fs.readFileSync(path.join(源, "packs/finance/lib/settle-card.ts"), "utf8");
  expect(卡).toMatch(/if \(!结算开着\(\)\) return undefined;/);
});

describe("确认结算入参「看到的」的服务端校验（清看到的）", () => {
  it("对象 + 有限数 + 字符串币种才放行；其余都是 null（按没传，服务端回对不上）", () => {
    expect(清看到的({ 结算金额: 1341200, 币种: "CNY", 底价: 1000 })).toEqual({ 结算金额: 1341200, 币种: "CNY", 底价: 1000, 底价币种: null });
    // 没填底价传 null；底价缺 / 不是数 = 按没传
    expect(清看到的({ 结算金额: 5, 币种: "CNY", 底价: null, 底价币种: "USD" })).toEqual({ 结算金额: 5, 币种: "CNY", 底价: null, 底价币种: "USD" });
    for (const 坏 of [{ 结算金额: 5, 币种: "CNY" }, { 结算金额: 5, 币种: "CNY", 底价: "1" }, { 结算金额: 5, 币种: "CNY", 底价: Number.NaN }]) expect(清看到的(坏)).toBeNull();
    for (const 坏 of [null, undefined, 1, "x", [], {}, { 结算金额: "100", 币种: "CNY" }, { 结算金额: Number.NaN, 币种: "CNY" }, { 结算金额: Infinity, 币种: "CNY" }, { 结算金额: 100, 币种: 1 }, { 结算金额: 100 }])
      expect(清看到的(坏)).toBeNull();
  });
  it("不放行多余字段", () => {
    expect(清看到的({ 结算金额: 5, 币种: "USD", 底价: null, 别的: 1 })).toEqual({ 结算金额: 5, 币种: "USD", 底价: null, 底价币种: null });
  });
});

describe("结算底价币种（预填、重填说明、补底价入口）", () => {
  const 底 = (值: number | null, 币种: string | null, 已固定 = false) => ({ 值, 币种, 已固定 });
  it("币种相同才预填；不同不预填并写明「原来按 USD 填的 1,000，请按 CNY 重填」", () => {
    expect(底价预填(底(1000, "CNY"), "CNY")).toBe(1000);
    expect(底价预填(底(1000, "usd"), "USD")).toBe(1000);
    expect(底价预填(底(1000, "USD"), "CNY")).toBeNull();
    expect(底价预填(底(null, null), "CNY")).toBeNull();
    expect(底价预填(null, "CNY")).toBeNull();
    expect(底价重填话(底(1000, "USD"), "CNY")).toBe("原来按 USD 填的 1,000，请按 CNY 重填");
    expect(底价重填话(底(1000, "CNY"), "CNY")).toBeNull();
    expect(底价重填话(底(null, null), "CNY")).toBeNull();
    expect(底价币种不同(底(1000, "USD"), "CNY")).toBe(true);
  });
  it("补底价入口：已确认 + 能填 + 没固定，且底价没填或币种不同；其余不给", () => {
    const 基 = { 能填: true, 状态: "已确认" as const, 币种: "CNY", 底价: 底(null, null) };
    expect(能补底价(基)).toBe(true);
    expect(能补底价({ ...基, 底价: 底(1000, "USD") })).toBe(true);
    expect(能补底价({ ...基, 底价: 底(1000, "CNY") })).toBe(false);
    expect(能补底价({ ...基, 底价: 底(1000, "USD", true) })).toBe(false);
    expect(能补底价({ ...基, 底价: null })).toBe(false);
    expect(能补底价({ ...基, 能填: false })).toBe(false);
    expect(能补底价({ ...基, 状态: "待确认" })).toBe(false);
  });
  it("结算币种默认人民币（不取项目币种）", () => {
    expect(默认结算币种).toBe("CNY");
  });
});

describe("设置搜索里「可标已开票」的说明按「财务管理」开关取", () => {
  const 取 = (开?: boolean) => 搜设置("可标已开票", new Set(["duties"]), 开 === undefined ? {} : { 财务管理开: 开 }).find((h) => h.项.id === "org.invoice_markers")?.项;
  it("关着 / 不传 = 原说明「谁能标已开票」、搜「财务名单」搜不到；开着 = 写明财务名单和能填结算", () => {
    for (const 关 of [取(), 取(false)]) expect(关?.说明).toBe("谁能标已开票");
    expect(搜设置("财务名单", new Set(["duties"]), { 财务管理开: false }).some((h) => h.项.id === "org.invoice_markers")).toBe(false);
    expect(取(true)?.说明).toContain("财务名单");
    expect(取(true)?.说明).toContain("结算");
    expect(搜设置("财务名单", new Set(["duties"]), { 财务管理开: true }).some((h) => h.项.id === "org.invoice_markers")).toBe(true);
  });
});


// M-金额-02
describe("开票%的分母 = 可开票金额（E-1135 第 2 条 / E-1147），不是结算金额", () => {
  it("合同金额减居间费减其他费用；手改以手改值为准；合同金额没填 = null；不看结算状态和结算金额", () => {
    expect(开票比分母({ contractAmount: 1000, brokerFee: 100, otherFee: 50 })).toBe(850);
    expect(开票比分母({ contractAmount: 1000 })).toBe(1000);
    expect(开票比分母({ contractAmount: 1000, brokerFee: 100, invoiceAmountOverride: 600 })).toBe(600);
    expect(开票比分母({ contractAmount: null, brokerFee: 100 })).toBeNull();
    expect(开票比分母({})).toBeNull();
    // 结算金额、结算状态一概不参与（传进来也不看）
    expect(开票比分母({ contractAmount: 1000, settleAmount: 5, settleStatus: "待确认" } as never)).toBe(1000);
    expect(开票百分比(425, 开票比分母({ contractAmount: 1000, brokerFee: 100, otherFee: 50 }), "CNY", "CNY")).toBe(50);
  });
  it("已开票金额超过可开票金额的提醒：同币种才比；话改成可开票金额", () => {
    expect(开票超可开票(900, 850, "CNY", "CNY")).toBe(true);
    expect(开票超可开票(850, 850, "CNY", "CNY")).toBe(false);
    expect(开票超可开票(900, null, "CNY", "CNY")).toBe(false);
    expect(开票超可开票(900, 850, "USD", "CNY")).toBe(false);
    expect(开票超可开票话).toBe("已开票金额超过可开票金额，请核对；仍可保存。");
  });
});
