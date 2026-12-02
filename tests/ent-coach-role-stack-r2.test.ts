/**
 * 教练叠加第 2 阶段（12-03）：A 号码出口按记录（进组算）、看板 / 复盘选人取并集、别人客户下不能写；B 教练申请入组（负责人批、7 天作废）。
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

import { prisma as db, defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 读组织 } from "@/lib/enterprise/org";
import {
  能看全部, 能看项目, 只读角色, 是教练, 是教练叠加, 能当负责人, 不能当负责人话, 能新建和领取, 能领公海, 能编辑项目, 能转让项目, 能改客户,
} from "@/lib/enterprise/permissions";
import { 号码脱敏器 } from "@/lib/enterprise/phone-mask";
import { 角色组合问题, 是只读角色们 } from "@/lib/sync/dept-policy";
import { 设成员 } from "@/app/(app)/settings/org-actions";
import { 业务角色选项 } from "@/app/(app)/settings/BizRoleSelect";
import { 能往项目记沟通 } from "@/lib/project/follow-needs-project";
import { invalidateSettingsCache } from "@/lib/settings";
import { 复盘负责人of, 看板范围of } from "@/lib/project/board-member";
import { 同事的客户, 虚线只读的 } from "@/lib/team-scope";
import { 客户事项挡 } from "@/lib/enterprise/follow-perm";
import { 绑负责人 } from "@/lib/enterprise/phone-mask";
import { 申请入组, 待我批的申请, 批入组申请, 加组员, 回邀请, 项目待批申请, 能申请入组, 入组申请有效天 } from "@/lib/project/db";

const 叠 = "st_stack"; // project_ops + coach
const 纯教 = "st_coach"; // coach
const 老板 = "st_boss"; // director
const 他 = "st_other"; // sales：别人的项目
const 他下 = "st_sub"; // sales，叠 的实线下属

const 作为 = <T,>(id: string, f: () => Promise<T>) => 以谁的身份(id, f);
const 我 = (id: string) => ({ id, role: "SALES" });
const 排 = (a: string[]) => [...a].sort();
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

describe("存角色 / 设置页", () => {
  it("纯判定：项目运营 + 教练没有问题；只读管理员兼销售照拦", () => {
    for (const r of ["sales", "sales_mgr", "channel_ops", "marketing_mgr", "project_ops"]) expect(角色组合问题(["coach", r])).toBeNull();
    expect(角色组合问题(["admin", "sales"])).toBe("只读管理员不兼其他业务角色");
    expect(是只读角色们(["coach", "project_ops"])).toBe(false);
    expect(是只读角色们(["coach"])).toBe(true);
    expect(是只读角色们(["coach", "admin"])).toBe(true);
  });

  it("服务端 设成员 存得进；设置页下拉不灰、说明写取并集", async () => {
    登录.user = { ...登录.user, id: 老板, name: 老板, role: "SALES" };
    const r = await 设成员(他, { bizRole: ["project_ops", "coach"] });
    expect(r.ok).toBe(true);
    expect((await raw.entMember.findUniqueOrThrow({ where: { userId: 他 } })).bizRole).toMatch(/coach/);
    await raw.entMember.update({ where: { userId: 他 }, data: { bizRole: "sales" } });
    忘掉企业版范围();
    const 教 = new Map(业务角色选项(["coach"], true).map((o) => [o.value, o]));
    for (const k of ["sales", "sales_mgr", "channel_ops", "marketing_mgr", "project_ops"] as const) expect(教.get(k)?.disabled).toBe(false);
    expect(教.get("coach")?.说明).toMatch(/取并集/);
  });
});

describe("看：并集", () => {
  it("叠加的人看全部（项目、客户都是）；他本人别的角色那一半不变", async () => {
    const org = await 读组织();
    expect(能看全部(我(叠), org)).toBe(true);
    expect(是教练叠加(我(叠), org)).toBe(true);
    const 项目名 = (await 作为(叠, () => db.project.findMany())).map((p) => p.name);
    expect(排(项目名)).toEqual(排(["自己的", "别人的", "进组的", "下属的"]));
    expect((await 作为(叠, () => db.customer.findMany())).length).toBe(4);
    for (const p of await raw.project.findMany()) expect(能看项目(我(叠), p, org)).toBe(true);
    // 没带教练的销售照旧只看自己的
    expect((await 作为(他, () => db.project.findMany())).map((p) => p.name).sort()).toEqual(排(["别人的", "进组的"]));
  });
});

describe("写：不因教练被只读拦，也不因教练多得权限", () => {
  it("不是只读；自己负责的项目能写、能转让名下；别人没进组的项目只读", async () => {
    const org = await 读组织();
    const me = 我(叠);
    expect(只读角色(me, org)).toBe(false);
    expect(能编辑项目(me, 自己的项目, org)).toBe(true);
    expect(能编辑项目(me, 别人的项目, org)).toBe(false);
    expect(能转让项目(me, 别人的项目, org)).toBe(false);
    expect(能改客户(me, { salesOwnerId: 他, 在公海: false }, org)).toBe(false);
  });

  it("数据层：自己负责的项目改得动；别人的项目改不动（改了 0 行或报只读）", async () => {
    登录.user = { ...登录.user, id: 叠 };
    const 自己 = await 作为(叠, () => db.project.updateMany({ where: { id: 自己的项目.id }, data: { remark: "叠加改" } }));
    expect(自己.count).toBe(1);
    const 别人 = await 作为(叠, () => db.project.updateMany({ where: { id: 别人的项目.id }, data: { remark: "不该改" } })).catch(() => ({ count: 0 }));
    expect(别人.count).toBe(0);
    expect((await raw.project.findUniqueOrThrow({ where: { id: 别人的项目.id } })).remark).not.toBe("不该改");
    await expect(作为(叠, () => db.customer.update({ where: { id: 别人的项目.customerId }, data: { name: "不该改" } }))).rejects.toThrow();
  });

  it("进组的项目：像项目运营一样能记沟通；别人没进组的不能", async () => {
    const org = await 读组织();
    const me = 我(叠);
    expect(能往项目记沟通(me, { ...进组的项目, awaitAssignAt: null }, org, "JOINED")).toBe(true);
    expect(能往项目记沟通(me, { ...别人的项目, awaitAssignAt: null }, org, null)).toBe(false);
  });

  it("能当负责人、能进接手人 / 分配下拉、新建；只剩教练的不行（P-教练-03/04）", async () => {
    const org = await 读组织();
    expect(能当负责人(org, 叠)).toBe(true);
    expect(不能当负责人话(org, 叠)).toBeNull();
    expect(能新建和领取(我(叠), org)).toBe(true);
    expect(能领公海(我(叠), org)).toBe(false); // 项目运营本来就不领公海：按别的角色
    expect(能当负责人(org, 纯教)).toBe(false);
    expect(是教练(我(纯教), org)).toBe(true);
    expect(是教练叠加(我(纯教), org)).toBe(false);
    expect(只读角色(我(纯教), org)).toBe(true);
  });
});


const 号码 = "13912345678";

describe("A1 号码出口：按记录（负责人、进组）", () => {
  it("叠加的人：别的角色看得到的（自己 / 下属的、进了组的客户）不打码；别人的、没带记录的打码；绑负责人的下游照旧调", async () => {
    await 存设置(规则.字段权限.key, false);
    const 号 = await 号码脱敏器(叠);
    expect(号(号码, { 负责人: 叠 })).toBe(号码);
    expect(号(号码, { 负责人: 他下 })).toBe(号码);
    expect(号(号码, { 负责人: 他 })).not.toBe(号码);
    const 进组客户 = 进组的项目.customerId;
    expect(号(号码, { 负责人: 他, 客户: 进组客户 })).toBe(号码); // 进了他项目组的客户：项目组员本来就看得到
    expect(号(号码, { 负责人: 他, 客户: 别人的项目.customerId })).not.toBe(号码);
    expect(绑负责人(号, 叠)(号码)).toBe(号码);
    expect(绑负责人(号, 他, 别人的项目.customerId)(号码)).not.toBe(号码);
    // 只剩教练：全打码，带不带记录一样
    const 纯 = await 号码脱敏器(纯教);
    expect(纯(号码, { 负责人: 纯教, 客户: 进组客户 })).not.toBe(号码);
    // 不是教练的人不受影响
    expect((await 号码脱敏器(他))(号码, { 负责人: 叠 })).toBe(号码);
  });
});

describe("A2 看板 / 复盘选人：叠加的人取并集（至少和纯教练一样大）", () => {
  it("纯教练 = 全部人；叠加 = 也是全部人（原来只剩别的角色那一圈）；别的销售不变", async () => {
    const org = await 读组织();
    expect(复盘负责人of(org, 纯教)).toBeNull();
    expect(复盘负责人of(org, 叠)).toBeNull();
    const 他的 = 复盘负责人of(org, 他);
    expect(排(他的 ?? [])).toEqual([他]);
    const 范围 = 看板范围of(org, null, 叠);
    expect(范围.全看).toBe(true);
    expect(范围.可选).toEqual(expect.arrayContaining([叠, 他, 他下, 纯教, 老板]));
    expect(看板范围of(org, null, 他).全看).toBe(false);
  });
});

describe("A3 别人的客户下不能写：叠加的人看得到全部，但不比别的角色多写", () => {
  it("同事的客户 / 虚线只读的：别人的 = 只读，自己的、进组不算；客户事项挡拦别人的客户", async () => {
    await 作为(叠, async () => {
      expect(await 同事的客户(raw, 别人的项目.customerId)).toBe(true);
      expect(await 同事的客户(raw, 自己的项目.customerId)).toBe(false);
      expect(await 虚线只读的(raw, [别人的项目.customerId, 自己的项目.customerId])).toEqual([别人的项目.customerId]);
    });
    const 挡 = await 作为(叠, () => 客户事项挡(我(叠), 别人的项目.customerId));
    expect(挡).toBeTruthy();
    expect(await 作为(叠, () => 客户事项挡(我(叠), 自己的项目.customerId))).toBeNull();
    // 纯教练照旧拦
    expect(await 作为(纯教, () => 客户事项挡(我(纯教), 自己的项目.customerId))).toBeTruthy();
  });

  it("数据层：叠加的人往别人客户下建待办 / 联系人，走 action 的 客户事项挡 被拦；记沟通要进组（能往项目记沟通）", async () => {
    const org = await 读组织();
    expect(能往项目记沟通(我(叠), 别人的项目, org, null)).toBe(false);
    expect(能往项目记沟通(我(叠), 别人的项目, org, "INVITED")).toBe(false);
    expect(能往项目记沟通(我(叠), 进组的项目, org, "JOINED")).toBe(true);
  });
});

describe("B 教练申请入组", () => {
  const 申请 = (id: string, pid: string) => 作为(id, () => 申请入组(我(id), pid));
  const 行 = (pid: string, uid: string) => raw.projectMember.findUnique({ where: { projectId_userId: { projectId: pid, userId: uid } } });

  it("只有教练能申请；负责人自己、已进组、公海里的不能", async () => {
    expect((await 申请(他下, 别人的项目.id))).toMatchObject({ ok: false });
    expect((await 申请(叠, 自己的项目.id))).toMatchObject({ ok: false, error: expect.stringContaining("负责人") });
    expect((await 申请(叠, 进组的项目.id))).toMatchObject({ ok: false, error: expect.stringContaining("已经在项目组") });
    const org = await 读组织();
    expect(能申请入组(我(叠), { ownerId: 他, pooledAt: null }, org, false)).toBe(true);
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
    expect(await 作为(他, () => 批入组申请(我(他), 纯行.id, false))).toMatchObject({ ok: true });
    expect(await 行(别人的项目.id, 纯教)).toBeNull();
    expect(await 作为(他, () => 批入组申请(我(他), 纯行.id, true))).toMatchObject({ ok: false }); // 已处理过
    expect(await 申请(纯教, 别人的项目.id)).toMatchObject({ ok: true }); // 拒绝后可再申请
    // 批了以后叠加的人进组：能往项目记沟通（项目运营那一半）
    const org = await 读组织();
    expect(能往项目记沟通(我(叠), 别人的项目, org, "JOINED")).toBe(true);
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
    expect(await 作为(他, () => 加组员(我(他), 别人的项目.id, 纯教))).toMatchObject({ ok: true });
    expect((await 行(别人的项目.id, 纯教))?.inviteStatus).toBe("JOINED");
    expect(m.id).toBeTruthy();
    // 邀请：另一个项目，负责人邀请纯教练 → INVITED → 教练接受
    const 另 = await 项("另一个", 他);
    expect(await 作为(他, () => 加组员(我(他), 另.id, 纯教))).toMatchObject({ ok: true });
    const 邀 = (await 行(另.id, 纯教))!;
    expect(邀.inviteStatus).toBe("INVITED");
    expect(await 作为(纯教, () => 回邀请(我(纯教), 邀.id, true))).toMatchObject({ ok: true });
    expect((await 行(另.id, 纯教))?.inviteStatus).toBe("JOINED");
  });
});

