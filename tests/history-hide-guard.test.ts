/**
 * E-679 历史导入项目默认隐藏：写 Customer.lastFollowAt 的地方必须同一个文件里调 清历史隐藏标记（grep 守卫，不连库）。
 * 以后新增写 lastFollowAt 的代码（data: { lastFollowAt … } 或 SET lastFollowAt）没调帮手 → 红，提示要么调帮手、要么进「不用清」名单并写理由。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");
const 写法 = /data:\s*\{[^}]*\blastFollowAt\b|SET\b[^;`]*"?lastFollowAt"?\s*=/g;
const 处数 = (文: string, 式: RegExp) => (文.match(new RegExp(式.source, "g")) ?? []).length;

/** 写 lastFollowAt 却不用清标记的文件（理由写死）。 */
const 不用清: Record<string, string> = {
};
/** 必须调帮手的现有入口（钉住，防正则失效后守卫形同虚设） */
const 必调 = [
  "src/actions/customer-detail-actions.ts",
  "src/actions/customer-project-actions.ts",
  "src/lib/flows/project-follow.ts",
  "src/lib/project/wizard.ts",
  "src/lib/project/from-lead.ts",
  "src/lib/enterprise/dedupe-claim.ts",
  "src/lib/enterprise-import/apply.ts",
  "src/lib/enterprise/customer-merge.ts",
  "src/lib/enterprise/soft-delete.ts",
  "src/lib/enterprise-import/revert.ts",
];

function 全部源码(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== "generated" && e.name !== "node_modules") 全部源码(p, out); }
    else if (/\.(ts|tsx|mjs|cjs)$/.test(e.name)) out.push(p);
  }
  return out;
}

const 读 = (f: string) => fs.readFileSync(path.join(ROOT, f), "utf8");

describe("写 lastFollowAt 的地方要同时清历史隐藏标记", () => {
  const 文件们 = [...全部源码(path.join(ROOT, "src")), ...全部源码(path.join(ROOT, "scripts"))].map((f) => path.relative(ROOT, f));
  const 写的 = 文件们.filter((f) => 处数(读(f), 写法) > 0);

  it("每个文件里写 lastFollowAt 的处数不多于 清历史隐藏标记( 的调用数（不用清名单除外）", () => {
    const 漏 = 写的.filter((f) => !(f in 不用清) && 处数(读(f), 写法) > 处数(读(f), /清历史隐藏标记\(/));
    expect(漏).toEqual([]);
  });

  it("现有 10 个入口都被扫到（正则没失效）", () => {
    for (const f of 必调) expect(写的, f).toContain(f);
  });

  it("向导接着建 / 只建客户接着建 在 src 下的调用都传了 清历史隐藏标记", () => {
    const 漏传: string[] = [];
    let 调用数 = 0;
    for (const f of 文件们) {
      if (!f.startsWith("src/") || f === "src/lib/project/wizard.ts") continue;
      const s = 读(f);
      for (const m of s.matchAll(/(?<![\p{L}\p{N}_])(?:向导接着建|只建客户接着建)\(([^;)\n]+)/gu)) {
        调用数++;
        if (!m[1].includes("清历史隐藏标记")) 漏传.push(`${f}: ${m[0]}`);
      }
    }
    expect(调用数, "一处调用也没扫到：函数改名了或正则失效").toBeGreaterThan(0);
    expect(漏传).toEqual([]);
  });
});
