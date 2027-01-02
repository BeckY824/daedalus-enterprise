/** 停付费（T-1906）：装配口给底座的写动作也要拒，只读的照旧。数据编造 */
import { afterAll, beforeAll, expect, it, vi } from "vitest";
vi.hoisted(() => { process.env.CRM_ENTERPRISE = "1"; process.env.CRM_PACKS_PAUSED = "财务"; });
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/project/contract-ocr-switch", () => ({ 合同识别开着: () => true }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => null }));
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 以谁的身份 } from "@/lib/biz-core/visibility";
import { 停用话 } from "@/lib/packs-off";
import { 项目动作口, 项目动作口of } from "@/packs/project-actions";
import { 设置口 } from "@/packs/settings-server";
import { 看板口 } from "@/packs/board-steps";
import { POST as 认合同 } from "@/app/api/contract/ocr/route";

const 停 = (v: string) => void (process.env.CRM_PACKS_PAUSED = v);
const 现在 = new Date(1_700_000_000_000);
let 我: { id: string; name: string; role: string }, 项: string;
const 拒 = { ok: false, error: 停用话("财务") };
const 看项目 = () => prisma.project.findUnique({ where: { id: 项 } });

beforeAll(async () => {
  停(""); await resetDb();
  const u = await prisma.user.create({ data: { email: "zz@x", name: "编的管理", title: "", role: "ADMIN", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "director", line: null, deptId: null } });
  我 = { id: u.id, name: u.name, role: u.role };
  const c = await prisma.customer.create({ data: { name: "编的客户", phone: "", salesOwnerId: u.id } as never });
  项 = (await prisma.project.create({ data: { name: "编的项目", customerId: c.id, ownerId: u.id, creatorId: u.id, phase: "订单" } as never })).id;
});
afterAll(async () => { 停(""); await resetDb(); await prisma.$disconnect(); });

const 动作们: [string, () => Promise<unknown>][] = [
  ["勾已开票", () => 项目动作口.勾已开票(我 as never, 项, true)],
  ["标提成已线下结清", () => 项目动作口.标提成已线下结清(我 as never, 项, true)],
  ["填结算", () => 项目动作口.填结算(我 as never, 项, { 结算金额: 100, 币种: "CNY", 看到的: { 结算金额: null } } as never)],
  ["确认结算", () => 项目动作口.确认结算(我 as never, 项, { 结算金额: 100, 币种: "CNY", 底价: null })],
  ["撤销确认结算", () => 项目动作口.撤销确认结算(我 as never, 项, "编的原因", 现在.getTime())],
  ["改已开票金额", () => 项目动作口.改已开票金额(我 as never, 项, 50, { 已开票金额: null, 结算金额: null }, "编的原因")],
  ["判待判定提成", () => 项目动作口.判待判定提成(我 as never, 项, "线下")],
  ["删回款", () => 项目动作口.删回款("没有")],
  ["存项目底价", () => 项目动作口.存项目底价(项, 100)],
];

it.each(动作们)("停付时%s回停用话，项目不变", async (_名, 做) => {
  停("财务");
  const 前 = await 看项目();
  expect(await 以谁的身份(我.id, 做)).toEqual(拒);
  expect(await 看项目()).toEqual(前);
});

it("停付时只读的照旧", async () => {
  停("财务");
  expect(项目动作口.清看到的({ 结算金额: 1, 币种: "CNY", 底价: null })).toMatchObject({ 结算金额: 1 });
});

it("没装财务：原话不变", async () => {
  expect(await 项目动作口of(() => false).勾已开票(我 as never, 项, true)).toEqual({ ok: false, error: "没有开通财务" });
});

it("续费后能写", async () => {
  停("");
  expect(await 以谁的身份(我.id, () => 项目动作口.勾已开票(我 as never, 项, true))).toMatchObject({ ok: true });
  expect((await 看项目())?.invoiced).toBe(true);
});

it("停付财务时不记启用时间，续费后照记", async () => {
  停("财务");
  const 前 = await prisma.setting.count();
  await 设置口.记启用时间(现在);
  expect(await prisma.setting.count()).toBe(前);
  停("");
  await 设置口.记启用时间(现在);
  expect(await prisma.setting.count()).toBe(前 + 1);
});

it("停付看板时项目复盘卡回停用话", async () => {
  停("看板");
  expect(await 看板口.生成项目复盘卡(项, 我.id)).toEqual({ ok: false, error: 停用话("看板") });
});

it("停付财务时合同识别当没有这个接口；续费后照常走到认人", async () => {
  const 请 = () => 认合同(new Request(`http://x/api/contract/ocr?projectId=${项}`, { method: "POST", body: "x" }));
  停("财务");
  expect((await 请()).status).toBe(404);
  停("");
  expect((await 请()).status).toBe(401);
});
