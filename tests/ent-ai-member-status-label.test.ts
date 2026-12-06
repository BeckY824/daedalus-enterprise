/**
 * AI 查「项目成员」表的「邀请状态」列：待批的入组申请（APPLYING）显示成「申请中」，不露内部值（审查 7）。
 * 别的状态（JOINED / INVITED）照旧原样。
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

describe("query_records 项目成员：邀请状态的显示", () => {
  let 王: { id: string; name: string };
  let 项目id: string;
  beforeEach(async () => {
    await resetDb();
    王 = await prisma.user.create({ data: { email: "w@t", password: "x", name: "王", role: "ADMIN" } });
    const 甲 = await prisma.user.create({ data: { email: "a@t", password: "x", name: "甲", role: "SALES" } });
    const 乙 = await prisma.user.create({ data: { email: "b@t", password: "x", name: "乙", role: "SALES" } });
    const 客户 = await prisma.customer.create({ data: { name: "甲公司", phone: "13900000001", salesOwnerId: 王.id } });
    const p = await prisma.project.create({ data: { customerId: 客户.id, name: "项目一", phase: "线索", ownerId: 王.id, creatorId: 王.id } });
    项目id = p.id;
    await prisma.projectMember.create({ data: { projectId: p.id, userId: 甲.id, inviteStatus: "APPLYING" } });
    await prisma.projectMember.create({ data: { projectId: p.id, userId: 乙.id, inviteStatus: "JOINED" } });
  });
  afterAll(async () => { await prisma.$disconnect(); });

  it("APPLYING 显示「申请中」，JOINED 原样", async () => {
    const r = await TOOLS.find((t) => t.name === "query_records")!.run({ 表: "项目成员", 条件: [], 取: 20 }, { userId: 王.id, userName: 王.name, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [] } as never);
    const 结果 = (r.data as { 结果: { 邀请状态: string }[] }).结果.map((x) => x.邀请状态).sort();
    expect(项目id).toBeTruthy();
    expect(结果).toEqual(["JOINED", "申请中"].sort());
  });
});
