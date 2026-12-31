/**
 * 建档 / 领取成功后的限时提示「请在 X 前记录一条有效沟通」（E-577，E-843 改口径）：
 * 拿到线索（自建、自领、分配、转来）后 30 分钟提醒、60 分钟再提醒、90 分钟收回，X = 收回时刻；夜间 / 周末 / 节假日顺延到下一个工作日 08:00 起接着数。
 * 建档首条够格 = 有效，不出提示；无效才出。
 */
import { 读全局样式 } from "./css-read";
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { readFileSync } from "node:fs";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 规则 } from "@/lib/enterprise/rules";
import { 超时转扫一遍, 超时转生效key, 起链话, 起链截止 } from "@/lib/enterprise/reply-overdue";

const 京 = (s: string) => new Date(`${s.replace(" ", "T")}:00+08:00`);
type 人 = { id: string; name: string };
let 老板: 人, 甲: 人, 乙: 人, 丙: 人;
async function 造人(email: string, name: string): Promise<人> {
  const u = await prisma.user.create({ data: { email, name, title: "", role: "SALES", password: "x" } });
  return { id: u.id, name: u.name };
}
let 序 = 0;
/** 销售自建的线索（负责人 = 建的人），建档那一刻 = t */
async function 自建线索(owner: 人, t: Date) {
  序++;
  const cid = (await prisma.customer.create({ data: { name: `客户${序}`, phone: "", salesOwnerId: owner.id, contacts: { create: { name: `联系人${序}`, phone: `1390001${String(序).padStart(4, "0")}`, isPrimary: true } } } })).id;
  const p = await prisma.project.create({ data: { name: `线索${序}`, customerId: cid, ownerId: owner.id, creatorId: owner.id, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: t } });
  return { id: p.id, customerId: cid };
}
const 内容 = "电话沟通了报价和交期，客户说下周回复确认数量";
/** 记一条沟通；建档首条 = 带 withProjectCreate（建档向导 / 只建客户 / 客户页新建项目写的那条） */
async function 记(projectId: string, ownerId: string, at: Date, 建档首条: boolean, content = 内容) {
  const p = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const f = await prisma.followUp.create({ data: { type: "PHONE", content, occurredAt: at, createdAt: at, title: "", status: "已完成", customerId: p.customerId, ownerId } });
  await prisma.followUpProject.create({ data: { followUpId: f.id, projectId, node: p.node, withProjectCreate: 建档首条 } });
}
const 链 = (projectId: string) => prisma.entReplyOverdue.findUnique({ where: { projectId } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  老板 = await 造人("boss", "老板");
  甲 = await 造人("jia", "甲");
  乙 = await 造人("yi", "乙");
  丙 = await 造人("bing", "丙");
  await prisma.entMember.createMany({
    data: [
      { userId: 老板.id, bizRole: "director" },
      { userId: 甲.id, bizRole: "sales", line: "内贸" },
      { userId: 乙.id, bizRole: "sales", line: "内贸" },
      { userId: 丙.id, bizRole: "sales", line: "内贸" },
    ],
  });
  await setSetting("business", { projectMode: true });
  await setSetting(规则.线索分配.key, true);
  await setSetting(自动分配不参与key, { [老板.id]: "禁止" });
  await setSetting(超时转生效key, 京("2026-01-01 00:00").toISOString());
  invalidateSettingsCache();
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });
afterAll(async () => { await prisma.$disconnect(); });

async function 领(projectId: string, 人: 人, at: Date) {
  const p = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  await prisma.projectNodeLog.create({ data: { projectId, userId: 人.id, kind: "pool-claim", fromOwnerId: null, toOwnerId: 人.id, reason: "从线索公海领取", at, fromPhase: p.phase, fromNode: p.node, toPhase: p.phase, toNode: p.node } });
}

describe("建档 / 领取成功后的限时提示（E-577）", () => {
  it("自建今天 09:00：请在 今天 10:30 前记录一条有效沟通（和超时提醒正文同一个钟点：09:30 提醒、10:00 再提醒、10:30 收回）", async () => {
    const t = 京("2026-11-30 09:00");
    const r = await 自建线索(甲, t);
    const 现在 = new Date(t.getTime() + 3_000);
    expect(await 起链话([r.id], 现在)).toBe("请在 今天 10:30 前记录一条有效沟通");
    expect((await 起链截止(r.id, 现在))?.getTime()).toBe(京("2026-11-30 10:30").getTime());
    // 到点真的是 09:30 提醒、10:00 再提醒、10:30 收回：提示写的钟点就是收回时刻
    expect(await 超时转扫一遍(京("2026-11-30 09:30"))).toMatchObject({ 提醒: 1 });
    expect(await 链(r.id)).toMatchObject({ overdueAt: 京("2026-11-30 09:30") });
    expect(await 超时转扫一遍(京("2026-11-30 10:00"))).toMatchObject({ 提醒: 1 });
    expect(await 链(r.id)).toMatchObject({ overdue2At: 京("2026-11-30 10:00") });
  });

  it("建档带够格首条沟通（withProjectCreate）= 有效，不出；带无效首条（太短）照出", async () => {
    const t = 京("2026-11-30 09:00");
    const r = await 自建线索(甲, t);
    await 记(r.id, 甲.id, new Date(t.getTime() + 5_000), true);
    expect(await 起链话([r.id], new Date(t.getTime() + 6_000))).toBeNull();
    const r2 = await 自建线索(甲, t);
    await 记(r2.id, 甲.id, new Date(t.getTime() + 5_000), true, "好的");
    expect(await 起链话([r2.id], new Date(t.getTime() + 6_000))).toBe("请在 今天 10:30 前记录一条有效沟通");
  });

  it("周五 20:00 自建：跨 22:00 和周末，20:30 提醒、21:00 再提醒、21:30 收回，都还在 22:00 前", async () => {
    const t = 京("2026-12-04 20:00");
    const r = await 自建线索(甲, t);
    expect(await 起链话([r.id], new Date(t.getTime() + 3_000))).toBe("请在 今天 21:30 前记录一条有效沟通");
  });

  it("周五 21:30 自建：明天不是工作日，写下周一；周日晚自建：写明天（12-07 ... 周一）", async () => {
    const t = 京("2026-11-27 21:30");
    const r = await 自建线索(甲, t);
    // 周五 21:30 → +30 分钟 = 22:00 落夜间，推到周一 08:30 提醒、09:00 再提醒、09:30 收回
    expect(await 起链话([r.id], new Date(t.getTime() + 3_000))).toBe("请在 11-30（周一）09:30 前记录一条有效沟通");
    const t2 = 京("2026-11-29 19:00");
    const r2 = await 自建线索(甲, t2);
    expect(await 起链话([r2.id], t2)).toBe("请在 明天（11-30）10:00 前记录一条有效沟通");
  });

  it("被分配的也出（E-843 起和自建同一条 30/60/90）：市场分给销售", async () => {
    const t = 京("2026-11-30 09:00");
    const r = await 自建线索(甲, t);
    await prisma.project.update({ where: { id: r.id }, data: { creatorId: 老板.id } });
    await prisma.entLeadAssign.create({ data: { projectId: r.id, toUserId: 甲.id, fromUserId: 老板.id, byUserId: 老板.id, month: "2026-11", counted: true, createdAt: t } });
    expect(await 起链话([r.id], t)).toBe("请在 今天 10:30 前记录一条有效沟通");
  });

  it("填了指定回复时间的不出（按时那一套）；非销售（总管理自建）不出；导入建的不出", async () => {
    const t = 京("2026-11-30 09:00");
    const 指定 = await 自建线索(甲, t);
    await prisma.project.update({ where: { id: 指定.id }, data: { replyEndAt: 京("2026-11-30 12:00") } });
    expect(await 起链话([指定.id], t)).toBeNull();
    const 老板建 = await 自建线索(老板, t);
    expect(await 起链话([老板建.id], t)).toBeNull();
    const 导入 = await 自建线索(乙, t);
    await prisma.entExternalRef.create({ data: { source: "xbb", entity: "opportunity", externalId: "x1", targetId: 导入.id, fingerprint: "f", written: "{}", raw: "{}" } });
    expect(await 起链话([导入.id], t)).toBeNull();
  });

  it("已经记过够格沟通的（建档后又记了一条）不出；在公海、有结局的不出", async () => {
    const t = 京("2026-11-30 09:00");
    const r = await 自建线索(甲, t);
    await 记(r.id, 甲.id, 京("2026-11-30 09:20"), false, "回访客户确认了数量和付款方式，约了下周三当面谈");
    expect(await 起链话([r.id], 京("2026-11-30 09:30"))).toBeNull();
    const 公海 = await 自建线索(甲, t);
    await prisma.project.update({ where: { id: 公海.id }, data: { pooledAt: t } });
    expect(await 起链话([公海.id], t)).toBeNull();
  });

  it("公海领取（pool-claim）：从领的那一刻起算，同样出；管理分给他的（操作人不是他）不出", async () => {
    const t = 京("2026-11-30 10:00");
    const 领的 = await 自建线索(甲, 京("2026-11-20 10:00"));
    await prisma.project.update({ where: { id: 领的.id }, data: { creatorId: 老板.id } });
    await 领(领的.id, 甲, t);
    expect(await 起链话([领的.id], t)).toBe("请在 今天 11:30 前记录一条有效沟通");
    const 分的 = await 自建线索(乙, 京("2026-11-20 10:00"));
    await prisma.project.update({ where: { id: 分的.id }, data: { creatorId: 老板.id } });
    await 领(分的.id, 老板, t);
    await prisma.projectNodeLog.updateMany({ where: { projectId: 分的.id }, data: { toOwnerId: 乙.id } });
    expect(await 起链话([分的.id], t)).toBeNull();
  });

  it("批量领取：同一刻领到的合成一句（N 个线索项目请在 X 前记录一条有效沟通），一个都没有 = null", async () => {
    const t = 京("2026-11-30 10:00");
    const ids: string[] = [];
    for (let i = 0; i < 2; i++) {
      const r = await 自建线索(甲, 京("2026-11-20 10:00"));
      await prisma.project.update({ where: { id: r.id }, data: { creatorId: 老板.id } });
      await 领(r.id, 甲, t);
      ids.push(r.id);
    }
    expect(await 起链话(ids, t)).toBe("2 个线索项目请在 今天 11:30 前记录一条有效沟通");
    expect(await 起链话([...ids, ids[0]], t)).toBe("2 个线索项目请在 今天 11:30 前记录一条有效沟通");
    expect(await 起链话([], t)).toBeNull();
    expect(await 起链话(["不存在的id"], t)).toBeNull();
  });

  it("开关关着（超时自动转关）不出", async () => {
    const t = 京("2026-11-30 09:00");
    const r = await 自建线索(甲, t);
    await setSetting(规则.超时自动转.key, false);
    invalidateSettingsCache();
    expect(await 起链话([r.id], t)).toBeNull();
  });

  it("提示落在建档向导底栏上面那条（role=status 的 pj-wiz-after）：长句折行不横滚（窄屏 390 / 1024 同一条样式）", () => {
    const css = 读全局样式();
    const 行 = css.split("\n").find((l) => l.startsWith(".pj-wiz-after {")) ?? "";
    expect(行).toContain("overflow-wrap: anywhere");
    expect(行).not.toMatch(/white-space:\s*nowrap/);
  });

  it("撤销条带限时那句：折行不截断（钟点不被吃掉）、不上红色", () => {
    const css = 读全局样式();
    const 行 = css.split("\n").find((l) => l.startsWith('.undo-bar[data-wrap] .undo-t')) ?? "";
    expect(行).toContain("white-space: normal");
    expect(行).not.toContain("danger");
    for (const f of ["src/app/(app)/customers/CustomersView.tsx", "src/app/(app)/customers/[id]/RecordView.tsx", "src/app/(app)/pool/PoolView.tsx"]) {
      const 源 = readFileSync(f, "utf8");
      expect(源, f).toContain("折行: true");
      expect(源, f).toContain("8000");
    }
  });
});

describe("按人停表开着：首步时限内的首页那句（T-1776）", () => {
  // 注入的固定时钟：工作日北京 10:00
  it("关了接收写「停表中，暂不计时」、不给钟点；打开后接着走，关着那段不算", async () => {
    const 建 = new Date(1_700_013_600_000), 分 = (n: number) => new Date(建.getTime() + n * 60_000);
    const { 设停表开关, 存停表设置 } = await import("@/lib/enterprise/stop-clock-settings");
    const { 待回复客户of } = await import("@/lib/enterprise/reply-notice");
    await setSetting(超时转生效key, 分(-60).toISOString());
    await 设停表开关(true, 分(-60));
    const p = await 自建线索(甲, 建);
    const 原 = (await 待回复客户of(甲.id, 分(1)))!.最早;
    expect(原).toMatchObject({ projectId: p.id, 截止于: 分(90).toISOString() });
    await 存停表设置(甲.id, { 接收: false }, 分(5));
    const 停 = (await 待回复客户of(甲.id, 分(10)))!;
    expect(停).toMatchObject({ 条数: 1, 最早: { projectId: p.id, 分配话: "待首步跟进", 截止话: "停表中，暂不计时" } });
    expect(停.最早!.截止于).toBeUndefined();
    expect(await 起链话([p.id], 分(10))).toBeNull();
    await 存停表设置(甲.id, { 接收: true }, 分(25));
    expect((await 待回复客户of(甲.id, 分(26)))!.最早!.截止于).toBe(分(110).toISOString());
  });
});
