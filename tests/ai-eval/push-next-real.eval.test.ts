/**
 * AI 评测（真接口）：首页 AI「把某项目推进到下一步」要出 1 张推进卡（真模型会把参数键「目标」写成 target，一度一律回「没说推到哪」）。
 * 没有 LLM_API_KEY 整档跳过（CI 不跑）；走 runAgent 真入口 + 真工具 propose_project_node + 测试库，客户、项目、人名全部编造。
 * 过线：出 1 张卡、「到」是下一个进程、库里进程没变。PUSH_EVAL_OUT 给了就把报告（含模型实际写的参数）写进那个文件。跑法：
 *   ( set -a; . ~/CRM/ent-demo-data/.llm-env; set +a; zsh ~/Opensource_CRM/.claude/skills/crm-start/scripts/test-slot.sh vitest -- npx vitest run tests/ai-eval/push-next-real.eval.test.ts )
 */
import { describe, it, expect, vi, afterAll } from "vitest";

const 有真接口 = !!process.env.LLM_API_KEY;
const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "SALES", title: "" } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "../reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { runAgent } from "@/lib/agent/run";
import { TOOLS } from "@/lib/agent/tools";
import { 字典of } from "@/lib/project/nodes";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

afterAll(async () => { vi.restoreAllMocks(); vi.unstubAllEnvs(); 忘掉企业版范围(); await prisma.$disconnect(); });

describe.skipIf(!有真接口)("首页 AI 推进到下一步 真接口评测", () => {
  it("「把云帆一期推进到下一步」：出 1 张卡，确认前库里不动", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb();
    invalidateSettingsCache();
    忘掉企业版范围();
    const u = await prisma.user.create({ data: { email: "ev-yi", name: "乙", title: "销售", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales" } });
    await setSetting("business", { projectMode: true });
    await setSetting(规则.按组织看客户.key, true);
    const 客 = await prisma.customer.create({ data: { name: "云帆科技", phone: "13900000001", salesOwnerId: u.id } });
    const [现, 下] = 字典of(true).节点们.线索;
    const 项目 = await prisma.project.create({ data: { name: "云帆一期", customerId: 客.id, ownerId: u.id, creatorId: u.id, phase: "线索", node: 现 } });
    mocks.user = { ...mocks.user, id: u.id, name: u.name, role: "SALES" };
    const 看 = vi.spyOn(TOOLS.find((t) => t.name === "propose_project_node")!, "run");
    const 话 = "把云帆一期推进到下一步";
    const r = await 以谁的身份(u.id, () => runAgent({ question: 话, 原话: 话, user: { id: u.id, name: u.name }, b: { ...DEFAULT_BUSINESS, projectMode: true } }, { emit: () => {} }));
    const 报告 = `[push-next-real] 模型 ${process.env.LLM_MODEL ?? "(默认)"}｜${r.proposals.length} 张卡｜模型写的参数 ${JSON.stringify(看.mock.calls.map((c) => c[0]))}｜回话 ${r.text.replace(/\s+/g, " ").slice(0, 200)}`;
    console.log(报告);
    if (process.env.PUSH_EVAL_OUT) (await import("node:fs")).writeFileSync(process.env.PUSH_EVAL_OUT, 报告);
    expect(r.proposals, 报告).toHaveLength(1);
    expect(r.proposals[0], 报告).toMatchObject({ kind: "project_node", targetId: 项目.id, 到: { phase: "线索", node: 下 } });
    expect(await prisma.project.findUniqueOrThrow({ where: { id: 项目.id } })).toMatchObject({ phase: "线索", node: 现, result: null });
  }, 300_000);
});
