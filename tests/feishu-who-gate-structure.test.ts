/** 结构守卫：飞书侧不经人点的写跟进，只有 feishu-direct 里一处，且在总闸（直写总闸）之后；以后新增入口绕过总闸会红 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const 目录 = join(__dirname, "../src/packs/feishu/lib");
const 文件们 = readdirSync(目录).filter((f) => /^feishu.*\.ts$/.test(f));
const 读 = (f: string) => readFileSync(join(目录, f), "utf8");

describe("飞书直写总闸结构守卫", () => {
  it("写跟进的调用（默认写卡 / applyProposal）自动写只有 feishu-direct 的一处，别的调用方只剩人点的 card-action", () => {
    const 自动 = 读("feishu-direct.ts");
    expect(自动.split("(依赖.写卡 ?? 默认写卡)(").length - 1).toBe(1);
    expect(自动.split("applyProposal(").length - 1).toBe(1); // 只在 默认写卡 里
    const 调用 = 文件们.filter((f) => f !== "feishu-direct.ts" && /默认写卡\)?\(|依赖\.写卡 \?\? 默认写卡/.test(读(f)));
    // 例外：feishu-card-action 是人点按钮（写待办 / 挑客户写入）才走，不是自动写；新增任何别的文件调用都会红
    expect(调用).toEqual(["feishu-card-action.ts"]);
  });
  it("自动写的那一处在总闸之后，且总闸只在 feishu-direct 的这条路上被调", () => {
    const 自动 = 读("feishu-direct.ts");
    const 闸 = 自动.indexOf("await 直写总闸(");
    const 写 = 自动.indexOf("(依赖.写卡 ?? 默认写卡)(");
    expect(闸).toBeGreaterThan(0);
    expect(写).toBeGreaterThan(闸);
    // 总闸的结果真的改了判定：过不了就变多候选
    expect(自动.slice(闸, 写)).toMatch(/闸果 && !闸果\.过/);
  });
  it("别的飞书文件不许 import applyProposal（自动写入口只能走 feishu-direct）", () => {
    for (const f of 文件们) {
      if (["feishu-direct.ts", "feishu-inbox.ts"].includes(f)) continue; // inbox 是人点候选后的写入；card-action / page-flow 只引类型和撤销
      expect(读(f), f).not.toMatch(/applyProposal\s*\(|\{[^}]*applyProposal[^}]*\}/);
    }
  });
  it("默认写卡的凭据必填（类型上没有问号），自动写带总闸放行的凭据、卡片按钮带「人点」", () => {
    const 自动 = 读("feishu-direct.ts");
    expect(自动).toMatch(/export async function 默认写卡\(我: SessionUser, 卡: Proposal, 凭据: 写入凭据(?:, 选项\?: \{[^}]*\})?\)/); // T-0563：可选第 4 参只带「同批已占客户」，凭据仍必填
    expect(自动).toMatch(/\(依赖\.写卡 \?\? 默认写卡\)\(我, 卡, 凭据\)/);
    expect(读("feishu-card-action.ts")).toMatch(/留底写卡\(依赖\.写卡 \?\? 默认写卡, [^\n]*?\)\(我, c, \{ 种: "人点" \}\)/);
    // 凭据只在总闸放行时才有
    expect(自动).toMatch(/凭据: 写入凭据 \| null = 闸果 && 闸果\.过 \? \{ 种: "过闸", 闸: 闸果 \} : null/);
  });
});
