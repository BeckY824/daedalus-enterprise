/**
 * T-0641：项目在公海 / 不在公海 统一条件与老手写 { pooledAt: null } / { pooledAt: { not: null } } 对同一造数结果集相同。
 * 数据全是编的；入池时间用固定毫秒数，不依赖真实今天。
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 项目不在公海, 项目在公海 } from "@/lib/project-core/pool-cond";

afterAll(() => prisma.$disconnect());
beforeEach(resetDb);

describe("项目公海条件与手写等价", () => {
  it("同一造数下结果集相同，并能与其它键并用", async () => {
    const u = await prisma.user.create({ data: { name: "甲", email: "pc@x.test", password: "x", role: "SALES" } as never });
    const c = await prisma.customer.create({ data: { name: "客户甲", phone: "", salesOwnerId: u.id } });
    const 造 = (name: string, extra: object) => prisma.project.create({ data: { name, customerId: c.id, ownerId: u.id, creatorId: u.id, ...extra } as never });
    const 在 = await 造("在公海", { pooledAt: new Date(1_000_000_000_000) });
    const 不在 = await 造("不在公海", {});
    const 结了不在 = await 造("结了不在", { result: "赢" });
    const ids = async (where: object) => (await prisma.project.findMany({ where, select: { id: true } })).map((r) => r.id).sort();
    expect(await ids(项目在公海)).toEqual(await ids({ pooledAt: { not: null } }));
    expect(await ids(项目不在公海)).toEqual(await ids({ pooledAt: null }));
    expect(await ids(项目在公海)).toEqual([在.id]);
    expect(await ids(项目不在公海)).toEqual([不在.id, 结了不在.id].sort());
    expect(await ids({ ...项目不在公海, result: null })).toEqual(await ids({ result: null, pooledAt: null }));
    expect(await ids({ AND: [项目不在公海, { result: null }] })).toEqual([不在.id]);
  });
});
