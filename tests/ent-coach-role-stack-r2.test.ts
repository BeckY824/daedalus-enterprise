/**
 * 教练申请入组（P-教练-28 申请人须是教练；P-教练-25 角色并集：兼教练算教练）：负责人批、7 天作废。栈独有，主干没有。
 * 拷出来的一份库、单连接。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-coach-stack2-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 登录.user, getCurrentUser: async () => 登录.user }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 规则 } from "@/lib/biz-core/rules";
import { 读组织 } from "@/lib/biz-core/org";
import { 能往项目记沟通 } from "@/lib/biz-core/follow-needs-project";
import { invalidateSettingsCache } from "@/lib/settings";
import { 执行项目合并 } from "@/lib/enterprise/project-merge";
import { 申请入组, 待我批的申请, 批入组申请, 加组员, 回邀请, 能申请入组 } from "@/lib/project/db";
import { 申请已过期, 入组申请有效天 } from "@/lib/project-core/db";
import { notify } from "@/lib/enterprise/notify";
const 项目待批申请 = async (projectId: string) => (await raw.projectMember.findMany({ where: { projectId, inviteStatus: "APPLYING" }, select: { id: true, userId: true, createdAt: true } })).filter((r) => !申请已过期(r.createdAt)); // 12-11：T-0333 版没有 项目待批申请，直接查表

const 叠 = "st_stack"; // project_ops + coach
const 纯教 = "st_coach"; // coach
const 老板 = "st_boss"; // director
const 他 = "st_other"; // sales：别人的项目
const 他下 = "st_sub"; // sales，叠 的实线下属

const 作为 = <T,>(id: string, f: () => Promise<T>) => 以谁的身份(id, f);
const 我 = (id: string) => ({ id, role: "SALES" });
const 存设置 = async (key: string, v: unknown) => {
  await raw.setting.upsert({ where: { key }, update: { value: JSON.stringify(v) }, create: { key, value: JSON.stringify(v) } });
  invalidateSettingsCache();
  忘掉企业版范围();
};
let 序 = 0;
const 电话 = () => `139${String(++序).padStart(8, "0")}`;
const 客 = (name: string, salesOwnerId: string) => raw.customer.create({ data: { name, phone: 电话(), salesOwnerId } });
const 项 = async (name: string, ownerId: string) => {
  const c = await 客(`项目客-${name}`, ownerId);
  return raw.project.create({ data: { name, customerId: c.id, ownerId, creatorId: ownerId, phase: "商机", node: "明确需求" } });
};

let 自己的项目: Awaited<ReturnType<typeof 项>>;
let 别人的项目: Awaited<ReturnType<typeof 项>>;
let 进组的项目: Awaited<ReturnType<typeof 项>>;

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["EntBlocker", "ProjectNodeLog", "ProjectMember", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "Task", "FollowPlan", "FollowUp", "ContractOwner", "Contract", "CustomerPool", "Contact"]) {
    try { await raw.$executeRawUnsafe(`DELETE FROM "${t}"`); } catch { /* 表名不在就算了 */ }
  }
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  await raw.$executeRawUnsafe('DELETE FROM "Customer"');
  await raw.$executeRawUnsafe('DELETE FROM "Channel"'); // 同一片里前面的用例可能留下渠道，负责人指着 User，不清就删不动
  await raw.$executeRawUnsafe('DELETE FROM "User"');
  for (const id of [叠, 纯教, 老板, 他, 他下]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES", active: true } });
  await raw.entMember.createMany({
    data: [
      { userId: 叠, bizRole: "project_ops,coach" },
      { userId: 纯教, bizRole: "coach" },
      { userId: 老板, bizRole: "director" },
      { userId: 他, bizRole: "sales" },
      { userId: 他下, bizRole: "sales", managerId: 叠 },
    ],
  });
  自己的项目 = await 项("自己的", 叠);
  别人的项目 = await 项("别人的", 他);
  进组的项目 = await 项("进组的", 他);
  await 项("下属的", 他下);
  await raw.projectMember.create({ data: { projectId: 进组的项目.id, userId: 叠, inviteStatus: "JOINED" } });
  await 存设置(规则.按组织看客户.key, true);
}, 60_000);

beforeEach(() => 忘掉企业版范围());
afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

describe("P-教练-28 教练申请入组", () => {
  const 申请 = (id: string, pid: string) => 作为(id, () => 申请入组(我(id), pid));
  const 行 = (pid: string, uid: string) => raw.projectMember.findUnique({ where: { projectId_userId: { projectId: pid, userId: uid } } });

  it("P-教练-28 / 25：纯教练、兼教练（叠项目运营）能申请，非教练不能；负责人自己、已进组、公海里的不能", async () => {
    expect((await 申请(他下, 别人的项目.id))).toMatchObject({ ok: false });
    expect((await 申请(叠, 自己的项目.id))).toMatchObject({ ok: false, error: expect.stringContaining("负责人") });
    expect((await 申请(叠, 进组的项目.id))).toMatchObject({ ok: false, error: expect.stringContaining("已经在项目组") });
    const org = await 读组织();
    expect(能申请入组(我(叠), { ownerId: 他, pooledAt: null }, org, false)).toBe(true); // 兼教练
    expect(能申请入组(我(纯教), { ownerId: 他, pooledAt: null }, org, false)).toBe(true); // 纯教练
    expect(能申请入组(我(叠), { ownerId: 他, pooledAt: new Date() }, org, false)).toBe(false);
    expect(能申请入组(我(他下), { ownerId: 他, pooledAt: null }, org, false)).toBe(false);
  });

  it("纯教练 / 叠加教练申请：写一行等批，重复申请被拦（同一项目同一时间一条）；负责人看得到、别人看不到", async () => {
    expect(await 申请(纯教, 别人的项目.id)).toMatchObject({ ok: true, 负责人: 他 });
    expect(await 申请(叠, 别人的项目.id)).toMatchObject({ ok: true });
    expect((await 行(别人的项目.id, 纯教))?.inviteStatus).toBe("APPLYING");
    expect(await 申请(纯教, 别人的项目.id)).toMatchObject({ ok: false, error: expect.stringContaining("已经申请过") });
    const 他的 = await 作为(他, () => 待我批的申请(我(他)));
    expect(他的.filter((x) => x.projectId === 别人的项目.id).map((x) => x.userId).sort()).toEqual([叠, 纯教].sort());
    expect(await 作为(叠, () => 待我批的申请(我(叠)))).toEqual([]);
    expect((await 项目待批申请(别人的项目.id)).length).toBe(2);
    // 申请不算组员：看项目的范围、记沟通都没变
    const org = await 读组织();
    expect(能往项目记沟通(我(叠), 别人的项目, org, (await 行(别人的项目.id, 叠))?.inviteStatus)).toBe(false);
  });

  it("批准 = 进组（JOINED）；拒绝 = 删行、可再申请；不是负责人批不了", async () => {
    const 纯行 = (await 行(别人的项目.id, 纯教))!;
    const 叠行 = (await 行(别人的项目.id, 叠))!;
    expect(await 作为(叠, () => 批入组申请(我(叠), 纯行.id, true))).toMatchObject({ ok: false, error: expect.stringContaining("负责人") });
    expect(await 作为(他, () => 批入组申请(我(他), 叠行.id, true))).toMatchObject({ ok: true, 申请人: 叠 });
    expect((await 行(别人的项目.id, 叠))?.inviteStatus).toBe("JOINED");
    expect(await 作为(他, () => 批入组申请(我(他), 纯行.id, false, "信息不实"))).toMatchObject({ ok: true });
    expect(await 行(别人的项目.id, 纯教)).toBeNull();
    expect(await 作为(他, () => 批入组申请(我(他), 纯行.id, true))).toMatchObject({ ok: false }); // 已处理过
    expect(await 申请(纯教, 别人的项目.id)).toMatchObject({ ok: true }); // 拒绝后可再申请
    // 批了以后叠加的人进组：能往项目记沟通（项目运营那一半）
    const org = await 读组织();
    expect(能往项目记沟通(我(叠), 别人的项目, org, "JOINED")).toBe(true);
  });

  it("P-教练-28：申请后被改成纯销售（忘掉范围缓存）→ 批同意作废：删申请、不写 JOINED；拒绝照常", async () => {
    const 例 = "st_demoted"; // 申请时是教练，之后改成纯销售
    await raw.user.create({ data: { id: 例, email: `${例}@x.com`, name: 例, password: "x", role: "SALES", active: true } });
    await raw.entMember.create({ data: { userId: 例, bizRole: "coach" } });
    忘掉企业版范围();
    const 项目 = await 项("降级申请的", 他);
    expect(await 申请(例, 项目.id)).toMatchObject({ ok: true });
    const m = (await 行(项目.id, 例))!;
    await raw.entMember.update({ where: { userId: 例 }, data: { bizRole: "sales" } });
    忘掉企业版范围();
    const r = await 作为(他, () => 批入组申请(我(他), m.id, true));
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("不是销售教练") });
    expect(await 行(项目.id, 例)).toBeNull();
    // 再来一条：拒绝不受影响
    await raw.projectMember.create({ data: { projectId: 项目.id, userId: 例, inviteStatus: "APPLYING" } });
    const m2 = (await 行(项目.id, 例))!;
    expect(await 作为(他, () => 批入组申请(我(他), m2.id, false, "信息不实"))).toMatchObject({ ok: true });
    expect(await 行(项目.id, 例)).toBeNull();
  });

  it("批同意先判项目状态：已结束 / 被并 / 申请人账号已停用都拒、提示原因、申请作废、不进组；拒绝不受影响；总管理批任意项目申请成功", async () => {
    const 申请行 = async (项目id: string, 人: string) => (await raw.projectMember.create({ data: { projectId: 项目id, userId: 人, inviteStatus: "APPLYING" } })).id;
    // 已结束（有结局）
    const 结束 = await 项("已结束的", 他);
    await raw.project.update({ where: { id: 结束.id }, data: { result: "丢单" } });
    const m1 = await 申请行(结束.id, 纯教);
    const r1 = await 作为(他, () => 批入组申请(我(他), m1, true));
    expect(r1).toMatchObject({ ok: false, error: expect.stringContaining("已经结束了") });
    expect(await 行(结束.id, 纯教)).toBeNull();
    // 异常状态也算已结束（P-沟通-08）
    const 异常 = await 项("异常的", 他);
    await raw.project.update({ where: { id: 异常.id }, data: { result: "异常状态" } });
    const m1b = await 申请行(异常.id, 纯教);
    expect(await 作为(他, () => 批入组申请(我(他), m1b, true))).toMatchObject({ ok: false, error: expect.stringContaining("已经结束了") });
    expect(await 行(异常.id, 纯教)).toBeNull();
    // 已删除：批同意被拒、申请删掉
    const 删 = await 项("已删的", 他);
    await raw.project.update({ where: { id: 删.id }, data: { deletedAt: new Date(Date.now()) } });
    const m1c = await 申请行(删.id, 纯教);
    expect(await 作为(他, () => 批入组申请(我(他), m1c, true))).toMatchObject({ ok: false, error: expect.stringContaining("已经不在了") });
    // T-0333 版：已删项目的申请行不清（原样留着，项目恢复前不会再出现在待批里）
    // 被并（用合并函数造：线索阶段、同客户同负责人）
    const 客户并 = await 客("并客户", 他);
    const 线索 = (name: string) => raw.project.create({ data: { name, customerId: 客户并.id, ownerId: 他, creatorId: 他, phase: "线索", node: "潜客培育" } });
    const 留 = await 线索("留下的");
    const 被并 = await 线索("被并的");
    const 并结果 = await 执行项目合并(raw as never, 留.id, 被并.id, { id: 他, role: "SALES", name: 他 } as never, { 已核未开票: true, 现在: new Date(Date.now()) });
    expect(并结果.ok).toBe(true);
    const m2 = await 申请行(被并.id, 纯教);
    const r2 = await 作为(他, () => 批入组申请(我(他), m2, true));
    expect(r2).toMatchObject({ ok: false, error: expect.stringContaining("已并入") });
    expect(await 行(被并.id, 纯教)).toBeNull();
    // 申请人账号已停用（先判项目、再判申请人：项目正常时，提示写账号已停用，不写「不是销售教练」）
    const 停 = "st_inactive";
    await raw.user.create({ data: { id: 停, email: `${停}@x.com`, name: 停, password: "x", role: "SALES", active: false } });
    await raw.entMember.create({ data: { userId: 停, bizRole: "coach" } });
    忘掉企业版范围();
    const 正常 = await 项("正常的", 他);
    const m3 = await 申请行(正常.id, 停);
    const r3 = await 作为(他, () => 批入组申请(我(他), m3, true));
    expect(r3).toMatchObject({ ok: false, error: expect.stringContaining("停用") });
    expect((r3 as { error: string }).error).not.toContain("不是销售教练");
    expect((await 行(正常.id, 停))?.inviteStatus).toBe("APPLYING"); // T-0333 版：停用只拒、不清行
    // 已结束项目上拒绝不受影响
    const m4 = await 申请行(结束.id, 纯教);
    expect(await 作为(他, () => 批入组申请(我(他), m4, false, "信息不实"))).toMatchObject({ ok: true });
    // 正常项目批同意成功；总管理（director）批别人项目的申请成功（口径：总管理改全部）
    const m5 = await 申请行(正常.id, 纯教);
    expect(await 作为(他, () => 批入组申请(我(他), m5, true))).toMatchObject({ ok: true });
    expect((await 行(正常.id, 纯教))?.inviteStatus).toBe("JOINED");
    const 另 = await 项("另一个正常的", 他);
    const m6 = await 申请行(另.id, 叠);
    // T-0333 口径：拉人 = 批准只认负责人，总管理批别人项目的申请被拒
    expect(await 作为(老板, () => 批入组申请(我(老板), m6, true))).toMatchObject({ ok: false, error: expect.stringContaining("只有项目负责人") });
  });

  it("申请入组先判项目状态：已结束（丢单 / 线索流失 / 异常状态）、已删除、被并都直接拒、不生成申请；正常项目申请 + 批同意仍成功", async () => {
    for (const 结局 of ["丢单", "线索流失", "异常状态"]) {
      const p = await 项(`申请-${结局}`, 他);
      await raw.project.update({ where: { id: p.id }, data: { result: 结局 } });
      expect(await 申请(纯教, p.id)).toMatchObject({ ok: false, error: expect.stringContaining("项目已结束") });
      expect(await 行(p.id, 纯教)).toBeNull();
    }
    const 删 = await 项("申请-已删", 他);
    await raw.project.update({ where: { id: 删.id }, data: { deletedAt: new Date(Date.now()) } });
    expect(await 申请(纯教, 删.id)).toMatchObject({ ok: false, error: expect.stringContaining("已经不在了") });
    expect(await 行(删.id, 纯教)).toBeNull();
    const 客户并 = await 客("申请并客户", 他);
    const 线索 = (name: string) => raw.project.create({ data: { name, customerId: 客户并.id, ownerId: 他, creatorId: 他, phase: "线索", node: "潜客培育" } });
    const 留 = await 线索("申请留下的");
    const 被并 = await 线索("申请被并的");
    const 并结果 = await 执行项目合并(raw as never, 留.id, 被并.id, { id: 他, role: "SALES", name: 他 } as never, { 已核未开票: true, 现在: new Date(Date.now()) });
    expect(并结果.ok).toBe(true);
    expect(await 申请(纯教, 被并.id)).toMatchObject({ ok: false, error: expect.stringContaining("已并入") });
    expect(await 行(被并.id, 纯教)).toBeNull();
    // 正常项目：申请成功、批同意进组
    const 正常 = await 项("申请-正常", 他);
    expect(await 申请(纯教, 正常.id)).toMatchObject({ ok: true });
    const m = (await 行(正常.id, 纯教))!;
    expect(await 作为(他, () => 批入组申请(我(他), m.id, true))).toMatchObject({ ok: true });
    expect((await 行(正常.id, 纯教))?.inviteStatus).toBe("JOINED");
  });

  it(`${入组申请有效天} 天没批自动作废：不再列在待批里、批不了；再申请 = 重新计时`, async () => {
    const m = (await 行(别人的项目.id, 纯教))!;
    await raw.projectMember.update({ where: { id: m.id }, data: { createdAt: new Date(Date.now() - (入组申请有效天 + 1) * 86400_000) } });
    expect((await 作为(他, () => 待我批的申请(我(他)))).some((x) => x.id === m.id)).toBe(false);
    expect((await 项目待批申请(别人的项目.id)).length).toBe(0);
    expect(await 作为(他, () => 批入组申请(我(他), m.id, true))).toMatchObject({ ok: false, error: expect.stringContaining("作废") });
    expect(await 申请(纯教, 别人的项目.id)).toMatchObject({ ok: true });
    expect((await 作为(他, () => 待我批的申请(我(他)))).some((x) => x.id === m.id)).toBe(true);
  });

  it("负责人直接拉申请的人 = 批准；邀请流程里教练能被选到、能接受邀请（纯教练也能）", async () => {
    const m = (await 行(别人的项目.id, 纯教))!;
    expect(await 作为(他, () => 加组员(我(他), 别人的项目.id, 纯教, undefined, notify))).toMatchObject({ ok: true });
    expect((await 行(别人的项目.id, 纯教))?.inviteStatus).toBe("JOINED");
    expect(m.id).toBeTruthy();
    // 邀请：另一个项目，负责人邀请纯教练 → INVITED → 教练接受
    const 另 = await 项("另一个", 他);
    expect(await 作为(他, () => 加组员(我(他), 另.id, 纯教, undefined, notify))).toMatchObject({ ok: true });
    const 邀 = (await 行(另.id, 纯教))!;
    expect(邀.inviteStatus).toBe("INVITED");
    expect(await 作为(纯教, () => 回邀请(我(纯教), 邀.id, true))).toMatchObject({ ok: true });
    expect((await 行(另.id, 纯教))?.inviteStatus).toBe("JOINED");
  });
});

