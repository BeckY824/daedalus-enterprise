/**
 * AI 评测（真接口，T-1464）：时钟固定周一，5 句相对日期经飞书出卡，打印每句算出的日子和张数。
 * 没有 LLM_API_KEY 整档跳过。数据全是编造的。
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
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 默认出卡 } from "@/packs/feishu/lib/feishu-direct";
import { 解析相对日期 } from "@/lib/agent/plan-relative-date";
import { 时刻转北京墙钟 } from "@/lib/project/time-fields";
import { 字典of } from "@/lib/project/nodes";
import type { SessionUser } from "@/lib/auth";

const 日 = 86_400_000;
// 某个周一北京 10:00（某个周三 10:00 减两天）；只假 Date，定时器照走
const 周一钟 = 1_949_767_200_000 - 2 * 日;
const 结果们: string[] = [];

afterAll(async () => { console.log(结果们.join("\n")); vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); await prisma.$disconnect(); });

describe.skipIf(!有真接口)("下周二等相对日期 真接口评测", () => {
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
    await prisma.project.create({ data: { name: "编造一期", customerId: 客.id, ownerId: u.id, creatorId: u.id, phase: "线索", node: 字典of(true).节点们.线索[0] } });
    mocks.user = { ...mocks.user, id: u.id, name: u.name };
  });

  beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(周一钟); });

  it.each([
    ["下周二我给您致电确认付款方式", "下周二"],
    ["下周二上午十点再聊", "下周二"],
    ["这周五把样品寄出", "本周五"],
    ["下周一开会定稿", "下周一"],
    ["周二我再打给您", "周二"],
  ])("%s", async (话, 词) => {
    const 现在 = new Date(周一钟);
    const 该 = 解析相对日期(词, 现在)!;
    const 文 = `帮我记一下和 编造公司 的微信聊天\n王先生 00:10\n${话}\n我 00:12\n好的`;
    const r = await 默认出卡({ 文, 我: mocks.user as unknown as SessionUser, 收到: 现在 });
    const 日子 = (r.卡们 as unknown as { kind: string; plannedAt?: string }[]).filter((c) => c.kind === "add_plan")
      .map((c) => !c.plannedAt ? "空" : c.plannedAt.length > 10 ? 时刻转北京墙钟(new Date(c.plannedAt))! : c.plannedAt);
    结果们.push(`[t1464] ${话}|张数=${日子.length}|给=${日子.join(",")}|该=${该}|全部卡=${r.卡们.map((c) => (c as { kind: string }).kind).join(",")}`);
    expect(日子.map((d) => d.slice(0, 10))).toEqual([该]);
  }, 300_000);
});
