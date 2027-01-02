/**
 * AI 评测（真接口，T-1899）：旧聊天里过了日子的约定，压缩包和文字转发都要照提、卡上记原日子。无 LLM_API_KEY 整档跳过，材料全编。
 * 跑法：( set -a; . ~/CRM/ent-demo-data/.llm-env; set +a; python3 ~/Opensource_CRM/.claude/skills/crm-start/scripts/testq.py run <副本> <任务号> vitest tests/ai-eval/feishu-past-todo-t1899.eval.test.ts )
 */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
vi.mock("@/lib/business", async () => ({ getBusiness: async () => (await import("@/lib/business-config")).DEFAULT_BUSINESS }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
import { prisma } from "@/lib/prisma";
import { resetDb } from "../reset";
import { 北京日 } from "../helpers/beijing-date";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 默认出卡 } from "@/packs/feishu/lib/feishu-direct";
import { 过期句 } from "@/packs/feishu/lib/feishu-todo-past";

const 日 = 86_400_000, 钟 = 1_949_767_200_000; // 某个周三北京 10:00
const 天 = (差: number) => 北京日(钟 + 差 * 日);
const 中 = (d: string) => `${Number(d.slice(5, 7))} 月 ${Number(d.slice(8))} 日`;
const 聊 = `—— ${天(-20)} ——\n客户：设备想再了解一下，你们方便发资料吗\n我：好的，资料一会儿发您\n客户：${中(天(-12))}前给我报价可以吗\n我：没问题，${中(天(-12))}前报给您`;

describe.skipIf(!process.env.LLM_API_KEY)("过了日子的约定（真 AI）", () => {
  let 我: { id: string; name: string }, 客: string;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(钟));
    vi.stubEnv("CRM_ENTERPRISE", "1"); // 不是企业版里的销售就会被当成只读，一张卡都不出
    await resetDb();
    invalidateSettingsCache();
    忘掉企业版范围();
    我 = await prisma.user.create({ data: { email: "me", name: "销售甲", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: 我.id, bizRole: "sales" } });
    客 = (await prisma.customer.create({ data: { name: "星河示例电子", phone: "13800000001", salesOwnerId: 我.id } })).id;
  });
  afterAll(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });
  for (const [名, 额] of [["压缩包", {}], ["文字转发", { 转发: true }]] as const)
    for (const 轮 of [1, 2, 3]) it(`${名} 第 ${轮} 次`, async () => {
      const { 卡们 } = await 默认出卡({ 文: 聊, 我: { ...我, role: "SALES" } as never, 客户: { id: 客, 名: "星河示例电子" }, 围: true, ...额 });
      const 待办 = 卡们.filter((c) => c.kind === "add_plan") as { plannedAt?: string; 过期日?: string }[];
      console.log(`${名}#${轮} 待办=${JSON.stringify(待办.map((c) => [c.plannedAt, c.过期日]))} 话=${过期句(卡们, false)}`);
      expect(卡们.some((c) => c.kind === "add_followup")).toBe(true);
      expect(过期句(卡们, false)).toContain("这条不会记");
      expect(待办.filter((c) => !c.plannedAt && !c.过期日)).toEqual([]);
    }, 300_000);
});
