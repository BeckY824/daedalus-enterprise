/**
 * 1213A 补用例（复盘卡 / 战前速览共用的花钱闸）：
 *  1. 次数闸在权限判完之后、真正调模型之前：没权限 / 资料不够 / 创建人只读 / 视图只读 / 别线公海拒的，不占当日次数、不留在途占位；
 *     调了模型报错的算一次（花了钱），在途占位照放掉。
 *  3. 别线公海只读：两个动作直接调都拒，模型 0 次调用（对照：开关关着同一个人放行）。
 *  4. 被遮金额的角色整链：沟通原文里的「¥12,000」「1.2万」「USD 500」不进送模型的提示词；没被遮的人照旧有。
 *  5. 当日次数 / 在途占位记在 Setting：每人一行不随天数长、崩掉残留的在途行下次占位时顺手清；这些键不出现在同步、设置页取数、操作日志里。
 * 真库、模型打桩、注入时钟（固定一个整天数毫秒，不依赖真实今天）；人名、金额全是编造的。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 对账 } from "@/lib/enterprise/credit";
import { 注入授权读取, 注入开关读取 } from "@/lib/capability";
import { 清授权缓存 } from "@/lib/enterprise/credit-meter";
import type { 授权, 授权状态 } from "@/lib/license";
import { beijingDay } from "@/lib/business-clock";
import { 资料不够话, AI没配置话 } from "@/lib/ai-card-entry";
import { 同步的设置 } from "@/lib/sync/tables";

const mocks = vi.hoisted(() => ({
  抛: false, 没配: false, 抛话: "模型挂了", 提示们: [] as string[], 当前人: "", 视图拒: false,
}));
vi.mock("@/lib/llm", () => ({
  llmEnabled: async () => !mocks.没配,
  chatJSON: async (prompt: string) => {
    mocks.提示们.push(prompt);
    if (mocks.抛) throw new Error(mocks.抛话);
    // 两个动作各回一份合格的 JSON（按提示词里的自称认）
    if (prompt.includes("战前速览")) return { 一句话现状: "在谈", 上次聊到: "聊了方案", 对方关注点: [], 这次建议问: ["问预算"], 风险提醒: [], 依据记录ids: [1] };
    return { 结论: "在谈", 关键节点: [], 卡点: [], 下次可以怎么做: ["再约"], 依据记录ids: [] };
  },
}));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: mocks.当前人, name: "测试人", role: "SALES" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/enterprise/view-as", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/view-as")>();
  return { ...m, 视图外部拒: async () => (mocks.视图拒 ? { ok: false as const, error: "切换视图中不能生成" } : null) };
});
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

const { 生成项目复盘卡 } = await import("@/packs/board/lib/review-card");
const { 生成战前速览 } = await import("@/lib/agent/prebrief");
const { 项目复盘卡Action } = await import("@/app/(app)/projects/review-card-actions");
const { generatePrebrief } = await import("@/app/(app)/agent/prebrief-actions");

/** 固定时钟：整天数毫秒 + 北京 12:00，不写日历日期；换日只加整天 */
const 日 = 86400e3;
const 现 = new Date(20000 * 日 + 4 * 3600e3);
const 基 = (改: Partial<授权> = {}): 授权 => ({ 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: false, 启用功能: ["*"], 签发时间: "2000-12-01T00:00:00Z", ...改 });
const 授权态: 授权状态 = { 状态: "有效", 授权: 基() };
vi.mock("@/lib/license", async (orig) => ({ ...(await orig<Record<string, unknown>>()), 读授权: () => ({ 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: false, 启用功能: ["*"], 签发时间: "2000-12-01T00:00:00Z" } }) }));

type 种 = "复盘" | "速览";
const 适配: Record<种, { 直接: (人: string, 项目: string) => Promise<{ ok: boolean; error?: string }>; 动作: (人: string, 项目: string) => Promise<{ ok: boolean; error?: string }> }> = {
  复盘: {
    直接: (人, 项目) => 生成项目复盘卡(项目, 人, 现),
    动作: (人, 项目) => { mocks.当前人 = 人; return 项目复盘卡Action(项目); },
  },
  速览: {
    直接: (人, 项目) => 生成战前速览({ projectId: 项目 }, 人, { 授权状态: 授权态, 现在: 现 }),
    动作: (人, 项目) => { mocks.当前人 = 人; return generatePrebrief({ projectId: 项目 }); },
  },
};

let 甲: string, 乙: string, 市: string, 老板: string, 外: string, 客户id: string, 项目id: string;
const 闸行们 = () => prisma.setting.findMany({ where: { key: { startsWith: "ai-card-" } }, select: { key: true, value: true } });
const 在途行数 = async () => (await 闸行们()).filter((r) => r.key.startsWith("ai-card-flight|")).length;
const 今次数 = async (人: string) => {
  const r = (await 闸行们()).find((x) => x.key === `ai-card-day|${人}`);
  return r ? (r.value.split("|")[0] === beijingDay(现) ? Number(r.value.split("|")[1]) : 0) : 0;
};
const 记沟通 = async (客户: string, 项目: string, 人: string, 内容: string) => {
  const f = await prisma.followUp.create({ data: { customerId: 客户, ownerId: 人, type: "PHONE", title: "", content: 内容 } });
  await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: 项目, node: "明确需求" } });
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
  mocks.抛 = false; mocks.没配 = false; mocks.抛话 = "模型挂了"; mocks.提示们 = []; mocks.视图拒 = false;
  const 人 = async (e: string) => (await prisma.user.create({ data: { email: e, name: e, title: "", role: "SALES", password: "x" } })).id;
  甲 = await 人("gate-jia"); 乙 = await 人("gate-yi"); 市 = await 人("gate-mkt"); 老板 = await 人("gate-boss"); 外 = await 人("gate-out");
  await prisma.entMember.createMany({ data: [{ userId: 甲, bizRole: "sales" }, { userId: 乙, bizRole: "sales" }, { userId: 市, bizRole: "marketing_mgr" }, { userId: 老板, bizRole: "director" }, { userId: 外, bizRole: "sales", line: "内贸" }] });
  客户id = (await prisma.customer.create({ data: { name: "闸序客户", phone: "13800001111", salesOwnerId: 甲 } })).id;
  项目id = (await prisma.project.create({ data: { name: "闸序项目", customerId: 客户id, ownerId: 甲, creatorId: 甲 } })).id;
  await 记沟通(客户id, 项目id, 甲, "客户说下周再谈方案");
  await prisma.projectNodeLog.create({ data: { projectId: 项目id, userId: 甲, fromNode: "潜客培育", toNode: "明确需求", toPhase: "线索" } });
  忘掉企业版范围();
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

describe.each(["复盘", "速览"] as const)("%s：次数闸在权限之后、调模型之前", (种) => {
  const { 直接, 动作 } = 适配[种];
  it("对照：有权限、资料够的人成功一次，占 1 次、在途占位放掉", async () => {
    expect((await 直接(甲, 项目id)).ok).toBe(true);
    expect(mocks.提示们).toHaveLength(1);
    expect(await 今次数(甲)).toBe(1);
    expect(await 在途行数()).toBe(0);
  });
  it("没权限（别的销售）被拒：模型 0 次、不占次数、不留在途占位", async () => {
    await setSetting("enterprise.rule.org_scope", true);
    忘掉企业版范围();
    const r = await 直接(乙, 项目id);
    expect(r.ok).toBe(false);
    expect(mocks.提示们).toHaveLength(0);
    expect(await 闸行们()).toEqual([]);
    const r2 = await 动作(乙, 项目id);
    expect(r2.ok).toBe(false);
    expect(await 闸行们()).toEqual([]);
  });
  it("看不到的项目 / 不存在的项目被拒：不占次数", async () => {
    expect((await 直接(甲, "no-such-project")).ok).toBe(false);
    expect(await 闸行们()).toEqual([]);
  });
  it("资料不够：回「资料不够」原话，模型 0 次、不占次数、不留占位", async () => {
    const 空客户 = (await prisma.customer.create({ data: { name: "空客户", phone: "13800002222", salesOwnerId: 甲 } })).id;
    const 空项目 = (await prisma.project.create({ data: { name: "空项目", customerId: 空客户, ownerId: 甲, creatorId: 甲 } })).id;
    忘掉企业版范围();
    // 速览按客户进入时客户名下没有沟通也没有项目才算不够；复盘按项目：没有节点变更、沟通、卡点
    const r = 种 === "速览"
      ? await 生成战前速览({ customerId: (await prisma.customer.create({ data: { name: "全空客户", phone: "13800003333", salesOwnerId: 甲 } })).id }, 甲, { 授权状态: 授权态, 现在: 现 })
      : await 生成项目复盘卡(空项目, 甲, 现);
    expect(r).toEqual({ ok: false, error: 资料不够话[种] });
    expect(mocks.提示们).toHaveLength(0);
    expect(await 闸行们()).toEqual([]);
  });
  it("创建人只读（市场角色建的、分给销售的项目）被拒：不占次数、不留占位", async () => {
    await setSetting("enterprise.rule.org_scope", true);
    const 分走项 = (await prisma.project.create({ data: { name: "市场分走项目", customerId: 客户id, ownerId: 甲, creatorId: 市 } })).id;
    await 记沟通(客户id, 分走项, 甲, "销售跟进正文");
    忘掉企业版范围();
    expect((await 直接(市, 分走项)).ok).toBe(false);
    expect((await 动作(市, 分走项)).ok).toBe(false);
    expect(mocks.提示们).toHaveLength(0);
    expect(await 闸行们()).toEqual([]);
  });
  it("视图只读（切换视图中）：动作入口就拒，模型 0 次、不占次数、不留占位", async () => {
    mocks.视图拒 = true;
    const r = await 动作(甲, 项目id);
    expect(r).toEqual({ ok: false, error: "切换视图中不能生成" });
    expect(mocks.提示们).toHaveLength(0);
    expect(await 闸行们()).toEqual([]);
  });
  it("模型报错失败：算一次（花了钱），在途占位放掉；紧接着重试不被「正在生成中」挡", async () => {
    mocks.抛 = true;
    const r = await 直接(甲, 项目id);
    expect(r.ok).toBe(false);
    expect(mocks.提示们).toHaveLength(1);
    expect(await 今次数(甲)).toBe(1);
    expect(await 在途行数()).toBe(0);
    mocks.抛 = false;
    expect((await 直接(甲, 项目id)).ok).toBe(true);
    expect(await 今次数(甲)).toBe(2);
  });
  it("AI 没配置：回「AI 功能未启用」话，模型 0 次、不占次数、不留在途占位（直接调和走动作都一样）", async () => {
    mocks.没配 = true;
    for (const 调 of [直接, 动作]) {
      const r = await 调(甲, 项目id);
      expect(r.ok).toBe(false);
      expect(r.error).toBe(AI没配置话);
    }
    expect(mocks.提示们).toHaveLength(0);
    expect(await 闸行们()).toEqual([]);
    mocks.没配 = false;
    expect((await 直接(甲, 项目id)).ok).toBe(true);
    expect(await 今次数(甲)).toBe(1);
  });
  it("连不上网络（配了 AI 但调用失败）：照扣一次（请求已发出去），在途占位放掉", async () => {
    mocks.抛 = true;
    mocks.抛话 = "连不上 AI 服务，检查一下网络再试";
    const r = await 直接(甲, 项目id);
    expect(r.ok).toBe(false);
    expect(mocks.提示们).toHaveLength(1);
    expect(await 今次数(甲)).toBe(1);
    expect(await 在途行数()).toBe(0);
  });
  it("别线公海只读：开关开、别线公海客户上的项目，直接调和走动作都拒，模型 0 次、不占次数；开关关着同一个人放行", async () => {
    const 外客户 = (await prisma.customer.create({ data: { name: "外贸公海客户", phone: "13800004444", bizLine: "外贸", salesOwnerId: 老板 } })).id;
    await prisma.customerPool.create({ data: { customerId: 外客户 } });
    const 外项目 = (await prisma.project.create({ data: { name: "外贸公海项目", customerId: 外客户, ownerId: 外, creatorId: 外 } })).id;
    await 记沟通(外客户, 外项目, 老板, "别线的沟通内容");
    忘掉企业版范围();
    // 对照：开关关着，负责人放行（证明下面的拒是别线公海这一条挡的）
    expect((await 直接(外, 外项目)).ok).toBe(true);
    expect(mocks.提示们).toHaveLength(1);
    await prisma.setting.deleteMany({ where: { key: { startsWith: "ai-card-" } } });
    mocks.提示们 = [];
    await setSetting("enterprise.pool_by_line.on", true);
    invalidateSettingsCache();
    忘掉企业版范围();
    expect((await 直接(外, 外项目)).ok).toBe(false);
    expect((await 动作(外, 外项目)).ok).toBe(false);
    expect(mocks.提示们).toHaveLength(0);
    expect(await 闸行们()).toEqual([]);
  });
});

describe("被遮金额的角色整链：沟通原文里的钱数不进提示词", () => {
  const 钱们 = ["¥12,000", "1.2万", "USD 500"];
  const 数们 = ["12,000", "1.2万", "USD 500", "12000"];
  const 造 = async () => {
    // 渠道运营看公海里的项目（E-1266 ②：公海项目金额遮，项目和客户内容照样看得到——公海客户谁都露）；
    // （市场管理看下级建的项目那一支，详情页就把市场角色挡在项目页外，复盘 / 速览本来就进不去，不在这里测）
    await setSetting("enterprise.rule.org_scope", true);
    await prisma.entMember.create({ data: { userId: (await prisma.user.create({ data: { email: "gate-chan", name: "gate-chan", title: "", role: "SALES", password: "x" } })).id, bizRole: "channel_ops" } });
    const 渠 = (await prisma.user.findUniqueOrThrow({ where: { email: "gate-chan" } })).id;
    const 海客户 = (await prisma.customer.create({ data: { name: "公海里的客户", phone: "13800005555", salesOwnerId: 甲 } })).id;
    await prisma.customerPool.create({ data: { customerId: 海客户 } });
    const 项 = (await prisma.project.create({ data: { name: "遮钱项目", customerId: 海客户, ownerId: "", creatorId: 甲, pooledAt: new Date(现.getTime() - 1 * 日), poolPrevOwnerId: 甲 } })).id;
    await 记沟通(海客户, 项, 甲, `客户嫌贵，报价 ${钱们[0]}，还价 ${钱们[1]}，另有一笔 ${钱们[2]} 的定金`);
    await prisma.projectNodeLog.create({ data: { projectId: 项, userId: 甲, fromNode: "潜客培育", toNode: "明确需求", toPhase: "线索" } });
    忘掉企业版范围();
    return { 项, 渠 };
  };
  for (const 名 of ["复盘", "速览"] as const) {
    it(`${名}：被遮的人（渠道运营看公海项目）送模型的提示词里没有这些数；没被遮的人照旧有`, async () => {
      const { 项, 渠 } = await 造();
      const 遮 = await 适配[名].直接(渠, 项);
      expect(遮.ok, JSON.stringify(遮)).toBe(true);
      expect(mocks.提示们).toHaveLength(1);
      for (const 数 of 数们) expect(mocks.提示们[0], `被遮的提示词里不该有 ${数}`).not.toContain(数);
      expect(mocks.提示们[0]).toContain("[金额]");
      mocks.提示们 = [];
      // 没被遮的人（总管理）：同一个项目，提示词照旧带钱数
      const 未遮 = await 适配[名].直接(老板, 项);
      expect(未遮.ok, JSON.stringify(未遮)).toBe(true);
      for (const 数 of 钱们) expect(mocks.提示们[0], `未遮的提示词里应有 ${数}`).toContain(数);
    });
  }
});

describe("战前速览：备注、下一步、待办、痛点、下次计划主题、项目名也抹金额（被遮的人）", () => {
  it("被遮的人提示词里没有这些字段里的钱数；没被遮的人照旧有", async () => {
    // 与上一组同一个造法：渠道运营看公海项目
    await setSetting("enterprise.rule.org_scope", true);
    const 渠 = (await prisma.user.create({ data: { email: "gate-chan2", name: "gate-chan2", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: 渠, bizRole: "channel_ops" } });
    const 海客户 = (await prisma.customer.create({ data: { name: "公海里的客户二", phone: "13800006666", salesOwnerId: 甲, remark: "备注里写着预算 ¥31,111 的事" } })).id;
    await prisma.customerPool.create({ data: { customerId: 海客户 } });
    const 项 = (await prisma.project.create({ data: { name: "项目名带 ¥32,222 字样", customerId: 海客户, ownerId: "", creatorId: 甲, pooledAt: new Date(现.getTime() - 1 * 日), poolPrevOwnerId: 甲, nextStepText: "下一步先收 33333 块定金", painPoints: "痛点是对方只肯出 3.4444万" } })).id;
    await 记沟通(海客户, 项, 甲, "客户说下周再谈方案");
    await prisma.projectNodeLog.create({ data: { projectId: 项, userId: 甲, fromNode: "潜客培育", toNode: "明确需求", toPhase: "线索" } });
    await prisma.task.create({ data: { title: "催回款 35,555 元", customerId: 海客户, ownerId: 甲 } });
    await prisma.followPlan.create({ data: { subject: "谈价格到 36666", plannedAt: new Date(现.getTime() + 日), customerId: 海客户, ownerId: 甲 } });
    忘掉企业版范围();
    const 数们 = ["31,111", "32,222", "33333", "3.4444万", "35,555", "36666"];
    const 遮 = await 适配.速览.直接(渠, 项);
    expect(遮.ok, JSON.stringify(遮)).toBe(true);
    for (const 数 of 数们) expect(mocks.提示们[0], `被遮的提示词里不该有 ${数}`).not.toContain(数);
    mocks.提示们 = [];
    const 未遮 = await 适配.速览.直接(老板, 项);
    expect(未遮.ok, JSON.stringify(未遮)).toBe(true);
    for (const 数 of ["31,111", "32,222", "33333", "35,555", "36666"]) expect(mocks.提示们[0], `未遮的提示词里应有 ${数}`).toContain(数);
  });
});

describe("闸的记录行：不随天数长、崩掉的残留顺手清、不外露", () => {
  it("当日次数每人一行：换了日原地覆盖，行数不随天数增加", async () => {
    for (let 天 = 0; 天 < 5; 天++) {
      const 那天 = new Date(现.getTime() + 天 * 日);
      expect((await 生成项目复盘卡(项目id, 甲, 那天)).ok).toBe(true);
    }
    expect((await 闸行们()).filter((r) => r.key.startsWith("ai-card-day|"))).toHaveLength(1);
    expect(await 在途行数()).toBe(0);
  });
  it("这个人崩掉留下的旧在途行（别的项目、过了最长等待）在下次占位时顺手删；别人的、没过期的不动", async () => {
    const 旧起 = 现.getTime() - 2 * 日;
    const 新起 = 现.getTime() - 5_000;
    await prisma.setting.createMany({ data: [
      { key: `ai-card-flight|${甲}|复盘|旧项目`, value: `${旧起}|tok-old` },
      { key: `ai-card-flight|${甲}|速览|坏值项目`, value: "不是数字|tok" },
      { key: `ai-card-flight|${甲}|速览|在飞项目`, value: `${新起}|tok-live` },
      { key: `ai-card-flight|${乙}|复盘|别人的旧项目`, value: `${旧起}|tok-other` },
    ] });
    expect((await 生成项目复盘卡(项目id, 甲, 现)).ok).toBe(true);
    const 键们 = (await 闸行们()).map((r) => r.key).sort();
    expect(键们).toContain(`ai-card-flight|${甲}|速览|在飞项目`);
    expect(键们).toContain(`ai-card-flight|${乙}|复盘|别人的旧项目`);
    expect(键们).not.toContain(`ai-card-flight|${甲}|复盘|旧项目`);
    expect(键们).not.toContain(`ai-card-flight|${甲}|速览|坏值项目`);
  });
  it("这些键不外露：不在同步名单、不写操作日志", async () => {
    await prisma.auditLog.deleteMany();
    expect((await 生成项目复盘卡(项目id, 甲, 现)).ok).toBe(true);
    expect((await 生成战前速览({ projectId: 项目id }, 甲, { 授权状态: 授权态, 现在: 现 })).ok).toBe(true);
    expect((await 闸行们()).length).toBeGreaterThan(0);
    // 日志里只有两条用量（T-0765：成功各记一次 ai_use），闸自己的键一个字不进
    const 日志 = await prisma.auditLog.findMany();
    expect(日志.map((x) => `${x.action}:${x.entityId}`).sort()).toEqual(["ai_use:prebrief", "ai_use:reviewCard"]);
    expect(JSON.stringify(日志)).not.toContain("ai-card-");
    expect(同步的设置.some((k) => k.startsWith("ai-card-"))).toBe(false);
  });
});
