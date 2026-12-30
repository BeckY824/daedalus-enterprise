// T-1750（Even E-1745）：组员停用后没固定的提成归零、归项目负责人；已固定的不变；市场成员照旧
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 读组织 } from "@/lib/enterprise/org";
import { invalidateSettingsCache } from "@/lib/settings";
import { 固定实际提成, 存提成分配, 读项目提成 } from "@/lib/project/commission-db";
import { 停用分拣 } from "@/lib/offboard-db";

// 固定时钟（某个周三北京 10:00；只假 Date）
vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(1_949_767_200_000);

let 老板 = "", 长 = "", 员 = "", 运 = "", 项目id = "";
const 卡 = async () => {
  const p = await prisma.project.findUniqueOrThrow({ where: { id: 项目id } });
  const 在组 = (await prisma.projectMember.findMany({ where: { projectId: 项目id, inviteStatus: "JOINED" } })).map((m) => m.userId);
  return 读项目提成({ id: 老板, name: "x", email: "x@t", role: "ADMIN" }, p, 在组, await 读组织(), (id) => id, prisma);
};
const 份 = async () => Object.fromEntries((await 卡())!.每人.map((x) => [x.userId, x.金额]));
const 固定 = () => prisma.$transaction((tx) => 固定实际提成(tx, 项目id, new Date(Date.now() - 3_600_000)));
const 停 = (id: string, active = false) => prisma.user.update({ where: { id }, data: { active } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const 建 = async (name: string, role = "SALES") => (await prisma.user.create({ data: { email: name, name, title: "", role, password: "x" } })).id;
  老板 = await 建("老板", "ADMIN"); 长 = await 建("长"); 员 = await 建("员"); 运 = await 建("运");
  await prisma.entMember.createMany({ data: [{ userId: 老板, bizRole: "director" }, { userId: 长, bizRole: "sales" }, { userId: 员, bizRole: "sales" }, { userId: 运, bizRole: "channel_ops" }] });
  const c = await prisma.customer.create({ data: { name: "客户", phone: "13800000001", salesOwnerId: 长 } });
  项目id = (await prisma.project.create({ data: { name: "一期", customerId: c.id, ownerId: 长, creatorId: 长, phase: "订单", node: "首款支付", amount: 120000 } })).id;
  await prisma.projectMember.createMany({ data: [员, 运].map((userId) => ({ projectId: 项目id, userId, inviteStatus: "JOINED" })) });
  await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 100000 } });
  await prisma.entCommissionSplit.createMany({ data: [{ projectId: 项目id, userId: 员, percent: 25, setById: 长 }, { projectId: 项目id, userId: 运, percent: 10, setById: 长 }] });
});
afterEach(() => vi.unstubAllEnvs());

describe("T-1750 离职组员的提成", () => {
  it("停用后：预估归零归负责人，市场成员照旧；复职后没固定的单按原比例回来", async () => {
    expect(await 份()).toEqual({ [长]: 5200, [员]: 2000, [运]: 800 });
    await 停(员); await 停(运);
    expect(await 份()).toEqual({ [长]: 7200, [运]: 800 });
    expect((await 卡())!.组员.map((x) => x.userId)).toEqual([运]);
    await 停(员, true);
    expect(await 份()).toEqual({ [长]: 5200, [员]: 2000, [运]: 800 });
  });
  it("停用后才固定：快照里没有 TA；之后复职也不补回", async () => {
    await 停(员);
    expect(await 固定()).toBe(true);
    await 停(员, true);
    expect(await 份()).toEqual({ [长]: 7200, [运]: 800 });
  });
  it("停用前已固定的不变", async () => {
    expect(await 固定()).toBe(true);
    await 停(员);
    expect(await 份()).toEqual({ [长]: 5200, [员]: 2000, [运]: 800 });
  });
  it("改分配时不能分给离职组员", async () => {
    await 停(员);
    const r = await 存提成分配({ id: 长, name: "长", email: "长", role: "SALES" }, 项目id, { [员]: 30 });
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("没离职") });
  });
  it("兼做销售的市场成员算组员，停用也归零", async () => {
    await prisma.entMember.update({ where: { userId: 运 }, data: { bizRole: "channel_ops,sales" } });
    await 停(运);
    expect(await 份()).toEqual({ [长]: 6000, [员]: 2000 });
  });
  it("老单已固定、没存快照：停用后数不变", async () => {
    expect(await 固定()).toBe(true);
    await prisma.entCommission.update({ where: { projectId: 项目id }, data: { fixedShares: null } });
    await 停(员);
    expect(await 份()).toEqual({ [长]: 5200, [员]: 2000, [运]: 800 });
  });
  it("离职交接清单不带出 TA 只是组员的项目", async () => {
    expect((await 停用分拣(prisma, 员, "转交", true)).项目).toEqual([]);
  });
});
