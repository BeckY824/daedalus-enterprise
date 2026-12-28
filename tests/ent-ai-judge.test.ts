/**
 * T-0532 凑字 / 敷衍的 AI 语义复核：纯判定（AI 只能把软无效改有效）+ 存库（结论带指纹、改正文重判、AI 不通按有效）。
 * 判官全是注入的假判官；真 AI 评测见 tests/ai-eval/ai-judge.eval.test.ts。不写日历日期，时钟用库里「一小时前」的启用时刻。
 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "乙", email: "乙", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 二期起键, 整词起键, 无效沟通原因of, AI复核原因们, 首条状态of } from "@/lib/enterprise/tri-state-quota";
import { 读占位词 } from "@/lib/enterprise/tri-state-db";
import { 记无效标记 } from "@/lib/enterprise/meaningless-dup";
import { 打码, 解析判官回答, 复核一条, 指纹 } from "@/lib/enterprise/ai-judge";
import { AI复核并重判, 设AI复核调度 } from "@/lib/enterprise/ai-judge-run";
import { beijingDay } from "@/lib/business-clock";
import { saveFollowUp } from "@/app/(app)/customers/[id]/actions";
import { 等通知推完 } from "@/lib/enterprise/notify";

describe("纯判定：AI 只能把软无效改有效", () => {
  const 开 = { 占位词: Object.assign([...[] as string[]], {}) as never };
  it("软判定三种遇到「有效」改 null；没有结论 / 维持无效 照旧", () => {
    expect([...AI复核原因们]).toEqual(["凑字", "敷衍短句", "整词重复"]);
    const 词 = Object.assign([] as string[], { 二期起: new Date(0), 整词起: new Date(0) }) as never;
    for (const [文, 因] of [["哈哈哈哈哈哈哈哈", "凑字"], ["好的收到谢谢", "敷衍短句"]] as const) {
      expect(无效沟通原因of(文, { 占位词: 词 })).toBe(因);
      expect(无效沟通原因of(文, { 占位词: 词, 附件: { AI复核: "有效" } })).toBeNull();
      expect(无效沟通原因of(文, { 占位词: 词, 附件: { AI复核: "无效" } })).toBe(因);
    }
  });
  it("硬判定（空、重复上一条）不受 AI 结论影响；太短只认认真", () => {
    expect(无效沟通原因of("", { 附件: { AI复核: "有效" } })).toBe("空");
    // T-1384：太短改由 AI 按语义判，未复核不放行、认真才放行
    expect(无效沟通原因of("寄样了", { 附件: { AI复核: "未复核" } })).toBe("太短");
    expect(无效沟通原因of("寄样了", { 附件: { AI复核: "有效" } })).toBeNull();
    expect(无效沟通原因of("电话聊了预算和交付时间", { 占位词: Object.assign([] as string[], { 二期起: new Date(0) }) as never, 重复上一条: true, 附件: { AI复核: "有效" } })).toBe("重复上一条");
    void 开;
  });
  it("规则判有效的，不会被 AI 结论改成无效", () => {
    expect(无效沟通原因of("电话聊了预算和交付时间", { 附件: { AI复核: "无效" } })).toBeNull();
  });
  it("输入时状态行：软无效说「保存后由 AI 复核」，复核过维持的 / 硬判的照旧", () => {
    const 词 = Object.assign([] as string[], { 二期起: new Date(0) }) as never;
    expect(首条状态of("哈哈哈哈哈哈哈哈", "PHONE", { 占位词: 词, AI已配置: true }).话).toContain("保存后由 AI 复核");
    expect(首条状态of("哈哈哈哈哈哈哈哈", "PHONE", { 占位词: 词, 附件: { AI复核: "无效" } }).话).not.toContain("AI 复核");
    expect(首条状态of("嗯", "PHONE", { 占位词: 词 }).话).not.toContain("AI 复核");
  });
});

describe("判官外壳", () => {
  it("打码：长数字串、邮箱打码，型号里的短数字保留", () => {
    expect(打码("联系 138 0000 0001 或 a.b@x.com，型号 X200 报价 9800")).toBe("联系 [号码] 或 [邮箱]，型号 X200 报价 9800");
  });
  it("解析：只认 {认真: boolean}", () => {
    expect(解析判官回答({ 认真: true })).toBe(true);
    expect(解析判官回答({ 认真: false })).toBe(false);
    for (const x of [null, "是", { 认真: "true" }, { ok: true }, []]) expect(解析判官回答(x)).toBeNull();
  });
  it("认真 / 不认真 / 格式不合 / 抛错 / 超时 → 结论", async () => {
    expect(await 复核一条("x", async () => true)).toBe("认真");
    expect(await 复核一条("x", async () => false)).toBe("不认真");
    expect(await 复核一条("x", async () => null)).toBe("未复核");
    expect(await 复核一条("x", async () => { throw new Error("断了"); })).toBe("未复核");
    expect(await 复核一条("x", () => new Promise<boolean>(() => {}), 20)).toBe("未复核");
  });
});

let 乙 = "", 客户 = "";
const 记 = (content: string) => saveFollowUp({ customerId: 客户, type: "PHONE", status: "已完成", content, occurredAt: `${beijingDay(new Date(86_400_000))} 00:00` }) as Promise<{ ok: boolean; id: string }>;
const 无效行 = (id: string) => prisma.entFollowUpInvalid.findUnique({ where: { followUpId: id } });
const 复核行 = (id: string) => prisma.entFollowAiJudge.findUnique({ where: { followUpId: id } });

describe("存库", () => {
  beforeEach(async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb();
    invalidateSettingsCache();
    乙 = (await prisma.user.create({ data: { email: "乙", name: "乙", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: 乙, bizRole: "sales", line: "内贸" } });
    mocks.user = { ...mocks.user, id: 乙 };
    客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "", salesOwnerId: 乙, contacts: { create: { name: "甲联系人", phone: "13800000001", isPrimary: true } } } })).id;
    await prisma.project.create({ data: { name: "项目", customerId: 客户, ownerId: 乙, creatorId: 乙, phase: "线索", node: "线索验证" } });
    await setSetting(规则.无意义沟通拦.key, false);
    await setSetting(二期起键, new Date(0).toISOString());
    await setSetting(整词起键, new Date(0).toISOString());
    invalidateSettingsCache();
    设AI复核调度(null);
  });
  afterAll(async () => { 设AI复核调度(null); await 等通知推完(); await prisma.$disconnect(); });

  it("保存软无效：按规则记无效并请 AI 复核；AI 说认真 → 改有效、标记删、结论存库", async () => {
    const 排: string[] = [];
    设AI复核调度((id) => 排.push(id));
    const r = await 记("哈哈哈哈哈哈哈哈");
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(JSON.stringify(r)).toContain("true");
    expect(排).toEqual([r.id]);
    expect((await 无效行(r.id))?.reason).toBe("凑字");
    const 判官 = vi.fn(async () => true);
    expect((await AI复核并重判(r.id, { 判官 })).结论).toBe("认真");
    expect(判官).toHaveBeenCalledTimes(1);
    expect(await 无效行(r.id)).toBeNull();
    expect(await 复核行(r.id)).toMatchObject({ status: "认真", hash: 指纹("哈哈哈哈哈哈哈哈") });
    // 再算一遍（各处现算）也认存下的结论，不再调 AI
    expect(await 记无效标记(prisma, r.id)).toBeNull();
    expect((await AI复核并重判(r.id, { 判官 })).结果).toBe("已复核过");
    expect(判官).toHaveBeenCalledTimes(1);
  });

  it("AI 说不认真 → 维持无效；改了正文指纹对不上，重新按规则判并再请复核", async () => {
    const 排: string[] = [];
    设AI复核调度((id) => 排.push(id));
    const r = await 记("好的收到谢谢");
    await AI复核并重判(r.id, { 判官: async () => false });
    expect((await 无效行(r.id))?.reason).toBe("敷衍短句");
    expect(await 复核行(r.id)).toMatchObject({ status: "不认真" });
    await prisma.followUp.update({ where: { id: r.id }, data: { content: "哈哈哈哈哈哈哈哈" } });
    排.length = 0;
    expect(await 记无效标记(prisma, r.id)).toBe("凑字");
    expect(排).toEqual([r.id]);
  });

  it("AI 不通 / 格式不合 → 按有效，记一笔「AI 未复核，按有效」", async () => {
    设AI复核调度(() => {});
    const r = await 记("哈哈哈哈哈哈哈哈");
    expect((await AI复核并重判(r.id, { 判官: async () => { throw new Error("断了"); } })).结论).toBe("未复核");
    expect(await 无效行(r.id)).toBeNull();
    expect(await 复核行(r.id)).toMatchObject({ status: "未复核", note: "AI 未复核，按有效" });
    const r2 = await 记("好的收到谢谢");
    await AI复核并重判(r2.id, { 判官: async () => null });
    expect(await 无效行(r2.id)).toBeNull();
  });

  it("规则判有效的、硬判无效的从不送 AI", async () => {
    const 排: string[] = [];
    设AI复核调度((id) => 排.push(id));
    const 判官 = vi.fn(async () => true);
    const 好 = await 记("电话聊了预算和交付时间");
    const 短 = await 记("嗯");
    expect(排).toEqual([]);
    expect((await AI复核并重判(好.id, { 判官 })).结果).toBe("不用复核");
    expect((await AI复核并重判(短.id, { 判官 })).结果).toBe("不用复核");
    expect(判官).not.toHaveBeenCalled();
    expect(await 复核行(好.id)).toBeNull();
  });

  it("重判脚本入口：空跑不调 AI、不写库；强制重判覆盖旧结论", async () => {
    设AI复核调度(() => {});
    const r = await 记("哈哈哈哈哈哈哈哈");
    const 判官 = vi.fn(async () => true);
    expect((await AI复核并重判(r.id, { 判官, 强制: true, 空跑: true })).原因).toBe("凑字");
    expect(判官).not.toHaveBeenCalled();
    expect(await 复核行(r.id)).toBeNull();
    await AI复核并重判(r.id, { 判官: async () => false, 强制: true });
    await AI复核并重判(r.id, { 判官, 强制: true });
    expect(await 复核行(r.id)).toMatchObject({ status: "认真" });
    void 读占位词;
  });
});
