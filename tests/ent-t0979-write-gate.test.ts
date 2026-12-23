/** T-0979 写库总闸：批量改、批量删的条件里套着空的「或」会被 Prisma 丢掉、变成不限，拦下不写；读只记一条日志。数据都是编的 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@/generated/prisma";
import { defaultClient as raw, prisma } from "@/lib/prisma";
import { 去掉已删, 看已删, 看待确认 } from "@/lib/enterprise/soft-delete-core";
import { resetDb } from "./reset";

type W = Prisma.CustomerWhereInput;
const 甲: W = { name: "编造甲" };
const 话 = "空的「或」";
let 日志: ReturnType<typeof vi.spyOn>;
beforeEach(async () => {
  await resetDb();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  日志 = vi.spyOn(console, "warn").mockImplementation(() => {});
  await raw.user.create({ data: { id: "t0979_u", name: "编造人", email: "t0979@example.invalid", password: "x", role: "SALES", title: "" } });
  for (const n of ["甲", "乙", "丙"]) await raw.customer.create({ data: { name: `编造${n}`, phone: "", salesOwnerId: "t0979_u" } });
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });
const 改过 = () => raw.customer.count({ where: { remark: "改了" } });
const data = { remark: "改了" };

const 该拦: [string, W][] = [
  ["AND 数组里", { AND: [甲, { OR: [] }] }],
  ["AND 给对象", { AND: { OR: [] } }],
  ["套两层", { AND: [{ AND: [{ OR: [] }] }] }],
  ["段里还带别的条件", { AND: [{ ...甲, OR: [] }] }],
  ["OR 里", { OR: [甲, { OR: [] }] }],
  ["NOT 里", { NOT: { OR: [] } }],
  ["关联里再套 AND", { projects: { some: { AND: [{ OR: [] }] } } }],
];
const 不拦: [string, W, number][] = [
  ["顶层空或", { OR: [] }, 0],
  ["顶层空或带别的条件", { ...甲, OR: [] }, 0],
  ["关联里直接放", { projects: { some: { OR: [] } } }, 0],
  ["AND 里的关联直接放", { AND: [{ projects: { some: { OR: [] } } }] }, 0],
  ["空名单", { AND: [{ id: { in: [] } }] }, 0],
  ["或里有东西", { AND: [{ OR: [甲] }] }, 1],
];

describe("写库总闸", () => {
  it.each(该拦)("%s：批量改、批量删都抛错，一行不动", async (_名, where) => {
    await expect(prisma.customer.updateMany({ where, data })).rejects.toThrow(话);
    await expect(prisma.customer.updateManyAndReturn({ where, data })).rejects.toThrow(话);
    await expect(prisma.customer.deleteMany({ where })).rejects.toThrow(话);
    expect([await 改过(), await raw.customer.count()]).toEqual([0, 3]);
  });

  it.each(不拦)("%s：不拦，改到的行数对", async (_名, where, n) => {
    expect((await prisma.customer.updateMany({ where, data })).count).toBe(n);
    expect(await 改过()).toBe(n);
  });

  it("交互式事务里的 tx 也经过，整个事务退回", async () => {
    await expect(prisma.$transaction(async (tx) => {
      await tx.customer.updateMany({ where: 甲, data });
      await tx.customer.updateMany({ where: { AND: [{ OR: [] }] }, data });
    })).rejects.toThrow(话);
    expect(await 改过()).toBe(0);
  });

  it("看已删、看待确认 里（彻底删除走这里）同样拦", async () => {
    for (const 包 of [看已删, 看待确认]) {
      await expect(包(() => prisma.customer.deleteMany({ where: { AND: [{ OR: [] }] } }))).rejects.toThrow(话);
      await expect(包(() => prisma.project.deleteMany({ where: { AND: [{ OR: [] }] } }))).rejects.toThrow(话);
    }
    expect(await raw.customer.count()).toBe(3);
  });

  it("读：不抛、结果不变，只记一条日志，日志里没有条件的值", async () => {
    expect(await prisma.customer.count({ where: { AND: [甲, { OR: [] }, { OR: [] }] } })).toBe(1);
    expect(日志).toHaveBeenCalledTimes(1);
    const 句 = String(日志.mock.calls[0]);
    expect(句).toContain("Customer.count");
    expect(句).not.toContain("编造甲");
    await prisma.customer.count({ where: { OR: [] } });
    expect(日志).toHaveBeenCalledTimes(1);
  });

  it("名单很长时不逐个看里面的值", () => {
    let 看 = 0;
    const 名单 = new Proxy(Array.from({ length: 5000 }, (_, i) => `x${i}`), { get: (t, k, r) => { 看++; return Reflect.get(t, k, r); } });
    去掉已删("Customer", "updateMany", { where: { AND: [{ id: { in: 名单 } }] }, data });
    expect(看).toBe(0);
  });
});
