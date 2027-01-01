/**
 * 合并客户第二批 2a · 项目合并（服务端；规划 merge-customer-b2「同负责人的两个项目怎么并」，客户 E-280 二）：
 *   - 前提：同客户、同负责人（系统管理员可代并）、都没结束、不在公海、线索阶段、无回款无提成行；被并掉的没判有效、没在等判、没判无效
 *   - 挪 / 不挪逐表；被并掉的结束为重复线索，不退还已占线索名额；合并不算一次跟进
 *   - 单撤：只比合并写过的格；谁能撤；30 天；删除 / 转让 / 交接之后再撤
 *   - 合并之后 30 天内的保护：重启、改结局、改判、换客户
 *   - 整单撤回客户合并时先撤之后并过的项目
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const 登录 = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string; title: string; avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
// 只给「并进另一个项目」菜单那句读项目详情用（附件入口要认当前登录的人）
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 登录.user, getCurrentUser: async () => 登录.user }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 字段权限key } from "@/lib/biz-core/field-perm";
import { 规则 } from "@/lib/biz-core/rules";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 项目合并预览, 留下在等的原因, 执行项目合并, 撤回项目合并, 能并进的项目, 项目的合并单, 项目合并通知种类, 阶段和钱拦, 项目合并验证步, 项目合并撤回过期话 } from "@/lib/enterprise/project-merge";
import { 项目单, 被并项目拦, 换客户合并拦 } from "@/lib/biz-core/project-merge-guard";
import { 执行合并, 撤回合并 } from "@/lib/enterprise/customer-merge";
import { 项目换客户, 撤销换客户 } from "@/lib/enterprise/project-move-customer";
import { 改节点, 只有负责人改进程 } from "@/lib/project/db"; import { 删项目 } from "@/lib/flows/delete-project-flow";
import { 复核判死拦 } from "@/lib/biz-core/lead-verify-guard";
import { 销售初判 } from "@/lib/project/lead-verify";
import { 撤回一批 } from "@/lib/enterprise-import/revert";
import { 选重复咨询待办, 扫重复咨询待办 } from "@/lib/enterprise/repeat-inquiry-v1";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";

// 固定时钟（某个周三北京 10:00；只假 Date，定时器照走）
vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(1_949_796_000_000);

type 人 = { id: string; name: string; role: string };
let 老板: 人;
let 乙: 人;
let 丙: 人;
let 序 = 0;
const 天 = 86_400_000;

async function 造人(email: string, name: string, role: string): Promise<人> {
  const u = await raw.user.create({ data: { email, name, title: "", role, password: "x" } });
  return { id: u.id, name: u.name, role };
}
async function 客户(ownerId: string) {
  序++;
  return (await raw.customer.create({ data: { name: `测试客户${序}`, phone: "", salesOwnerId: ownerId } })).id;
}
async function 项目(ownerId: string, customerId: string, 补: Record<string, unknown> = {}) {
  return (await raw.project.create({ data: { name: `项目${++序}`, customerId, ownerId, creatorId: ownerId, ...补 } })).id;
}
async function 联系人(customerId: string) {
  return (await raw.contact.create({ data: { name: `联系人${++序}`, customerId, phone: `1390000${String(序).padStart(4, "0")}` } })).id;
}
/** 项目上记一条沟通：FollowUpProject + 标记 + 编号 */
async function 项目沟通(customerId: string, projectId: string, at = new Date()) {
  const f = await raw.followUp.create({ data: { type: "PHONE", title: "沟通", content: "聊过", customerId, ownerId: 乙.id, occurredAt: at } });
  await raw.followUpProject.create({ data: { followUpId: f.id, projectId, node: "潜客培育" } });
  await raw.entFollowUpMark.create({ data: { followUpId: f.id, projectId, phase: "线索" } });
  await raw.entFollowUpMeta.create({ data: { followUpId: f.id, projectId, code: `FUL20261126${String(++序).padStart(6, "0")}` } });
  return f.id;
}
async function 卡点(customerId: string, projectId: string, status = "待接受") {
  return (await raw.entBlocker.create({
    data: { code: `KD${++序}`, projectId, customerId, phase: "线索", type: "x", impact: "x", obstacle: "x", description: "x", dueDays: 3, dueAt: new Date(), creatorId: 乙.id, status },
  })).id;
}
const 并 = async (a: string, b: string, me: 人, opt: { 现在?: Date } = {}) => {
  const r = await 执行项目合并(prisma, a, b, me, { 已核未开票: true, ...opt });
  if (!r.ok) throw new Error(r.error);
  return r.mergeId;
};
const 项 = (id: string) => raw.project.findUniqueOrThrow({ where: { id } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  老板 = await 造人("boss", "老板", "ADMIN");
  乙 = await 造人("yi", "乙", "SALES");
  丙 = await 造人("bing", "丙", "SALES");
  await raw.entMember.createMany({ data: [{ userId: 老板.id, bizRole: "director" }, { userId: 乙.id, bizRole: "sales" }, { userId: 丙.id, bizRole: "sales" }] });
  await setSetting("business", { projectMode: true });
});
afterEach(async () => {
  await 等通知推完();
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

describe("前提：谁能并、哪些拦", () => {
  it("同客户、同负责人的两个线索：负责人本人能并；同事、负责人不同、不同客户都拦；系统管理员能代并", async () => {
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c);
    const b = await 项目(乙.id, c);
    expect(await 项目合并预览(prisma, a, b, 乙)).toMatchObject({ 能并: true, 原因: [] });
    expect(await 项目合并预览(prisma, a, b, 丙)).toMatchObject({ 能并: false, 原因: [expect.stringContaining("不是你负责的")] });
    expect(await 项目合并预览(prisma, a, b, 老板)).toMatchObject({ 能并: true });
    expect((await 能并进的项目(prisma, b, 乙)).列).toEqual([expect.objectContaining({ id: a })]);
    expect(await 能并进的项目(prisma, b, 丙)).toEqual({ 列: [], 灰共: 0 });

    const 丙的 = await 项目(丙.id, c);
    expect(await 项目合并预览(prisma, a, 丙的, 老板)).toMatchObject({ 能并: false, 原因: [expect.stringContaining("负责人不同")] });
    const 别家 = await 项目(乙.id, await 客户(乙.id));
    expect(await 项目合并预览(prisma, a, 别家, 乙)).toMatchObject({ 能并: false, 原因: expect.arrayContaining([expect.stringContaining("不在同一位客户名下")]) });
    expect(await 项目合并预览(prisma, a, a, 乙)).toMatchObject({ 能并: false, 原因: [expect.stringContaining("不能和自己合并")] });
    // 执行同样拦，一行不写
    expect(await 执行项目合并(prisma, a, b, 丙, { 已核未开票: true })).toMatchObject({ ok: false, error: expect.stringContaining("不是你负责的") });
    expect(await raw.entCustomerMerge.count()).toBe(0);
  });

  it("已结束、在线索公海、在等分配、商机阶段、有回款、有提成行（没回款）都拦", async () => {
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c);
    const 拦 = async (b: string, 话: string) => {
      const r = await 项目合并预览(prisma, a, b, 乙);
      expect(r.能并, 话).toBe(false);
      expect(r.原因.join("；")).toContain(话);
    };
    await 拦(await 项目(乙.id, c, { result: "线索流失" }), "已经结束");
    await 拦(await 项目(乙.id, c, { pooledAt: new Date() }), "线索公海");
    await 拦(await 项目(乙.id, c, { awaitAssignAt: new Date() }), "等分配");
    await 拦(await 项目(乙.id, c, { phase: "商机", node: "需求确认" }), "商机阶段");
    const 有回款 = await 项目(乙.id, c);
    await raw.entProjectPayment.create({ data: { projectId: 有回款, paidAt: new Date(), currency: "CNY", amount: 100 } as never });
    await 拦(有回款, "有回款");
    // 有提成行、没回款这一种（规划钉住）
    const 有提成 = await 项目(乙.id, c);
    await raw.entCommissionSplit.create({ data: { projectId: 有提成, userId: 乙.id, percent: 100, setById: 乙.id } });
    await 拦(有提成, "有提成记录");
    // 留下的那个是商机也拦（第 6 件默认两个都限）
    const 商机 = await 项目(乙.id, c, { phase: "商机", node: "需求确认" });
    const r = await 项目合并预览(prisma, 商机, await 项目(乙.id, c), 乙);
    expect(r.原因.join("；")).toContain("商机阶段");
    expect(阶段和钱拦({ name: "x", phase: "订单" }, "留下", { 回款: 0, 提成: 0 })).toEqual([expect.stringContaining("订单阶段")]);
  });

  it("[E-564] 被并的带「线下结清」标记、留下的没带：标记带到留下的；留下的提成已固定（有 fixedAt）→ 合并被拦，标记不带", async () => {
    const c = await 客户(乙.id);
    const 时 = new Date("2026-11-30T08:00:00Z");
    const a = await 项目(乙.id, c);
    const b = await 项目(乙.id, c, { commissionOfflineSettledAt: 时, commissionOfflineSettledById: 老板.id });
    await 并(a, b, 乙);
    expect(await 项(a)).toMatchObject({ commissionOfflineSettledAt: 时, commissionOfflineSettledById: 老板.id });
    // 留下的提成已固定：前提就拦（有提成行），标记不会带过去
    const a2 = await 项目(乙.id, c);
    const b2 = await 项目(乙.id, c, { commissionOfflineSettledAt: 时, commissionOfflineSettledById: 老板.id });
    await raw.entCommission.create({ data: { projectId: a2, basePrice: 100, fixedAt: new Date(), fixedBase: 100, fixedRateBase: 0.1, fixedRatePremium: 0.2, fixedDeal: 1000, updatedById: 乙.id } as never });
    const r = await 执行项目合并(prisma, a2, b2, 乙, { 已核未开票: true });
    expect(r.ok).toBe(false);
    expect((await 项(a2)).commissionOfflineSettledAt).toBeNull();
  });

  it("[E-331] 合同已生效的拦（被并的、留下的都拦，执行也拦）；别的合同状态、空着不拦；候选里已签合同的灰着列出、不能选", async () => {
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c);
    const 签了 = await 项目(乙.id, c, { contractStatus: "已生效" });
    expect(await 项目合并预览(prisma, a, 签了, 乙)).toMatchObject({ 能并: false, 原因: [expect.stringContaining("已签合同，不能合并")] });
    expect(await 项目合并预览(prisma, 签了, a, 乙)).toMatchObject({ 能并: false, 原因: [expect.stringContaining("已签合同，不能合并")] });
    expect(await 执行项目合并(prisma, a, 签了, 乙, { 已核未开票: true })).toMatchObject({ ok: false, error: expect.stringContaining("已签合同") });
    expect(await raw.entCustomerMerge.count()).toBe(0);
    expect(阶段和钱拦({ name: "x", phase: "线索", contractStatus: "已生效" }, "并掉", { 回款: 0, 提成: 0 })).toEqual(["「x」已签合同，不能合并"]);
    for (const s of ["起草中", "我方修改中", "已终止", null]) expect(阶段和钱拦({ name: "x", phase: "线索", contractStatus: s }, "留下", { 回款: 0, 提成: 0 }), String(s)).toEqual([]);
    const 起草 = await 项目(乙.id, c, { contractStatus: "起草中" });
    expect(await 项目合并预览(prisma, 起草, a, 乙)).toMatchObject({ 能并: true });
    // 候选（留下的那个）：已签合同的灰着列在后面、写原因（E-331 必改 5）；空着、起草中的照常能选
    const 候 = (await 能并进的项目(prisma, a, 乙)).列;
    expect(候).toEqual([expect.objectContaining({ id: 起草 }), expect.objectContaining({ id: 签了, 不能: "已签合同的项目不能合并" })]);
    expect(候[0].不能).toBeUndefined();
    // 项目详情「并进另一个项目」菜单：自己签了合同的灰着写原因（同一个 签了合同 判法）
    const 菜单 = async (id: string) => {
      登录.user = { ...乙, email: "yi", title: "", avatar: null };
      const r = await 读项目详情(登录.user as never, id);
      if (r.种 !== "有") throw new Error("没读到项目");
      return r.props.p.并进;
    };
    expect(await 菜单(签了)).toEqual({ 灰: "已签合同的项目不能合并" });
    expect(await 菜单(a)).toEqual({});
  });

  it("[12-01] 已开票的项目不能并：留下方、被并方都拦（预览、执行、候选灰着、详情菜单灰着）；撤回已开票后可并", async () => {
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c);
    const x = await 项目(乙.id, c, { invoiced: true });
    const 话 = expect.stringContaining("已开票，不能合并");
    expect(await 项目合并预览(prisma, x, a, 乙)).toMatchObject({ 能并: false, 原因: [话] });
    expect(await 项目合并预览(prisma, a, x, 乙)).toMatchObject({ 能并: false, 原因: [话] });
    expect(await 执行项目合并(prisma, x, a, 乙, { 已核未开票: true })).toMatchObject({ ok: false, error: 话 });
    expect(await 执行项目合并(prisma, a, x, 乙, { 已核未开票: true })).toMatchObject({ ok: false, error: 话 });
    expect(await raw.entCustomerMerge.count()).toBe(0);
    const 候 = (await 能并进的项目(prisma, a, 乙)).列;
    expect(候).toEqual([expect.objectContaining({ id: x, 不能: expect.stringContaining("已开票，不能合并") })]);
    登录.user = { ...乙, email: "yi", title: "", avatar: null };
    const r = await 读项目详情(登录.user as never, x);
    if (r.种 !== "有") throw new Error("没读到项目");
    expect(r.props.p.并进).toEqual({ 灰: expect.stringContaining("已开票，不能合并") });
    expect(阶段和钱拦({ name: "x", phase: "线索", invoiced: true }, "并掉", { 回款: 0, 提成: 0 })).toEqual(["「x」已开票，不能合并"]);
    await raw.project.update({ where: { id: x }, data: { invoiced: false } });
    expect((await 能并进的项目(prisma, a, 乙)).列).toEqual([expect.objectContaining({ id: x })]);
    expect((await 能并进的项目(prisma, a, 乙)).列[0].不能).toBeUndefined();
    expect(await 执行项目合并(prisma, x, a, 乙, { 已核未开票: true })).toMatchObject({ ok: true });
  });

  it("[E-331] 留下的候选：到商机 / 订单的、已签合同的灰着列在能选的后面、写原因；预览、执行照样拦；只剩灰的菜单照开，一个都没有才灰", async () => {
    const c = await 客户(乙.id);
    const b = await 项目(乙.id, c);
    const 商机 = await 项目(乙.id, c, { phase: "商机", node: "需求确认" });
    const 订单 = await 项目(乙.id, c, { phase: "订单", node: "签约" });
    const 菜单 = async (id: string) => {
      登录.user = { ...乙, email: "yi", title: "", avatar: null };
      const r = await 读项目详情(登录.user as never, id);
      if (r.种 !== "有") throw new Error("没读到项目");
      return r.props.p.并进;
    };
    expect((await 能并进的项目(prisma, b, 乙)).列.map((x) => [x.id, x.不能])).toEqual(expect.arrayContaining([[商机, "到商机 / 订单的项目暂不能合并"], [订单, "到商机 / 订单的项目暂不能合并"]]));
    expect(await 菜单(b)).toEqual({});
    // 列出来不等于放行：预览、执行照样拦
    expect((await 项目合并预览(prisma, 商机, b, 乙)).原因.join()).toContain("商机阶段");
    expect(await 执行项目合并(prisma, 订单, b, 乙, { 已核未开票: true })).toMatchObject({ ok: false, error: expect.stringContaining("订单阶段") });
    expect(await raw.entCustomerMerge.count()).toBe(0);
    // 能选的排前
    const a = await 项目(乙.id, c);
    const 候 = (await 能并进的项目(prisma, b, 乙)).列;
    expect(候.map((x) => x.id)).toEqual([a, expect.any(String), expect.any(String)]);
    expect(候.slice(1).map((x) => x.id).sort()).toEqual([订单, 商机].sort());
    expect(候[0].不能).toBeUndefined();
    // 结束的、在公海的、别人负责的不列
    await 项目(乙.id, c, { result: "线索流失" });
    await 项目(乙.id, c, { pooledAt: new Date() });
    await 项目(丙.id, c);
    expect((await 能并进的项目(prisma, b, 乙)).列).toHaveLength(3);
    // 一个在推的别的项目都没有：菜单灰
    const 孤 = await 项目(乙.id, await 客户(乙.id));
    expect(await 菜单(孤)).toEqual({ 灰: "这位客户名下没有同一位负责人在推的别的项目" });
  });

  it("[2a 待办 a] 候选不被灰的挤掉：同客户同负责人 60 个灰的 + 3 个能选的，3 个都在；灰的只列前 20 个、写明总数 60", async () => {
    const c = await 客户(乙.id);
    const b = await 项目(乙.id, c);
    const 能 = [await 项目(乙.id, c), await 项目(乙.id, c, { contractStatus: "起草中" }), await 项目(乙.id, c, { contractStatus: null })];
    // 灰的 60 个（商机阶段 / 已签合同各一半），updatedAt 都比能选的新：旧的 take: 50 会把能选的整个挤掉
    const 新 = new Date(Date.now() + 3600_000);
    for (let i = 0; i < 60; i++) {
      await 项目(乙.id, c, i % 2 ? { phase: "商机", node: "需求确认", updatedAt: 新 } : { contractStatus: "已生效", updatedAt: 新 });
    }
    const r = await 能并进的项目(prisma, b, 乙);
    expect(r.灰共).toBe(60);
    const 能列 = r.列.filter((x) => !x.不能);
    expect(能列.map((x) => x.id).sort()).toEqual([...能].sort());
    // 能选的全排在灰的前面；灰的只列 20 个，都带原因
    expect(r.列.slice(0, 3).every((x) => !x.不能)).toBe(true);
    const 灰列 = r.列.filter((x) => x.不能);
    expect(灰列).toHaveLength(20);
    expect(灰列.every((x) => x.不能 === "已签合同的项目不能合并" || x.不能 === "到商机 / 订单的项目暂不能合并")).toBe(true);
    // 别的负责人 / 结束的 / 公海的不进总数
    await 项目(丙.id, c, { phase: "商机", node: "需求确认" });
    await 项目(乙.id, c, { result: "线索流失", phase: "商机", node: "需求确认" });
    expect((await 能并进的项目(prisma, b, 乙)).灰共).toBe(60);
  });

  it("候选阶段就把业务线不同的归到灰的一组，写和合并框同一句；被并的没填业务线、候选没填的按现有规则（不算不同）", async () => {
    const c = await 客户(乙.id);
    const b = await 项目(乙.id, c, { bizLine: "外贸" });
    const 同 = await 项目(乙.id, c, { bizLine: "外贸" });
    const 空 = await 项目(乙.id, c);
    const 异 = await 项目(乙.id, c, { bizLine: "内贸" });
    const r = await 能并进的项目(prisma, b, 乙);
    expect(r.列.filter((x) => !x.不能).map((x) => x.id).sort()).toEqual([同, 空].sort());
    expect(r.列.filter((x) => x.不能)).toEqual([expect.objectContaining({ id: 异, 不能: "两个项目业务线不同（内贸 / 外贸），不能合并" })]);
    expect(r.灰共).toBe(1);
    // 和合并框同一句（框里 A = 留下、B = 并掉，同样的两个值）
    expect((await 项目合并预览(prisma, 异, b, 乙)).原因).toEqual([r.列.find((x) => x.id === 异)!.不能]);
    // 被并的自己没填业务线：谁都不算不同，3 个都能选
    const 无线 = await 项目(乙.id, c);
    expect((await 能并进的项目(prisma, 无线, 乙)).列.filter((x) => !x.不能)).toHaveLength(4);
  });

  it("业务线不同拦下（对齐第一批客户合并，2a 审查）；一边空着不拦", async () => {
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c, { bizLine: "外贸" });
    const b = await 项目(乙.id, c, { bizLine: "内贸" });
    expect(await 项目合并预览(prisma, a, b, 乙)).toMatchObject({ 能并: false, 原因: ["两个项目业务线不同（外贸 / 内贸），不能合并"] });
    expect(await 执行项目合并(prisma, a, b, 乙, { 已核未开票: true })).toMatchObject({ ok: false, error: expect.stringContaining("业务线不同") });
    expect(await raw.entCustomerMerge.count()).toBe(0);
    const 空 = await 项目(乙.id, c, { bizLine: null });
    expect(await 项目合并预览(prisma, a, 空, 乙)).toMatchObject({ 能并: true });
  });

  it("被并掉的判过有效、在等复核、已判无效都拦；留下的那个判过有效照样能并", async () => {
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c);
    const b = await 项目(乙.id, c);
    await raw.entLeadVerify.create({ data: { projectId: b, verdict: "有效线索", finalResult: "有效线索" } });
    expect((await 项目合并预览(prisma, a, b, 乙)).原因.join()).toContain("判过有效");
    await raw.entLeadVerify.update({ where: { projectId: b }, data: { verdict: "初验无效", finalResult: null, pending: "市场复核" } });
    expect((await 项目合并预览(prisma, a, b, 乙)).原因.join()).toContain("在等管理员最终确认"); // 存着市场复核、组织里没有市场管理：按实际在等的总管理终判说
    await raw.entLeadVerify.update({ where: { projectId: b }, data: { verdict: "无效线索", finalResult: "无效线索", pending: null } });
    expect((await 项目合并预览(prisma, a, b, 乙)).原因.join()).toContain("已判无效线索");
    // 反过来：判过有效的留下，另一个并进来
    expect(await 项目合并预览(prisma, b, a, 乙)).toMatchObject({ 能并: true });
  });

  it("留下的在等复核 / 终验 / 终判 / 认领也拦（P-合并-09）；刚分来还没初判（pending 空）不拦；候选里灰着写原因", async () => {
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c);
    const b = await 项目(乙.id, c);
    // 等销售初判 = 刚分来、没有验证行或 pending 空：不拦
    expect(await 项目合并预览(prisma, a, b, 乙)).toMatchObject({ 能并: true });
    await raw.entLeadVerify.create({ data: { projectId: a, verdict: "暂未判定" } });
    expect(await 项目合并预览(prisma, a, b, 乙)).toMatchObject({ 能并: true });
    expect((await 能并进的项目(prisma, b, 乙)).列).toEqual([expect.objectContaining({ id: a })]);
    expect((await 能并进的项目(prisma, b, 乙)).列[0].不能).toBeUndefined();
    // 存着「市场复核」但组织里没有市场管理：实际在等总管理终判，预览和候选灰着都按它说、同一句（建议 7）
    for (const [存, 等] of [["市场复核", "总管理终判"], ["销售终验", "销售终验"], ["总管理终判", "总管理终判"], ["销售认领", "销售认领"]]) {
      await raw.entLeadVerify.update({ where: { projectId: a }, data: { pending: 存 } });
      const r = await 项目合并预览(prisma, a, b, 乙);
      expect(r.能并).toBe(false);
      const 话 = 留下在等的原因({ name: (await raw.project.findUniqueOrThrow({ where: { id: a } })).name }, 等);
      expect(r.原因.join()).toContain(话);
      expect((await 能并进的项目(prisma, b, 乙)).列).toEqual([expect.objectContaining({ id: a, 不能: 话 })]);
    }
  });

  it("组织里有市场管理时存着的市场复核照实说在等市场复核；预览和候选同一句", async () => {
    const 市 = await 造人("mkt", "市", "SALES");
    await raw.entMember.create({ data: { userId: 市.id, bizRole: "marketing_mgr" } });
    忘掉企业版范围();
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c);
    const b = await 项目(乙.id, c);
    await raw.entLeadVerify.create({ data: { projectId: a, verdict: "初验无效", pending: "市场复核" } });
    const 名a = (await raw.project.findUniqueOrThrow({ where: { id: a } })).name;
    const 话 = 留下在等的原因({ name: 名a }, "市场复核");
    expect(话).toContain("在等管理员复核，判完再并");
    expect((await 项目合并预览(prisma, a, b, 乙)).原因.join()).toContain(话);
    expect((await 能并进的项目(prisma, b, 乙)).列).toEqual([expect.objectContaining({ id: a, 不能: 话 })]);
  });

  it("只读角色（管理员类）不能并、不能撤，合并单不摆撤回", async () => {
    const 丁 = await 造人("ding", "丁", "SALES");
    await raw.entMember.create({ data: { userId: 丁.id, bizRole: "admin" } });
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c);
    const b = await 项目(乙.id, c);
    expect(await 执行项目合并(prisma, a, b, 丁, { 已核未开票: true })).toMatchObject({ ok: false, error: expect.stringContaining("只能看") });
    const mergeId = await 并(a, b, 乙);
    expect(await 撤回项目合并(prisma, mergeId, 丁)).toMatchObject({ ok: false, error: expect.stringContaining("只有合并的人或系统管理员") });
    expect((await 项目的合并单(prisma, a, 丁))[0]).toMatchObject({ 能撤: false, 不能撤因: "只有合并的人或系统管理员能撤回合并" });
    expect((await 项目的合并单(prisma, a, 丁))[0].过期).toBeUndefined();
    const 出 = (await 项目的合并单(prisma, b, 乙))[0];
    expect(出).toMatchObject({ 方向: "并出去", 能撤: true, 谁: "乙" });
    expect(出.不能撤因).toBeUndefined();
  });

  it("项目在离职交接里、客户在转让交接里都拦", async () => {
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c);
    const b = await 项目(乙.id, c);
    const h = await raw.entHandover.create({ data: { kind: "离职", fromUserId: 乙.id, toUserId: 丙.id, byUserId: 老板.id, way: "项目", projectIds: JSON.stringify([b]) } });
    expect((await 项目合并预览(prisma, a, b, 老板)).原因.join()).toContain("离职交接中");
    await raw.entHandover.update({ where: { id: h.id }, data: { status: "已撤回" } });
    await raw.entHandover.create({ data: { kind: "转让", fromUserId: 乙.id, toUserId: 丙.id, byUserId: 乙.id, way: "客户", customerIds: JSON.stringify([c]) } });
    expect((await 项目合并预览(prisma, a, b, 乙)).原因.join()).toContain("转让交接中");
  });
});

describe("挪 / 不挪", () => {
  it("沟通、标记、编号、附件、录音点评、没解决的卡点、老商机对照挪到留下的；联系人、关联客户去重；被并项目的组员不并进来、名单记进合并单和日志（E-331）；不挪的留着", async () => {
    const c = await 客户(乙.id);
    const c2 = await 客户(乙.id);
    const a = await 项目(乙.id, c, { nextStepAt: new Date("2026-12-01T02:00:00Z") });
    const b = await 项目(乙.id, c);
    const 旧 = new Date(Date.now() - 3 * 天);
    const fa = await 项目沟通(c, a, new Date(Date.now() - 5 * 天));
    const fb = await 项目沟通(c, b, 旧);
    const 附 = await raw.attachment.create({ data: { projectId: b, name: "方案.pdf", mime: "application/pdf", size: 1, sha256: "x" } });
    const 录 = await raw.entCoachRecording.create({ data: { projectId: b, authorId: 乙.id, sourceKind: "upload" } });
    const 评 = await raw.entCoachTopic.create({ data: { projectId: b, node: "潜客培育", title: "t", body: "b", authorId: 老板.id } });
    const 没解决 = await 卡点(c, b);
    const 解决了 = await 卡点(c, b, "已解决");
    const 对照 = await raw.entExternalRef.create({ data: { source: "feishu", entity: "opportunity", externalId: "o1", targetId: b, fingerprint: "f", written: "{}", raw: "{}" } });
    const 都有 = await 联系人(c);
    const 只B = await 联系人(c);
    await raw.projectContact.createMany({ data: [{ projectId: a, contactId: 都有 }, { projectId: b, contactId: 都有, roles: "决策人" }, { projectId: b, contactId: 只B }] });
    await raw.projectCustomer.createMany({ data: [{ projectId: a, customerId: c2 }, { projectId: b, customerId: c2 }] });
    await raw.projectMember.createMany({ data: [{ projectId: b, userId: 丙.id }, { projectId: b, userId: 老板.id, inviteStatus: "INVITED" }, { projectId: a, userId: 老板.id }] });
    // 不挪的
    await raw.projectNodeLog.create({ data: { projectId: b, userId: 乙.id, toPhase: "线索", toNode: "潜客培育" } });
    await raw.entLeadVerifyLog.create({ data: { projectId: b, step: "销售初判", verdict: "还需培育", userId: 乙.id } });
    await raw.entProjectCold.create({ data: { projectId: b, coldDay: "2026-11-20" } });
    await raw.entReplyOverdue.create({ data: { projectId: a, anchorAt: 旧, holderId: 乙.id, since: 旧 } as never });
    const 回复前 = await raw.entReplyOverdue.findUniqueOrThrow({ where: { projectId: a } });
    const 沟通数 = await raw.followUp.count();

    const 预 = await 项目合并预览(prisma, a, b, 乙);
    expect(预.组员).toEqual([{ userId: 丙.id, name: "丙" }]);
    const mergeId = await 并(a, b, 乙);

    expect((await raw.followUpProject.findUniqueOrThrow({ where: { followUpId: fb } })).projectId).toBe(a);
    expect((await raw.followUpProject.findUniqueOrThrow({ where: { followUpId: fa } })).projectId).toBe(a);
    expect((await raw.entFollowUpMark.findUniqueOrThrow({ where: { followUpId: fb } })).projectId).toBe(a);
    expect((await raw.entFollowUpMeta.findUniqueOrThrow({ where: { followUpId: fb } })).projectId).toBe(a);
    expect((await raw.attachment.findUniqueOrThrow({ where: { id: 附.id } })).projectId).toBe(a);
    expect((await raw.entCoachRecording.findUniqueOrThrow({ where: { id: 录.id } })).projectId).toBe(a);
    expect((await raw.entCoachTopic.findUniqueOrThrow({ where: { id: 评.id } })).projectId).toBe(a);
    expect((await raw.entBlocker.findUniqueOrThrow({ where: { id: 没解决 } })).projectId).toBe(a);
    expect((await raw.entBlocker.findUniqueOrThrow({ where: { id: 解决了 } })).projectId).toBe(b);
    expect((await raw.entExternalRef.findUniqueOrThrow({ where: { id: 对照.id } })).targetId).toBe(a);
    expect((await raw.projectContact.findMany({ where: { projectId: a }, orderBy: { contactId: "asc" } })).map((x) => x.contactId).sort()).toEqual([都有, 只B].sort());
    expect(await raw.projectContact.count({ where: { projectId: b } })).toBe(0);
    expect(await raw.projectCustomer.count({ where: { projectId: a, customerId: c2 } })).toBe(1);
    expect(await raw.projectCustomer.count({ where: { projectId: b } })).toBe(0);
    // 组员（E-331 必改 3）：B 的组员不并进 A，A 的项目组照旧；B 的组员行不动
    expect((await raw.projectMember.findMany({ where: { projectId: a } })).map((m) => m.userId)).toEqual([老板.id]);
    // 被并项目上邀请待回（INVITED）随合并作废（P-教练-28）：行删了，名单快照（合并单、日志）里仍有；已进组的留着
    expect(await raw.projectMember.count({ where: { projectId: b } })).toBe(1);
    // 不挪
    expect(await raw.projectNodeLog.count({ where: { projectId: a } })).toBe(0);
    expect(await raw.entLeadVerifyLog.count({ where: { projectId: a } })).toBe(0);
    expect(await raw.entProjectCold.count({ where: { projectId: b } })).toBe(1);
    // 被并掉的：重复线索，不退还已占线索名额
    const B后 = await 项(b);
    expect(B后).toMatchObject({ result: "线索流失", closedAt: expect.any(Date) });
    expect(await raw.entLeadVerify.findUniqueOrThrow({ where: { projectId: b } })).toMatchObject({ verdict: "无效线索", finalResult: "无效线索", invalidReason: "重复线索", pending: null });
    expect(await raw.entLeadVerifyLog.count({ where: { projectId: b, step: 项目合并验证步 } })).toBe(1);
    expect(await raw.entLeadMakeup.count()).toBe(0);
    // 合并不算一次跟进：没新沟通，A 的下一步时间、回复逾期的钟不动
    expect(await raw.followUp.count()).toBe(沟通数);
    expect((await 项(a)).nextStepAt?.toISOString()).toBe("2026-12-01T02:00:00.000Z");
    expect(await raw.entReplyOverdue.findUniqueOrThrow({ where: { projectId: a } })).toEqual(回复前);
    // 合并单 + 两条日志 + 通知（操作人自己不发）
    const 单 = await raw.entCustomerMerge.findUniqueOrThrow({ where: { id: mergeId } });
    expect(单).toMatchObject({ kind: 项目单, fromId: b, intoId: a, status: "已合并", byUserId: 乙.id });
    expect(JSON.parse(单.counts)).toMatchObject({ 沟通: 1, 附件: 1, 录音: 1, 点评: 1, 联系人: 2, 关联客户: 1, 卡点: 1 });
    expect(await raw.auditLog.count({ where: { action: "merge", entity: "Project" } })).toBe(2);
    // 留痕：合并单明细、被并项目那条日志记下 B 当时的组员名单（含邀请着没进组的，标着状态）
    const 明 = JSON.parse(单.detail) as { 被并组员: unknown[]; 加组员?: unknown };
    expect(明.加组员).toBeUndefined();
    expect(明.被并组员).toEqual(expect.arrayContaining([
      { userId: 丙.id, name: "丙", roleId: null, inviteStatus: "JOINED" },
      { userId: 老板.id, name: "老板", roleId: null, inviteStatus: "INVITED" },
    ]));
    expect(明.被并组员).toHaveLength(2);
    const B志 = await raw.auditLog.findFirstOrThrow({ where: { action: "merge", entity: "Project", entityId: b } });
    expect(B志.summary).toContain("1 位组员留在这个项目里（丙），不并进「");
    const B志组员 = JSON.parse(B志.detail ?? "{}").组员 as unknown[];
    expect(B志组员).toEqual(expect.arrayContaining([{ userId: 丙.id, name: "丙", inviteStatus: "JOINED" }, { userId: 老板.id, name: "老板", inviteStatus: "INVITED" }]));
    expect(B志组员).toHaveLength(2);
    await 等通知推完();
    expect(await raw.entNotice.count({ where: { kind: 项目合并通知种类 } })).toBe(0);
  });

  it("[E-331] 电话「藏」的角色看合并预览：号码不够 11 位尾号为空并带号藏；够 11 位才给尾号", async () => {
    await setSetting(规则.字段权限.key, true);
    await setSetting(字段权限key, { 电话: { sales: "藏" } });
    invalidateSettingsCache();
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c);
    const b = await 项目(乙.id, c);
    const 短 = (await raw.contact.create({ data: { name: "联系人短", customerId: c, phone: "12345678" } })).id;
    const 长 = (await raw.contact.create({ data: { name: "联系人长", customerId: c, phone: "13900001234" } })).id;
    await raw.projectContact.createMany({ data: [{ projectId: a, contactId: 短 }, { projectId: b, contactId: 长 }] });
    expect((await 项目合并预览(prisma, a, b, 乙)).联系人).toEqual({
      留下: [{ id: 短, name: "联系人短", 尾号: "", 号藏: true }], 并掉: [{ id: 长, name: "联系人长", 尾号: "1234" }],
    });
  });

  it("[E-331] 预览带两边项目联系人（被并的只列留下那边没有的）；号码相同的两位照样列、合并时只按联系人 id 去重，不按号码去重", async () => {
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c);
    const b = await 项目(乙.id, c);
    const 甲 = (await raw.contact.create({ data: { name: "联系人甲", customerId: c, phone: "139-0000-1234" } })).id;
    const 同号 = (await raw.contact.create({ data: { name: "联系人乙", customerId: c, phone: "13900001234" } })).id;
    const 都有 = (await raw.contact.create({ data: { name: "联系人丙", customerId: c } })).id;
    await raw.contactMethod.create({ data: { customerId: c, contactId: 都有, kind: "phone", value: "13800005678", numberKey: "13800005678" } });
    const 没号 = (await raw.contact.create({ data: { name: "联系人丁", customerId: c } })).id;
    // 只有共有的那一位：被并那边没有新的人，不提示
    await raw.projectContact.createMany({ data: [{ projectId: a, contactId: 甲 }, { projectId: a, contactId: 都有 }, { projectId: b, contactId: 都有 }] });
    expect((await 项目合并预览(prisma, a, b, 乙)).联系人).toEqual({
      留下: [{ id: 甲, name: "联系人甲", 尾号: "1234" }, { id: 都有, name: "联系人丙", 尾号: "5678" }], 并掉: [],
    });
    await raw.projectContact.createMany({ data: [{ projectId: b, contactId: 同号 }, { projectId: b, contactId: 没号 }] });
    expect((await 项目合并预览(prisma, a, b, 乙)).联系人.并掉).toEqual([{ id: 同号, name: "联系人乙", 尾号: "1234" }, { id: 没号, name: "联系人丁", 尾号: "" }]);
    // 拦下的预览不带
    expect((await 项目合并预览(prisma, a, b, 丙)).联系人).toEqual({ 留下: [], 并掉: [] });
    await 并(a, b, 乙);
    // 同号的联系人乙没被当成联系人甲去掉：四位都挂在留下的项目上；共有的那位只留一行
    expect((await raw.projectContact.findMany({ where: { projectId: a } })).map((x) => x.contactId).sort()).toEqual([甲, 同号, 都有, 没号].sort());
    expect(await raw.contact.count({ where: { id: { in: [甲, 同号] } } })).toBe(2);
  });

  it("系统管理员代并：负责人收一条通知", async () => {
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c);
    const b = await 项目(乙.id, c);
    await 并(a, b, 老板);
    await 等通知推完();
    expect((await raw.entNotice.findMany({ where: { kind: 项目合并通知种类 } })).map((n) => n.userId)).toEqual([乙.id]);
  });
});

describe("撤回", () => {
  it("只比合并写过的格：挪的回去、去重删的建回、结局终判清回、被并项目的组员照旧在；之后被改过的记进没还原", async () => {
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c);
    const b = await 项目(乙.id, c);
    const x = await 项目(乙.id, c);
    const f1 = await 项目沟通(c, b);
    const f2 = await 项目沟通(c, b);
    const 都有 = await 联系人(c);
    await raw.projectContact.createMany({ data: [{ projectId: a, contactId: 都有 }, { projectId: b, contactId: 都有, roles: "决策人" }] });
    await raw.projectMember.create({ data: { projectId: b, userId: 丙.id } });
    await raw.entLeadVerify.create({ data: { projectId: b, verdict: "暂未判定", verifyNote: "原来的" } });
    const mergeId = await 并(a, b, 乙);
    // 合并之后 f2 被挪到别的项目
    await raw.followUpProject.update({ where: { followUpId: f2 }, data: { projectId: x } });

    const r = await 撤回项目合并(prisma, mergeId, 乙);
    if (!r.ok) throw new Error(r.error);
    expect(r.没还原).toEqual([{ 类: "沟通", id: f2, 原因: expect.stringContaining("合并之后被改过") }]);
    expect((await raw.followUpProject.findUniqueOrThrow({ where: { followUpId: f1 } })).projectId).toBe(b);
    expect((await raw.entFollowUpMark.findUniqueOrThrow({ where: { followUpId: f2 } })).projectId).toBe(b);
    expect(await raw.projectContact.findFirst({ where: { projectId: b, contactId: 都有 } })).toMatchObject({ roles: "决策人" });
    expect(await raw.projectContact.count({ where: { projectId: a, contactId: 都有 } })).toBe(1);
    expect(await raw.projectMember.count({ where: { projectId: a } })).toBe(0);
    expect(await raw.projectMember.findMany({ where: { projectId: b }, select: { userId: true, inviteStatus: true } })).toEqual([{ userId: 丙.id, inviteStatus: "JOINED" }]);
    expect(await 项(b)).toMatchObject({ result: null, closedAt: null });
    expect(await raw.entLeadVerify.findUniqueOrThrow({ where: { projectId: b } })).toMatchObject({ verdict: "暂未判定", finalResult: null, invalidReason: null, verifyNote: "原来的" });
    expect(await raw.entCustomerMerge.findUniqueOrThrow({ where: { id: mergeId } })).toMatchObject({ status: "已撤回", undoneById: 乙.id });
    expect(await 撤回项目合并(prisma, mergeId, 乙)).toMatchObject({ ok: false, error: expect.stringContaining("已经撤回过") });
    // 原来没有验证行的：撤回删掉那一行
    const d = await 项目(乙.id, c);
    const m2 = await 并(a, d, 乙);
    expect((await 撤回项目合并(prisma, m2, 乙)).ok).toBe(true);
    expect(await raw.entLeadVerify.findUnique({ where: { projectId: d } })).toBeNull();
    expect(await 项目的合并单(prisma, a, 乙)).toHaveLength(2);
  });

  it("谁能撤：合并的人、系统管理员；同事不能；30 天后不能", async () => {
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c);
    const b = await 项目(乙.id, c);
    const mergeId = await 并(a, b, 乙, { 现在: new Date(Date.now() - 31 * 天) });
    expect(await 撤回项目合并(prisma, mergeId, 丙)).toMatchObject({ ok: false, error: expect.stringContaining("只有合并的人或系统管理员") });
    expect(await 撤回项目合并(prisma, mergeId, 乙)).toMatchObject({ ok: false, error: expect.stringContaining("超过 30 天") });
    expect((await 项目的合并单(prisma, b, 乙))[0]).toMatchObject({ 方向: "并出去", status: "已合并", 能撤: false, 不能撤因: 项目合并撤回过期话, 过期: true });
    expect((await 项目的合并单(prisma, b, 老板))[0]).toMatchObject({ 能撤: false, 不能撤因: 项目合并撤回过期话, 过期: true });
    expect(await 撤回项目合并(prisma, mergeId, 老板)).toMatchObject({ ok: false, error: 项目合并撤回过期话 });
    // 被并项目详情顶上「已并入」那一行：过了期限带过期话，合并的人、系统管理员看到的一样（都不带撤回）
    for (const 谁 of [乙, 老板]) {
      登录.user = { ...谁, email: "x", title: "", avatar: null };
      const r = await 读项目详情(登录.user as never, b);
      if (r.种 !== "有") throw new Error("没读到项目");
      expect(r.props.p.已并入).toMatchObject({ 能撤: false, 过期话: 项目合并撤回过期话 });
    }
    // 过了 30 天也不再拦换客户（不能撤也就不拦）
    expect(await 换客户合并拦(prisma, b)).toBeNull();
    const e = await 项目(乙.id, c);
    const 近 = await 并(a, e, 乙);
    登录.user = { ...乙, email: "yi", title: "", avatar: null };
    const 近详情 = await 读项目详情(登录.user as never, e);
    if (近详情.种 !== "有") throw new Error("没读到项目");
    expect(近详情.props.p.已并入).toMatchObject({ 能撤: true });
    expect(近详情.props.p.已并入?.过期话).toBeUndefined();
    expect((await 撤回项目合并(prisma, 近, 老板)).ok).toBe(true);
  });

  it("转让：留下的项目转给了别人，合并的人不能撤，系统管理员能撤", async () => {
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c);
    const b = await 项目(乙.id, c);
    const f = await 项目沟通(c, b);
    const mergeId = await 并(a, b, 乙);
    await raw.project.update({ where: { id: a }, data: { ownerId: 丙.id } });
    expect(await 撤回项目合并(prisma, mergeId, 乙)).toMatchObject({ ok: false, error: expect.stringContaining("不归你负责") });
    expect((await 项目的合并单(prisma, a, 乙))[0]).toMatchObject({ 能撤: false, 不能撤因: expect.stringContaining("现在不归你负责，请找系统管理员撤回") });
    expect((await 项目的合并单(prisma, a, 老板))[0].能撤).toBe(true);
    const r = await 撤回项目合并(prisma, mergeId, 老板);
    expect(r).toMatchObject({ ok: true, 没还原: [] });
    expect((await raw.followUpProject.findUniqueOrThrow({ where: { followUpId: f } })).projectId).toBe(b);
  });

  it("删除：两个项目有一个在回收站里，撤回拦下，先恢复", async () => {
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c);
    const b = await 项目(乙.id, c);
    const mergeId = await 并(a, b, 乙);
    const d = await 删项目(乙, a);
    expect(d.ok).toBe(true);
    expect(await 撤回项目合并(prisma, mergeId, 乙)).toMatchObject({ ok: false, error: expect.stringContaining("在回收站里，先恢复") });
    expect((await raw.entCustomerMerge.findUniqueOrThrow({ where: { id: mergeId } })).status).toBe("已合并");
  });

  it("交接：项目在离职交接待确认里，撤回拦下；撤回交接后能撤", async () => {
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c);
    const b = await 项目(乙.id, c);
    const mergeId = await 并(a, b, 乙);
    const h = await raw.entHandover.create({ data: { kind: "离职", fromUserId: 乙.id, toUserId: 丙.id, byUserId: 老板.id, way: "项目", projectIds: JSON.stringify([a]) } });
    expect(await 撤回项目合并(prisma, mergeId, 老板)).toMatchObject({ ok: false, error: expect.stringContaining("离职交接中") });
    // 回滚（被拦）时不发通知
    expect(await raw.entNotice.count({ where: { dedupeKey: { startsWith: "merge-project-undo:" } } })).toBe(0);
    await raw.entHandover.update({ where: { id: h.id }, data: { status: "已撤回" } });
    expect((await 撤回项目合并(prisma, mergeId, 老板)).ok).toBe(true);
    await 等通知推完();
    expect(await raw.entNotice.count({ where: { userId: 乙.id, dedupeKey: { startsWith: "merge-project-undo:" } } })).toBe(1);
  });

  it("连环：留下的又并进了别的项目，先撤那次", async () => {
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c);
    const b = await 项目(乙.id, c);
    const z = await 项目(乙.id, c);
    const f = await 项目沟通(c, b);
    const m1 = await 并(a, b, 乙);
    const m2 = await 并(z, a, 乙);
    expect((await raw.followUpProject.findUniqueOrThrow({ where: { followUpId: f } })).projectId).toBe(z);
    expect(await 撤回项目合并(prisma, m1, 乙)).toMatchObject({ ok: false, error: expect.stringContaining("先撤回那次合并") });
    expect((await 撤回项目合并(prisma, m2, 乙)).ok).toBe(true);
    expect((await 撤回项目合并(prisma, m1, 乙)).ok).toBe(true);
    expect((await raw.followUpProject.findUniqueOrThrow({ where: { followUpId: f } })).projectId).toBe(b);
  });
});

describe("合并之后 30 天内的保护", () => {
  it("被并掉的：重启、改结局、线索验证改判、换客户都拦；留下的：换客户拦，改节点照常；撤回后都放开", async () => {
    const c = await 客户(乙.id);
    const c2 = await 客户(乙.id);
    const a = await 项目(乙.id, c);
    const b = await 项目(乙.id, c);
    const mergeId = await 并(a, b, 乙);
    expect(await 被并项目拦(prisma, b)).toContain("已并入");
    expect(await 被并项目拦(prisma, a)).toBeNull();
    // 重启（改回进行中）、改结局
    expect(await 改节点(乙, b, { phase: "线索", node: "潜客培育", result: null })).toMatchObject({ ok: false, error: expect.stringContaining("要动先撤回合并") });
    expect(await 改节点(乙, b, { phase: "线索", node: "潜客培育", result: "异常状态" }, { categoryId: "x" })).toMatchObject({ ok: false, error: expect.stringContaining("要动先撤回合并") });
    // 线索验证改判
    expect(await 销售初判(乙, b, "有效")).toMatchObject({ ok: false, error: expect.stringContaining("要动先撤回合并") });
    // 换客户：两头都拦
    expect(await 项目换客户(prisma, b, c2, 乙)).toMatchObject({ ok: false, error: expect.stringContaining("要动先撤回合并") });
    expect(await 项目换客户(prisma, a, c2, 乙)).toMatchObject({ ok: false, error: expect.stringContaining("换客户前先撤回那次合并") });
    // 留下的照常改节点
    expect((await 改节点(乙, a, { phase: "线索", node: "潜客培育", result: "线索流失" }, { 备注: "测" })).ok).toBe(true);
    expect((await 改节点(乙, a, { phase: "线索", node: "潜客培育", result: null })).ok).toBe(true);

    expect((await 撤回项目合并(prisma, mergeId, 乙)).ok).toBe(true);
    expect(await 被并项目拦(prisma, b)).toBeNull();
    expect((await 项目换客户(prisma, a, c2, 乙)).ok).toBe(true);
  });

  it("改节点：没权限的人照原样说没权限，不提示先撤回合并（2a 审查）", async () => {
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c);
    const b = await 项目(乙.id, c);
    await 并(a, b, 乙);
    const r = await 改节点(丙, b, { phase: "线索", node: "潜客培育", result: null });
    expect(r).toMatchObject({ ok: false, error: 只有负责人改进程 });
  });

  it("过了 30 天保护：被并掉的项目能重启（项目合并写的无效不算复核判死，2a 审查）", async () => {
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c);
    const b = await 项目(乙.id, c);
    await 并(a, b, 乙, { 现在: new Date(Date.now() - 31 * 天) });
    expect(await raw.entLeadVerify.findUniqueOrThrow({ where: { projectId: b } })).toMatchObject({ finalResult: "无效线索" });
    expect(await 被并项目拦(prisma, b)).toBeNull();
    expect(await 复核判死拦(prisma, b)).toBeNull();
    const r = await 改节点(乙, b, { phase: "线索", node: "潜客培育", result: null });
    expect(r).toMatchObject({ ok: true });
    expect(await 项(b)).toMatchObject({ result: null });
  });

  it("撤销换客户（8 秒撤销条）：换过来之后并了项目，撤销拦下，先撤回合并（2a 审查）", async () => {
    const c = await 客户(乙.id);
    const c2 = await 客户(乙.id);
    const a = await 项目(乙.id, c);
    const x = await 项目(乙.id, c2);
    const 换 = await 项目换客户(prisma, x, c, 乙);
    if (!换.ok) throw new Error(换.error);
    const mergeId = await 并(a, x, 乙);
    expect(await 撤销换客户(prisma, 换.logId, 乙)).toMatchObject({ ok: false, error: expect.stringContaining("要动先撤回合并") });
    expect((await 项(x)).customerId).toBe(c);
    // 撤回合并后照常能撤销（还在撤销时限里）
    expect((await 撤回项目合并(prisma, mergeId, 乙)).ok).toBe(true);
    expect(await 撤销换客户(prisma, 换.logId, 乙)).toMatchObject({ ok: true });
    expect((await 项(x)).customerId).toBe(c2);
  });
});

describe("整单撤回客户合并：先撤之后并过的项目", () => {
  it("B 家并进 A 家后，B 挪过来的项目和 A 的项目合并；撤回客户合并先撤项目合并，再拆回", async () => {
    const A = await 客户(乙.id);
    const B = await 客户(乙.id);
    const pa = await 项目(乙.id, A);
    const pb = await 项目(乙.id, B);
    const f = await 项目沟通(B, pb);
    const cm = await 执行合并(prisma, A, B, 乙);
    if (!cm.ok) throw new Error(cm.error);
    const pm = await 并(pa, pb, 乙);
    expect((await raw.followUpProject.findUniqueOrThrow({ where: { followUpId: f } })).projectId).toBe(pa);

    const r = await 撤回合并(prisma, cm.mergeId, 乙);
    if (!r.ok) throw new Error(r.error);
    expect(r.提示).toContain("先撤回了 1 次项目合并");
    expect((await raw.entCustomerMerge.findUniqueOrThrow({ where: { id: pm } })).status).toBe("已撤回");
    expect(await 项(pb)).toMatchObject({ customerId: B, result: null });
    expect((await raw.followUpProject.findUniqueOrThrow({ where: { followUpId: f } })).projectId).toBe(pb);
    expect((await raw.followUp.findUniqueOrThrow({ where: { id: f } })).customerId).toBe(B);
  });

  it("E-484：整单撤回（系统管理员撤）先拆的项目合并，被并走那位收到通知；本人撤不发", async () => {
    const mk = async () => {
      const A = await 客户(乙.id);
      const B = await 客户(乙.id);
      const pa = await 项目(乙.id, A);
      const pb = await 项目(乙.id, B);
      const cm = await 执行合并(prisma, A, B, 乙);
      if (!cm.ok) throw new Error(cm.error);
      await 并(pa, pb, 乙);
      return { cm, pb };
    };
    const { cm, pb } = await mk();
    const r = await 撤回合并(prisma, cm.mergeId, 老板);
    if (!r.ok) throw new Error(r.error);
    await 等通知推完();
    const 们 = await raw.entNotice.findMany({ where: { userId: 乙.id, kind: 项目合并通知种类, dedupeKey: { startsWith: "merge-project-undo:" } } });
    expect(们).toHaveLength(1);
    expect(们[0].link).toBe(`/projects/${pb}`);
    // 乙自己整单撤：不给自己发（上面那条仍是 1 条）
    const 二 = await mk();
    const r2 = await 撤回合并(prisma, 二.cm.mergeId, 乙);
    if (!r2.ok) throw new Error(r2.error);
    await 等通知推完();
    expect(await raw.entNotice.count({ where: { userId: 乙.id, dedupeKey: { startsWith: "merge-project-undo:" } } })).toBe(1);
  });
});

describe("重复咨询二选一待办（E-850）", () => {
  it("没选的待办跟着并入 A、选过的留在 B；撤回合并后待办回 B", async () => {
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c);
    const b = await 项目(乙.id, c);
    const 待办 = (status: string) => raw.entRepeatTodo.create({ data: { customerId: c, projectId: b, ownerId: 乙.id, triggerUserId: 丙.id, status, dueAt: new Date(Date.now() + 天) } }).then((x) => x.id);
    const 待选 = await 待办("待选");
    const 选过 = await 待办("自己继续跟");
    const mergeId = await 并(a, b, 乙);
    expect((await raw.entRepeatTodo.findUniqueOrThrow({ where: { id: 待选 } })).projectId).toBe(a);
    expect((await raw.entRepeatTodo.findUniqueOrThrow({ where: { id: 选过 } })).projectId).toBe(b);
    const r = await 撤回项目合并(prisma, mergeId, 乙);
    if (!r.ok) throw new Error(r.error);
    expect((await raw.entRepeatTodo.findUniqueOrThrow({ where: { id: 待选 } })).projectId).toBe(b);
  });

  it("跨负责人并：B 的待选待办不挪、置「合并结束」（B 负责人选不了、超时扫不到），选过的不动；撤回还原成待选且还在 B", async () => {
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c);
    const b = await 项目(丙.id, c);
    const 待办 = (status: string) => raw.entRepeatTodo.create({ data: { customerId: c, projectId: b, ownerId: 丙.id, triggerUserId: 乙.id, status, dueAt: new Date(Date.now() - 天), nextRemindAt: new Date(Date.now() + 天), remindCount: 2 } }).then((x) => x.id);
    const 待选 = await 待办("待选");
    const 选过 = await 待办("自己继续跟");
    const r = await 执行项目合并(prisma, a, b, 老板, { 已核未开票: true, 跨负责人: { 申请id: null, 发起人id: 老板.id, 确认人id: 老板.id, 发起方式: "本人发起", 确认人层级: "系统管理员" } });
    if (!r.ok) throw new Error(r.error);
    const 现 = await raw.entRepeatTodo.findUniqueOrThrow({ where: { id: 待选 } });
    expect(现).toMatchObject({ projectId: b, status: "合并结束", nextRemindAt: null });
    expect((await raw.entRepeatTodo.findUniqueOrThrow({ where: { id: 选过 } })).status).toBe("自己继续跟");
    // B 负责人选不了；超时扫描不会把任何人加进 A
    expect(await 选重复咨询待办(丙, 待选, { 邀请: 老板.id })).toMatchObject({ ok: false });
    await 扫重复咨询待办();
    expect(await raw.projectMember.count({ where: { projectId: a } })).toBe(0);
    const u = await 撤回项目合并(prisma, r.mergeId, 老板);
    if (!u.ok) throw new Error(u.error);
    expect(await raw.entRepeatTodo.findUniqueOrThrow({ where: { id: 待选 } })).toMatchObject({ projectId: b, status: "待选", remindCount: 2 });
  });

  it("同负责人、A 上已有待选：留 A 的，B 的置「合并结束」；撤回还原 B 的待选", async () => {
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c);
    const b = await 项目(乙.id, c);
    const 建 = (projectId: string) => raw.entRepeatTodo.create({ data: { customerId: c, projectId, ownerId: 乙.id, triggerUserId: 丙.id, dueAt: new Date(Date.now() + 天) } }).then((x) => x.id);
    const 甲待 = await 建(a);
    const 乙待 = await 建(b);
    const mergeId = await 并(a, b, 乙);
    expect(await raw.entRepeatTodo.findUniqueOrThrow({ where: { id: 甲待 } })).toMatchObject({ projectId: a, status: "待选" });
    expect(await raw.entRepeatTodo.findUniqueOrThrow({ where: { id: 乙待 } })).toMatchObject({ projectId: b, status: "合并结束" });
    const r = await 撤回项目合并(prisma, mergeId, 乙);
    if (!r.ok) throw new Error(r.error);
    expect(await raw.entRepeatTodo.findUniqueOrThrow({ where: { id: 乙待 } })).toMatchObject({ projectId: b, status: "待选" });
    expect((await raw.entRepeatTodo.findUniqueOrThrow({ where: { id: 甲待 } })).projectId).toBe(a);
  });
});

describe("重复咨询待办撤回（E-850 审查追加 4–6、8）", () => {
  const 跨并 = async (a: string, b: string) => {
    const r = await 执行项目合并(prisma, a, b, 老板, { 已核未开票: true, 跨负责人: { 申请id: null, 发起人id: 老板.id, 确认人id: 老板.id, 发起方式: "本人发起", 确认人层级: "系统管理员" } });
    if (!r.ok) throw new Error(r.error);
    return r.mergeId;
  };
  const 建待办 = (c: string, projectId: string, ownerId: string, triggerUserId: string) =>
    raw.entRepeatTodo.create({ data: { customerId: c, projectId, ownerId, triggerUserId, dueAt: new Date(Date.now() - 天), nextRemindAt: new Date(Date.now() + 天), remindCount: 2 } }).then((x) => x.id);

  it("[4] 同负责人并后待办改指 A，在 A 上选过了：撤回不改回 B，留在 A（与组员留 A 一致）", async () => {
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c);
    const b = await 项目(乙.id, c);
    const 待 = await 建待办(c, b, 乙.id, 丙.id);
    const mergeId = await 并(a, b, 乙);
    expect((await raw.entRepeatTodo.findUniqueOrThrow({ where: { id: 待 } })).projectId).toBe(a);
    await raw.entRepeatTodo.update({ where: { id: 待 }, data: { status: "自己继续跟", decidedAt: new Date(), nextRemindAt: null } });
    const r = await 撤回项目合并(prisma, mergeId, 乙);
    if (!r.ok) throw new Error(r.error);
    expect(await raw.entRepeatTodo.findUniqueOrThrow({ where: { id: 待 } })).toMatchObject({ projectId: a, status: "自己继续跟" });
  });

  it("[4b] 在 A 上选过了、留在 A 的待办：撤回时进「没还原」清单（类叫重复咨询待办，说明留在留下的项目）", async () => {
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c);
    const b = await 项目(乙.id, c);
    const 选过 = await 建待办(c, b, 乙.id, 丙.id);
    const 还待 = await 建待办(c, b, 乙.id, 丙.id);
    const mergeId = await 并(a, b, 乙);
    await raw.entRepeatTodo.update({ where: { id: 选过 }, data: { status: "自己继续跟", decidedAt: new Date(), nextRemindAt: null } });
    const r = await 撤回项目合并(prisma, mergeId, 乙);
    if (!r.ok) throw new Error(r.error);
    expect(r.没还原.filter((x) => x.类 === "重复咨询待办")).toEqual([{ 类: "重复咨询待办", id: 选过, 原因: "合并后在留下的项目上已选过，留在留下的项目" }]);
    expect((await raw.entRepeatTodo.findUniqueOrThrow({ where: { id: 还待 } })).projectId).toBe(b);
  });

  it("[5] 跨负责人并后待办被删 / 状态已不是「合并结束」：撤回进「没还原」清单，类叫「重复咨询待办」", async () => {
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c);
    const b = await 项目(丙.id, c);
    const 删 = await 建待办(c, b, 丙.id, 乙.id);
    const 改 = await 建待办(c, b, 丙.id, 乙.id);
    const mergeId = await 跨并(a, b);
    await raw.entRepeatTodo.delete({ where: { id: 删 } });
    await raw.entRepeatTodo.update({ where: { id: 改 }, data: { status: "自己继续跟" } });
    const r = await 撤回项目合并(prisma, mergeId, 老板);
    if (!r.ok) throw new Error(r.error);
    const 待办留 = r.没还原.filter((x) => x.类 === "重复咨询待办");
    expect(待办留.map((x) => x.id).sort()).toEqual([删, 改].sort());
  });

  it("[6] 撤回还原成待选：到期时刻和下次提醒顺延到「现在 + 30 分钟」，不一还原就超时", async () => {
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c);
    const b = await 项目(丙.id, c);
    const 待 = await 建待办(c, b, 丙.id, 乙.id);
    const mergeId = await 跨并(a, b);
    const 前 = Date.now();
    const r = await 撤回项目合并(prisma, mergeId, 老板);
    if (!r.ok) throw new Error(r.error);
    const 现 = await raw.entRepeatTodo.findUniqueOrThrow({ where: { id: 待 } });
    expect(现.status).toBe("待选");
    for (const 时 of [现.dueAt, 现.nextRemindAt]) {
      expect(时!.getTime()).toBeGreaterThanOrEqual(前 + 30 * 60_000 - 1000);
      expect(时!.getTime()).toBeLessThan(Date.now() + 30 * 60_000 + 1000);
    }
  });

  it("夜里撤回还原：下次提醒推到早上 08:30，再给 30 分钟才到点（T-1795）", async () => {
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c);
    const b = await 项目(丙.id, c);
    const 待 = await 建待办(c, b, 丙.id, 乙.id);
    const mergeId = await 跨并(a, b);
    const 白天 = 1_949_796_000_000, 夜 = 白天 + 13 * 3600_000; // 注入的固定时钟 10:00 往后 13 小时 = 北京 23:00
    vi.setSystemTime(夜);
    try { const r = await 撤回项目合并(prisma, mergeId, 老板); if (!r.ok) throw new Error(r.error); } finally { vi.setSystemTime(白天); }
    const 早 = 夜 + 9.5 * 3600_000;
    const 现 = await raw.entRepeatTodo.findUniqueOrThrow({ where: { id: 待 } });
    expect([现.nextRemindAt!.getTime(), 现.dueAt.getTime()]).toEqual([早, 早 + 30 * 60_000]);
  });

  it("[8] 老合并明细里没有「待办结束」（升级前并的）：撤回不报错", async () => {
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c);
    const b = await 项目(乙.id, c);
    const mergeId = await 并(a, b, 乙);
    const m = await raw.entCustomerMerge.findUniqueOrThrow({ where: { id: mergeId } });
    const d = JSON.parse(m.detail) as Record<string, unknown>;
    delete d.待办结束;
    await raw.entCustomerMerge.update({ where: { id: mergeId }, data: { detail: JSON.stringify(d) } });
    const r = await 撤回项目合并(prisma, mergeId, 乙);
    expect(r.ok).toBe(true);
  });
});

describe("字段覆盖守卫：库里带项目 id 的表都定过挪不挪", () => {
  it("schema 里每个指项目的列都在下面清单里（新加表要先想清楚项目合并挪不挪、撤回怎么回）", async () => {
    const { readFileSync } = await import("node:fs");
    const schema = readFileSync("prisma/schema.prisma", "utf8");
    const 列们: string[] = [];
    let 模型 = "";
    for (const 行 of schema.split("\n")) {
      const m = /^model (\w+) /.exec(行);
      if (m) 模型 = m[1];
      const c = /^\s+(\w*[pP]rojectId)\s+String/.exec(行);
      if (c && 模型) 列们.push(`${模型}.${c[1]}`);
    }
    // 挪（project-merge.ts 挪表 / 去重表；FollowPlan.projectId 是 挪 里单独处理：A 在潜客培育才挪，不在就撤，E-396）
    const 挪 = ["FollowUpProject.projectId", "EntChannelVisit.projectId", "EntFollowUpMark.projectId", "EntFollowUpMeta.projectId", "Attachment.projectId", "EntInvalidProof.projectId", "EntCoachRecording.projectId", "EntCoachTopic.projectId", "EntBlocker.projectId", "EntRepeatTodo.projectId", "ProjectContact.projectId", "ProjectCustomer.projectId", "FollowPlan.projectId", "EntProjectNote.projectId", "FollowPlan.tagProjectId", "Task.tagProjectId"];
    // 人勾的
    const 勾 = ["ProjectMember.projectId"];
    // 不挪 / 不涉及（规划逐表清单）：项目自己的经历、前提拦住的回款提成（金额第二刀 A 单：合同、发票同回款，钱() 数到就拦合并）、售后列、AI 对话自己的项目
    const 不挪 = [
      "ProjectNodeLog.projectId", "EntLeadVerify.projectId", "EntLeadVerifyLog.projectId", "EntLeadAssign.projectId", "EntLeadGiveUp.projectId",
      "EntLeadMakeup.projectId", "EntLeadMakeup.usedProjectId", "EntReplyOverdue.projectId", "EntRequiredBlock.projectId", "EntProjectCold.projectId",
      "EntProjectPayment.projectId", "EntProjectContract.projectId", "EntProjectInvoice.projectId", "EntProjectFeeValue.projectId", "EntCommission.projectId", "EntCommissionSplit.projectId", "FollowPlan.afterSaleProjectId", "AiConversation.projectId",
      // 财务板块（T-1056）：不挪，钱() 数到就拦合并
      "EntProjectFinance.projectId", "EntPriceLog.projectId", "EntRefund.projectId", "EntContractChange.projectId", "EntPaymentStage.projectId", "EntPaymentAlloc.projectId", "EntInvoiceRequest.projectId", "EntPlatformSettleItem.projectId", "EntShipment.projectId",
      // 转让异议（12-22）：合并不挪；被并的项目上有没裁定的异议时合并被拦（objection-guard.ts），已裁定的留着当历史
      "EntTransferObjection.projectId",
      // 赢单日汇率（1217A-191）：一个项目一个币种一行，只管这个项目自己的合同、结算怎么折；合并不挪（留下的用自己那天的汇率，缺行读时补建），并掉的软删后行还在，撤回就接着用
      "EntProjectFx.projectId",
      // 跨负责人项目合并申请（迁移 20261203210100-ent-project-merge-request）：两头都是申请自己的记录，合并不挪；有待确认申请的项目别的合并被拦（project-merge.ts 拦的原因）
      "EntProjectMergeRequest.fromProjectId", "EntProjectMergeRequest.intoProjectId",
      // 沟通无感录入入站采集表（5.3，迁移 20261205160000）：入站原账，projectId 不建外键、照留原值；合并不挪（后续确认写沟通记录时才落到项目）
      "InboundCommunicationIngest.projectId",
      // 共享确认（1213A-H10，EntShareConfirm）：合并不挪、撤回不用回。待确认 / 被拒 / 作废的项目软删着，候选和读项目都带 deletedAt: null，两头都进不了合并；
      // 已同意的行是留痕，90 分钟提醒 / 24 小时作废只扫待确认，碰不到被并掉的项目；老链接 /projects/<被并掉的 id> 走 成立后的客户 跳客户页，不报错
      "EntShareConfirm.projectId",
      // 历史留存划转申请（T-0219）：不挪。被并掉的项目软删，上面待审核的申请在列表、批准时按「项目已经不在了」作废（legacy-transfer.ts 失效原因），撤回合并后可重新申请；已处理的留着当历史
      "EntLegacyTransfer.projectId",
      // 没联系上顺延（T-1372）：只管这个项目自己的首次跟进 90 分钟；合并不挪，被并掉的项目出了圈，还没结束的顺延由 作废出圈的顺延（no-reach.ts）结束，次数留着
      "EntNoReach.projectId",
      // 分错业务线申请（T-0435）：不挪。只收名下唯一一个项目的客户，等确认时项目多了、少了、挪走了都由复核作废；处理完的留着当历史
      "EntLineFix.projectId",
      // 协助奖算不算（T-1629）：不挪。认的是那个项目那一次成交；并走后名单挂到留下的项目上，没有确认就写「待确认」，由市场管理重新定。撤回合并后原来那条照旧认得
      "EntChannelCreditOk.projectId",
    ];
    // 这里只扫列名带 projectId 的。不叫 projectId、也会指项目的几处（2a 审查人工核过，处理写在 project-merge.ts 去重表旁边）：
    //   多态 targetId —— EntExternalRef（opportunity 的挪，再同步记冲突不写）、EntImportRow（不挪，整批撤回跳过合并单里的项目）、
    //   EntConflict（不挪，改指后去定按过时）、EntTrash（指已删的项目，删了的不能并，不涉及）；
    //   EntHandover.projectIds（JSON，不挪，离职交接待确认的合并、撤回都拦）。新加这类多态 / JSON 列也要在那里补一行
    expect(列们.filter((x) => ![...挪, ...勾, ...不挪].includes(x)), "新表带项目 id：在 project-merge.ts 决定挪不挪，再补进这里").toEqual([]);
    expect([...挪, ...勾, ...不挪].filter((x) => !列们.includes(x)), "表里没有了，从清单删掉").toEqual([]);
  });
});

describe("判 MQL 不合格的自动培育计划（E-396）", () => {
  const 计划 = (customerId: string, projectId: string, autoBy: string | null, subject: string, 补: Record<string, unknown> = {}) =>
    raw.followPlan.create({ data: { subject, plannedAt: new Date(), customerId, ownerId: 乙.id, projectId, autoBy, ...补 } });

  it("留下的 A 也在潜客培育：B 的自动培育计划改指 A（人手加的、已完成的不动）；撤回合并改回 B", async () => {
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c, { node: "潜客培育" });
    const b = await 项目(乙.id, c, { node: "潜客培育" });
    const 自动 = await 计划(c, b, "mql-nurture", "潜客培育：自动");
    const 人手 = await 计划(c, b, null, "人手加的");
    const 做完 = await 计划(c, b, "mql-nurture", "潜客培育：做完了", { done: true, doneAt: new Date() });
    const mergeId = await 并(a, b, 乙);
    expect((await raw.followPlan.findUniqueOrThrow({ where: { id: 自动.id } })).projectId).toBe(a);
    expect((await raw.followPlan.findUniqueOrThrow({ where: { id: 人手.id } })).projectId).toBe(b);
    expect((await raw.followPlan.findUniqueOrThrow({ where: { id: 做完.id } })).projectId).toBe(b);
    expect(await raw.auditLog.count({ where: { entity: "FollowPlan", action: "delete" } })).toBe(0);
    expect(await 撤回项目合并(prisma, mergeId, 乙)).toMatchObject({ ok: true });
    expect((await raw.followPlan.findUniqueOrThrow({ where: { id: 自动.id } })).projectId).toBe(b);
  });

  it("留下的 A 不在潜客培育：B 的自动培育计划撤掉（硬删 + 操作日志）；人手加的、已完成的、A 自己的不动；撤回合并不重建", async () => {
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c, { node: "线索验证" });
    const b = await 项目(乙.id, c, { node: "潜客培育" });
    const 自动 = await 计划(c, b, "mql-nurture", "潜客培育：自动");
    const 人手 = await 计划(c, b, null, "人手加的");
    const A的 = await 计划(c, a, "mql-nurture", "潜客培育：A 的");
    const mergeId = await 并(a, b, 乙);
    expect(await raw.followPlan.findUnique({ where: { id: 自动.id } })).toBeNull();
    expect((await raw.followPlan.findMany({ select: { id: true } })).map((x) => x.id).sort()).toEqual([人手.id, A的.id].sort());
    const 日志 = await raw.auditLog.findFirstOrThrow({ where: { entity: "FollowPlan", action: "delete" } });
    expect(日志).toMatchObject({ userId: 乙.id, userName: 乙.name });
    expect(日志.summary).toContain("潜客培育：自动");
    expect(await 撤回项目合并(prisma, mergeId, 乙)).toMatchObject({ ok: true });
    expect(await raw.followPlan.findUnique({ where: { id: 自动.id } })).toBeNull();
  });
});

describe("导入整批撤回", () => {
  it("这一批建的项目已并入别的项目、或有项目并进了它：都跳过不撤，报告写明", async () => {
    const c = await 客户(乙.id);
    const a = await (async () => (await raw.project.create({ data: { name: "留下的线索", customerId: c, ownerId: 乙.id, creatorId: 乙.id } })).id)();
    const b = await (async () => (await raw.project.create({ data: { name: "导进来的线索", customerId: c, ownerId: 乙.id, creatorId: 乙.id } })).id)();
    const 批 = await raw.entImportBatch.create({ data: { source: "excel", status: "done" } });
    for (const [x, id] of [["o1", b], ["o2", a]] as const) {
      await raw.entImportRow.create({ data: { batchId: 批.id, entity: "opportunity", externalId: x, targetId: id, kind: "create", written: "{}" } });
      await raw.entExternalRef.create({ data: { source: "excel", entity: "opportunity", externalId: x, targetId: id, fingerprint: "f", written: "{}", raw: "{}", batchId: 批.id } });
    }
    const mergeId = await 并(a, b, 乙);
    const 结 = await 撤回一批(批.id, { id: 老板.id, name: 老板.name });
    expect(结.留下).toEqual(expect.arrayContaining([
      expect.objectContaining({ 原因: expect.stringContaining("已并入 → 「留下的线索」，未撤") }),
      expect.objectContaining({ 原因: expect.stringContaining("「导进来的线索」并进了这个项目，未撤") }),
    ]));
    expect((await 项(a)).deletedAt).toBeNull();
    expect((await 项(b)).deletedAt).toBeNull();
    expect((await raw.entCustomerMerge.findUniqueOrThrow({ where: { id: mergeId } })).status).toBe("已合并");
  });

  it("项目没名字的写「另一个项目」不出内部编号；在公海、名字就是号码的打码", async () => {
    for (const [名, 进公海] of [["", false], ["13800000177", true]] as const) {
      const c = await 客户(乙.id);
      const 建 = async (name: string) => (await raw.project.create({ data: { name, customerId: c, ownerId: 乙.id, creatorId: 乙.id } })).id;
      const a = await 建("留下的"), b = await 建("并走的");
      const 批 = await raw.entImportBatch.create({ data: { source: "excel", status: "done" } });
      for (const [x, id] of [[`o1${名}`, b], [`o2${名}`, a]] as const) {
        await raw.entImportRow.create({ data: { batchId: 批.id, entity: "opportunity", externalId: x, targetId: id, kind: "create", written: "{}" } });
        await raw.entExternalRef.create({ data: { source: "excel", entity: "opportunity", externalId: x, targetId: id, fingerprint: "f", written: "{}", raw: "{}", batchId: 批.id } });
      }
      const mergeId = await 并(a, b, 乙);
      const 单 = await raw.entCustomerMerge.findUniqueOrThrow({ where: { id: mergeId } });
      await raw.entCustomerMerge.update({ where: { id: mergeId }, data: { fromName: 名, detail: 单.detail.replaceAll("留下的", 名) } });
      await raw.project.updateMany({ where: { id: { in: [a, b] } }, data: { name: 名, ...(进公海 ? { pooledAt: 单.at } : {}) } });
      const 话 = (await 撤回一批(批.id, { id: 老板.id, name: 老板.name })).留下.map((x) => `${x.名称}：${x.原因}`).join("\n");
      expect(话).toContain("未撤");
      for (const 不许 of [a, b, "13800000177"]) expect(话).not.toContain(不许);
      if (!名) expect(话.match(/「另一个项目」/g)).toHaveLength(2);
    }
  });
});

describe("[E-335] 一.4 两个项目都未开票的自查", () => {
  it("没勾（没传、传 false）服务端拦：话术明确、一行不写", async () => {
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c);
    const b = await 项目(乙.id, c);
    for (const opt of [{}, { 已核未开票: false }]) {
      expect(await 执行项目合并(prisma, a, b, 乙, opt)).toEqual({ ok: false, error: "请先确认两个项目都还没开票" });
    }
    expect(await raw.entCustomerMerge.count()).toBe(0);
    expect((await 项(b)).result).not.toBe("线索流失");
  });

  it("勾了留痕：合并单明细和两条操作日志都记「自查：两个项目都未开票（某人 时间）」，撤回照旧可撤", async () => {
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c);
    const b = await 项目(乙.id, c);
    const 现在 = new Date("2026-11-27T02:00:00Z");
    const id = await 并(a, b, 乙, { 现在 });
    const 单 = await raw.entCustomerMerge.findUniqueOrThrow({ where: { id } });
    const 明 = JSON.parse(单.detail) as { 自查?: { 两个项目都未开票: boolean; 谁: string; 时间: string } };
    expect(明.自查).toEqual({ 两个项目都未开票: true, 谁: 乙.name, 时间: 现在.toISOString() });
    const 志 = await raw.auditLog.findMany({ where: { action: "merge", entity: "Project" } });
    expect(志).toHaveLength(2);
    // summary 按北京时间显示（02:00Z = 北京 10:00），不能带 ISO 原串；今年的不写年
    for (const l of 志) {
      expect(l.summary).toMatch(new RegExp(`自查：两个项目都未开票（${乙.name} (\\d{4}-)?11-27 10:00）`));
      expect(l.summary).not.toContain(现在.toISOString());
      expect(l.summary).not.toMatch(/\d{2}T\d{2}:|\.\d{3}Z/);
    }
    expect(await 撤回项目合并(prisma, id, 乙, 现在)).toMatchObject({ ok: true });
    expect(JSON.parse((await raw.entCustomerMerge.findUniqueOrThrow({ where: { id } })).detail).自查).toBeTruthy();
  });
});

describe("待办、跟进计划上选填的项目跟着项目合并走（T-1366）", () => {
  const 待办 = (customerId: string, tagProjectId: string | null, 补: Record<string, unknown> = {}) =>
    raw.task.create({ data: { title: "待办", customerId, ownerId: 乙.id, tagProjectId, ...补 } });
  const 计划 = (customerId: string, tagProjectId: string | null, 补: Record<string, unknown> = {}) =>
    raw.followPlan.create({ data: { subject: "计划", plannedAt: new Date(), customerId, ownerId: 乙.id, tagProjectId, ...补 } });
  const 待办项目 = async (id: string) => (await raw.task.findUniqueOrThrow({ where: { id } })).tagProjectId;
  const 计划项目 = async (id: string) => (await raw.followPlan.findUniqueOrThrow({ where: { id } })).tagProjectId;
  async function 两项目() {
    const c = await 客户(乙.id);
    return { c, a: await 项目(乙.id, c), b: await 项目(乙.id, c) };
  }

  it("选了被并项目的（没做完、做完的）指到留下的；撤回合并还原", async () => {
    const { c, a, b } = await 两项目();
    const 做完 = { done: true, doneAt: new Date() };
    const 待 = [await 待办(c, b), await 待办(c, b, 做完)];
    const 划 = [await 计划(c, b), await 计划(c, b, 做完)];
    const mergeId = await 并(a, b, 乙);
    for (const t of 待) expect(await 待办项目(t.id)).toBe(a);
    for (const p of 划) expect(await 计划项目(p.id)).toBe(a);
    expect(await 撤回项目合并(prisma, mergeId, 乙)).toMatchObject({ ok: true, 没还原: [] });
    for (const t of 待) expect(await 待办项目(t.id)).toBe(b);
    for (const p of 划) expect(await 计划项目(p.id)).toBe(b);
  });

  it("合并后人改选了别的项目或清掉，撤回不动人改过的，记进没还原", async () => {
    const { c, a, b } = await 两项目();
    const x = await 项目(乙.id, c);
    const 待 = await 待办(c, b);
    const 划 = await 计划(c, b);
    const mergeId = await 并(a, b, 乙);
    await raw.task.update({ where: { id: 待.id }, data: { tagProjectId: x } });
    await raw.followPlan.update({ where: { id: 划.id }, data: { tagProjectId: null } });
    const r = await 撤回项目合并(prisma, mergeId, 乙);
    if (!r.ok) throw new Error(r.error);
    expect(await 待办项目(待.id)).toBe(x);
    expect(await 计划项目(划.id)).toBeNull();
    expect(r.没还原.map((n) => [n.类, n.id]).sort()).toEqual([["待办", 待.id], ["跟进计划", 划.id]].sort());
  });

  it("选了别的项目、没选项目的：合并和撤回都不变", async () => {
    const { c, a, b } = await 两项目();
    const x = await 项目(乙.id, c);
    const 待 = [await 待办(c, a), await 待办(c, x), await 待办(c, null)];
    const 划 = [await 计划(c, a), await 计划(c, x), await 计划(c, null)];
    const 看 = async () => [...(await Promise.all(待.map((t) => 待办项目(t.id)))), ...(await Promise.all(划.map((p) => 计划项目(p.id))))];
    const 原 = [a, x, null, a, x, null];
    const mergeId = await 并(a, b, 乙);
    expect(await 看()).toEqual(原);
    expect(await 撤回项目合并(prisma, mergeId, 乙)).toMatchObject({ ok: true });
    expect(await 看()).toEqual(原);
  });

  it("两位客户合并、项目各自留着：选的项目不变", async () => {
    const A = await 客户(乙.id);
    const B = await 客户(乙.id);
    const pb = await 项目(乙.id, B);
    const 待 = await 待办(B, pb);
    const 划 = await 计划(B, pb);
    const cm = await 执行合并(prisma, A, B, 乙);
    if (!cm.ok) throw new Error(cm.error);
    expect(await 待办项目(待.id)).toBe(pb);
    expect(await 计划项目(划.id)).toBe(pb);
  });
});

describe("T-1430：下一步计划跟着并过去", () => {
  const 早 = new Date(Date.now() + 天);
  const 晚 = new Date(Date.now() + 3 * 天);
  async function 一对下一步(留: Record<string, unknown>, 掉: Record<string, unknown>) {
    const c = await 客户(乙.id);
    return { a: await 项目(乙.id, c, 留), b: await 项目(乙.id, c, { name: "旧单", ...掉 }) };
  }
  const 两格 = async (id: string) => { const p = await 项(id); return [p.nextStepText, p.nextStepAt?.getTime() ?? null]; };
  const 撤 = async (id: string) => { const r = await 撤回项目合并(prisma, id, 乙); if (!r.ok) throw new Error(r.error); return r.没还原; };

  it("留下的没有：原样带过去；并掉的那两格不清；撤回回到合并前", async () => {
    const { a, b } = await 一对下一步({}, { nextStepText: "寄样品", nextStepAt: 早 });
    const m = await 并(a, b, 乙);
    expect(await 两格(a)).toEqual(["寄样品", 早.getTime()]);
    expect(await 两格(b)).toEqual(["寄样品", 早.getTime()]);
    expect(await 撤(m)).toEqual([]);
    expect(await 两格(a)).toEqual([null, null]);
  });

  it("两边都有：两句都在、时间取早的；只有一边有时间就用那个", async () => {
    const x = await 一对下一步({ nextStepText: "回访", nextStepAt: 晚 }, { nextStepText: "寄样品", nextStepAt: 早 });
    await 并(x.a, x.b, 乙);
    expect(await 两格(x.a)).toEqual(["回访；寄样品（原「旧单」）", 早.getTime()]);
    const y = await 一对下一步({ nextStepText: "回访" }, { nextStepText: "寄样品", nextStepAt: 晚 });
    await 并(y.a, y.b, 乙);
    expect((await 两格(y.a))[1]).toBe(晚.getTime());
  });

  it("两句太长：合起来不超过 100 字，两句和项目名都还在", async () => {
    const { a, b } = await 一对下一步({ nextStepText: "甲".repeat(100) }, { nextStepText: "乙".repeat(100) });
    await 并(a, b, 乙);
    const 文 = (await 项(a)).nextStepText!;
    expect(文.length).toBeLessThanOrEqual(100);
    expect(文).toMatch(/^甲+…；乙+…（原「旧单」）$/);
    // 截掉的字不丢：两句原文都在留下项目的操作日志里
    const 日志 = await prisma.auditLog.findFirstOrThrow({ where: { action: "merge", entityId: a }, orderBy: { at: "desc" } });
    expect(日志.summary).toContain("甲".repeat(100));
    expect(日志.summary).toContain("乙".repeat(100));
  });

  it("并掉的没有：留下的一字不动", async () => {
    const { a, b } = await 一对下一步({ nextStepText: "回访", nextStepAt: 晚 }, {});
    const m = await 并(a, b, 乙);
    expect(await 两格(a)).toEqual(["回访", 晚.getTime()]);
    expect(await 撤(m)).toEqual([]);
    expect(await 两格(a)).toEqual(["回访", 晚.getTime()]);
  });

  it("中间改过下一步：撤回保留改过的、进「没还原」；老合并单（明细没有这一项）撤回照旧", async () => {
    const x = await 一对下一步({}, { nextStepText: "寄样品", nextStepAt: 早 });
    const m = await 并(x.a, x.b, 乙);
    await raw.project.update({ where: { id: x.a }, data: { nextStepText: "改约周会" } });
    expect((await 撤(m)).map((v) => v.原因)).toEqual(["合并带过去的下一步之后被改过，保留现在的"]);
    expect(await 两格(x.a)).toEqual(["改约周会", 早.getTime()]);

    const y = await 一对下一步({}, { nextStepText: "寄样品" });
    const n = await 并(y.a, y.b, 乙);
    const 单 = await raw.entCustomerMerge.findUniqueOrThrow({ where: { id: n } });
    const { 下一步: _, ...旧 } = JSON.parse(单.detail!);
    await raw.entCustomerMerge.update({ where: { id: n }, data: { detail: JSON.stringify(旧) } });
    expect(await 撤(n)).toEqual([]);
    expect(await 两格(y.a)).toEqual(["寄样品", null]);
  });
});
