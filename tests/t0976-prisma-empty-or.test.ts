/**
 * T-0976：本库 Prisma 版本对空的 OR / AND 各查出什么（记下事实，升级 Prisma 后变了这里会红）。
 * 库里固定 3 位编造客户、各挂 1 个项目；值 = 查到几位。
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { writeFileSync } from "node:fs";
import { afterAll, beforeEach, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";

type W = Prisma.CustomerWhereInput;
const 甲: W = { name: "编造甲" };
beforeEach(async () => {
  await resetDb();
  await prisma.user.create({ data: { id: "t0976_u", name: "编造人", email: "t0976@example.invalid", password: "x", role: "SALES", title: "" } });
  for (const n of ["甲", "乙", "丙"]) {
    const c = await prisma.customer.create({ data: { name: `编造${n}`, phone: "", salesOwnerId: "t0976_u" } });
    await prisma.project.create({ data: { name: `编造${n}项目`, customerId: c.id, ownerId: "t0976_u", creatorId: "t0976_u", phase: "线索", node: "潜客培育" } });
  }
});
afterAll(() => prisma.$disconnect());

const 查法: [string, W, number][] = [
  ["{OR:[]}", { OR: [] }, 0],
  ["{AND:[]}", { AND: [] }, 3],
  ["{NOT:[]}", { NOT: [] }, 3],
  ["{甲, OR:[]}", { ...甲, OR: [] }, 0],
  ["{NOT:{OR:[]}}", { NOT: { OR: [] } }, 3],
  ["{NOT:{AND:[]}}", { NOT: { AND: [] } }, 3],
  ["{NOT:{}}", { NOT: {} }, 3],
  ["{AND:[{OR:[]}]}", { AND: [{ OR: [] }] }, 3],
  ["{AND:[甲,{OR:[]}]}", { AND: [甲, { OR: [] }] }, 1],
  ["{AND:[甲,{甲,OR:[]}]}", { AND: [甲, { ...甲, OR: [] }] }, 1],
  ["{AND:{OR:[]}}", { AND: { OR: [] } }, 3],
  ["{AND:[{AND:[{OR:[]}]}]}", { AND: [{ AND: [{ OR: [] }] }] }, 3],
  ["{OR:[{OR:[]}]}", { OR: [{ OR: [] }] }, 0],
  ["{OR:[甲,{OR:[]}]}", { OR: [甲, { OR: [] }] }, 1],
  ["{OR:[甲,{}]}", { OR: [甲, {}] }, 1],
  ["{OR:[{}]}", { OR: [{}] }, 0],
  ["{OR:[甲,{AND:[]}]}", { OR: [甲, { AND: [] }] }, 1],
  ["{OR:[甲,{name:undefined}]}", { OR: [甲, { name: undefined }] }, 1],
  ["{projects:{some:{OR:[]}}}", { projects: { some: { OR: [] } } }, 0],
  ["{projects:{none:{OR:[]}}}", { projects: { none: { OR: [] } } }, 3],
  ["{projects:{every:{OR:[]}}}", { projects: { every: { OR: [] } } }, 0],
  ["{projects:{some:{AND:[{OR:[]}]}}}", { projects: { some: { AND: [{ OR: [] }] } } }, 3],
  ["{salesOwner:{is:{OR:[]}}}", { salesOwner: { is: { OR: [] } } }, 0],
  ["{salesOwner:{is:{AND:[{OR:[]}]}}}", { salesOwner: { is: { AND: [{ OR: [] }] } } }, 3],
  ["{id:{in:[]}}", { id: { in: [] } }, 0],
  ["{AND:[甲,{id:{in:[]}}]}", { AND: [甲, { id: { in: [] } }] }, 0],
];
it("查：各种空写法查到几位", async () => {
  const 实: string[] = [];
  for (const [名, where, 该] of 查法) {
    const n = await prisma.customer.count({ where });
    实.push(`${名}\t${n}`);
    expect.soft(n, 名).toBe(该);
  }
  if (process.env.T0976_OUT) writeFileSync(process.env.T0976_OUT, 实.join("\n"));
});
it("写：updateMany / deleteMany 带空的或，会动到几行", async () => {
  const 改 = async (where: W) => (await prisma.customer.updateMany({ where, data: { remark: "编造" } })).count;
  expect.soft(await 改({ OR: [] }), "改 顶层").toBe(0);
  expect.soft(await 改({ AND: [{ OR: [] }] }), "改 套 AND").toBe(3);
  expect.soft((await prisma.project.deleteMany({ where: { OR: [] } })).count, "删 顶层").toBe(0);
  expect.soft((await prisma.project.deleteMany({ where: { AND: [{ OR: [] }] } })).count, "删 套 AND").toBe(3);
});
