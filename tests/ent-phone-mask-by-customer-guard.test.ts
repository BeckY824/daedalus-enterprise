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
  "app/(app)/customers/[id]/actions.ts": "撤销快照号码，没有客户 id 入参（待续：调用方补 customerId）",
  "app/(app)/customers/[id]/page.tsx": "客户详情页自己另用 藏全部号 + 仅市管建项目看得到的 处理（page.tsx）",
  "app/(app)/leads/page.tsx": "线索页：只列线索，不含市管建仅的客户（待续核）",
  "app/(app)/contacts/page.tsx": "联系人页（待续：按联系人所属客户走按客户版）",
  "app/(app)/dashboard/candidates.ts": "首页候选（待续）",
  "app/(app)/dashboard/apply.ts": "首页 AI 落库后回显（待续）",
  "app/(app)/channels/page.tsx": "渠道页（待续）",
  "app/api/ai/stream/route.ts": "AI 直写回显（待续：ctx.号 要按客户）",
  "lib/research/ent-store.ts": "调研存档，非客户号码",
  "lib/enterprise/feishu-direct.ts": "飞书机器人 ctx.号（待续）",
  "lib/enterprise/customer-merge.ts": "合并预览（待续）",
  "lib/enterprise/feishu-card-flow.ts": "飞书卡片找人（待续）",
  "lib/agent/run.ts": "AI ctx.号（待续：工具逐客户用按客户版）",
  "lib/mcp/tools.ts": "MCP ctx.号（待续）",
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
  it("已改的客户号码出口都走按客户版", () => {
    for (const r of ["app/(app)/customers/query.ts", "app/(app)/customers/page.tsx", "app/(app)/global-search.ts", "app/(app)/customers/export-action.ts", "app/(app)/customers/[id]/pick.ts", "app/(app)/customers/[id]/history-actions.ts", "app/(app)/customers/[id]/restricted.ts", "lib/enterprise/customer-readonly-card.ts"]) {
      const f = path.join(根, r);
      if (!fs.existsSync(f)) continue;
      expect(代码行(fs.readFileSync(f, "utf8")).join("\n"), r).not.toMatch(/号码脱敏器\(/);
    }
  });
});
