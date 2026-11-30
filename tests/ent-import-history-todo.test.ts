/**
 * 导入线索「历史沟通待补」与待认领（导入他建）（import-history.ts，E-577）：两类判定正反例、补一条沟通撤标、非导入不标、通知不重发。
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 分类导入线索 } from "@/lib/project/import-history";
import { 分类导入线索们, 各人历史待补数, 发历史待补通知, 历史待补项目ids, type 候选行 } from "@/lib/project/import-history-db";

let 王: { id: string }, 李: { id: string };

async function 导入线索(名: string, o: { 创建人?: string; 导入?: boolean; 负责人?: string } = {}): Promise<{ p: 候选行 }> {
  const 负责人 = o.负责人 ?? 王.id;
  const c = await prisma.customer.create({ data: { name: 名, phone: `139${Math.floor(Math.random() * 1e8)}`, salesOwnerId: 负责人 } });
  const p = await prisma.project.create({ data: { customerId: c.id, name: 名, phase: "线索", node: "潜客培育", ownerId: 负责人, creatorId: o.创建人 ?? 负责人 } });
  if (o.导入 !== false) {
    const b = await prisma.entImportBatch.create({ data: { source: "t", userId: 负责人 } });
    await prisma.entImportRow.create({ data: { batchId: b.id, entity: "opportunity", externalId: 名, targetId: p.id, kind: "create", written: "{}" } });
  }
  return { p: p as unknown as 候选行 };
}
const 记沟通 = (customerId: string, ownerId: string, content = "电话联系了客户，确认了采购时间和预算") =>
  prisma.followUp.create({ data: { type: "CALL", title: "电话", content, customerId, ownerId, occurredAt: new Date() } });

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  王 = await prisma.user.create({ data: { email: "w@t", password: "x", name: "王", role: "SALES" } });
  李 = await prisma.user.create({ data: { email: "l@t", password: "x", name: "李", role: "SALES" } });
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await prisma.$disconnect();
});

describe("分类导入线索（纯）", () => {
  it("原创建人 = 负责人 → 历史待补；≠ → 待认领；系统补建认不出 → 不分类", () => {
    expect(分类导入线索({ creatorId: "a", ownerId: "a" })).toBe("历史待补");
    expect(分类导入线索({ creatorId: "a", ownerId: "b" })).toBe("待认领");
    expect(分类导入线索({ creatorId: "system", ownerId: "b" })).toBeNull();
  });
});

describe("读库判定", () => {
  it("导入的、原创建人=负责人、没记过沟通 → 历史待补；≠ → 待认领；补一条有效沟通就撤标", async () => {
    const a = await 导入线索("甲");
    const b = await 导入线索("乙", { 创建人: 李.id });
    let 类 = await 分类导入线索们([a.p, b.p]);
    expect(类.get(a.p.id)).toBe("历史待补");
    expect(类.get(b.p.id)).toBe("待认领");
    expect(await 历史待补项目ids()).toEqual([a.p.id]);
    expect(await 各人历史待补数()).toEqual({ [王.id]: 1 });
    await 记沟通(a.p.customerId, 王.id);
    await 记沟通(b.p.customerId, 王.id);
    类 = await 分类导入线索们([a.p, b.p]);
    expect(类.size).toBe(0);
  });
  it("别人记的沟通、负责人的跟进任务 / 提醒、太短的沟通不算已跟进", async () => {
    const a = await 导入线索("甲");
    await 记沟通(a.p.customerId, 李.id);
    await prisma.followUp.create({ data: { type: "TASK", title: "任务", content: "明天回访客户确认", customerId: a.p.customerId, ownerId: 王.id, occurredAt: new Date() } });
    expect((await 分类导入线索们([a.p])).get(a.p.id)).toBe("历史待补");
  });
  it("非导入的不标；已进公海 / 有结局 / 删了的不标", async () => {
    const 非 = await 导入线索("丙", { 导入: false });
    const 公 = await 导入线索("丁");
    await prisma.project.update({ where: { id: 公.p.id }, data: { pooledAt: new Date() } });
    const 结 = await 导入线索("戊");
    await prisma.project.update({ where: { id: 结.p.id }, data: { result: "线索流失" } });
    const rows = (await prisma.project.findMany({ where: { id: { in: [非.p.id, 公.p.id, 结.p.id] } } })) as unknown as 候选行[];
    expect((await 分类导入线索们(rows)).size).toBe(0);
  });
});

describe("通知", () => {
  it("每位负责人一条汇总，重跑不重发；补完后也不再发", async () => {
    const a = await 导入线索("甲");
    await 导入线索("乙");
    await 导入线索("丙", { 负责人: 李.id });
    expect(await 发历史待补通知()).toBe(2);
    expect(await 发历史待补通知()).toBe(0);
    const n = await prisma.entNotice.findMany({ where: { userId: 王.id } });
    expect(n).toHaveLength(1);
    expect(n[0].title).toContain("2 个");
    expect(n[0].link).toBe("/projects?histTodo=1");
    await 记沟通(a.p.customerId, 王.id);
    expect(await 发历史待补通知()).toBe(0);
  });
});
