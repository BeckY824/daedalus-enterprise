/**
 * E-679 历史导入项目默认隐藏：写 Customer.lastFollowAt 的地方必须同一个文件里调 清历史隐藏标记（grep 守卫，不连库）。
 * 以后新增写 lastFollowAt 的代码（data: { lastFollowAt … } 或 SET lastFollowAt）没调帮手 → 红，提示要么调帮手、要么进「不用清」名单并写理由。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");
const 写法 = /data:\s*\{\s*lastFollowAt\b|SET\s+"?lastFollowAt"?\s*=/;

/** 写 lastFollowAt 却不用清标记的文件（理由写死）。 */
const 不用清: Record<string, string> = {
  "src/lib/sync/local.ts": "团队同步回放重算派生列；企业版不同步",
};
/** 必须调帮手的现有入口（钉住，防正则失效后守卫形同虚设） */
const 必调 = [
  "src/app/(app)/customers/[id]/actions.ts",
  "src/app/(app)/customers/[id]/project-actions.ts",
  "src/lib/project/db.ts",
  "src/lib/project/wizard.ts",
  "src/lib/project/from-lead.ts",
  "src/lib/enterprise/dedupe-claim.ts",
  "src/lib/enterprise-import/apply.ts",
  "src/lib/enterprise/customer-merge.ts",
  "src/lib/enterprise/soft-delete.ts",
  "src/lib/enterprise-import/revert.ts",
];

function 全部源码(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== "generated") 全部源码(p, out); }
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

describe("写 lastFollowAt 的地方要同时清历史隐藏标记", () => {
  const 写的 = 全部源码(path.join(ROOT, "src")).map((f) => path.relative(ROOT, f)).filter((f) => 写法.test(fs.readFileSync(path.join(ROOT, f), "utf8")));

  it("每个写 lastFollowAt 的文件都调 清历史隐藏标记（sync/local.ts 除外）", () => {
    const 漏 = 写的.filter((f) => !(f in 不用清) && !/清历史隐藏标记\(/.test(fs.readFileSync(path.join(ROOT, f), "utf8")));
    expect(漏).toEqual([]);
  });

  it("现有 10 个入口都被扫到（正则没失效）", () => {
    for (const f of 必调) expect(写的, f).toContain(f);
    expect(Object.keys(不用清).every((f) => 写的.includes(f))).toBe(true);
  });
});
