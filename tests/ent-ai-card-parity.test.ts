/**
 * 1213A 补用例：项目页「AI 复盘 / 战前速览」入口 = 动作放行（对拍）。
 * 入口由 读项目详情（load.ts）真算出来（props.AI卡入口），再对同一个人、同一个项目调真动作（直接调 lib + 走 server action 各一遍）：
 *   入口出 = 动作不因权限被拒（成功出卡）；入口不出 = 动作必被拒、模型 0 次调用。
 * 身份：客户负责人、只负责项目看不到客户的、满 90 天的公海原负责人、冷却内的原负责人、别线公海（开关开）、教练范围外、创建人只读。
 * 复盘看「已结束」的项目、速览看「进行中」的项目（入口本来按项目结没结束分开摆），各身份各造一对。
 * 真库、模型打桩、注入固定时钟（整天数毫秒），数据全是编造的。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 对账 } from "@/lib/enterprise/credit";
import { 注入授权读取, 注入开关读取 } from "@/lib/capability";
import { 清授权缓存 } from "@/lib/enterprise/credit-meter";
import type { 授权状态 } from "@/lib/license";
import { 教练范围开关key, 教练范围名单key } from "@/lib/enterprise/coach-scope";

const mocks = vi.hoisted(() => ({ 提示们: [] as string[], 当前人: "" }));
vi.mock("@/lib/llm", () => ({
  llmEnabled: async () => true,
  chatJSON: async (prompt: string) => {
    mocks.提示们.push(prompt);
    if (prompt.includes("战前速览")) return { 一句话现状: "在谈", 上次聊到: "聊了方案", 对方关注点: [], 这次建议问: ["问预算"], 风险提醒: [], 依据记录ids: [1] };
    return { 结论: "在谈", 关键节点: [], 卡点: [], 下次可以怎么做: ["再约"], 依据记录ids: [] };
  },
}));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: mocks.当前人, name: "测试人", role: "SALES" }), getCurrentUser: async () => ({ id: mocks.当前人, name: "测试人", role: "SALES" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/lib/license", async (orig) => ({ ...(await orig<Record<string, unknown>>()), 读授权: () => ({ 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: false, 启用功能: ["*"], 签发时间: "2000-12-01T00:00:00Z" } }) }));

const { 生成项目复盘卡 } = await import("@/packs/board/lib/review-card");
const { 生成战前速览 } = await import("@/lib/agent/prebrief");
const { 项目复盘卡Action } = await import("@/app/(app)/projects/review-card-actions");
const { generatePrebrief } = await import("@/app/(app)/agent/prebrief-actions");
const { 读项目详情 } = await import("@/app/(app)/projects/[id]/load");

const 日 = 86400e3;
const 现 = new Date(20000 * 日 + 4 * 3600e3);
const 授权态: 授权状态 = { 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: false, 启用功能: ["*"], 签发时间: "2000-12-01T00:00:00Z" } };

const U: Record<string, string> = {};
const 建人 = async (名: string, bizRole: string, extra: { line?: string; managerId?: string; role?: string } = {}) => {
  const u = await prisma.user.create({ data: { email: `parity-${名}`, name: 名, title: "", role: extra.role ?? "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(extra.line ? { line: extra.line } : {}), ...(extra.managerId ? { managerId: extra.managerId } : {}) } });
  U[名] = u.id;
  return u.id;
};
const 存 = async (key: string, v: unknown) => { await prisma.setting.upsert({ where: { key }, update: { value: JSON.stringify(v) }, create: { key, value: JSON.stringify(v) } }); invalidateSettingsCache(); 忘掉企业版范围(); };

type 项对 = { 进行: string; 结束: string };
/** 一个身份的场景：造好客户 + 一对项目（进行中 / 已结束），回项目 id 和要用的人 */
type 场景 = { 谁: string; 项: 项对; 说明: string };

const 造一对 = async (客户: string, 字段: Record<string, unknown>, 记沟通人: string): Promise<项对> => {
  const 做 = async (名: string, result: string | null) => {
    const p = await prisma.project.create({ data: { name: 名, customerId: 客户, phase: "商机", node: "方案报价", result, ...字段 } as never });
    const f = await prisma.followUp.create({ data: { customerId: 客户, ownerId: 记沟通人, type: "PHONE", title: "", content: `${名}的沟通：客户说下周再谈方案` } });
    await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: p.id, node: "方案报价" } });
    await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 记沟通人, fromNode: "明确需求", toNode: "方案报价", toPhase: "商机" } });
    return p.id;
  };
  return { 进行: await 做("进行中项目", null), 结束: await 做("已结束项目", "丢单") };
};

const 场景们: Record<string, () => Promise<场景>> = {
  async 客户负责人() {
    const 人 = await 建人("owner", "sales");
    const c = (await prisma.customer.create({ data: { name: "负责人客户", phone: "13800000001", salesOwnerId: 人 } })).id;
    return { 谁: 人, 项: await 造一对(c, { ownerId: 人, creatorId: 人 }, 人), 说明: "客户负责人" };
  },
  async 只负责项目看不到客户() {
    await setSetting("enterprise.rule.org_scope", true);
    const 人 = await 建人("onlyproj", "sales");
    const 别 = await 建人("custowner", "sales");
    const c = (await prisma.customer.create({ data: { name: "别人的客户", phone: "13800000002", salesOwnerId: 别 } })).id;
    return { 谁: 人, 项: await 造一对(c, { ownerId: 人, creatorId: 别 }, 别), 说明: "只负责项目、看不到客户" };
  },
  async 满90天原负责人() {
    await setSetting("enterprise.rule.org_scope", true);
    const 人 = await 建人("prev90", "sales");
    const c = (await prisma.customer.create({ data: { name: "满九十天客户", phone: "13800000003", salesOwnerId: 人 } })).id;
    await prisma.customerPool.create({ data: { customerId: c } });
    const 项 = await 造一对(c, { ownerId: "", creatorId: 人, pooledAt: new Date(现.getTime() - 100 * 日), poolPrevOwnerId: 人 }, 人);
    return { 谁: 人, 项, 说明: "满 90 天的公海原负责人" };
  },
  async 冷却内原负责人() {
    await setSetting("enterprise.rule.org_scope", true);
    const 人 = await 建人("prev1", "sales");
    const c = (await prisma.customer.create({ data: { name: "冷却内客户", phone: "13800000004", salesOwnerId: 人 } })).id;
    await prisma.customerPool.create({ data: { customerId: c } });
    const 项 = await 造一对(c, { ownerId: "", creatorId: 人, pooledAt: new Date(现.getTime() - 1 * 日), poolPrevOwnerId: 人 }, 人);
    return { 谁: 人, 项, 说明: "冷却内的原负责人" };
  },
  async 别线公海() {
    await setSetting("enterprise.pool_by_line.on", true);
    const 老板 = await 建人("boss", "director");
    const 人 = await 建人("otherline", "sales", { line: "内贸" });
    const c = (await prisma.customer.create({ data: { name: "外贸公海客户", phone: "13800000005", bizLine: "外贸", salesOwnerId: 老板 } })).id;
    await prisma.customerPool.create({ data: { customerId: c } });
    return { 谁: 人, 项: await 造一对(c, { ownerId: 人, creatorId: 人 }, 老板), 说明: "别线公海（开关开）" };
  },
  async 教练范围外() {
    const 教练 = await 建人("coach", "coach", { role: "ADMIN" });
    const 他 = await 建人("other", "sales");
    const 范围内 = await 建人("inscope", "sales");
    const c = (await prisma.customer.create({ data: { name: "范围外客户", phone: "13800000006", salesOwnerId: 他 } })).id;
    await 存(教练范围开关key, true);
    await 存(教练范围名单key, { [教练]: [范围内] });
    return { 谁: 教练, 项: await 造一对(c, { ownerId: 他, creatorId: 他 }, 他), 说明: "教练范围外" };
  },
  async 创建人只读() {
    await setSetting("enterprise.rule.org_scope", true);
    const 市 = await 建人("mkt", "marketing_mgr");
    const 销 = await 建人("seller", "sales");
    const c = (await prisma.customer.create({ data: { name: "市场建的客户", phone: "13800000007", salesOwnerId: 销 } })).id;
    return { 谁: 市, 项: await 造一对(c, { ownerId: 销, creatorId: 市 }, 销), 说明: "创建人只读" };
  },
};

let 还原授权: () => void = () => {};
let 还原开关: () => void = () => {};
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现);
  还原授权 = 注入授权读取(() => 授权态);
  还原开关 = 注入开关读取(() => true);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  清授权缓存();
  mocks.提示们 = [];
});
afterEach(async () => {
  await prisma.setting.deleteMany({ where: { key: { startsWith: "ai-card-" } } });
  还原授权();
  还原开关();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  invalidateSettingsCache();
  忘掉企业版范围();
  const r = await 对账();
  expect(r, JSON.stringify(r)).toMatchObject({ 成立: true });
});

/** 用真 load 算这个人对这个项目的入口 */
async function 算入口(谁: string, 项目: string): Promise<{ 复盘: boolean; 速览: boolean }> {
  const u = await prisma.user.findUniqueOrThrow({ where: { id: 谁 }, select: { id: true, name: true, email: true, role: true, title: true, avatar: true } });
  const r = await 以谁的身份(谁, () => 读项目详情(u as never, 项目));
  if (r.种 !== "有") return { 复盘: false, 速览: false };
  return (r.props as unknown as { AI卡入口: { 复盘: boolean; 速览: boolean } }).AI卡入口;
}
const 调 = async (种: "复盘" | "速览", 谁: string, 项目: string) => {
  await prisma.setting.deleteMany({ where: { key: { startsWith: "ai-card-" } } });
  mocks.提示们 = [];
  mocks.当前人 = 谁;
  const 直接 = 种 === "复盘" ? await 生成项目复盘卡(项目, 谁, 现) : await 生成战前速览({ projectId: 项目 }, 谁, { 授权状态: 授权态, 现在: 现 });
  const 直接调模型 = mocks.提示们.length;
  await prisma.setting.deleteMany({ where: { key: { startsWith: "ai-card-" } } });
  mocks.提示们 = [];
  const 动作 = 种 === "复盘" ? await 项目复盘卡Action(项目) : await generatePrebrief({ projectId: 项目 });
  return { 直接, 动作, 直接调模型, 动作调模型: mocks.提示们.length };
};

/** 期望的入口（只写有把握的格；别的格只要求「入口 = 动作」） */
const 期望: Record<string, Partial<{ 复盘: boolean; 速览: boolean }>> = {
  客户负责人: { 复盘: true, 速览: true },
  只负责项目看不到客户: { 速览: false },
  冷却内原负责人: { 复盘: false, 速览: false },
  别线公海: { 复盘: false, 速览: false },
  教练范围外: { 复盘: false, 速览: false },
  创建人只读: { 复盘: false, 速览: false },
};

describe.each(Object.keys(场景们))("入口 = 动作放行：%s", (名) => {
  it("复盘（看已结束项目）、速览（看进行中项目）：入口出则动作成功，不出则直接调和走动作都拒、模型 0 次", async () => {
    const 场 = await 场景们[名]();
    忘掉企业版范围();
    for (const 种 of ["复盘", "速览"] as const) {
      const 项目 = 种 === "复盘" ? 场.项.结束 : 场.项.进行;
      const 入口 = (await 算入口(场.谁, 项目))[种];
      const 期 = 期望[名]?.[种];
      if (期 !== undefined) expect(入口, `${场.说明}·${种}入口`).toBe(期);
      const r = await 调(种, 场.谁, 项目);
      if (入口) {
        expect(r.直接.ok, `${场.说明}·${种}：入口出了，直接调却被拒：${JSON.stringify(r.直接)}`).toBe(true);
        expect(r.动作.ok, `${场.说明}·${种}：入口出了，动作却被拒：${JSON.stringify(r.动作)}`).toBe(true);
        expect(r.直接调模型).toBe(1);
        expect(r.动作调模型).toBe(1);
      } else {
        expect(r.直接.ok, `${场.说明}·${种}：入口不出，直接调却放行了`).toBe(false);
        expect(r.动作.ok, `${场.说明}·${种}：入口不出，动作却放行了`).toBe(false);
        expect(r.直接调模型).toBe(0);
        expect(r.动作调模型).toBe(0);
      }
    }
  });
});
