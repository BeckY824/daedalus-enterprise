/**
 * 冷项目 180 天负责人三选一（E-908，M-公海-22 / 26）：端点、第 n 次卡、三个动作、权限、并发、汇总只进直属上级。
 * 时间：基 = 真实 now 取整到北京当天 08:10，之后「基 + 天数」传给钟上那一遍 / 读卡，不冻结 Date、不写日历日期；
 * 走服务端动作的用例（读卡用真实 now）把项目建在「基 - 190 天」，落在 180..209 天窗口里。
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
import { 读三选一卡, 冷项目继续跟, 三选一审计前缀 } from "@/lib/enterprise/cold-project-choice";
import { 冷项目三选一 } from "@/app/(app)/projects/cold-choice-actions";

const 基 = new Date(`${beijingDay(new Date())}T08:10:00+08:00`).getTime();
const 天 = 86_400_000;
const 过 = (n: number) => new Date(基 + n * 天);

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
/** 走真实 now 的用例：项目没动静 190 天（读卡用 new Date()） */
const 项目老了 = async () => {
  await prisma.project.update({ where: { id: 项目 }, data: { createdAt: 过(-190) } });
  await prisma.customer.update({ where: { id: 客户 }, data: { createdAt: 过(-200) } });
  await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: beijingDay(过(-200)) }, 三态: { ...默认三态规则, 开: true } });
  invalidateSettingsCache();
};
beforeEach(async () => {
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
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const 待选话 = "需你处理：「客户甲」有 1 个冷项目超过 180 天没动静，到客户详情的项目页签选结束项目、放回公海或继续跟";

describe("三选一：端点与第 n 次", () => {
  it("179 / 180 端点：179 天没卡没行；180 天出卡、负责人汇总有「需你处理」行、直属上级照旧只抄送", async () => {
    await 跑(179);
    expect(await 读三选一卡(项目, 人.乙, 过(179))).toBeNull();
    expect((await 冷行(人.乙, 过(179))).filter((l) => l.includes("需你处理"))).toEqual([]);
    await 跑(180);
    const 卡 = await 读三选一卡(项目, 人.乙, 过(180));
    expect(卡).toMatchObject({ 天: 180, 已顺延: 0, 能继续跟: true, 等审批: false, 能选: true, 推总管理天: 210 });
    expect((await 冷行(人.乙, 过(180))).filter((l) => l.includes("需你处理"))).toEqual([待选话]);
    expect(await 冷行(人.总内, 过(180))).toEqual([]);
  });

  it.each([0, 1, 2, 3])("已顺延 %i 次：卡 180+30n 天出、推总管 210+30n 天（n=3 不出卡，300 天直接交总管）", async (n) => {
    await 设次数(n);
    const 出 = 180 + 30 * n, 推 = 210 + 30 * n;
    expect(await 读三选一卡(项目, 人.乙, 过(出 - 1))).toBeNull();
    if (n < 3) {
      expect(await 读三选一卡(项目, 人.乙, 过(出))).toMatchObject({ 已顺延: n, 推总管理天: 推 });
      expect(await 读三选一卡(项目, 人.乙, 过(推 - 1))).not.toBeNull();
    } else {
      expect(await 读三选一卡(项目, 人.乙, 过(出))).toBeNull();
      expect(await 读三选一卡(项目, 人.乙, 过(推 - 1))).toBeNull();
    }
    expect(await 读三选一卡(项目, 人.乙, 过(推))).toBeNull(); // 到推总管日不再给负责人选
    await 跑(推 - 1);
    expect(await 冷行(人.总内, 过(推 - 1))).toEqual([]);
    await 跑(推);
    expect(await 冷行(人.总内, 过(推))).toEqual([`「客户甲」有 1 个冷项目超过 210 天没动静（需裁决），负责人 乙`]);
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

  it("放回挂了额度审批：卡改只读「等审批」算已选，不出待选行、到推总管日也不推总管；驳回后卡恢复", async () => {
    await prisma.entReleaseCap.create({ data: { userId: 人.乙, day: beijingDay(new Date()), kind: "project", targetId: 项目, status: "待审批", approverId: 人.甲 } });
    expect(await 读三选一卡(项目, 人.乙)).toMatchObject({ 等审批: true });
    const r = await 以谁的身份(人.乙, () => 冷项目三选一(项目, "放回公海", null));
    expect(r).toMatchObject({ ok: false, error: "已选放回，等上级审批" });
    await 跑到(过(215)); // 过了推总管日（210）
    expect((await 冷行(人.乙, 过(215))).filter((l) => l.includes("需你处理"))).toEqual([]);
    expect(await 冷行(人.总内, 过(215))).toEqual([]);
    await prisma.entReleaseCap.updateMany({ where: { targetId: 项目 }, data: { status: "已驳回" } });
    expect(await 读三选一卡(项目, 人.乙)).toMatchObject({ 等审批: false, 能选: true });
  });

  it("继续跟：次数 +1、卡消失、到 180+30 天再出；记审计；满 3 次不能再继续", async () => {
    expect(await 冷项目继续跟({ id: 人.乙, name: "乙" }, 项目)).toEqual({ ok: true, 已顺延: 1 });
    expect((await prisma.entProjectCold.findUnique({ where: { projectId: 项目 } }))?.deferCount).toBe(1);
    expect(await 读三选一卡(项目, 人.乙)).toBeNull();
    // 项目已 190 天（基 - 190），第二次卡 210 天出 = 基 + 20，推总管 240 天
    expect(await 读三选一卡(项目, 人.乙, 过(19))).toBeNull();
    expect(await 读三选一卡(项目, 人.乙, 过(20))).toMatchObject({ 已顺延: 1, 推总管理天: 240 });
    expect(await prisma.auditLog.count({ where: { summary: { startsWith: `${三选一审计前缀}项目「线索」选了继续跟` } } })).toBe(1);
    await 设次数(3);
    expect(await 冷项目继续跟({ id: 人.乙, name: "乙" }, 项目)).toMatchObject({ ok: false });
    expect((await prisma.entProjectCold.findUnique({ where: { projectId: 项目 } }))?.deferCount).toBe(3);
  });

  it("按冷一轮计：顺延 3 次后记沟通清冷，再冷到 180 天卡重新出、已顺延 0；再继续跟从 1 起", async () => {
    await 设次数(3, beijingDay(过(-190)));
    expect(await 读三选一卡(项目, 人.乙)).toBeNull(); // 同一轮：顺延满 3 次不出卡
    await prisma.followUp.create({ data: { customerId: 客户, ownerId: 人.乙, type: "PHONE", title: "", content: "跟进项目", status: "已完成", occurredAt: 过(-5), createdAt: 过(-5), projectNode: { create: { projectId: 项目, node: "初步接触" } } } });
    expect(await 读三选一卡(项目, 人.乙, 过(174))).toBeNull(); // 新一轮 179 天
    expect(await 读三选一卡(项目, 人.乙, 过(175))).toMatchObject({ 天: 180, 已顺延: 0, 能继续跟: true });
    expect(await 冷项目继续跟({ id: 人.乙, name: "乙" }, 项目, 过(175))).toEqual({ ok: true, 已顺延: 1 });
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
  });

  it("三选一结果只进直属上级当天汇总，不发条线总管理、不单发", async () => {
    expect((await 冷项目继续跟({ id: 人.乙, name: "乙" }, 项目)).ok).toBe(true);
    const 现在 = new Date(Math.max(Date.now() + 5000, 基));
    await 跑到(现在);
    expect((await 冷行(人.甲, 现在)).filter((l) => l.includes("选了继续跟"))).toEqual(["「客户甲」冷项目，负责人 乙 选了继续跟"]);
    expect((await 冷行(人.总内, 现在)).filter((l) => l.includes("选了"))).toEqual([]);
    expect((await 冷行(人.乙, 现在)).filter((l) => l.includes("选了"))).toEqual([]);
    expect(await prisma.entNotice.count({ where: { dedupeKey: { not: { startsWith: "tri-daily:" } }, body: { contains: "选了继续跟" } } })).toBe(0);
  });
  it("负责人没有直属上级：三选一结果不兜底到条线总管理（E-908）", async () => {
    await prisma.entMember.update({ where: { userId: 人.乙 }, data: { managerId: null } });
    expect((await 冷项目继续跟({ id: 人.乙, name: "乙" }, 项目)).ok).toBe(true);
    const 现在 = new Date(Math.max(Date.now() + 5000, 基));
    await 跑到(现在);
    for (const k of ["甲", "总内", "系", "乙"] as const) expect((await 冷行(人[k], 现在)).filter((l) => l.includes("选了"))).toEqual([]);
  });

});

describe("负责人停用", () => {
  it("标冷当天（第 90 天）提醒发原直属上级（代管行），负责人没有、总管理没有", async () => {
    await prisma.user.update({ where: { id: 人.乙 }, data: { active: false } });
    await 跑(90);
    expect(await 冷行(人.甲, 过(90))).toEqual(["「客户甲」有 1 个冷项目超过 90 天没动静，负责人 乙，请安排项目转让"]);
    expect(await 冷行(人.乙, 过(90))).toEqual([]);
    expect(await 冷行(人.总内, 过(90))).toEqual([]);
  });
});
