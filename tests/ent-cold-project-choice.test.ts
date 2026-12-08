/**
 * 冷项目新节奏负责人三选一（E-908 / E-989，开关 cold-rhythm）：43 天起出卡、继续跟 +30 天、最多 3 次、3 次用完仍出卡只剩结束 / 放回并抄总管理；端点、第 n 次卡、三个动作、权限、并发、汇总只进直属上级。
 * 时间：基 = 真实 now 取整到北京当天 08:10，之后「基 + 天数」传给钟上那一遍 / 读卡，不冻结 Date、不写日历日期；
 * 走服务端动作的用例（读卡用真实 now）把项目建在「基 - 三选一档 - 2 天」，刚过出卡档。期望值按 cold-rhythm.ts 常量推。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "x@local", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 三态夜扫 } from "@/lib/enterprise/tri-state-db";
import { 钟上三态提醒 } from "@/lib/enterprise/tri-state-notice";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { beijingDay } from "@/lib/business-clock";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份 } from "@/lib/enterprise/visibility";
import { 可选项 } from "@/lib/enterprise/dict";
import { 撤销放回说明 } from "@/lib/enterprise/release-cap";
import { 读三选一卡, 冷项目继续跟, 三选一审计前缀, 读三选一结果 } from "@/lib/enterprise/cold-project-choice";
import { 注入授权读取, 注入开关读取 } from "@/lib/capability";
import { 冷项目新节奏key } from "@/lib/enterprise/cold-rhythm";
import { 新节奏档 as 档 } from "@/lib/enterprise/cold-rhythm";
import { 三选一天, 总管理天, 顺延天数, 冷档 } from "@/lib/enterprise/cold-project-choice";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { 冷项目三选一 } from "@/app/(app)/projects/cold-choice-actions";

const 基 = new Date(`${beijingDay(new Date())}T08:10:00+08:00`).getTime();
const 天 = 86_400_000;
const 过 = (n: number) => new Date(基 + n * 天);

const 还原: (() => void)[] = [];
const 授权 = (试验田: boolean, 启用功能: string[] = []) => 注入授权读取(() => ({
  状态: "有效",
  授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能, 试验田, 签发时间: new Date().toISOString() },
}));
const 开 = (值 = true) => { 还原.push(授权(true)); 还原.push(注入开关读取((k) => (k === 冷项目新节奏key ? 值 : undefined))); };
const 人 = {} as Record<"乙" | "甲" | "总内" | "系", string>;
let 客户: string, 项目: string;
const 当 = (k: keyof typeof 人) => { mocks.user = { ...mocks.user, id: 人[k], name: k }; };
const 当天汇总 = (u: string, 现在: Date) => prisma.entNotice.findMany({ where: { userId: u, dedupeKey: `tri-daily:${beijingDay(现在)}` } });
const 冷行 = async (u: string, 现在: Date) => (await 当天汇总(u, 现在)).map((x) => x.body).join("\n").split("\n").filter((l) => l.includes("冷项目"));
/** 过到 现在：客户前一天有一条挂客户（不挂项目）的沟通保持活跃，夜扫 + 钟上汇总 */
async function 跑到(现在: Date) {
  await prisma.followUp.create({ data: { customerId: 客户, ownerId: 人.乙, type: "PHONE", title: "", content: "客户沟通", status: "已完成", occurredAt: new Date(现在.getTime() - 天), createdAt: new Date(现在.getTime() - 天) } });
  await 三态夜扫(new Date(现在.getTime() - 8 * 3600_000));
  await 钟上三态提醒(现在);
  await 等通知推完();
}
const 跑 = (n: number) => 跑到(过(n));
/** 设已顺延次数：新建行用「从项目建档日起冷」的冷日（读卡按冷一轮认次数，冷日要和当前这轮一致）；已有行只改次数 */
const 设次数 = (n: number, 冷日 = beijingDay(过(0))) => prisma.entProjectCold.upsert({ where: { projectId: 项目 }, create: { projectId: 项目, coldDay: 冷日, deferCount: n }, update: { deferCount: n } });
/** 走真实 now 的用例：项目没动静 老 天（读卡用 new Date()），默认刚过出卡档 */
const 项目老了 = async (老 = 档.三选一 + 2) => {
  await prisma.project.update({ where: { id: 项目 }, data: { createdAt: 过(-老) } });
  await prisma.customer.update({ where: { id: 客户 }, data: { createdAt: 过(-老 - 10) } });
  await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: beijingDay(过(-老 - 10)) }, 三态: { ...默认三态规则, 开: true } });
  invalidateSettingsCache();
};
beforeEach(async () => {
  开();
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  for (const k of ["乙", "甲", "总内", "系"] as const) 人[k] = (await prisma.user.create({ data: { email: k, name: k, title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.createMany({
    data: [
      { userId: 人.乙, bizRole: "sales", line: "内贸", managerId: 人.甲 },
      { userId: 人.甲, bizRole: "sales_mgr", line: "内贸" },
      { userId: 人.总内, bizRole: "director", line: "内贸" },
      { userId: 人.系, bizRole: "director" },
    ],
  });
  客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13800000001", salesOwnerId: 人.乙, createdAt: 过(-1) } })).id;
  项目 = (await prisma.project.create({ data: { name: "线索", customerId: 客户, ownerId: 人.乙, creatorId: 人.乙, createdAt: 过(0) } })).id;
  await prisma.entCustomerClock.create({ data: { customerId: 客户, state: "活跃", enteredDay: beijingDay(过(-1)) } });
  await setSetting("business", { projectMode: true });
  await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: beijingDay(过(-1)) }, 三态: { ...默认三态规则, 开: true } });
  当("乙");
});
afterEach(async () => {
  await 等通知推完();
  while (还原.length) 还原.pop()!();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const 待选话 = `需你处理：「客户甲」有 1 个冷项目超过 ${档.三选一} 天没动静，到客户详情的项目页签选结束项目、放回公海或继续跟`;
const 用满话 = `需你处理：「客户甲」有 1 个冷项目超过 ${档.三选一} 天没动静，到客户详情的项目页签选结束项目、放回公海（继续跟已用满，只能结束或放回）`;

describe("三选一：端点与第 n 次", () => {
  it("42 / 43 端点：42 天没卡没待选行；43 天出卡、负责人汇总有「需你处理」行、直属上级只抄送、总管理不收待选", async () => {
    await 跑(档.三选一 - 1);
    expect(await 读三选一卡(项目, 人.乙, 过(档.三选一 - 1))).toBeNull();
    expect((await 冷行(人.乙, 过(档.三选一 - 1))).filter((l) => l.includes("需你处理"))).toEqual([]);
    await 跑(档.三选一);
    expect(await 读三选一卡(项目, 人.乙, 过(档.三选一))).toMatchObject({ 天: 档.三选一, 已顺延: 0, 能继续跟: true, 等审批: false, 能选: true, 推总管理天: 档.推总管理 });
    expect((await 冷行(人.乙, 过(档.三选一))).filter((l) => l.includes("需你处理"))).toEqual([待选话]);
    expect((await 冷行(人.总内, 过(档.三选一))).filter((l) => l.includes("需你处理"))).toEqual([]);
  });

  it.each([0, 1, 2, 3])("已顺延 %i 次：卡 43+30n 天出（n=3 用完仍出卡，只剩结束 / 放回）", async (n) => {
    await 设次数(n);
    const 出 = 三选一天(档, n);
    expect(出).toBe(档.三选一 + 顺延天数 * n);
    expect(总管理天(档, n)).toBe(档.推总管理 + 顺延天数 * n);
    expect(await 读三选一卡(项目, 人.乙, 过(出 - 1))).toBeNull();
    expect(await 读三选一卡(项目, 人.乙, 过(出))).toMatchObject({ 已顺延: n, 能继续跟: n < 3 });
    expect(await 读三选一卡(项目, 人.乙, 过(出 + 365))).not.toBeNull(); // 不因推总管而收回
    await 跑(出);
    expect((await 冷行(人.乙, 过(出))).filter((l) => l.includes("需你处理"))).toEqual([n < 3 ? 待选话 : 用满话]);
  });

  it("需你处理：出卡当天一次，之后每满 7 天一次，其余天不发", async () => {
    const E = 档.三选一;
    const 待选行 = async (n: number) => { await 跑(n); return (await 冷行(人.乙, 过(n))).filter((l) => l.includes("需你处理")); };
    for (const [n, 要] of [[E, true], [E + 1, false], [E + 6, false], [E + 7, true], [E + 8, false], [E + 14, true]] as const) expect(await 待选行(n), `第 ${n} 天`).toEqual(要 ? [待选话] : []);
  });

  it("43 天起总管理仍每 7 天收「项目停滞」（42 + 7k），卡不挡总管理那行", async () => {
    const n = 档.推总管理 + 7;
    await 跑(n);
    expect(await 冷行(人.总内, 过(n))).toEqual([`「客户甲」有 1 个冷项目超过 ${档.推总管理} 天没动静（项目停滞，需裁决），负责人 乙`]);
  });
});

describe("三选一：开关关", () => {
  it("开关关（设 false）：不出卡、没有三选一结果、冷项目分档空、标冷天数照组织规则", async () => {
    while (还原.length) 还原.pop()!();
    开(false);
    await 项目老了(默认三态规则.冷项目.标冷 + 5);
    expect(await 读三选一卡(项目, 人.乙)).toBeNull();
    await prisma.auditLog.create({ data: { at: new Date(基 + 15 * 3600_000), userId: 人.乙, userName: "x", action: "update", entity: "Project", entityId: 项目, summary: `${三选一审计前缀}项目「线索」选了继续跟`, detail: JSON.stringify({ 三选一: "继续跟", 负责人: 人.乙, 线: null, 客户名: "客户甲", 用满: false }) } });
    expect(await 读三选一结果(过(1))).toEqual([]);
    await 跑到(过(1));
    for (const u of [人.乙, 人.甲, 人.总内]) expect((await 冷行(u, 过(1))).filter((l) => l.includes("需你处理") || l.includes("选了"))).toEqual([]);
    expect(冷档(await 生效组织规则()).标冷).toBe(默认三态规则.冷项目.标冷);
  });
  it("没注入授权（c2 现状）：不出卡", async () => {
    while (还原.length) 还原.pop()!();
    await 项目老了();
    expect(await 读三选一卡(项目, 人.乙)).toBeNull();
  });
});

describe("三选一：三个动作", () => {
  beforeEach(async () => { await 项目老了(); });

  it("结束项目：无效原因必选（不选被拒）；选了项目结束、卡消失、记审计", async () => {
    expect(await 读三选一卡(项目, 人.乙)).not.toBeNull();
    const 空 = await 以谁的身份(人.乙, () => 冷项目三选一(项目, "结束项目", { 备注: "随便" }));
    expect(空).toMatchObject({ ok: false, error: "请选无效原因" });
    const 因 = (await 可选项("invalid"))[0];
    const r = await 以谁的身份(人.乙, () => 冷项目三选一(项目, "结束项目", { 无效原因: 因 }));
    expect(r.ok).toBe(true);
    expect((await prisma.project.findUnique({ where: { id: 项目 } }))?.result).not.toBeNull();
    expect(await 读三选一卡(项目, 人.乙)).toBeNull();
    expect(await prisma.auditLog.count({ where: { entity: "Project", entityId: 项目, summary: { startsWith: `${三选一审计前缀}项目「线索」选了结束项目` } } })).toBe(1);
  });

  it("放回公海：项目进公海、卡消失、记审计（回收原因可不选）", async () => {
    await prisma.contact.create({ data: { customerId: 客户, name: "联系人", phone: "13900000001", isPrimary: true } });
    const r = await 以谁的身份(人.乙, () => 冷项目三选一(项目, "放回公海", null));
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
    expect((await prisma.project.findUnique({ where: { id: 项目 } }))?.pooledAt).not.toBeNull();
    expect(await 读三选一卡(项目, 人.乙)).toBeNull();
    expect(await prisma.auditLog.count({ where: { entity: "Project", entityId: 项目, summary: { startsWith: `${三选一审计前缀}项目「线索」选了放回公海` } } })).toBe(1);
  });

  it("放回挂了额度审批：卡改只读「等审批」算已选，不出待选行；驳回后卡恢复", async () => {
    await prisma.entReleaseCap.create({ data: { userId: 人.乙, day: beijingDay(new Date()), kind: "project", targetId: 项目, status: "待审批", approverId: 人.甲 } });
    expect(await 读三选一卡(项目, 人.乙)).toMatchObject({ 等审批: true });
    const r = await 以谁的身份(人.乙, () => 冷项目三选一(项目, "放回公海", null));
    expect(r).toMatchObject({ ok: false, error: "已选放回，等上级审批" });
    await 跑到(过(档.推总管理 + 5));
    expect((await 冷行(人.乙, 过(档.推总管理 + 5))).filter((l) => l.includes("需你处理"))).toEqual([]);
    await prisma.entReleaseCap.updateMany({ where: { targetId: 项目 }, data: { status: "已驳回" } });
    expect(await 读三选一卡(项目, 人.乙)).toMatchObject({ 等审批: false, 能选: true });
  });

  it("继续跟：次数 +1、卡消失、到 43+30 天再出；记审计；满 3 次不能再继续", async () => {
    expect(await 冷项目继续跟({ id: 人.乙, name: "乙" }, 项目)).toEqual({ ok: true, 已顺延: 1 });
    expect((await prisma.entProjectCold.findUnique({ where: { projectId: 项目 } }))?.deferCount).toBe(1);
    expect(await 读三选一卡(项目, 人.乙)).toBeNull();
    // 项目现在 档.三选一 + 2 天，第二次卡 三选一天(n=1) 出 = 基 + (三选一天 - 现有天)
    const 差 = 三选一天(档, 1) - (档.三选一 + 2);
    expect(await 读三选一卡(项目, 人.乙, 过(差 - 1))).toBeNull();
    expect(await 读三选一卡(项目, 人.乙, 过(差))).toMatchObject({ 已顺延: 1, 推总管理天: 总管理天(档, 1) });
    expect(await prisma.auditLog.count({ where: { summary: { startsWith: `${三选一审计前缀}项目「线索」选了继续跟` } } })).toBe(1);
    await 设次数(3);
    expect(await 冷项目继续跟({ id: 人.乙, name: "乙" }, 项目, 过(三选一天(档, 3)))).toMatchObject({ ok: false });
    expect((await prisma.entProjectCold.findUnique({ where: { projectId: 项目 } }))?.deferCount).toBe(3);
  });

  it("3 次用完仍出卡：只剩结束 / 放回；放回后结果抄直属上级 + 条线总管理", async () => {
    await 项目老了(三选一天(档, 3) + 5);
    await 设次数(3, beijingDay(过(-(三选一天(档, 3) + 5))));
    await prisma.contact.create({ data: { customerId: 客户, name: "联系人", phone: "13900000001", isPrimary: true } });
    expect(await 读三选一卡(项目, 人.乙)).toMatchObject({ 已顺延: 3, 能继续跟: false, 能选: true });
    expect(await 冷项目继续跟({ id: 人.乙, name: "乙" }, 项目)).toMatchObject({ ok: false, error: "已经顺延满 3 次，不能再继续跟" });
    const r = await 以谁的身份(人.乙, () => 冷项目三选一(项目, "放回公海", null));
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
    const 现在 = 过(1);
    await 跑到(现在);
    expect((await 冷行(人.甲, 现在)).filter((l) => l.includes("选了放回公海"))).toEqual(["「客户甲」冷项目，负责人 乙 选了放回公海"]);
    expect((await 冷行(人.总内, 现在)).filter((l) => l.includes("选了放回公海"))).toEqual(["「客户甲」冷项目，负责人 乙 选了放回公海"]);
  });

  it("没用满就选放回：结果只进直属上级、不抄总管理", async () => {
    await prisma.contact.create({ data: { customerId: 客户, name: "联系人", phone: "13900000001", isPrimary: true } });
    expect((await 以谁的身份(人.乙, () => 冷项目三选一(项目, "放回公海", null))).ok).toBe(true);
    await 跑到(过(1));
    expect((await 冷行(人.甲, 过(1))).filter((l) => l.includes("选了放回公海"))).toHaveLength(1);
    expect((await 冷行(人.总内, 过(1))).filter((l) => l.includes("选了"))).toEqual([]);
  });

  it("按冷一轮计：顺延 3 次后记沟通清冷，再冷到 43 天卡重新出、已顺延 0；再继续跟从 1 起", async () => {
    await 设次数(3, beijingDay(过(-(档.三选一 + 2))));
    expect(await 读三选一卡(项目, 人.乙)).toBeNull(); // 同一轮：45 天 < 三选一天(n=3)
    await prisma.followUp.create({ data: { customerId: 客户, ownerId: 人.乙, type: "PHONE", title: "", content: "跟进项目", status: "已完成", occurredAt: 过(-5), createdAt: 过(-5), projectNode: { create: { projectId: 项目, node: "初步接触" } } } });
    const 差 = 档.三选一 - 5; // 新一轮 5 天起，到 43 天
    expect(await 读三选一卡(项目, 人.乙, 过(差 - 1))).toBeNull();
    expect(await 读三选一卡(项目, 人.乙, 过(差))).toMatchObject({ 天: 档.三选一, 已顺延: 0, 能继续跟: true });
    expect(await 冷项目继续跟({ id: 人.乙, name: "乙" }, 项目, 过(差))).toEqual({ ok: true, 已顺延: 1 });
    expect(await prisma.entProjectCold.findUnique({ where: { projectId: 项目 } })).toMatchObject({ coldDay: beijingDay(过(-5)), deferCount: 1 });
  });

  it("非负责人点不了：直属上级、条线总管理、别的销售都被拒，项目不变、没有审计", async () => {
    for (const k of ["甲", "总内", "系"] as const) {
      当(k);
      expect(await 读三选一卡(项目, 人[k])).toMatchObject({ 能选: false });
      for (const 选 of ["结束项目", "放回公海", "继续跟"] as const) {
        const r = await 以谁的身份(人[k], () => 冷项目三选一(项目, 选, { 无效原因: (null as unknown as string) }));
        expect(r.ok).toBe(false);
      }
      expect((await 冷项目继续跟({ id: 人[k] }, 项目))).toMatchObject({ ok: false, error: "只有项目负责人能选，换人跟请用项目转让" });
    }
    const p = await prisma.project.findUnique({ where: { id: 项目 } });
    expect(p?.result).toBeNull();
    expect(p?.pooledAt).toBeNull();
    expect(await prisma.entProjectCold.count({ where: { projectId: 项目, deferCount: { gt: 0 } } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { summary: { startsWith: 三选一审计前缀 } } })).toBe(0);
  });

  it("并发双击继续跟只算一次（没有计数行 / 已有计数行两种起点）", async () => {
    const 双击 = () => Promise.all([冷项目继续跟({ id: 人.乙, name: "乙" }, 项目), 冷项目继续跟({ id: 人.乙, name: "乙" }, 项目)]);
    const a = await 双击();
    expect(a.filter((x) => x.ok)).toHaveLength(1);
    expect((await prisma.entProjectCold.findUnique({ where: { projectId: 项目 } }))?.deferCount).toBe(1);
    await prisma.entProjectCold.update({ where: { projectId: 项目 }, data: { deferCount: 0 } });
    const b = await 双击();
    expect(b.filter((x) => x.ok)).toHaveLength(1);
    expect((await prisma.entProjectCold.findUnique({ where: { projectId: 项目 } }))?.deferCount).toBe(1);
    // 轮次变了（旧行 coldDay 不是当前这轮冷日）：双击也只成功一次，次数从 1 起
    await prisma.entProjectCold.update({ where: { projectId: 项目 }, data: { coldDay: "2000-01-01", deferCount: 2 } });
    const c = await 双击();
    expect(c.filter((x) => x.ok)).toHaveLength(1);
    expect(c.find((x) => !x.ok)).toMatchObject({ error: "刚刚已经选过了，刷新看看" });
    expect((await prisma.entProjectCold.findUnique({ where: { projectId: 项目 } }))?.deferCount).toBe(1);
  });

  it("三选一结果只进直属上级当天汇总，不发条线总管理、不单发", async () => {
    expect((await 冷项目继续跟({ id: 人.乙, name: "乙" }, 项目)).ok).toBe(true);
    const 现在 = 过(1); // 结果按北京日界读：审计记在今天，明天的汇总里出现
    await 跑到(现在);
    expect((await 冷行(人.甲, 现在)).filter((l) => l.includes("选了继续跟"))).toEqual(["「客户甲」冷项目，负责人 乙 选了继续跟"]);
    expect((await 冷行(人.总内, 现在)).filter((l) => l.includes("选了"))).toEqual([]);
    expect((await 冷行(人.乙, 现在)).filter((l) => l.includes("选了"))).toEqual([]);
    expect(await prisma.entNotice.count({ where: { dedupeKey: { not: { startsWith: "tri-daily:" } }, body: { contains: "选了继续跟" } } })).toBe(0);
  });
  it("负责人没有直属上级：三选一结果不兜底到条线总管理（E-908）", async () => {
    await prisma.entMember.update({ where: { userId: 人.乙 }, data: { managerId: null } });
    expect((await 冷项目继续跟({ id: 人.乙, name: "乙" }, 项目)).ok).toBe(true);
    const 现在 = 过(1); // 结果按北京日界读：审计记在今天，明天的汇总里出现
    await 跑到(现在);
    for (const k of ["甲", "总内", "系", "乙"] as const) expect((await 冷行(人[k], 现在)).filter((l) => l.includes("选了"))).toEqual([]);
  });

});

describe("三选一：审查建议", () => {
  const 记冷轮 = async (n: number) => { await 跑到(过(n)); };
  const 待选行 = async (u: string, n: number) => (await 冷行(u, 过(n))).filter((l) => l.includes("需你处理"));
  const 审计 = (at: Date, 负责人: string, 选择: string) => prisma.auditLog.create({ data: { at, userId: 负责人, userName: "x", action: "update", entity: "Project", entityId: 项目, summary: `${三选一审计前缀}项目「线索」选了${选择}`, detail: JSON.stringify({ 三选一: 选择, 负责人, 线: "内贸", 客户名: "客户甲" }) } });

  it("a. 放回审批期间过了推总管理档（42）、之后被驳回：卡恢复，推总管理天 = 驳回日 + 7 天；驳回在推总管理档之前不顺延", async () => {
    const 推 = 档.推总管理, 驳 = 推 + 5;
    await prisma.entReleaseCap.create({ data: { userId: 人.乙, day: beijingDay(过(推 - 5)), kind: "project", targetId: 项目, status: "待审批", approverId: 人.甲 } });
    expect(await 读三选一卡(项目, 人.乙, 过(驳))).toMatchObject({ 等审批: true });
    await prisma.entReleaseCap.updateMany({ where: { targetId: 项目 }, data: { status: "已驳回", decidedAt: 过(驳) } });
    expect(await 读三选一卡(项目, 人.乙, 过(驳))).toMatchObject({ 等审批: false, 能选: true, 推总管理天: 驳 + 7 });
    await prisma.entReleaseCap.updateMany({ where: { targetId: 项目 }, data: { decidedAt: 过(推 - 10) } });
    expect(await 读三选一卡(项目, 人.乙, 过(驳))).toMatchObject({ 推总管理天: 推 });
  });

  it("a2. 放回客户（kind=customer）被驳回：同样顺延；申请人不是现负责人不算", async () => {
    const 驳 = 档.推总管理 + 5;
    await prisma.entReleaseCap.create({ data: { userId: 人.乙, day: beijingDay(过(档.推总管理 - 5)), kind: "customer", targetId: 客户, status: "已驳回", approverId: 人.甲, decidedAt: 过(驳) } });
    expect(await 读三选一卡(项目, 人.乙, 过(驳))).toMatchObject({ 等审批: false, 推总管理天: 驳 + 7 });
    await prisma.entReleaseCap.updateMany({ where: { targetId: 客户 }, data: { userId: 人.甲 } });
    expect(await 读三选一卡(项目, 人.乙, 过(驳))).toMatchObject({ 推总管理天: 档.推总管理 });
  });

  it("a3. 已作废同已驳回算宽限；撤销放回的作废不算；驳回早于本轮冷不算", async () => {
    const 驳 = 档.推总管理 + 5;
    await prisma.entReleaseCap.create({ data: { userId: 人.乙, day: beijingDay(过(档.推总管理 - 5)), kind: "project", targetId: 项目, status: "已作废", approverId: 人.甲, decidedAt: 过(驳), note: null } });
    expect(await 读三选一卡(项目, 人.乙, 过(驳))).toMatchObject({ 推总管理天: 驳 + 7 });
    await prisma.entReleaseCap.updateMany({ where: { targetId: 项目 }, data: { note: 撤销放回说明 } });
    expect(await 读三选一卡(项目, 人.乙, 过(驳))).toMatchObject({ 推总管理天: 档.推总管理 });
    await prisma.entReleaseCap.updateMany({ where: { targetId: 项目 }, data: { note: null, status: "已驳回", decidedAt: 过(-5) } });
    expect(await 读三选一卡(项目, 人.乙, 过(驳))).toMatchObject({ 推总管理天: 档.推总管理 });
  });

  it("a4. 驳回在当天扫描之后：当天不发、次日（48）补发一次、再次日不发", async () => {
    await prisma.entReleaseCap.create({ data: { userId: 人.乙, day: beijingDay(过(43)), kind: "project", targetId: 项目, status: "待审批", approverId: 人.甲 } });
    await 记冷轮(46);
    expect(await 待选行(人.乙, 46)).toEqual([]);
    await 记冷轮(47);
    expect(await 待选行(人.乙, 47)).toEqual([]);
    await prisma.entReleaseCap.updateMany({ where: { targetId: 项目 }, data: { status: "已驳回", decidedAt: new Date(过(47).getTime() + 3 * 3600_000) } });
    await 记冷轮(48);
    expect(await 待选行(人.乙, 48)).toEqual([待选话]);
    await 记冷轮(49);
    expect(await 待选行(人.乙, 49)).toEqual([]);
  });

  it("a5. 驳回在当天扫描之前：当天补发、次日不重发；驳回日正好落在 43+7k（50）只发一条", async () => {
    await prisma.entReleaseCap.create({ data: { userId: 人.乙, day: beijingDay(过(43)), kind: "project", targetId: 项目, status: "待审批", approverId: 人.甲 } });
    await 记冷轮(46);
    await prisma.entReleaseCap.updateMany({ where: { targetId: 项目 }, data: { status: "已驳回", decidedAt: new Date(过(47).getTime() - 3600_000) } });
    await 记冷轮(47);
    expect(await 待选行(人.乙, 47)).toEqual([待选话]);
    await 记冷轮(48);
    expect(await 待选行(人.乙, 48)).toEqual([]);
    // 驳回日正好是 50（本来就在节奏上）：当天只一条
    await prisma.entReleaseCap.updateMany({ where: { targetId: 项目 }, data: { decidedAt: new Date(过(50).getTime() - 3600_000) } });
    await 记冷轮(49);
    expect(await 待选行(人.乙, 49)).toEqual([]);
    await 记冷轮(50);
    expect(await 待选行(人.乙, 50)).toEqual([待选话]);
  });

  it("a6. 驳回夹在 08:00 和实际发出时刻之间（47 的 08:05，钟 08:10 才发）：47 补发、48 不再发", async () => {
    await prisma.entReleaseCap.create({ data: { userId: 人.乙, day: beijingDay(过(43)), kind: "project", targetId: 项目, status: "待审批", approverId: 人.甲 } });
    await 记冷轮(46);
    await prisma.entReleaseCap.updateMany({ where: { targetId: 项目 }, data: { status: "已驳回", decidedAt: new Date(过(47).getTime() - 5 * 60_000) } });
    await 记冷轮(47);
    expect(await 待选行(人.乙, 47)).toEqual([待选话]);
    await 记冷轮(48);
    expect(await 待选行(人.乙, 48)).toEqual([]);
  });

  it("a7. 停机补跑：47 日 14:00 才跑、驳回在 47 日 10:00：47 补发一次、48 不重发", async () => {
    await prisma.entReleaseCap.create({ data: { userId: 人.乙, day: beijingDay(过(43)), kind: "project", targetId: 项目, status: "待审批", approverId: 人.甲 } });
    await 记冷轮(46);
    await prisma.entReleaseCap.updateMany({ where: { targetId: 项目 }, data: { status: "已驳回", decidedAt: new Date(过(47).getTime() + 110 * 60_000) } });
    const 补跑 = new Date(过(47).getTime() + 350 * 60_000);
    await 跑到(补跑);
    expect((await 冷行(人.乙, 补跑)).filter((l) => l.includes("需你处理"))).toEqual([待选话]);
    await 记冷轮(48);
    expect(await 待选行(人.乙, 48)).toEqual([]);
  });

  it("a8. 提醒时刻快照和水位日不是同一天（只写成一个键的残留）：不信快照，退水位日 08:00，驳回在水位日 08:00 之后的照补发", async () => {
    await prisma.entReleaseCap.create({ data: { userId: 人.乙, day: beijingDay(过(43)), kind: "project", targetId: 项目, status: "待审批", approverId: 人.甲 } });
    await 记冷轮(46);
    await prisma.entReleaseCap.updateMany({ where: { targetId: 项目 }, data: { status: "已驳回", decidedAt: new Date(过(46).getTime() + 3600_000) } });
    // 快照被写到了第 47 天晚上（比驳回晚，水位日仍是 46）：信快照就会漏补发
    await setSetting("entTriNoticeAt", new Date(过(47).getTime() + 12 * 3600_000).toISOString());
    invalidateSettingsCache();
    await 记冷轮(48);
    expect(await 待选行(人.乙, 48)).toEqual([待选话]);
  });

  it("c. 读三选一结果按北京日界（上次汇总日到今天）：跨日漂移，昨天早上的算、今天凌晨的不算", async () => {
    const 现在 = 过(1); // 明天 08:10
    await 审计(new Date(基 - 70 * 60_000), 人.乙, "继续跟"); // 今天 07:00：距现在 25 小时，旧口径漏掉
    await 审计(new Date(基 + 15 * 3600_000), 人.乙, "结束项目"); // 今天 23:10：算
    await 审计(new Date(基 + 17 * 3600_000), 人.乙, "放回公海"); // 明天 01:10：属于明天之后的汇总，不算
    await 审计(new Date(基 - 9 * 3600_000), 人.乙, "继续跟（前天）"); // 昨天 23:10：上次汇总日 = 今天，不算
    expect((await 读三选一结果(现在)).map((r) => r.选择).sort()).toEqual(["结束项目", "继续跟"].sort());
    // 有一次更早的汇总（前天）：起点退到前天，昨天的也算
    await prisma.entNotice.create({ data: { userId: 人.甲, kind: "三态", title: "x", dedupeKey: `tri-daily:${beijingDay(过(-1))}` } });
    expect((await 读三选一结果(现在)).map((r) => r.选择).sort()).toEqual(["结束项目", "继续跟", "继续跟（前天）"].sort());
  });

  it("e. 放回挂审批期间不再给负责人发标冷提醒（21 天）；撤掉审批后下一个提醒日（28）照发；上级抄送不受影响", async () => {
    await prisma.entReleaseCap.create({ data: { userId: 人.乙, day: beijingDay(过(档.标冷 - 5)), kind: "project", targetId: 项目, status: "待审批", approverId: 人.甲 } });
    await 跑(档.标冷);
    expect(await 冷行(人.乙, 过(档.标冷))).toEqual([]);
    expect(await 冷行(人.甲, 过(档.标冷))).toEqual([`「客户甲」有 1 个冷项目超过 ${档.抄上级} 天没动静（项目即将停滞，抄送你），负责人 乙`]);
    await prisma.entReleaseCap.updateMany({ where: { targetId: 项目 }, data: { status: "已驳回", decidedAt: 过(档.标冷 + 3) } });
    await 跑(28);
    expect((await 冷行(人.乙, 过(28))).length).toBe(1);
  });
});
