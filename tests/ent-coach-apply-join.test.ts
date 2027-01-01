/**
 * 教练申请入项目组（B2-14，E-720 / E-721）：教练申请、负责人批、7 天作废、批后按组员算。
 * 拷出来的一份库、单连接；时钟用 vi.setSystemTime 注入，期望按输入时刻算。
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
const 视图 = vi.hoisted(() => ({ 切换中: false }));
vi.mock("@/lib/biz-core/view-as", async (原) => ({ ...(await 原<object>()), 正在切换视图: async () => 视图.切换中 }));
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
import { 种消息, 读了 } from "./helpers/notice-wiring";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 规则 } from "@/lib/biz-core/rules";
import { 读组织 } from "@/lib/biz-core/org";
import { 能看项目, 有教练身份 } from "@/lib/biz-core/permissions";
import { 能往项目记沟通 } from "@/lib/biz-core/follow-needs-project";
import { invalidateSettingsCache } from "@/lib/settings";
import { 申请入组, 待我批的申请, 批入组申请, 加组员, 能申请入组 } from "@/lib/project/db";
import { 入组申请有效天 } from "@/lib/project-core/db";
import { 申请入项目组, 批项目入组申请, 加项目组员 } from "@/actions/project-member-actions";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { notify } from "@/lib/enterprise/notify";

const 叠 = "ap_stack"; // project_ops + coach
const 纯教 = "ap_coach"; // coach
const 老板 = "ap_boss"; // director
const 他 = "ap_other"; // sales：别人的项目负责人
const 别销售 = "ap_peer"; // sales，不是负责人

const 纯教登 = { id: 纯教, name: 纯教, email: `${纯教}@x.com`, role: "SALES", title: "", avatar: null };
const 作为 = <T,>(id: string, f: () => Promise<T>) => 以谁的身份(id, f);
const 我 = (id: string) => ({ id, role: "SALES" });
const 存设置 = async (key: string, v: unknown) => {
  await raw.setting.upsert({ where: { key }, update: { value: JSON.stringify(v) }, create: { key, value: JSON.stringify(v) } });
  invalidateSettingsCache();
  忘掉企业版范围();
};
const 天 = 86_400_000;
/** 固定注入的时钟：起点取跑的时刻，其余都按它加减算，不写死日历日期 */
const 起点 = Date.now();
const 拨到 = (毫秒: number) => vi.setSystemTime(new Date(起点 + 毫秒));
const 登 = (id: string) => { 登录.user = { id, name: id, email: `${id}@x.com`, role: "SALES", title: "", avatar: null }; };
let 序 = 0;
const 电话 = () => `139${String(++序).padStart(8, "0")}`;
const 项 = async (name: string, ownerId: string) => {
  const c = await raw.customer.create({ data: { name: `项目客-${name}`, phone: 电话(), salesOwnerId: ownerId } });
  return raw.project.create({ data: { name, customerId: c.id, ownerId, creatorId: ownerId, phase: "商机", node: "明确需求" } });
};
const 行 = (pid: string, uid: string) => raw.projectMember.findUnique({ where: { projectId_userId: { projectId: pid, userId: uid } } });

type 项目 = Awaited<ReturnType<typeof 项>>;
let 自己的项目: 项目;
let 别人的项目: 项目;
let 进组的项目: 项目;
let 公海项目: 项目;

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  vi.useFakeTimers({ toFake: ["Date"] });
  拨到(0);
  for (const t of ["EntNotice", "EntBlocker", "ProjectNodeLog", "ProjectMember", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "Task", "FollowPlan", "FollowUp", "ContractOwner", "Contract", "OpportunityClose", "OpportunityMoney", "QuoteLine", "Quote", "Opportunity", "CustomerPool", "CustomerClaim", "CustomerCreator", "CustomerExtra", "CustomerOwnerLog", "EntCustomerClock", "EntCustomerLink", "EntCustomerResearch", "EntCustomerStateLog", "Contact", "UnassignedContact", "Lead"]) {
    try { await raw.$executeRawUnsafe(`DELETE FROM "${t}"`); } catch { /* 表名不在就算了 */ }
  }
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  await raw.$executeRawUnsafe('DELETE FROM "Customer"');
  await raw.$executeRawUnsafe('DELETE FROM "Channel"'); // 共用 test.db 里别的用例留下的 Channel 外键指向 User
  await raw.$executeRawUnsafe('DELETE FROM "User"');
  for (const id of [叠, 纯教, 老板, 他, 别销售]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES", active: true } });
  await raw.entMember.createMany({
    data: [
      { userId: 叠, bizRole: "project_ops,coach" },
      { userId: 纯教, bizRole: "coach" },
      { userId: 老板, bizRole: "director" },
      { userId: 他, bizRole: "sales" },
      { userId: 别销售, bizRole: "sales" },
    ],
  });
  自己的项目 = await 项("自己的", 叠);
  别人的项目 = await 项("别人的", 他);
  进组的项目 = await 项("进组的", 他);
  公海项目 = await 项("公海的", 他);
  await raw.project.update({ where: { id: 公海项目.id }, data: { pooledAt: new Date() } });
  await raw.projectMember.create({ data: { projectId: 进组的项目.id, userId: 叠, inviteStatus: "JOINED" } });
  await 存设置(规则.按组织看客户.key, true);
}, 60_000);

beforeEach(() => { 拨到(0); 忘掉企业版范围(); });
afterAll(async () => {
  vi.useRealTimers();
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

describe("教练申请入组", () => {
  const 申请 = (id: string, pid: string) => 作为(id, () => 申请入组(我(id), pid));

  it("能申请：纯教练、兼教练都行，写一行等批，负责人收到、别人没有", async () => {
    expect(await 申请(纯教, 别人的项目.id)).toMatchObject({ ok: true, 负责人: 他, 申请于: 起点 });
    expect(await 申请(叠, 别人的项目.id)).toMatchObject({ ok: true });
    expect((await 行(别人的项目.id, 纯教))?.inviteStatus).toBe("APPLYING");
    const 他的 = await 作为(他, () => 待我批的申请(我(他)));
    expect(他的.filter((x) => x.projectId === 别人的项目.id).map((x) => x.userId).sort()).toEqual([叠, 纯教].sort());
    expect(await 作为(别销售, () => 待我批的申请(我(别销售)))).toEqual([]);
    // 申请不算组员：不能往项目记沟通
    expect(能往项目记沟通(我(纯教), 别人的项目, await 读组织(), "APPLYING")).toBe(false);
  });

  it("非教练不能：销售、总管理、负责人自己，服务端拒、按钮判定也是否", async () => {
    expect(await 申请(别销售, 别人的项目.id)).toMatchObject({ ok: false, error: expect.stringContaining("只有销售教练") });
    expect(await 申请(老板, 别人的项目.id)).toMatchObject({ ok: false });
    expect(await 申请(叠, 自己的项目.id)).toMatchObject({ ok: false, error: expect.stringContaining("负责人") });
    const org = await 读组织();
    expect(有教练身份(我(别销售), org)).toBe(false);
    expect(能申请入组(我(别销售), { ownerId: 他, pooledAt: null }, org, false)).toBe(false);
    expect(能申请入组(我(老板), { ownerId: 他, pooledAt: null }, org, false)).toBe(false);
    expect(能申请入组(我(纯教), { ownerId: 他, pooledAt: null }, org, false)).toBe(true);
    expect(await 行(别人的项目.id, 别销售)).toBeNull();
  });

  it("已在组不能；公海里的不能", async () => {
    expect(await 申请(叠, 进组的项目.id)).toMatchObject({ ok: false, error: expect.stringContaining("已经在项目组") });
    expect(await 申请(纯教, 公海项目.id)).toMatchObject({ ok: false, error: expect.stringContaining("公海") });
    expect(能申请入组(我(叠), { ownerId: 他, pooledAt: null }, await 读组织(), true)).toBe(false);
  });

  it("已结束的项目不能申请（合并后被并项目结束为重复线索），按钮判定也是否；进行中的照旧", async () => {
    const 已结束 = await 项("已结束的", 他);
    await raw.project.update({ where: { id: 已结束.id }, data: { result: "重复线索" } });
    expect(await 申请(纯教, 已结束.id)).toMatchObject({ ok: false, error: "这个项目已结束，不能申请入组" });
    expect(await 行(已结束.id, 纯教)).toBeNull();
    const org = await 读组织();
    expect(能申请入组(我(纯教), { ownerId: 他, pooledAt: null, result: "重复线索" }, org, false)).toBe(false);
    expect(能申请入组(我(纯教), { ownerId: 他, pooledAt: null, result: null }, org, false)).toBe(true);
  });

  it("重复申请不能（有没作废的待批申请时）", async () => {
    expect(await 申请(纯教, 别人的项目.id)).toMatchObject({ ok: false, error: expect.stringContaining("已经申请过") });
  });

  it("负责人能批，别人（含兼教练的、别的销售、总管理）批不了；批准 = 进组，拒绝 = 结束可再申请", async () => {
    const 纯行 = (await 行(别人的项目.id, 纯教))!;
    const 叠行 = (await 行(别人的项目.id, 叠))!;
    for (const 谁 of [叠, 别销售, 老板]) {
      expect(await 作为(谁, () => 批入组申请(我(谁), 纯行.id, true))).toMatchObject({ ok: false, error: expect.stringContaining("负责人") });
    }
    expect((await 行(别人的项目.id, 纯教))?.inviteStatus).toBe("APPLYING");
    expect(await 作为(他, () => 批入组申请(我(他), 叠行.id, true))).toMatchObject({ ok: true, 申请人: 叠 });
    expect((await 行(别人的项目.id, 叠))?.inviteStatus).toBe("JOINED");
    expect(await 作为(他, () => 批入组申请(我(他), 纯行.id, false, "信息不实"))).toMatchObject({ ok: true });
    expect(await 行(别人的项目.id, 纯教)).toBeNull();
    expect(await 作为(他, () => 批入组申请(我(他), 纯行.id, true))).toMatchObject({ ok: false }); // 已处理过
    expect(await 申请(纯教, 别人的项目.id)).toMatchObject({ ok: true }); // 拒绝后可再申请
  });

  it("同意后按组员算：看得到、能往项目记沟通（项目运营那一半）", async () => {
    const org = await 读组织();
    const p = { ...别人的项目, 已加入: [叠] };
    expect(能看项目(我(叠), p, org)).toBe(true);
    expect(能往项目记沟通(我(叠), 别人的项目, org, (await 行(别人的项目.id, 叠))?.inviteStatus)).toBe(true);
    expect(能往项目记沟通(我(纯教), 别人的项目, org, "JOINED")).toBe(false); // 纯教练仍是只读，进组不给写
  });

  it(`过期不能批、能再申请：按申请时刻 + ${入组申请有效天} 天判，边界按输入算`, async () => {
    const m = (await 行(别人的项目.id, 纯教))!;
    const 申请时刻 = m.createdAt.getTime();
    const 期 = 入组申请有效天 * 天;
    拨到(申请时刻 - 起点 + 期); // 刚好满 7 天：还算有效
    expect((await 作为(他, () => 待我批的申请(我(他)))).some((x) => x.id === m.id)).toBe(true);
    拨到(申请时刻 - 起点 + 期 + 1); // 超过 7 天 1 毫秒：作废
    expect((await 作为(他, () => 待我批的申请(我(他)))).some((x) => x.id === m.id)).toBe(false);
    expect(await 作为(他, () => 批入组申请(我(他), m.id, true))).toMatchObject({ ok: false, error: expect.stringContaining("作废") });
    expect((await 行(别人的项目.id, 纯教))?.inviteStatus).toBe("APPLYING"); // 没进组
    const 再 = await 申请(纯教, 别人的项目.id);
    expect(再).toMatchObject({ ok: true, 申请于: 申请时刻 + 期 + 1 }); // 再申请 = 重新计时
    expect((await 作为(他, () => 待我批的申请(我(他)))).some((x) => x.id === m.id)).toBe(true);
  });

  it("批的时候再核：申请人已不是教练就批不了；公海里的批不了", async () => {
    const m = (await 行(别人的项目.id, 纯教))!;
    await raw.entMember.update({ where: { userId: 纯教 }, data: { bizRole: "sales" } });
    忘掉企业版范围();
    expect(await 作为(他, () => 批入组申请(我(他), m.id, true))).toMatchObject({ ok: false, error: expect.stringContaining("不是销售教练") });
    expect((await 行(别人的项目.id, 纯教))?.inviteStatus).not.toBe("JOINED");
    await raw.entMember.update({ where: { userId: 纯教 }, data: { bizRole: "coach" } });
    忘掉企业版范围();
  });

  it("负责人直接拉申请的人 = 批准", async () => {
    await 申请(纯教, 别人的项目.id).catch(() => null);
    if (!(await 行(别人的项目.id, 纯教))) expect(await 申请(纯教, 别人的项目.id)).toMatchObject({ ok: true });
    expect(await 作为(他, () => 加组员(我(他), 别人的项目.id, 纯教, undefined, notify))).toMatchObject({ ok: true });
    expect((await 行(别人的项目.id, 纯教))?.inviteStatus).toBe("JOINED");
  });
});

describe("action 入口与通知", () => {
  it("申请：教练点申请 → 负责人收一条；批完 → 申请人收一条；重复调用不重发；作废后再申请是新一条", async () => {
    const p = await 项("通知用", 他);
    登(纯教);
    expect(await 申请入项目组(p.id)).toMatchObject({ ok: true });
    登(别销售);
    expect(await 申请入项目组(p.id)).toMatchObject({ ok: false });
    await 等通知推完();
    const 收 = (uid: string) => raw.entNotice.findMany({ where: { userId: uid, link: { contains: p.id } }, orderBy: { createdAt: "asc" } });
    expect((await 收(他)).length).toBe(1);
    const m = (await 行(p.id, 纯教))!;
    登(他);
    // 消息联动：批完只标这位申请人在本项目的申请
    const 键 = [`apply:${p.id}:${纯教}:联动`, `apply:别的项目:${纯教}:联动`];
    await 种消息(他, ...键);
    expect(await 批项目入组申请(m.id, true)).toMatchObject({ ok: true });
    expect(await 读了(...键)).toEqual([true, false]);
    await 等通知推完();
    expect((await 收(纯教)).map((n) => n.title).join("|")).toContain("通过了");
    expect((await 收(纯教)).length).toBe(1);
    expect(await 批项目入组申请(m.id, true)).toMatchObject({ ok: false }); // 重复批不再发
    await 等通知推完();
    expect((await 收(纯教)).length).toBe(1);
  });
});

describe("拉申请人的口径（审查 1、2）", () => {
  it("系统管理员拉申请人不算批准：变邀请、要本人同意；只有项目负责人拉才算批准", async () => {
    const p = await 项("管理员拉", 他);
    expect(await 作为(纯教, () => 申请入组(我(纯教), p.id))).toMatchObject({ ok: true });
    expect(await 作为(老板, () => 加组员(我(老板), p.id, 纯教, undefined, notify))).toMatchObject({ ok: true });
    expect((await 行(p.id, 纯教))?.inviteStatus).toBe("INVITED");
    await raw.projectMember.delete({ where: { projectId_userId: { projectId: p.id, userId: 纯教 } } });
    expect(await 作为(纯教, () => 申请入组(我(纯教), p.id))).toMatchObject({ ok: true });
    expect(await 作为(他, () => 加组员(我(他), p.id, 纯教, undefined, notify))).toMatchObject({ ok: true, 批申请于: expect.any(Number) });
    expect((await 行(p.id, 纯教))?.inviteStatus).toBe("JOINED");
  });

  it("action：负责人拉 = 批准，申请人收「通过了」、不收「邀请」；管理员拉申请人收邀请", async () => {
    const p = await 项("拉通知", 他);
    登(纯教);
    expect(await 申请入项目组(p.id)).toMatchObject({ ok: true });
    登(他);
    expect(await 加项目组员(p.id, 纯教)).toMatchObject({ ok: true });
    await 等通知推完();
    const 标题 = (await raw.entNotice.findMany({ where: { userId: 纯教, title: { contains: "拉通知" } } })).map((n) => n.title).join("|");
    expect(标题).toContain("通过了");
    expect(标题).not.toContain("邀请你加入");
  });

  it("项目组员（project_ops）拉申请人：变邀请，并通知负责人（P-组员-01）", async () => {
    const p = await 项("组员拉申请人", 他);
    await raw.projectMember.create({ data: { projectId: p.id, userId: 叠, inviteStatus: "JOINED" } });
    忘掉企业版范围();
    expect(await 作为(纯教, () => 申请入组(我(纯教), p.id))).toMatchObject({ ok: true });
    登(叠);
    expect(await 加项目组员(p.id, 纯教)).toMatchObject({ ok: true });
    expect((await 行(p.id, 纯教))?.inviteStatus).toBe("INVITED");
    await 等通知推完();
    const 收 = await raw.entNotice.findMany({ where: { userId: 他, link: { contains: p.id } } });
    expect(收.some((n) => n.title.includes("邀请"))).toBe(true);
  });
});

describe("批的时候再核（审查 3）", () => {
  it("项目已删、申请人已停用：批不了，说原因", async () => {
    const 删 = await 项("批时已删", 他);
    const 停 = await 项("批时停用", 他);
    expect(await 作为(纯教, () => 申请入组(我(纯教), 删.id))).toMatchObject({ ok: true });
    expect(await 作为(纯教, () => 申请入组(我(纯教), 停.id))).toMatchObject({ ok: true });
    const 删行 = (await 行(删.id, 纯教))!;
    const 停行 = (await 行(停.id, 纯教))!;
    await raw.project.update({ where: { id: 删.id }, data: { deletedAt: new Date() } });
    expect(await 作为(他, () => 批入组申请(我(他), 删行.id, true))).toMatchObject({ ok: false, error: expect.stringContaining("不在了") });
    expect((await 行(删.id, 纯教))?.inviteStatus).toBe("APPLYING");
    await raw.user.update({ where: { id: 纯教 }, data: { active: false } });
    expect(await 作为(他, () => 批入组申请(我(他), 停行.id, true))).toMatchObject({ ok: false, error: expect.stringContaining("停用") });
    expect((await 行(停.id, 纯教))?.inviteStatus).toBe("APPLYING");
    await raw.user.update({ where: { id: 纯教 }, data: { active: true } });
  });
});

describe("负责人直接拉申请人时再核教练身份（增量审建议）", () => {
  it("申请人已不是教练：拉 = 批准被拒、给明确提示、清掉申请行；仍是教练照旧批准", async () => {
    const p = await 项("拉时失教练", 他);
    expect(await 作为(纯教, () => 申请入组(我(纯教), p.id))).toMatchObject({ ok: true });
    await raw.entMember.update({ where: { userId: 纯教 }, data: { bizRole: "sales" } });
    忘掉企业版范围();
    expect(await 作为(他, () => 加组员(我(他), p.id, 纯教, undefined, notify))).toMatchObject({ ok: false, error: expect.stringContaining("不是销售教练") });
    expect(await 行(p.id, 纯教)).toBeNull();
    await raw.entMember.update({ where: { userId: 纯教 }, data: { bizRole: "coach" } });
    忘掉企业版范围();
    expect(await 作为(纯教, () => 申请入组(我(纯教), p.id))).toMatchObject({ ok: true });
    expect(await 作为(他, () => 加组员(我(他), p.id, 纯教, undefined, notify))).toMatchObject({ ok: true, 批申请于: expect.any(Number) });
    expect((await 行(p.id, 纯教))?.inviteStatus).toBe("JOINED");
  });
});

describe("项目页上的申请入组按钮（审查 6）", () => {
  it("已结束的项目不出申请入组按钮", async () => {
    const p = await 项("按钮已结束", 他);
    await raw.project.update({ where: { id: p.id }, data: { result: "重复线索" } });
    await 作为(老板, () => 读项目详情({ id: 老板, name: 老板, email: `${老板}@x.com`, role: "SALES", title: "", avatar: null } as never, p.id));
    const r = await 作为(纯教, () => 读项目详情(纯教登 as never, p.id));
    if (r.种 !== "有") throw new Error(`读不到项目：${r.种}`);
    expect((r.props.p as unknown as Record<string, unknown>).能申请入组).toBeFalsy();
  });

  it("没申请过：显示申请入组；申请中：显示已申请；负责人已邀请我：不显示申请入组、改提示去同意", async () => {
    const p = await 项("按钮三态", 他);
    const 看 = async () => {
      const r = await 作为(纯教, () => 读项目详情(纯教登 as never, p.id));
      if (r.种 !== "有") throw new Error(`读不到项目：${r.种}`);
      return r.props.p as unknown as Record<string, unknown>;
    };
    await 作为(老板, () => 读项目详情({ id: 老板, name: 老板, email: `${老板}@x.com`, role: "SALES", title: "", avatar: null } as never, p.id)); // 先让有写权的人读一遍，把页面字典备好（纯教练读不能写）
    const d0 = await 看();
    expect(d0.能申请入组).toBe(true);
    expect(d0.我被邀请).toBeUndefined();
    expect(await 作为(纯教, () => 申请入组(我(纯教), p.id))).toMatchObject({ ok: true });
    expect((await 看()).我申请中).toBe(true);
    await raw.projectMember.update({ where: { projectId_userId: { projectId: p.id, userId: 纯教 } }, data: { inviteStatus: "INVITED" } });
    const d2 = await 看();
    expect(d2.能申请入组).toBeUndefined();
    expect(d2.我被邀请).toBe(true);
  });
});

describe("申请入组要看得到该项目（P-教练-28）", () => {
  it("设了「只看某人」的教练：看不到的项目申请被拒（与不存在同一句、不留行、不通知），看得到的照旧成功", async () => {
    const 窄教 = "ap_narrow";
    await raw.user.create({ data: { id: 窄教, email: `${窄教}@x.com`, name: 窄教, password: "x", role: "SALES", active: true } });
    await raw.entMember.create({ data: { userId: 窄教, bizRole: "coach" } });
    const { 只看某人键 } = await import("@/lib/project-core/org-core");
    await 存设置(只看某人键, { [窄教]: 别销售 });
    const 看不到 = await 项("窄-看不到", 他);
    const 看得到 = await 项("窄-看得到", 别销售);
    const 不在 = await 作为(窄教, () => 申请入组(我(窄教), "no-such-project"));
    const 拒 = await 作为(窄教, () => 申请入组(我(窄教), 看不到.id));
    expect(拒).toMatchObject({ ok: false, error: "这个项目已经不在了，刷新看看" });
    expect(拒).toEqual(不在); // 与不存在逐字一致，不泄露存在
    expect(await 行(看不到.id, 窄教)).toBeNull();
    登(窄教); // 动作走登录会话
    expect(await 申请入项目组(看不到.id)).toMatchObject({ ok: false, error: "这个项目已经不在了，刷新看看" });
    expect(await 作为(窄教, () => 申请入组(我(窄教), 看得到.id))).toMatchObject({ ok: true, 负责人: 别销售 });
    expect((await 行(看得到.id, 窄教))?.inviteStatus).toBe("APPLYING");
    await raw.setting.delete({ where: { key: 只看某人键 } });
    invalidateSettingsCache(); 忘掉企业版范围();
  });

  it("切换视图（只读）中批 / 拒入组申请都被拒，申请行不动", async () => {
    const 窄教 = "ap_narrow";
    const 看得到 = (await raw.project.findFirst({ where: { name: "窄-看得到" } }))!;
    const 待批 = (await 行(看得到.id, 窄教))!;
    expect(待批.inviteStatus).toBe("APPLYING");
    视图.切换中 = true;
    try {
      for (const 同意 of [true, false]) {
        expect(await 作为(别销售, () => 批入组申请(我(别销售), 待批.id, 同意))).toMatchObject({ ok: false, error: expect.stringContaining("切换视图") });
      }
    } finally { 视图.切换中 = false; }
    expect((await 行(看得到.id, 窄教))?.inviteStatus).toBe("APPLYING");
  });
});
