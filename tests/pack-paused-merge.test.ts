/** 停财务、停教练时合并客户、合并项目照常做完，停用包的行跟着走，撤回也回得去（T-1813 审二必改 1）。数据编造。 */
import { readFileSync, readdirSync } from "node:fs";
import { afterAll, beforeEach, expect, it, vi } from "vitest";
vi.hoisted(() => { process.env.CRM_PACKS_PAUSED = "财务,教练"; process.env.CRM_ENTERPRISE = "1"; });
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
import { defaultClient as raw, prisma } from "@/lib/prisma";
import { setSetting } from "@/lib/settings";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 执行合并, 撤回合并 } from "@/lib/enterprise/customer-merge";
import { 执行项目合并, 撤回项目合并 } from "@/lib/enterprise/project-merge";
import { resetDb } from "./reset";

const 停 = (v: string) => void (process.env.CRM_PACKS_PAUSED = v);
let 乙 = { id: "", name: "乙", role: "SALES" };
beforeEach(async () => {
  停(""); await resetDb();
  const u = await raw.user.create({ data: { email: "yi@example.test", name: "乙", title: "", role: "SALES", password: "x" } });
  乙 = { id: u.id, name: u.name, role: "SALES" };
  await raw.entMember.create({ data: { userId: u.id, bizRole: "sales" } });
  await setSetting("business", { projectMode: true });
});
afterAll(async () => { await 等通知推完(); 停(""); });
const 造客 = async (name: string) => (await raw.customer.create({ data: { name, phone: "", salesOwnerId: 乙.id } })).id;
const 造项 = async (name: string, customerId: string) => (await raw.project.create({ data: { name, customerId, ownerId: 乙.id, creatorId: 乙.id } })).id;

for (const 态 of ["", "财务"]) it(`${态 ? "停财务" : "没停"}：合并带开票资料的客户，再撤回`, async () => {
  const [a, b] = [await 造客("编造甲"), await 造客("编造乙")];
  const 行 = await raw.entCustomerBilling.create({ data: { customerId: b, kind: "抬头", name: "编造抬头" } });
  停(态);
  const r = await 执行合并(prisma, a, b, 乙, { 已核对: true });
  expect(r).toMatchObject({ ok: true });
  expect((await raw.entCustomerBilling.findUniqueOrThrow({ where: { id: 行.id } })).customerId).toBe(a);
  expect(await 撤回合并(prisma, (r as { mergeId: string }).mergeId, 乙)).toMatchObject({ ok: true });
  expect((await raw.entCustomerBilling.findUniqueOrThrow({ where: { id: 行.id } })).customerId).toBe(b);
});

for (const 态 of ["", "教练"]) it(`${态 ? "停教练" : "没停"}：合并带教练主题的项目，再撤回`, async () => {
  const c = await 造客("编造丙");
  const [a, b] = [await 造项("编造项甲", c), await 造项("编造项乙", c)];
  const 题 = await raw.entCoachTopic.create({ data: { projectId: b, node: "潜客培育", title: "编的", body: "编的", authorId: 乙.id } });
  停(态);
  const r = await 执行项目合并(prisma, a, b, 乙, { 已核未开票: true });
  expect(r).toMatchObject({ ok: true });
  expect((await raw.entCoachTopic.findUniqueOrThrow({ where: { id: 题.id } })).projectId).toBe(a);
  expect(await 撤回项目合并(prisma, (r as { mergeId: string }).mergeId, 乙)).toMatchObject({ ok: true });
  expect((await raw.entCoachTopic.findUniqueOrThrow({ where: { id: 题.id } })).projectId).toBe(b);
});

it("守卫：按表名取表只在 merge-table.ts，合并代码不自己拼", () => {
  const 自拼 = ["src/lib/enterprise/", "src/lib/biz-core/"].flatMap((目录) => readdirSync(目录).filter((f) => /merge.*\.ts$/.test(f) && f !== "merge-table.ts" && /as unknown as Record<string, [^>]*表>\)\[/.test(readFileSync(目录 + f, "utf8"))));
  expect(自拼).toEqual([]);
});
