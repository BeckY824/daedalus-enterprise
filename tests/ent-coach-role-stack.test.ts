/**
 * 销售教练叠加其他业务角色（12-03，客户 12-02「单人多选权限、叠加」）：项目运营 + 教练 = 看全部、写按项目运营原规则、
 * 只因教练才看得到的记录电话打码 / 提成不给；只剩教练时行为不变（见 ent-coach-role.test.ts）。拷出来的一份库、单连接。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-coach-stack-"));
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
import { 字段权限of } from "@/lib/enterprise/field-perm";
import { 角色组合问题, 是只读角色们 } from "@/lib/sync/dept-policy";
import { 发起身份of, 能发主题 } from "@/lib/enterprise/coach-topic";
import { 设成员 } from "@/app/(app)/settings/org-actions";
import { 业务角色选项 } from "@/app/(app)/settings/BizRoleSelect";
import { 能往项目记沟通 } from "@/lib/project/follow-needs-project";
import { invalidateSettingsCache } from "@/lib/settings";
import { 能看提成 } from "@/lib/project/commission-db";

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
let 下属的项目: Awaited<ReturnType<typeof 项>>;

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
  下属的项目 = await 项("下属的", 他下);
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

describe("电话、提成：只因教练才看得到的记录照教练规则", () => {
  it("电话：他自己 / 下属负责的不打码；别人的、没带记录的打码", async () => {
    await 存设置(规则.字段权限.key, false);
    登录.user = { ...登录.user, id: 叠 };
    const 号 = await 号码脱敏器(叠);
    expect(号("13912345678", { 负责人: 叠 })).toBe("13912345678");
    expect(号("13912345678", { 负责人: 他下 })).toBe("13912345678");
    expect(号("13912345678", { 负责人: 他 })).not.toBe("13912345678");
    expect(号("13912345678")).not.toBe("13912345678");
    expect(["13912345678"].map(号 as (p: string) => string)[0]).not.toBe("13912345678"); // map 的下标不当记录
    // 规则开着：级别按别的角色（项目运营默认能看）
    await 存设置(规则.字段权限.key, true);
    expect((await 字段权限of(叠))("电话")).not.toBe("藏");
    expect((await 号码脱敏器(叠))("13912345678", { 负责人: 叠 })).toBe("13912345678");
    // 只剩教练：不管哪条记录都打码，和原来一样
    expect((await 号码脱敏器(纯教))("13912345678", { 负责人: 叠 })).not.toBe("13912345678");
    expect((await 字段权限of(纯教))("电话")).toBe("藏");
    await 存设置(规则.字段权限.key, false);
  });

  it("提成：自己负责、进组的看得到；别人的不给；只剩教练一律不给", async () => {
    const org = await 读组织();
    expect(能看提成(我(叠), 自己的项目, new Set(), org)).toBe(true);
    expect(能看提成(我(叠), 进组的项目, new Set([叠]), org)).toBe(true);
    expect(能看提成(我(叠), 别人的项目, new Set(), org)).toBe(false);
    expect(能看提成(我(叠), 下属的项目, new Set(), org)).toBe(true); // 实线上级：别的角色本来就看得到
    expect(能看提成(我(纯教), 自己的项目, new Set(), org)).toBe(false);
  });
});

describe("教练主题：照教练规则", () => {
  it("看得到的别人的项目都能发；自己负责的不发（主题是给负责人的）", async () => {
    const org = await 读组织();
    expect(发起身份of(我(叠), 别人的项目, org)).toBe("销售教练");
    expect(发起身份of(我(叠), 进组的项目, org)).toBe("销售教练");
    expect(发起身份of(我(叠), 自己的项目, org)).toBeNull();
    expect(能发主题(我(叠), 别人的项目, org)).toBe(true);
    expect(发起身份of(我(纯教), 别人的项目, org)).toBe("销售教练");
  });
});
