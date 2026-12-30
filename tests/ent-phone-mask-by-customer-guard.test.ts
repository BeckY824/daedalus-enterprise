/**
 * 守卫（T-0527 审后修第二轮 2）：客户号码出口必须走 号码脱敏器按客户，不得直接用 号码脱敏器()：
 * 只因市场下级（含隔级）建过项目才看得到的客户，号码要一律藏。枚举 src 里所有 号码脱敏器( 调用点，
 * 不在「按客户版」的，必须登记在下面的清单里并写明理由；清单只许减、不许加（新增客户号码出口走按客户版）。
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 根 = path.resolve(__dirname, "../src");
const 登记: Record<string, string> = {
  "app/(app)/customers/[id]/page.tsx": "客户详情页自己另用 藏全部号 + 仅市管建项目看得到的 处理（page.tsx）",
  "app/(app)/channels/page.tsx": "渠道页：号码是渠道（合作方、中介）自己的电话，不是客户号码，没有「所属客户」可按",
  "app/(app)/dashboard/apply.ts": "只剩改渠道卡落库前的现值核对：渠道自己的电话，不是客户号码（客户卡的现值核对已走按客户版）",
  "lib/research/ent-store.ts": "调研存档，非客户号码",
};
const 代码行 = (s: string) => s.split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l));
const 走 = (dir: string, 出: string[] = []) => {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) 走(p, 出);
    else if (/\.(ts|tsx)$/.test(f.name)) 出.push(p);
  }
  return 出;
};

describe("号码脱敏器 调用点", () => {
  const 点 = 走(根)
    .filter((p) => !p.endsWith("enterprise/phone-mask.ts"))
    .map((p) => ({ 相对: path.relative(根, p), 行: 代码行(fs.readFileSync(p, "utf8")).filter((l) => /号码脱敏器\(/.test(l)) }))
    .filter((x) => x.行.length);
  it("没登记的文件不许直接调 号码脱敏器()", () => {
    expect(点.map((x) => x.相对).filter((r) => !(r in 登记))).toEqual([]);
  });
  it("登记过的文件现在确实还在直接调（改完按客户版就从清单里删掉）", () => {
    const 现 = new Set(点.map((x) => x.相对));
    expect(Object.keys(登记).filter((r) => !现.has(r))).toEqual([]);
  });
  it("登记只剩已接入 / 确属非客户号码的豁免：理由里不许再有「待续」", () => {
    expect(Object.entries(登记).filter(([, 理由]) => /待续|待核/.test(理由) || !理由.trim())).toEqual([]);
  });
  it("原待续清单里的客户号码出口都已改按客户版（不含 号码脱敏器( 直接调用，且用了按客户版）", () => {
    for (const r of ["app/(app)/customers/[id]/actions.ts", "app/(app)/leads/page.tsx", "app/(app)/contacts/page.tsx", "app/(app)/dashboard/candidates.ts", "app/api/ai/stream/route.ts", "packs/feishu/lib/feishu-direct.ts", "lib/enterprise/customer-merge.ts", "packs/feishu/lib/feishu-card-flow.ts", "lib/agent/tool-context.ts"]) {
      const 码 = 代码行(fs.readFileSync(path.join(根, r), "utf8")).join("\n");
      expect(码, r).not.toMatch(/号码脱敏器\(/);
      expect(码, r).toMatch(/号码脱敏器按客户(全集)?\(/);
    }
  });
  it("首页 AI 与 MCP 的工具上下文都经 带号码出口（号 + 按客户）", () => {
    for (const r of ["lib/agent/run.ts", "lib/mcp/tools.ts"]) {
      const 码 = 代码行(fs.readFileSync(path.join(根, r), "utf8")).join("\n");
      expect(码, r).toMatch(/带号码出口\(/);
      expect(码, r).not.toMatch(/号码脱敏器\(/);
    }
  });
  it("已改的客户号码出口都走按客户版", () => {
    for (const r of ["app/(app)/customers/query.ts", "app/(app)/customers/page.tsx", "app/(app)/global-search.ts", "app/(app)/customers/export-action.ts", "app/(app)/customers/[id]/pick.ts", "app/(app)/customers/[id]/history-actions.ts", "app/(app)/customers/[id]/restricted.ts", "lib/enterprise/customer-readonly-card.ts"]) {
      const f = path.join(根, r);
      expect(fs.existsSync(f), `${r} 不存在：守卫清单过期，改名要同步改这里`).toBe(true);
      expect(代码行(fs.readFileSync(f, "utf8")).join("\n"), r).not.toMatch(/号码脱敏器\(/);
    }
  });
  it("src 里出现 客户电话( 的行必须同时带按客户版出口（脱敏客户( / 按( / 按客户 / 号(…id)）", () => {
    const 带出口 = /脱敏客户\(|按\((?:[\w.]*\.)?(?:id|customerId)\)|按客户|号\([^)]*\bid\b/;
    // 行内没有出口名、但号已是按客户版结果的文件，逐个写理由；只许减、不许加
    const 豁免: Record<string, string> = {
      "app/(app)/customers/[id]/pick.ts": "号 = 号码脱敏器按客户([c.id])(c.id) 的结果（pick.ts :50）",
      "app/(app)/customers/query.ts": "成客户行 的 号 由调用方传入，调用方在上面「已改的客户号码出口」清单里走按客户版",
      "lib/research/stream.ts": "从客户页发起背调要能编辑该客户（ent-store 客户背调挡，已核在 stream.ts:180），市管建仅客户对市场管理只读、发起不了；号只当搜索词、不回显",
    };
    const 坏: string[] = [];
    for (const p of 走(根)) {
      if (/(\.d\.ts|primary-contact-phone\.ts)$/.test(p) || path.relative(根, p) in 豁免) continue;
      for (const l of 代码行(fs.readFileSync(p, "utf8"))) if (/(?<!验)客户电话\(/.test(l) && !带出口.test(l) && !/^\s*(import|export )/.test(l)) 坏.push(`${path.relative(根, p)}: ${l.trim().slice(0, 100)}`);
    }
    expect(坏).toEqual([]);
  });
  it("tools.ts、find-name.ts 不许再用公海脱敏(号, …)：号码一律走按客户版", () => {
    for (const r of ["lib/agent/tools.ts", "lib/agent/find-name.ts"]) expect(代码行(fs.readFileSync(path.join(根, r), "utf8")).join("\n"), r).not.toMatch(/公海脱敏\(号,/);
  });
});
