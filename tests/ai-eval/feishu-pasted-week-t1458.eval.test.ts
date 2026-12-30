/**
 * AI 评测（真接口，T-1458）：飞书粘贴的聊天没写日期时，待办日期按收到那天算。时钟固定周一、周四、周日，每句各跑 5 次；
 * 没有 LLM_API_KEY 整档跳过。数据全是编造的。跑法照 next-step-week-real.eval.test.ts，文件换成本文件。
 */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";

const 有真接口 = !!process.env.LLM_API_KEY;
const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "SALES", title: "" } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "../reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { runAgent } from "@/lib/agent/run";
import { 默认出卡 } from "@/packs/feishu/lib/feishu-direct";
import { 网页问话 } from "@/lib/enterprise/feishu-paste-day";
import { 解析相对日期 } from "@/lib/agent/plan-relative-date";
import { 时刻转北京墙钟 } from "@/lib/project/time-fields";
import { 字典of } from "@/lib/project/nodes";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import type { SessionUser } from "@/lib/auth";
import type { Proposal } from "@/lib/agent/proposals";

const 日 = 86_400_000;
// 某个周三北京 10:00；只假 Date，定时器照走
const 周三钟 = 1_949_767_200_000;
const 钟们 = [["周一", 周三钟 - 2 * 日], ["周四", 周三钟 + 日], ["周日", 周三钟 + 4 * 日]] as const;
let 客户id = "";

afterAll(async () => { console.log(结果们.join("\n")); vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); await prisma.$disconnect(); });

const 聊 = (客: string, 我: string) => `帮我记一下和 编造公司 的微信聊天\n王先生 00:10\n${客}\n我 00:12\n${我}`;
const 现场 = 聊("设备用了一段时间，下周三我们想听听你们的回访", "好的，下周三我给您打电话回访");
type 句 = { 名: string; 话: (现在: Date) => string; 该: (现在: Date) => string[]; 定客户?: boolean };
const 算 = (词: string, 现在: Date) => 解析相对日期(词, 现在)!;
const 早几天 = (现在: Date, n: number) => new Date(现在.getTime() - n * 日);
const 今 = (现在: Date) => 时刻转北京墙钟(现在)!.slice(0, 10);
const 月日 = (d: Date) => 今(d).slice(5);
const 句们: 句[] = [
  { 名: "现场", 话: () => 现场, 该: (n) => [算("下周三", n)] },
  { 名: "现场已定客户", 话: () => 现场, 该: (n) => [算("下周三", n)], 定客户: true },
  { 名: "明天后天", 话: () => 聊("明天把图纸发我看看，后天我们再碰一下细节", "好的，明天发您图纸，后天给您打电话对细节"), 该: (n) => [算("明天", n), 算("后天", n)] },
  { 名: "两件事", 话: () => 聊("这周三把报价发我，下周三我们想听听你们的回访", "好的，这周三发您报价，下周三给您打电话回访"), 该: (n) => [算("本周三", n), 算("下周三", n)].filter((d) => d >= 今(n)) },
  { 名: "写了日期", 话: (n) => `帮我记一下和 编造公司 的微信聊天\n${月日(早几天(n, 1))} 王先生\n设备用了一段时间，下周三我们想听听你们的回访\n${月日(早几天(n, 1))} 我\n好的，下周三我给您打电话回访`, 该: (n) => [算("下周三", 早几天(n, 1))].filter((d) => d >= 今(n)) },
  { 名: "一句话", 话: () => "帮我记一下 编造公司：下周三回访他", 该: (n) => [算("下周三", n)] },
];

const 计划日们 = (卡们: Proposal[]) => (卡们 as unknown as { kind: string; plannedAt?: string }[]).filter((c) => c.kind === "add_plan")
  .map((c) => !c.plannedAt ? "" : c.plannedAt.length > 10 ? 时刻转北京墙钟(new Date(c.plannedAt))!.slice(0, 10) : c.plannedAt);
const 结果们: string[] = [];
const 记 = (头: string, 日子: string[], 该: string[]) => {
  const 错 = 日子.filter((d) => d && !该.includes(d));
  结果们.push(`[t1458] ${头}|${错.length ? "错" : 该.every((d) => 日子.includes(d)) ? "对" : "漏"}|给=${日子.join(",")}|该=${该.join(",")}`);
  return 错;
};

describe.skipIf(!有真接口)("飞书粘贴聊天没日期 真接口评测", () => {
  beforeAll(async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb();
    invalidateSettingsCache();
    忘掉企业版范围();
    const u = await prisma.user.create({ data: { email: "ev-yi", name: "乙", title: "销售", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales" } });
    await setSetting("business", { projectMode: true });
    await setSetting(规则.按组织看客户.key, true);
    const 客 = await prisma.customer.create({ data: { name: "编造公司", phone: "13900000001", salesOwnerId: u.id } });
    客户id = 客.id;
    await prisma.project.create({ data: { name: "编造一期", customerId: 客.id, ownerId: u.id, creatorId: u.id, phase: "线索", node: 字典of(true).节点们.线索[0] } });
    mocks.user = { ...mocks.user, id: u.id, name: u.name };
  });

  for (const [周, 钟] of 钟们) {
    describe(周, () => {
      beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(钟); });
      // 改前 = 不给收到时刻（和改之前走的是同一段代码）；写了日期、一句话两版给模型的话一样，只跑改后
      for (const [版, 句] of 句们.flatMap((句) => (["写了日期", "一句话"].includes(句.名) ? ["改后"] : ["改前", "改后"]).map((版) => [版, 句] as const))) {
        it.concurrent.each([1, 2, 3, 4, 5])(`${版} ${句.名} 第 %i 遍`, async () => {
          const 现在 = new Date(钟);
          const r = await 默认出卡({ 文: 句.话(现在), 我: mocks.user as unknown as SessionUser, ...(版 === "改后" ? { 收到: 现在 } : {}), ...(句.定客户 ? { 客户: { id: 客户id, 名: "编造公司" } } : {}) });
          expect(记(`${版}|${周}|${句.名}`, 计划日们(r.卡们), 句.该(现在))).toEqual([]);
        }, 300_000);
      }
    });
  }

  for (const [周, 钟] of 钟们) {
    describe(`网页${周}`, () => {
      beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(钟); });
      it.concurrent.each([1, 2, 3, 4, 5])("网页 现场 第 %i 遍", async () => {
        const r = await 以谁的身份(mocks.user.id, () => runAgent({ question: 网页问话(现场, 钟), 原话: 现场, user: { id: mocks.user.id, name: mocks.user.name }, b: { ...DEFAULT_BUSINESS, projectMode: true } }, { emit: () => {} }));
        expect(记(`改后|${周}|网页`, 计划日们(r.proposals), [算("下周三", new Date(钟))])).toEqual([]);
      }, 300_000);
    });
  }
});
