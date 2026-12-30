// T-1572：提成固定以后改了分配，告诉份额变了的人和财务；没固定的不发；发不出不影响存上
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 固定实际提成 } from "@/packs/finance/lib/commission-db";
import { 存提成分配 } from "@/packs/finance/ui/projects/commission-actions";

vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(1_949_767_200_000);
const mocks = vi.hoisted(() => ({ user: { id: "", name: "甲", email: "a@t", role: "SALES" } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getSessionUser: async () => mocks.user }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const 财 = "cac5a486e2a309fe20889da44"; // 写死的财务之一（开票列表财务）
let 老板 = "", 原 = "", 新 = "", 员 = "", 项目id = "";
const 当 = (id: string) => { mocks.user = { id, name: "x", email: "x@t", role: id === 老板 ? "ADMIN" : "SALES" }; };
const 固定 = () => prisma.$transaction((tx) => 固定实际提成(tx, 项目id, new Date()));
const 收到 = (userId: string) => prisma.entNotice.findMany({ where: { userId, dedupeKey: { startsWith: "commission-split:" } }, orderBy: { dedupeKey: "asc" } });
const 改 = (分: Record<string, number>) => { vi.setSystemTime(Date.now() + 60_000); return 存提成分配(项目id, 分); };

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
  当(原);
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("提成固定以后改分配", () => {
  it("组员收到自己那份从多少到多少，财务一条，改的人自己不收", async () => {
    expect(await 固定()).toBe(true);
    expect(await 改({ [员]: 50 })).toMatchObject({ ok: true, 变了: true });
    const 们 = await 收到(员);
    expect(们.length).toBe(1);
    expect(们[0].body).toMatch(/从 .*2,000.* 变成 .*4,000/);
    expect(们[0].link).toContain("card=project-commission-fold");
    expect((await 收到(财)).map((n) => n.title)).toEqual(["项目「一期」提成已固定，又改了分配"]);
    expect(await 收到(原)).toEqual([]);
  });
  it("去掉组员写变成 0；来回改几次就告诉几次；改成一样的不发", async () => {
    await 固定();
    await 改({}); await 改({ [员]: 25 }); await 改({}); await 改({});
    const 们 = await 收到(员);
    expect(们.length).toBe(3);
    expect(们[0].body).toMatch(/2,000.* 变成 [^\d]*0/);
  });
  it("退了组的也告诉本人，不带打不开的链接；停用的不发、也不改发给上级", async () => {
    await 固定();
    await prisma.projectMember.deleteMany({ where: { projectId: 项目id } });
    await 改({ [员]: 10 });
    expect((await 收到(员)).map((n) => n.link)).toEqual([null]);
    await prisma.project.update({ where: { id: 项目id }, data: { name: " " } });
    await 改({ [员]: 15 });
    expect((await 收到(员))[1].title).toBe("项目「未命名项目」改了提成分配");
    await prisma.user.update({ where: { id: 员 }, data: { active: false } });
    await 改({ [员]: 20 });
    expect((await 收到(员)).length).toBe(2);
  });
  it("负责人换过、总管理改：告诉固定时那位，不告诉新负责人", async () => {
    await 固定();
    await prisma.project.update({ where: { id: 项目id }, data: { ownerId: 新 } });
    当(老板);
    expect(await 改({ [员]: 50 })).toMatchObject({ ok: true });
    expect((await 收到(原))[0].body).toMatch(/从 .*6,000.* 变成 .*4,000/);
    expect(await 收到(新)).toEqual([]);
  });
  it("没固定、已线下结清的不发", async () => {
    await 改({ [员]: 30 });
    await 固定();
    await prisma.project.update({ where: { id: 项目id }, data: { commissionOfflineSettledAt: new Date() } });
    await 改({ [员]: 40 });
    expect([await 收到(员), await 收到(财)]).toEqual([[], []]);
  });
  it("通知写不进去，分配照样存上", async () => {
    await 固定();
    await prisma.$executeRawUnsafe(`CREATE TRIGGER t1572_boom BEFORE INSERT ON "EntNotice" BEGIN SELECT RAISE(ABORT, 'boom'); END`);
    try { expect(await 改({ [员]: 50 })).toMatchObject({ ok: true, 变了: true }); } finally { await prisma.$executeRawUnsafe(`DROP TRIGGER t1572_boom`); }
    expect((await prisma.entCommissionSplit.findFirstOrThrow({ where: { projectId: 项目id, userId: 员 } })).percent).toBe(50);
  });
});
