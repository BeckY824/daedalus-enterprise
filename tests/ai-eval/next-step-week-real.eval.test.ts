/**
 * AI 评测（真接口，T-1417 二）：记沟通卡的下一步时间照原话。三句各跑 5 遍；没有 LLM_API_KEY 整档跳过。数据全是编造的。
 * 每张卡（计划卡、沟通卡、项目沟通卡）上的日子都要对：两个日子＝下周三 14:00 或下周五 10:00；下周3＝下周三 14:00；只说下周＝空着。跑法：
 *   ( set -a; . ~/CRM/ent-demo-data/.llm-env; set +a; zsh ~/Opensource_CRM/.claude/skills/crm-start/scripts/test-slot.sh vitest -- npx vitest run tests/ai-eval/next-step-week-real.eval.test.ts )
 */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { businessDayjs } from "@/lib/business-clock";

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
import { 解析相对日期 } from "@/lib/agent/plan-relative-date";
import { 时刻转北京墙钟 } from "@/lib/project/time-fields";
import { 字典of } from "@/lib/project/nodes";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

afterAll(async () => { vi.unstubAllEnvs(); 忘掉企业版范围(); await prisma.$disconnect(); });

vi.mock("@/lib/agent/plan-week-check", async (原) => {
  const m = await 原<typeof import("@/lib/agent/plan-week-check")>();
  return { ...m, 核日子: (...a: Parameters<typeof m.核日子>) => { console.log(`[依据] ${String(a[3])}`, JSON.stringify((a[0] as { plannedAt?: string }).plannedAt)); return m.核日子(...a); } };
});

describe.skipIf(!有真接口)("记沟通下一步时间 真接口评测", () => {
  beforeAll(async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb();
    invalidateSettingsCache();
    忘掉企业版范围();
    const u = await prisma.user.create({ data: { email: "ev-yi", name: "乙", title: "销售", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales" } });
    await setSetting("business", { projectMode: true });
    await setSetting(规则.按组织看客户.key, true);
    const 客 = await prisma.customer.create({ data: { name: "编造甲公司", phone: "13900000001", salesOwnerId: u.id } });
    await prisma.project.create({ data: { name: "编造甲一期", customerId: 客.id, ownerId: u.id, creatorId: u.id, phase: "线索", node: 字典of(true).节点们.线索[0] } });
    mocks.user = { ...mocks.user, id: u.id, name: u.name };
  });

  /** 出的卡里带日子的格：计划卡的 plannedAt、项目沟通卡的下一步时间，都换成北京「日 时:分」；正文里「下周几（日期）」单列 */
  const 问 = async (话: string) => {
    const r = await 以谁的身份(mocks.user.id, () => runAgent({ question: 话, 原话: 话, user: { id: mocks.user.id, name: mocks.user.name }, b: { ...DEFAULT_BUSINESS, projectMode: true } }, { emit: () => {} }));
    console.log(`[next-step-week-real] ${话} → ${r.text} ${JSON.stringify(r.proposals)}`);
    const 卡们 = r.proposals as unknown as { kind: string; plannedAt?: string; 下一步时间?: string; content?: string; title?: string }[];
    expect(卡们.length, r.text).toBeGreaterThan(0);
    const 日子 = 卡们.flatMap((p) => [p.plannedAt && (p.plannedAt.length > 10 ? 时刻转北京墙钟(new Date(p.plannedAt))!.slice(0, 16).replace("T", " ") : p.plannedAt), p.下一步时间]).filter((x): x is string => !!x);
    return { 日子, 正文: 卡们.map((p) => `${p.title ?? ""} ${p.content ?? ""}`).join(" ") };
  };
  const 周三 = () => 解析相对日期("下周三", businessDayjs().toDate())!, 周五 = () => 解析相对日期("下周五", businessDayjs().toDate())!;
  const 早七天 = (d: string) => new Date(Date.parse(d) - 7 * 86_400_000).toISOString().slice(5, 10);

  it.each([1, 2, 3, 4, 5])("两个日子 第 %i 遍", async () => {
    const { 日子, 正文 } = await 问("记一下 编造甲公司：下周三下午两点见面，下周五上午十点我把报价发过去");
    expect(日子.length).toBeGreaterThan(0);
    for (const d of 日子) expect([`${周三()} 14:00`, `${周五()} 10:00`]).toContain(d);
    expect(正文).not.toMatch(new RegExp(`下周[三五]\\s*[（(][^）)]*(?:${早七天(周三())}|${早七天(周五())})`));
  }, 300_000);

  it.each([1, 2, 3, 4, 5])("下周3 第 %i 遍", async () => {
    const { 日子, 正文 } = await 问("记一下 编造甲公司：下周3下午两点见面");
    expect(日子.length).toBeGreaterThan(0);
    for (const d of 日子) expect(d).toBe(`${周三()} 14:00`);
    expect(正文).not.toMatch(new RegExp(`下周[三3]\\s*[（(][^）)]*${早七天(周三())}`));
  }, 300_000);

  it.each([1, 2, 3, 4, 5])("只说下周 第 %i 遍", async () => {
    expect((await 问("记一下 编造甲公司：下周去工厂，对方发图纸给我们")).日子).toEqual([]);
  }, 300_000);
});
