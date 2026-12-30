/**
 * P2-L1l / P2-L1l-r1：项目一键 AI 复盘卡（packs/board/lib/review-card.ts + projects/review-card-actions.ts）。
 * 真库、模型打桩（chatJSON）、授权状态打桩（读授权）；用户 id 编造。每条结尾 对账（afterEach）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 入账, 余额, 对账 } from "@/lib/enterprise/credit";
import { 注入授权读取, 注入开关读取 } from "@/lib/capability";
import { 清授权缓存 } from "@/lib/enterprise/credit-meter";
import { 当前计量 } from "@/lib/enterprise/credit-meter-ctx";
import type { 授权, 授权状态 } from "@/lib/license";
import { beijingWallClock } from "@/lib/business-clock";

const mocks = vi.hoisted(() => ({
  回: null as unknown, 抛: false, 延迟: 0, 提示们: [] as string[], 授权: { 状态: "缺失" } as unknown, 当前人: "",
}));
vi.mock("@/lib/llm", () => ({
  llmEnabled: async () => true,
  chatJSON: async (prompt: string) => {
    mocks.提示们.push(prompt);
    const c = 当前计量(); if (c) c.token += 2500; // 计量模式下模拟模型回包带的用量：2500 token = 3 点
    if (mocks.延迟 > 0) await new Promise((r) => setTimeout(r, mocks.延迟));
    if (mocks.抛) throw new Error("模型挂了");
    return mocks.回;
  },
}));
vi.mock("@/lib/license", async (orig) => ({ ...(await orig<Record<string, unknown>>()), 读授权: () => mocks.授权 }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: mocks.当前人, name: "测试人", role: "SALES" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

const { 生成项目复盘卡, 脱敏, 整理复盘卡 } = await import("@/packs/board/lib/review-card");
const { 项目复盘卡Action } = await import("@/app/(app)/projects/review-card-actions");

/** 注入时钟：「现在」固定为加载时刻，所有日期、时刻从它推算，不写死日历日期 */
const 基准 = Date.now();
const 补零 = (n: number) => String(n).padStart(2, "0");
const 日期们 = (偏移天 = 0) => {
  const d = beijingWallClock(基准 + 偏移天 * 86400e3); // UTC 字段 = 北京墙钟（和复盘卡里的日期同一个钟）
  const 年 = d.getUTCFullYear(), 月 = d.getUTCMonth() + 1, 日 = d.getUTCDate();
  return {
    年,
    横: `${年}-${补零(月)}-${补零(日)}`,
    斜: `${年}/${补零(月)}/${补零(日)}`,
    点: `${年}.${补零(月)}.${补零(日)}`,
    汉: `${年}年${月}月${日}日`,
    时刻: `${补零(d.getUTCHours())}:${补零(d.getUTCMinutes())}`,
  };
};
const 今 = 日期们();
const 基 = (改: Partial<授权> = {}): 授权 => ({ 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: 1000, 点数只记账: false, 启用功能: ["*"], 签发时间: new Date(基准).toISOString(), ...改 });
const 有效 = (改: Partial<授权> = {}): 授权状态 => ({ 状态: "有效", 授权: 基(改) });
const 开通不计量 = (): 授权状态 => 有效({ 点数月额: null, 点数只记账: false });

const 手机 = "13912345678";
const 邮箱 = "zhang.san@example.com";
const 微信 = "wxid_abc12345";
let 甲: string; let 乙: string; let 客户id: string; let 项目id: string; let 沟通id: string; let 节点日志id: string;

let 还原授权: () => void = () => {};
let 还原开关: () => void = () => {};
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(基准);
  还原授权 = 注入授权读取(() => mocks.授权 as 授权状态);
  还原开关 = 注入开关读取(() => true); // 二阶段新功能默认关，用例里显式写开
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  清授权缓存();
  mocks.抛 = false; mocks.延迟 = 0; mocks.提示们 = []; mocks.授权 = 开通不计量();
  const 人 = async (e: string) => (await prisma.user.create({ data: { email: e, name: e, title: "", role: "SALES", password: "x" } })).id;
  甲 = await 人("l1l-jia"); 乙 = await 人("l1l-yi");
  await prisma.entMember.createMany({ data: [{ userId: 甲, bizRole: "sales" }, { userId: 乙, bizRole: "sales" }] });
  const 客户 = await prisma.customer.create({ data: { name: "QA客户", phone: "13800001111", salesOwnerId: 甲 } });
  客户id = 客户.id;
  const 联系人 = await prisma.contact.create({ data: { name: "张三", phone: 手机, email: 邮箱, wechat: 微信, customerId: 客户.id } as never }).catch(() => null);
  await prisma.contactMethod.create({ data: { customerId: 客户.id, contactId: 联系人?.id ?? null, kind: "phone", value: 手机, numberKey: 手机 } });
  项目id = (await prisma.project.create({ data: { name: "QA项目", customerId: 客户.id, ownerId: 甲, creatorId: 甲 } })).id;
  const f = await prisma.followUp.create({ data: { customerId: 客户.id, ownerId: 甲, type: "PHONE", title: "", content: `${今.横} 客户嫌报价 1500000 元高，让我打 ${手机} 或发邮件到 ${邮箱}，微信：${微信}，下周再谈` } });
  沟通id = f.id;
  await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: 项目id, node: "明确需求" } });
  节点日志id = (await prisma.projectNodeLog.create({ data: { projectId: 项目id, userId: 甲, fromNode: "潜客培育", toNode: "明确需求", toPhase: "线索" } })).id;
  mocks.回 = { 结论: "价格是主要阻力", 关键节点: [`${今.横} 进入明确需求，报价 1500000 元`], 卡点: ["客户嫌价格高"], 下次可以怎么做: ["带案例对比报价"], 依据记录ids: ["F1", "N1", "Z99"] };
});
afterEach(async () => {
  await prisma.setting.deleteMany({ where: { key: { startsWith: "ai-card-" } } }); // 花钱闸的在途 / 每日次数记在 Setting 里，每条用例清空
  还原授权();
  还原开关();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  invalidateSettingsCache();
  忘掉企业版范围();
  const r = await 对账();
  expect(r, JSON.stringify(r)).toMatchObject({ 成立: true });
});

describe("新功能开关", () => {
  it("T-1034：项目有多份合同时，送模型的金额是生效合同的合计，另一币种另写", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { phase: "订单", node: "生产备货", contractAmount: 100, contractCurrency: "USD" } });
    for (const [i, c] of [[100, "USD"], [30, "USD"], [50, "CNY"]].entries()) await prisma.entProjectContract.create({ data: { projectId: 项目id, kind: i ? "补充协议" : "主合同", amount: c[0] as number, currency: c[1] as string, createdAt: new Date(基准 + i * 1000) } });
    expect((await 生成项目复盘卡(项目id, 甲)).ok).toBe(true);
    expect(mocks.提示们[0]).toContain("金额 130 USD，另有 50 CNY（合同）");
  });

  it("开关没设 = 关：不调模型、不写账；写 true 才开", async () => {
    mocks.授权 = 有效(); await 入账({ 点数: 100, 来源: "月额" });
    还原开关(); 还原开关 = 注入开关读取(() => undefined);
    expect(await 生成项目复盘卡(项目id, 甲)).toEqual({ ok: false, error: "项目复盘卡暂未开通" });
    expect(mocks.提示们).toHaveLength(0);
    expect(await 余额()).toBe(100);
    还原开关(); 还原开关 = 注入开关读取(() => true);
    expect((await 生成项目复盘卡(项目id, 甲)).ok).toBe(true);
  });
});

describe("权限（与项目详情页同口径）", () => {
  it("没有查看权的人（别的销售）被拒：不调模型、不写账", async () => {
    mocks.授权 = 有效(); await 入账({ 点数: 100, 来源: "月额" });
    const r = await 生成项目复盘卡(项目id, 乙);
    expect(r).toEqual({ ok: false, error: expect.stringContaining("没有查看权限") });
    expect(mocks.提示们).toHaveLength(0);
    expect(await 余额()).toBe(100);
  });
  it("不存在的项目 / 不存在的用户同样拒绝", async () => {
    expect((await 生成项目复盘卡("nope", 甲)).ok).toBe(false);
    expect((await 生成项目复盘卡(项目id, "ghost")).ok).toBe(false);
    expect(mocks.提示们).toHaveLength(0);
  });
  it("市场进不了详情的市场角色（已分给销售的线索项目，只看进度）被拒；自己负责的项目放行", async () => {
    await setSetting("enterprise.rule.org_scope", true);
    const 市 = (await prisma.user.create({ data: { email: "l1l-mkt", name: "l1l-mkt", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: 市, bizRole: "marketing_mgr" } });
    // 市建的、已分给甲负责的项目：能看项目为真，但项目页去向为「转向」（市场进不了详情）→ 拒
    const 分走项 = (await prisma.project.create({ data: { name: "市场分走项目", customerId: 客户id, ownerId: 甲, creatorId: 市 } })).id;
    const f1 = await prisma.followUp.create({ data: { customerId: 客户id, ownerId: 甲, type: "PHONE", title: "", content: "销售跟进正文" } });
    await prisma.followUpProject.create({ data: { followUpId: f1.id, projectId: 分走项, node: "明确需求" } });
    忘掉企业版范围();

    // P-看-21：分给销售后的市场创建人（创建人只读视图，进不了详情 P-看-06）不能用复盘卡 → 拒，不调模型
    await prisma.project.update({ where: { id: 分走项 }, data: { amount: 7654321 } });
    const 只读卡 = await 生成项目复盘卡(分走项, 市);
    expect(只读卡).toEqual({ ok: false, error: expect.stringContaining("没有查看权限") });
    expect(mocks.提示们).toHaveLength(0);
    // 对照：负责人（有权看钱）的提示词照旧带金额
    expect((await 生成项目复盘卡(分走项, 甲)).ok).toBe(true);
    expect(mocks.提示们[0]).toContain("金额 7654321");
    expect(mocks.提示们[0]).not.toContain("不要写金额");
    mocks.提示们 = [];

    // 对照：市场角色自己负责的项目进得了详情 → 放行
    const 市客户 = await prisma.customer.create({ data: { name: "市场自持客户", phone: "13700002222", salesOwnerId: 市 } });
    const 自持项 = (await prisma.project.create({ data: { name: "市场自持项目", customerId: 市客户.id, ownerId: 市, creatorId: 市 } })).id;
    const f2 = await prisma.followUp.create({ data: { customerId: 市客户.id, ownerId: 市, type: "PHONE", title: "", content: "市场自持跟进" } });
    await prisma.followUpProject.create({ data: { followUpId: f2.id, projectId: 自持项, node: "潜客培育" } });
    忘掉企业版范围();
    expect((await 生成项目复盘卡(自持项, 市)).ok).toBe(true);
  });
  it("公海项目的原负责人（原负责人回避开着、无豁免）被拒；有豁免的总管理放行", async () => {
    await setSetting("enterprise.rule.org_scope", true);
    // 客户也在公海（看得到的客户为真），项目在公海且上一任是甲（poolPrevOwnerId，与详情页同一取法）→ 原负责人回避拦住甲
    await prisma.customerPool.create({ data: { customerId: 客户id } });
    const 公海项 = (await prisma.project.create({ data: { name: "退回公海项目", customerId: 客户id, ownerId: "", creatorId: 甲, pooledAt: new Date(), poolPrevOwnerId: 甲 } })).id;
    await prisma.projectNodeLog.create({ data: { projectId: 公海项, userId: 甲, toPhase: "线索", toNode: "明确需求", kind: "pool-release", fromOwnerId: 甲 } });
    const f = await prisma.followUp.create({ data: { customerId: 客户id, ownerId: 甲, type: "PHONE", title: "", content: "进公海前沟通" } });
    await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: 公海项, node: "明确需求" } });

    const 总管 = (await prisma.user.create({ data: { email: "l1l-dir", name: "l1l-dir", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: 总管, bizRole: "director" } });
    忘掉企业版范围();

    const 拒 = await 生成项目复盘卡(公海项, 甲);
    expect(拒).toEqual({ ok: false, error: expect.stringContaining("没有查看权限") });
    expect(mocks.提示们).toHaveLength(0);

    // 总管理具备回避豁免（即使曾是上一任也不挡）
    const 总管退项 = (await prisma.project.create({ data: { name: "总管退公海项目", customerId: 客户id, ownerId: "", creatorId: 总管, pooledAt: new Date(), poolPrevOwnerId: 总管 } })).id;
    await prisma.projectNodeLog.create({ data: { projectId: 总管退项, userId: 总管, toPhase: "线索", toNode: "明确需求", kind: "pool-release", fromOwnerId: 总管 } });
    忘掉企业版范围();
    expect((await 生成项目复盘卡(总管退项, 总管)).ok).toBe(true);
  });
  it("公海原负责人 90 天冷却（与项目详情同口径）：放回第 89 天仍被拒，满 90 天当天起能出卡", async () => {
    await setSetting("enterprise.rule.org_scope", true);
    await prisma.customerPool.create({ data: { customerId: 客户id } });
    const 放回 = async (名: string, 前天数: number) => {
      const 项 = (await prisma.project.create({ data: { name: 名, customerId: 客户id, ownerId: "", creatorId: 乙, pooledAt: new Date(基准 - 前天数 * 86400e3), poolPrevOwnerId: 甲 } })).id;
      await prisma.projectNodeLog.create({ data: { projectId: 项, userId: 甲, toPhase: "线索", toNode: "明确需求", kind: "pool-release", fromOwnerId: 甲 } });
      return 项;
    };
    const 未满 = await 放回("冷却内项目", 89);
    const 已满 = await 放回("冷却满项目", 90);
    忘掉企业版范围();
    expect(await 生成项目复盘卡(未满, 甲)).toEqual({ ok: false, error: expect.stringContaining("没有查看权限") });
    expect(mocks.提示们).toHaveLength(0);
    expect((await 生成项目复盘卡(已满, 甲)).ok).toBe(true);
  });
  it("负责人能出卡；依据 id 换回真实记录 id、不在材料里的编号丢掉，关键节点日期与金额保留", async () => {
    const r = await 生成项目复盘卡(项目id, 甲);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.卡.结论).toBe("价格是主要阻力");
      expect(r.卡.关键节点[0]).toBe(`${今.横} 进入明确需求，报价 1500000 元`);
      expect(r.卡.依据记录ids.sort()).toEqual([沟通id, 节点日志id].sort());
    }
  });
});

/** 原号码里每一段连续数字的 4 位窗口。输出里不能留下任一窗口。 */
function 四位窗口(号: string): string[] {
  const 窗口 = new Set<string>();
  for (const 段 of 号.match(/\d{4,}/g) ?? []) {
    for (let i = 0; i + 4 <= 段.length; i++) 窗口.add(段.slice(i, i + 4));
  }
  return [...窗口];
}

/** 年份或小时被吃掉后会留下半截；完整日期、完整时刻不算。 */
function 没有半截(out: string) {
  expect(out).not.toMatch(/(?<!\d)-12-03/);
  expect(out).not.toMatch(/(?<!\d):30/);
}

function 号码已抹(原文: string, 号码们: readonly string[]): string {
  const out = 脱敏(原文);
  expect(out, 原文).toContain("【号码】");
  for (const 号 of 号码们) {
    for (const 片 of 四位窗口(号)) expect(out, `${原文} / ${片}`).not.toContain(片);
  }
  没有半截(out);
  return out;
}

describe("日期按北京墙钟", () => {
  it("北京 07:59 / 08:00 的节点变更与立项日都按北京日切（UTC 切会差一天）", async () => {
    const 北京日零点UTC = Math.floor((基准 + 8 * 3600e3) / 86400e3) * 86400e3 - 8 * 3600e3; // 北京今天 00:00 的瞬间
    for (const 分 of [7 * 60 + 59, 8 * 60]) {
      const 刻 = new Date(北京日零点UTC + 分 * 60e3);
      vi.setSystemTime(刻);
      const 期望 = 日期们(0).横;
      await prisma.projectNodeLog.deleteMany({ where: { projectId: 项目id } });
      await prisma.projectNodeLog.create({ data: { projectId: 项目id, userId: 甲, fromNode: "潜客培育", toNode: "明确需求", toPhase: "线索", at: 刻 } });
      await prisma.project.update({ where: { id: 项目id }, data: { createdAt: 刻 } });
      mocks.提示们 = [];
      expect((await 生成项目复盘卡(项目id, 甲)).ok).toBe(true);
      expect(mocks.提示们[0], `分钟 ${分}`).toContain(`${期望} 节点变更`);
      expect(mocks.提示们[0], `分钟 ${分}`).toContain(`立项 ${期望}`);
    }
  });
});

describe("长项目保留最近的记录", () => {
  it("节点变更超过 60 条、卡点超过 20 条时留最近的，仍按时间顺序", async () => {
    await prisma.projectNodeLog.deleteMany({ where: { projectId: 项目id } });
    await prisma.projectNodeLog.createMany({ data: Array.from({ length: 65 }, (_, i) => ({ projectId: 项目id, userId: 甲, fromNode: "潜客培育", toNode: "明确需求", toPhase: "线索", reason: `原因${String(i).padStart(3, "0")}`, at: new Date(基准 - (65 - i) * 60e3) })) });
    await prisma.entBlocker.createMany({ data: Array.from({ length: 25 }, (_, i) => ({ code: `BLK-T-${String(i).padStart(3, "0")}`, projectId: 项目id, customerId: 客户id, phase: "线索", type: "中度卡点", impact: "短期不影响", obstacle: "价格", description: `卡点${String(i).padStart(3, "0")}`, dueDays: 3, dueAt: new Date(基准), status: "待接受", creatorId: 甲, createdAt: new Date(基准 - (25 - i) * 60e3) })) });
    expect((await 生成项目复盘卡(项目id, 甲)).ok).toBe(true);
    const 词 = mocks.提示们[0];
    expect(词).toContain("原因064"); expect(词).toContain("原因005"); expect(词).not.toContain("原因004");
    expect(词.indexOf("原因005")).toBeLessThan(词.indexOf("原因064"));
    expect(词).toContain("卡点024"); expect(词).toContain("卡点005"); expect(词).not.toContain("卡点004");
  });
});

describe("脱敏", () => {
  it("提示词里抹掉手机号、邮箱、微信号，同时保留日期与金额", async () => {
    const r = await 生成项目复盘卡(项目id, 甲);
    expect(r.ok).toBe(true);
    expect(mocks.提示们).toHaveLength(1);
    const p = mocks.提示们[0];
    for (const 值 of [手机, 邮箱, 微信, "13800001111"]) expect(p).not.toContain(值);
    expect(p).toContain(`${今.横} 客户嫌报价 1500000 元高`);
  });
  it("日期与纯金额（含千分位、小数点、7位及以上非手机号）不被误抹", () => {
    const 样本 = [
      `${今.横} 客户签约`,
      `${今.斜} 回访`,
      `${今.点} 立项`,
      `${今.汉} 付款`,
      `${今.横} ${今.时刻} 沟通`,
      "预算 1500000 元",
      "预算 15000000 元",
      "总额 25000000000 元",
      "总额 4000000000 元",
      "总额 10000000000 元",
      "报价 1,500,000 元",
      "报价 13,800,000.50 元",
      "回款 138123456.78 元",
      "回款 1500000.00 元",
      "增购 +1500000 元",
      "时段 0900-1200，预算 5000 元",
    ];
    for (const 原文 of 样本) {
      expect(脱敏(原文), 原文).toBe(原文);
    }
  });
  it("各种号码写法（NFKC 全角、+86/86 前缀、空格/横杠/全角横线/破折号/下划线/斜杠/点分隔、带括号区号座机、国际号）全部抹掉", () => {
    const 号码样例: [string, string][] = [
      ["13812345678", "138"],
      ["１３８１２３４５６７８", "138"],
      ["+8613812345678", "138"],
      ["+86 138 1234 5678", "138"],
      ["+86-138-1234-5678", "138"],
      ["8613812345678", "138"],
      ["86 138 1234 5678", "138"],
      ["86-138-1234-5678", "138"],
      ["138 1234 5678", "138"],
      ["138-1234-5678", "138"],
      ["138—1234—5678", "138"],
      ["138－1234－5678", "138"],
      ["138–1234–5678", "138"],
      ["138_1234_5678", "138"],
      ["138/1234/5678", "138"],
      ["138.1234.5678", "138"],
      ["(021) 6123 4567", "6123"],
      ["（021）61234567", "6123"],
      ["01012345678", "1234"],
      ["021-61234567", "6123"],
      ["０２１－１２３４５６７８", "1234"],
      ["021_12345678", "1234"],
      ["021/12345678", "1234"],
      ["+1 (415) 555-0132", "415"],
      ["400-800-1234", "800"],
      ["电话 8888-8888", "8888"],
      ["座机：88888888", "8888"],
      ["Tel 8888-8888", "8888"],
      ["手机 60123456789", "6012"],
      ["0060123456789", "6012"],
      ["+60123456789", "6012"],
    ];
    const 连写样例: [string, string[]][] = [
      ["13800138000/13912345678", ["13800138000", "13912345678"]],
      ["13800138000／13912345678", ["13800138000", "13912345678"]],
      ["13800138000—13912345678", ["13800138000", "13912345678"]],
      ["13800138000–13912345678", ["13800138000", "13912345678"]],
      ["13800138000－13912345678", ["13800138000", "13912345678"]],
      ["13800138000—0571-88888888", ["13800138000", "88888888"]],
      ["138-1234-5678/139-1234-5678", ["1234-5678", "139"]],
      ["+86-138-0013-8000/139-1234-5678", ["0013-8000", "139-1234"]],
    ];
    for (const [串, 片段们] of 连写样例) {
      const out = 脱敏(`联系 ${串} 确认`);
      for (const 片 of 片段们) expect(out, 串).not.toContain(片);
      expect(out.match(/【号码】/g)?.length, 串).toBe(2);
    }
    for (const 原样 of [`${今.年 - 1}/${今.年} 年度`, `日期 ${今.横}`, 今.斜, 今.汉, "金额 1500000 元", "金额 1,500,000", "电话费 1500000 元", "电话 1500000 元", "手机订单 70000000011", "订单号 12345678", "手机 5000 元", "报价 8888-8888 美元"]) {
      expect(脱敏(原样), 原样).toBe(原样);
    }
    for (const [号串, 片段] of 号码样例) {
      const out = 脱敏(`联系 ${号串} 确认`);
      expect(out, 号串).toContain("【号码】");
      expect(out, 号串).not.toContain(片段);
    }
    const 混排 = 脱敏("打 139 1234 5678 或 +86-139-1234-5678，mail a@b.co，vx: abcd1234，加v：wxid_9988，预算 5000 元", ["secret-id-99"]);
    expect(混排).not.toMatch(/1234 5678|139|a@b\.co|abcd1234|wxid_9988/);
    expect(混排).toContain("预算 5000 元");
    expect(脱敏("编号 secret-id-99", ["secret-id-99"])).not.toContain("secret-id-99");
  });
  it("电话字样兜底不跨分隔符、不误伤日期时刻，英文电话词认词边界", () => {
    const 两号都抹: [string, string[]][] = [
      ["电话 6123-4567/6123-4568", ["6123-4567", "6123-4568"]],
      ["电话 8765 4321 8765 4322", ["8765 4321", "8765 4322"]],
      ["电话 6123-4567、6123-4568", ["6123-4567", "6123-4568"]],
    ];
    for (const [原文, 号码们] of 两号都抹) {
      const out = 脱敏(原文);
      expect(out, 原文).toContain("【号码】");
      for (const 号 of 号码们) {
        for (const 片 of 四位窗口(号)) expect(out, `${原文} / ${片}`).not.toContain(片);
      }
    }
    const 日期后号码 = 脱敏(`电话 ${今.横} 8888-8888`);
    expect(日期后号码).toContain(今.横);
    expect(日期后号码).toContain("【号码】");
    for (const 片 of 四位窗口("8888-8888")) expect(日期后号码).not.toContain(片);

    for (const 原文 of [`电话 ${今.横} 14:30 沟通`, `传真 ${今.横} 13:00`]) {
      expect(脱敏(原文), 原文).toBe(原文);
    }
    const 号后日期 = 脱敏(`电话 12345678 ${今.横}`);
    expect(号后日期).toBe(`电话 【号码】 ${今.横}`);
    for (const 片 of 四位窗口("12345678")) expect(号后日期).not.toContain(片);

    for (const 原文 of ["hotel 12345678", "Intel 88888888", "automobile 1500000"]) {
      expect(脱敏(原文), 原文).toBe(原文);
    }
  });
  it("英文整词、逗号分隔、座机旁日期时刻都抹净，时刻在前与或和连接也抹", () => {
    for (const [原文, 号码们] of [
      ["Telephone: 61234567", ["61234567"]],
      ["cellphone 61234567", ["61234567"]],
      ["Tel. 61234567", ["61234567"]],
      ["Phone No. 61234567", ["61234567"]],
    ] as [string, string[]][]) {
      号码已抹(原文, 号码们);
    }
    // 嵌在更长英文词里的仍不是电话
    for (const 原文 of ["hotel 12345678", "Intel 88888888"]) {
      expect(脱敏(原文), 原文).toBe(原文);
    }

    for (const [原文, 号码们] of [
      ["电话 6123-4567，6123-4568", ["6123-4567", "6123-4568"]],
      ["电话 6123-4567,6123-4568", ["6123-4567", "6123-4568"]],
      ["TEL 6123-4567, 6123-4568", ["6123-4567", "6123-4568"]],
      ["电话 6123-4567；6123-4568", ["6123-4567", "6123-4568"]],
      ["电话 6123-4567; 6123-4568", ["6123-4567", "6123-4568"]],
      ["电话 6123-4567 或 6123-4568", ["6123-4567", "6123-4568"]],
      ["电话 6123-4567 或者 6123-4568", ["6123-4567", "6123-4568"]],
      ["电话 6123-4567 和 6123-4568", ["6123-4567", "6123-4568"]],
    ] as [string, string[]][]) {
      号码已抹(原文, 号码们);
    }
    // 千分位仍原样；电话字样后的金额不误抹
    expect(脱敏("总额 1,234,567 元")).toBe("总额 1,234,567 元");
    expect(脱敏("电话 1,234,567")).toBe("电话 1,234,567");
    const 金额旁 = 号码已抹("电话 6123 4567 1,500 元", ["6123 4567"]);
    expect(金额旁).toContain("1,500 元");

    const 号后日期 = 号码已抹(`021-61234567 ${今.横}`, ["61234567"]);
    expect(号后日期).toBe(`【号码】 ${今.横}`);
    const 号后时刻 = 号码已抹("021-6123-4567 14:30", ["6123-4567"]);
    expect(号后时刻).toBe("【号码】 14:30");
    expect(号码已抹(`电话 021-61234567 ${今.横}`, ["61234567"])).toBe(`电话 【号码】 ${今.横}`);
    expect(号码已抹("电话 021-6123-4567 14:30", ["6123-4567"])).toBe("电话 【号码】 14:30");
    expect(号码已抹(`(021) 61234567 ${今.横}`, ["61234567"])).toBe(`【号码】 ${今.横}`);
    // 真分机仍整段抹掉，分机后面的日期、时刻留下
    expect(脱敏("021-6123-4567-123")).toBe("【号码】");
    expect(号码已抹(`021-6123-4567-123 ${今.横}`, ["6123-4567"])).toBe(`【号码】 ${今.横}`);
    expect(号码已抹("021-6123-4567-123 14:30", ["6123-4567"])).toBe("【号码】 14:30");

    const 时刻在前 = 号码已抹("电话 14:30 6123-4567", ["6123-4567"]);
    expect(时刻在前).toBe("电话 14:30 【号码】");
    expect(时刻在前).toContain("14:30");
    // 「或」只连接号码；后面是金额或别的话时，第一段抹掉，其余原样
    expect(脱敏("电话 6123-4567 或 1500000 元")).toBe("电话 【号码】 或 1500000 元");
    expect(脱敏("电话 6123-4567 或客户再联系")).toBe("电话 【号码】 或客户再联系");

    // 点分本地号与小数分不开，本单不覆盖，保持原样
    expect(脱敏("电话 6123.4567")).toBe("电话 6123.4567");
  });
  it("ProjectCustomer 关联客户与 ProjectContact 关联联系人的联系方式值（含同事名下客户）一并进已知值抹掉", async () => {
    await setSetting("enterprise.rule.org_scope", true);
    // 关联客户归乙（甲看不到客户详情），其名下存非标准形状的旺旺/微信号，仅靠已知值才能抹掉
    const 关联客 = await prisma.customer.create({ data: { name: "总包关联客户", phone: "assoc_main_7788", salesOwnerId: 乙 } });
    await prisma.customerExtra.create({ data: { customerId: 关联客.id, wechat: "assoc_extra_wx11", alibabaId: "cn_ali_buyer22" } });
    const 关联客联系人 = await prisma.contact.create({ data: { name: "李四", customerId: 关联客.id, wechat: "assoc_ct_wx33" } });
    await prisma.contactMethod.create({ data: { customerId: 关联客.id, contactId: 关联客联系人.id, kind: "wangwang", value: "tb_shop_handle44", numberKey: "tb_shop_handle44" } });
    await prisma.projectCustomer.create({ data: { projectId: 项目id, customerId: 关联客.id, roles: JSON.stringify(["总包方"]) } });

    // 另一位未挂 ProjectCustomer、仅通过 ProjectContact 关联进来的外部联系人
    const 第三方客 = await prisma.customer.create({ data: { name: "监理客户", phone: "third_cust_0000", salesOwnerId: 乙 } });
    const 外部联系人 = await prisma.contact.create({ data: { name: "王五", customerId: 第三方客.id, wechat: "proj_contact_wx55" } });
    await prisma.contactMethod.create({ data: { customerId: 第三方客.id, contactId: 外部联系人.id, kind: "wechat", value: "proj_cm_wx66", numberKey: "proj_cm_wx66" } });
    await prisma.projectContact.create({ data: { projectId: 项目id, contactId: 外部联系人.id } });

    const 秘密们 = ["assoc_main_7788", "assoc_extra_wx11", "cn_ali_buyer22", "assoc_ct_wx33", "tb_shop_handle44", "proj_contact_wx55", "proj_cm_wx66"];
    const f = await prisma.followUp.create({ data: { customerId: 客户id, ownerId: 甲, type: "MEETING", title: "", content: `各方对接号：${秘密们.join(" / ")}` } });
    await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: 项目id, node: "明确需求" } });
    mocks.回 = { 结论: `已对接 ${秘密们[0]} 与 ${秘密们[5]}`, 关键节点: [], 卡点: [], 下次可以怎么做: [], 依据记录ids: ["F2"] };
    忘掉企业版范围();

    const r = await 生成项目复盘卡(项目id, 甲);
    expect(r.ok).toBe(true);
    const p = mocks.提示们[0];
    for (const s of 秘密们) {
      expect(p, `提示词漏了 ${s}`).not.toContain(s);
      if (r.ok) expect(r.卡.结论, `回包漏了 ${s}`).not.toContain(s);
    }
  });
  it("模型回包里回显了号码也会被抹掉", () => {
    const 卡 = 整理复盘卡({ 结论: `联系 ${手机}`, 关键节点: [], 卡点: [], 下次可以怎么做: [], 依据记录ids: [] }, [], []);
    expect(卡?.结论).not.toContain(手机);
  });
});

describe("沟通取数（FollowUpProject）", () => {
  it("按组织看客户开启时，只负责项目的人及跨客户挂在 FollowUpProject 上的沟通都不漏", async () => {
    await setSetting("enterprise.rule.org_scope", true);
    // 客户归乙，项目归甲（甲仅负责项目，看不到乙的客户）；且另一条沟通记在乙的别家客户名下、通过 FollowUpProject 挂到本项目
    const 乙客1 = await prisma.customer.create({ data: { name: "乙的主客户", phone: "13600001111", salesOwnerId: 乙 } });
    const 乙客2 = await prisma.customer.create({ data: { name: "乙的关联客户", phone: "13600002222", salesOwnerId: 乙 } });
    const 仅项id = (await prisma.project.create({ data: { name: "甲仅负责项目", customerId: 乙客1.id, ownerId: 甲, creatorId: 乙 } })).id;
    const f主 = await prisma.followUp.create({ data: { customerId: 乙客1.id, ownerId: 甲, type: "PHONE", title: "", content: "主客户名下的项目沟通记录", occurredAt: new Date(基准 - 2 * 86400e3) } });
    const f跨 = await prisma.followUp.create({ data: { customerId: 乙客2.id, ownerId: 乙, type: "MEETING", title: "", content: "跨客户挂进项目的沟通记录", occurredAt: new Date(基准 - 1 * 86400e3) } });
    await prisma.followUpProject.createMany({ data: [
      { followUpId: f主.id, projectId: 仅项id, node: "明确需求" },
      { followUpId: f跨.id, projectId: 仅项id, node: "方案报价" },
    ] });
    mocks.回 = { 结论: "两条沟通都已纳入", 关键节点: [], 卡点: [], 下次可以怎么做: [], 依据记录ids: ["F1", "F2"] };
    忘掉企业版范围();

    const r = await 生成项目复盘卡(仅项id, 甲);
    expect(r.ok).toBe(true);
    expect(mocks.提示们[0]).toContain("主客户名下的项目沟通记录");
    expect(mocks.提示们[0]).toContain("跨客户挂进项目的沟通记录");
    if (r.ok) expect(r.卡.依据记录ids.sort()).toEqual([f主.id, f跨.id].sort());
  });
});

describe("模型回包校验", () => {
  it.each([
    ["不是对象", "乱七八糟"],
    ["缺结论", { 关键节点: [], 卡点: [], 下次可以怎么做: [], 依据记录ids: [] }],
    ["数组字段类型不对", { 结论: "x", 关键节点: "一条", 卡点: [], 下次可以怎么做: [], 依据记录ids: [] }],
    ["缺依据记录ids", { 结论: "x", 关键节点: [], 卡点: [], 下次可以怎么做: [] }],
  ])("坏 JSON（%s）：回 { ok:false, error }，不抛", async (_n, 回) => {
    mocks.回 = 回;
    const r = await 生成项目复盘卡(项目id, 甲);
    expect(r).toEqual({ ok: false, error: expect.stringContaining("没有给出可用的复盘") });
  });
  it("模型抛错：回 { ok:false, error }，不抛", async () => {
    mocks.抛 = true;
    expect(await 生成项目复盘卡(项目id, 甲)).toEqual({ ok: false, error: "模型挂了" });
  });
});

describe("计量", () => {
  it("计量模式：冻结后按实耗扣点（2500 token = 3 点）", async () => {
    mocks.授权 = 有效(); await 入账({ 点数: 100, 来源: "月额" });
    expect((await 生成项目复盘卡(项目id, 甲)).ok).toBe(true);
    expect(await 余额()).toBe(97);
    expect(await prisma.entCreditHold.findFirstOrThrow()).toMatchObject({ entry: "ai-review-card", userId: 甲, status: "已结算" });
  });
  it("计量模式：模型抛错但已产生用量：按实耗结算、不退回（模型已经花了钱）", async () => {
    mocks.授权 = 有效(); await 入账({ 点数: 100, 来源: "月额" });
    mocks.抛 = true;
    await 生成项目复盘卡(项目id, 甲);
    expect(await 余额()).toBe(97); // 模型已经花了 token（mock 先记了用量），不退
  });
  it("计量模式：点数不够回 { ok:false }，不调模型", async () => {
    mocks.授权 = 有效(); await 入账({ 点数: 2, 来源: "月额" });
    const r = await 生成项目复盘卡(项目id, 甲);
    expect(r).toEqual({ ok: false, error: expect.stringContaining("点数不够") });
    expect(mocks.提示们).toHaveLength(0);
    expect(await 余额()).toBe(2);
  });
  it("非计量模式（授权有效但未开计量）：出卡且不碰账本，一行都不写", async () => {
    mocks.授权 = 开通不计量();
    expect((await 生成项目复盘卡(项目id, 甲)).ok).toBe(true);
    expect(await prisma.entCreditHold.count()).toBe(0);
    expect(await prisma.entCreditSettle.count()).toBe(0);
    expect(await prisma.entCreditRefund.count()).toBe(0);
    expect(await prisma.entCreditGrant.count()).toBe(0);
  });
});

describe("开通授权门（lib 函数与 server action 双重把关）", () => {
  it("直接调 生成项目复盘卡：无授权 / 未启用 review-card / 非企业版一律拒绝，不调模型、不写账", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    // 现状（无授权文件）：复盘卡在白名单里，只看开关；开关没设 = 关
    还原开关(); 还原开关 = 注入开关读取(() => undefined);
    mocks.授权 = { 状态: "缺失" };
    expect(await 生成项目复盘卡(项目id, 甲)).toEqual({ ok: false, error: "项目复盘卡暂未开通" });
    还原开关(); 还原开关 = 注入开关读取(() => true);

    mocks.授权 = 有效({ 启用功能: ["别的功能"] });
    expect(await 生成项目复盘卡(项目id, 甲)).toEqual({ ok: false, error: "项目复盘卡暂未开通" });

    vi.stubEnv("CRM_ENTERPRISE", "0");
    mocks.授权 = 有效();
    expect(await 生成项目复盘卡(项目id, 甲)).toEqual({ ok: false, error: "项目复盘卡暂未开通" });

    expect(mocks.提示们).toHaveLength(0);
    expect(await 余额()).toBe(100);
    expect(await prisma.entCreditHold.count()).toBe(0);
  });
  it("c2 现状（没有授权文件）开关没设：Action 不可调用，回未开通、不调模型、不写账；开关显式 true 才可调用（白名单放行）", async () => {
    mocks.当前人 = 甲;
    mocks.授权 = { 状态: "缺失" };
    还原开关(); 还原开关 = 注入开关读取(() => undefined);
    expect(await 项目复盘卡Action(项目id)).toEqual({ ok: false, error: "项目复盘卡暂未开通" });
    expect(mocks.提示们).toHaveLength(0);
    expect(await prisma.entCreditHold.count()).toBe(0);
    还原开关(); 还原开关 = 注入开关读取(() => true);
    mocks.授权 = { 状态: "缺失" };
    expect((await 项目复盘卡Action(项目id)).ok).toBe(true);
  });
  it("授权有效（全开）：开关 undefined / false 回未开通、不调模型；true 才 ok", async () => {
    mocks.当前人 = 甲;
    mocks.授权 = 有效({ 启用功能: ["*"], 点数月额: null, 点数只记账: false });
    for (const v of [undefined, false]) {
      还原开关(); 还原开关 = 注入开关读取(() => v);
      expect(await 项目复盘卡Action(项目id)).toEqual({ ok: false, error: "项目复盘卡暂未开通" });
      expect(mocks.提示们).toHaveLength(0);
    }
    还原开关(); 还原开关 = 注入开关读取(() => true);
    expect((await 项目复盘卡Action(项目id)).ok).toBe(true);
  });
  it("授权启用功能没有 * 也没有 review-card：不可调用；写了 review-card 或试验田可调用", async () => {
    mocks.当前人 = 甲;
    mocks.授权 = 有效({ 启用功能: ["别的功能"], 点数月额: null, 点数只记账: false });
    expect((await 项目复盘卡Action(项目id)).ok).toBe(false);
    mocks.授权 = 有效({ 启用功能: ["review-card"], 点数月额: null, 点数只记账: false });
    expect((await 项目复盘卡Action(项目id)).ok).toBe(true);
    mocks.授权 = 有效({ 启用功能: [], 试验田: true, 点数月额: null, 点数只记账: false });
    expect((await 生成项目复盘卡(项目id, 甲)).ok).toBe(true);
  });
  it("非企业版不可调用", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "0");
    mocks.当前人 = 甲; mocks.授权 = 有效();
    expect((await 项目复盘卡Action(项目id)).ok).toBe(false);
  });
});

describe("1213A 审后修：花钱闸、不复述钱数", () => {
  it("提示词写明不要复述沟通里的钱数", async () => {
    mocks.授权 = 开通不计量();
    expect((await 生成项目复盘卡(项目id, 甲, new Date(基准))).ok).toBe(true);
    expect(mocks.提示们[0]).toContain("不要复述沟通记录里出现的任何钱数");
  });
  it("同一人同项目同时点两次（双标签页）只调 1 次模型，另一个回「正在生成中」", async () => {
    mocks.授权 = 开通不计量();
    mocks.延迟 = 400; // 闸在调模型之前才占：第一笔占着期间第二笔到闸，模型要有一段时间才回
    const rs = await Promise.all([生成项目复盘卡(项目id, 甲, new Date(基准)), 生成项目复盘卡(项目id, 甲, new Date(基准))]);
    expect(mocks.提示们).toHaveLength(1);
    expect(rs.filter((r) => r.ok)).toHaveLength(1);
    const 另 = rs.find((r) => !r.ok);
    expect(另 && !另.ok && 另.error).toContain("正在生成中");
  });
  it("每人每日 20 次（非计量也生效）：第 21 次拒「今天的次数用完了，明天再试」；次日重新计", async () => {
    mocks.授权 = 开通不计量();
    for (let i = 0; i < 20; i++) expect((await 生成项目复盘卡(项目id, 甲, new Date(基准))).ok).toBe(true);
    expect(await 生成项目复盘卡(项目id, 甲, new Date(基准))).toEqual({ ok: false, error: "今天的次数用完了，明天再试" });
    expect(mocks.提示们).toHaveLength(20);
    expect((await 生成项目复盘卡(项目id, 甲, new Date(基准 + 86400e3))).ok).toBe(true);
  });
});
