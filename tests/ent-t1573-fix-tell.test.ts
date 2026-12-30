// T-1573：总管理更正已固定的提成总额后，告诉金额变了的人和财务；改成一样的不发；发不出不影响更正
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 固定实际提成 } from "@/packs/finance/lib/commission-db";
import { 更正实际提成 } from "@/packs/finance/ui/projects/commission-actions";

vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(1_949_767_200_000);
const mocks = vi.hoisted(() => ({ user: { id: "", name: "甲", email: "a@t", role: "SALES" } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getSessionUser: async () => mocks.user }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const 财 = "cac5a486e2a309fe20889da44"; // 写死的财务之一（开票列表财务）
let 老板 = "", 原 = "", 新 = "", 员 = "", 项目id = "";
const 固定 = () => prisma.$transaction((tx) => 固定实际提成(tx, 项目id, new Date()));
const 收到 = (userId: string) => prisma.entNotice.findMany({ where: { userId, dedupeKey: { startsWith: "commission-fix:" } }, orderBy: { dedupeKey: "asc" } });
const 更正 = (金额: number) => { vi.setSystemTime(Date.now() + 60_000); return 更正实际提成(项目id, 金额, "编造原因甲"); };
/** 固定出来的合计是 8000，组员占 25% */

beforeEach(async () => {
  await resetDb();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("business", { projectMode: true });
  const 建 = async (name: string, role = "SALES", id?: string) => (await prisma.user.create({ data: { ...(id ? { id } : {}), email: name, name, title: "", role, password: "x" } })).id;
  老板 = await 建("老板", "ADMIN"); 原 = await 建("原"); 新 = await 建("新"); 员 = await 建("员"); await 建("财", "SALES", 财);
  await prisma.entMember.createMany({ data: [{ userId: 老板, bizRole: "director" }, { userId: 原, bizRole: "sales" }, { userId: 新, bizRole: "sales" }, { userId: 员, bizRole: "sales" }, { userId: 财, bizRole: "admin" }] });
  await prisma.setting.create({ data: { key: "enterprise.invoice_markers", value: JSON.stringify([财]) } });
  invalidateSettingsCache();
  const c = await prisma.customer.create({ data: { name: "编造公司", phone: "13900000001", salesOwnerId: 原 } });
  项目id = (await prisma.project.create({ data: { name: "一期", customerId: c.id, ownerId: 原, creatorId: 原, phase: "订单", node: "首款支付", amount: 120000 } })).id;
  await prisma.projectMember.create({ data: { projectId: 项目id, userId: 员, inviteStatus: "JOINED" } });
  await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 100000 } });
  await prisma.entCommissionSplit.create({ data: { projectId: 项目id, userId: 员, percent: 25, setById: 原 } });
  mocks.user = { id: 老板, name: "x", email: "x@t", role: "ADMIN" };
  expect(await 固定()).toBe(true);
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("更正已固定的提成", () => {
  it("组员、负责人各收一条自己那份从多少到多少，不带原因；财务一条，操作人不收", async () => {
    expect(await 更正(10000)).toEqual({ ok: true, 变了: true });
    const 们 = await 收到(员);
    expect(们.map((n) => n.title)).toEqual(["项目「一期」更正了提成"]);
    expect(们[0].body).toMatch(/^你的提成从 [^\d]*2,000[^\d]* 变成 [^\d]*2,500[^\d]*。$/);
    expect(们[0].link).toContain("card=project-commission-fold");
    expect((await 收到(原))[0].body).toMatch(/6,000.* 变成 .*7,500/);
    const 财们 = await 收到(财);
    expect(财们.map((n) => n.title)).toEqual(["项目「一期」更正了已固定的提成，请核对"]);
    expect(JSON.stringify([...们, ...财们])).not.toContain("编造原因甲");
    expect(await 收到(老板)).toEqual([]);
  });
  it("改成 0 写变成 0；来回改每次都发；改成一样的不发", async () => {
    await 更正(0); await 更正(8000); await 更正(8000);
    const 们 = await 收到(员);
    expect(们.length).toBe(2);
    expect(们[0].body).toMatch(/2,000.* 变成 [^\d]*0[^\d]*$/);
    expect((await 收到(财)).length).toBe(2);
  });
  it("没有快照的老单现算；负责人换过告诉固定时那位", async () => {
    await prisma.entCommission.update({ where: { projectId: 项目id }, data: { fixedShares: null } });
    await prisma.project.update({ where: { id: 项目id }, data: { ownerId: 新 } });
    await 更正(10000);
    expect((await 收到(员))[0].body).toMatch(/2,000.* 变成 .*2,500/);
    expect((await 收到(原))[0].body).toMatch(/6,000.* 变成 .*7,500/);
    expect(await 收到(新)).toEqual([]);
  });
  it("又是组员又是财务只收一条", async () => {
    await prisma.entCommission.update({ where: { projectId: 项目id }, data: { fixedShares: null } });
    await prisma.projectMember.create({ data: { projectId: 项目id, userId: 财, inviteStatus: "JOINED" } });
    await prisma.entCommissionSplit.create({ data: { projectId: 项目id, userId: 财, percent: 25, setById: 原 } });
    await 更正(10000);
    expect((await 收到(财)).map((n) => n.title)).toEqual(["项目「一期」更正了提成"]);
  });
  it("通知写不进去，更正照样成功", async () => {
    await prisma.$executeRawUnsafe(`CREATE TRIGGER t1573_boom BEFORE INSERT ON "EntNotice" BEGIN SELECT RAISE(ABORT, 'boom'); END`);
    try { expect(await 更正(10000)).toEqual({ ok: true, 变了: true }); } finally { await prisma.$executeRawUnsafe(`DROP TRIGGER t1573_boom`); }
    expect((await prisma.entCommission.findUniqueOrThrow({ where: { projectId: 项目id } })).fixedTotal).toBe(10000);
  });
});
