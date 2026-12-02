/**
 * Even E-745：市场成员对自己（市场管理含直属下级）创建的客户，恢复看全部沟通和历史变更（只读）。
 * 覆盖 8 条核心场景：
 *   1. 渠道运营建的客户分给销售后，销售记带截图沟通（挂渠运项目 / 挂销售项目）：正文、截图 200、不显示 被遮、AI 条件、列表最近一句、名单 lastNote；
 *   2. 同一渠道运营打开别人建的分给他看的客户：P-看-20 不变（只给条数和时间，截图 404）；
 *   3. 市场管理打开直属下级（渠道运营）建的客户：全部正文 + 截图都能看；非下级建的：照旧；
 *   4. 销售 A 建的客户转给销售 B，B 记的沟通：A 仍只看条数（E-613 不变）；
 *   5. 历史变更：渠道运营在自己建的客户上能看到项目块留痕（负责人变更、分配、进公海）；别人建的客户照旧；
 *   6. 导入的旧跟进：可见结果与改动前（基线）一致；
 *   7. 写操作照旧拦：改沟通、删沟通、改客户字段、转让、传/删截图、改项目都 403 / 拦下；
 *   8. 电话：市场成员看这批客户时电话显示与改动前一致（未藏原样、设藏打码）。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-e745-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});

const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 登录.user, getCurrentUser: async () => 登录.user }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw, prisma } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围, 创建人只读话 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 字段权限key } from "@/lib/enterprise/field-perm";
import { 号码脱敏器 } from "@/lib/enterprise/phone-mask";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 客户沟通汇总, 客户页沟通两样, 客户跟进可见条件, 跨客户跟进可见条件, 列表最近一句们 } from "@/lib/enterprise/customer-follow-feed";
import { 被遮的沟通们 } from "@/lib/enterprise/market-view-db";
import { 认附件父记录 } from "@/app/api/attachments/access";
import { 读项目历史们, 读项目历史 } from "@/app/(app)/customers/[id]/history-actions";
import { 历史变更摘要 } from "@/app/(app)/customers/[id]/history-data";
import { 客户名单数据 } from "@/app/(app)/@pane/roster-data";
import { saveFollowUp, deleteFollowUp } from "@/app/(app)/customers/[id]/actions";
import { assignSalesOwner, patchCustomer } from "@/app/(app)/customers/actions";
import { 能看项目, 能编辑项目 } from "@/lib/enterprise/permissions";
import { 读组织 } from "@/lib/enterprise/org";

const 渠运 = "e745_qy";
const 他渠运 = "e745_qy2";
const 市管 = "e745_sg";
const 销售A = "e745_xsa";
const 销售B = "e745_xsb";

const 时刻 = (分: number) => new Date(Date.UTC(2026, 10, 25, 3, 分));
const 当 = (id: string) => { 登录.user = { ...登录.user, id, name: id, email: `${id}@x.com` }; };
const 作为 = <T,>(id: string, fn: () => Promise<T>) => { 当(id); return 以谁的身份(id, fn); };

let 客户_渠运建: string;
let 客户_市管建: string;
let 客户_他渠运建: string;
let 客户_销售A建: string;
let 客户_带导入: string;

let P_渠运建: string;
let P_销售自建: string;
let P_他渠运建: string;
let P_销售在丙建: string;
let P_销售A建: string;
let P_导入_渠运建: string;
let P_导入_销售建: string;

let F_销售在渠运项目: string;
let F_销售在自建项目: string;
let F_销售在他渠运项目: string;
let F_销售B在A客户: string;
let F_导入_无项目: string;
let F_导入_渠运项目: string;
let F_导入_销售项目: string;
let F_导入_渠运本人: string;

const 无 = { opportunityId: null, leadId: null, contactId: null, projectId: null };

async function 造跟进(d: { customerId: string; ownerId: string; title: string; content?: string; 分: number; projectId?: string; 带图?: boolean }) {
  const f = await raw.followUp.create({
    data: { type: "PHONE", title: d.title, content: d.content ?? `${d.title}正文`, customerId: d.customerId, ownerId: d.ownerId, occurredAt: 时刻(d.分) },
  });
  if (d.projectId) await raw.followUpProject.create({ data: { followUpId: f.id, projectId: d.projectId, node: "潜客培育" } });
  if (d.带图) {
    await raw.attachment.create({ data: { followUpId: f.id, name: `${d.title}.png`, mime: "image/png", size: 120, sha256: `sha-${f.id}`, userId: d.ownerId } });
  }
  await raw.customer.update({ where: { id: d.customerId }, data: { lastFollowAt: 时刻(d.分) } });
  return f.id;
}

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of [
    "EntImportRow", "EntImportBatch", "EntExternalRef",
    "EntCustomerStateLog", "EntCustomerClock", "CustomerOwnerLog",
    "EntLeadVerifyLog", "EntBlockerLog", "EntFollowUpMeta", "EntBlocker",
    "FollowUpProject", "ProjectMember", "ProjectContact", "ProjectCustomer",
    "ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog",
    "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch",
    "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract",
    "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool",
    "CustomerClaim", "CustomerCreator", "EntMember", "EntDept",
  ]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);

  for (const id of [渠运, 他渠运, 市管, 销售A, 销售B]) {
    await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES" } });
  }
  const 市场部 = (await raw.entDept.create({ data: { name: "市场部" } })).id;
  await raw.entMember.createMany({
    data: [
      { userId: 市管, bizRole: "marketing_mgr", deptId: 市场部 },
      // 渠运是市管的直属下级；他渠运不是市管的直属下级
      { userId: 渠运, bizRole: "channel_ops", deptId: 市场部, managerId: 市管 },
      { userId: 他渠运, bizRole: "channel_ops", deptId: 市场部 },
      { userId: 销售A, bizRole: "sales" },
      { userId: 销售B, bizRole: "sales" },
    ],
  });

  // 1. 渠运建的客户分给销售A
  客户_渠运建 = (await raw.customer.create({
    data: { name: "客户甲", phone: "", salesOwnerId: 销售A, creator: { create: { userId: 渠运 } }, contacts: { create: { name: "联系人甲", phone: "13800001111", isPrimary: true } } },
  })).id;
  // 2. 市管建的客户分给销售A
  客户_市管建 = (await raw.customer.create({
    data: { name: "客户乙", phone: "", salesOwnerId: 销售A, creator: { create: { userId: 市管 } }, contacts: { create: { name: "联系人乙", phone: "13800002222", isPrimary: true } } },
  })).id;
  // 3. 他渠运建的客户分给销售A，并把渠运拉进一个项目组让渠运也能看到这位客户
  客户_他渠运建 = (await raw.customer.create({
    data: { name: "客户丙", phone: "", salesOwnerId: 销售A, creator: { create: { userId: 他渠运 } } },
  })).id;
  // 4. 销售A建的客户转给销售B
  客户_销售A建 = (await raw.customer.create({
    data: { name: "客户丁", phone: "", salesOwnerId: 销售B, creator: { create: { userId: 销售A } } },
  })).id;
  // 6. 渠运建、带导入旧跟进的客户（分给销售A）
  客户_带导入 = (await raw.customer.create({
    data: { name: "客户戊", phone: "", salesOwnerId: 销售A, creator: { create: { userId: 渠运 } } },
  })).id;

  // 项目
  P_渠运建 = (await raw.project.create({ data: { name: "P-渠运建", customerId: 客户_渠运建, ownerId: 销售A, creatorId: 渠运, phase: "商机", node: "需求确认" } })).id;
  P_销售自建 = (await raw.project.create({ data: { name: "P-销售自建", customerId: 客户_渠运建, ownerId: 销售A, creatorId: 销售A, phase: "商机", node: "方案报价" } })).id;
  await raw.projectNodeLog.createMany({
    data: [
      { projectId: P_渠运建, userId: 渠运, kind: "transfer", fromOwnerId: 渠运, toOwnerId: 销售A, toPhase: "商机", toNode: "需求确认", reason: "市场分配给销售", at: 时刻(1) },
      { projectId: P_销售自建, userId: 销售A, kind: "pool-release", fromOwnerId: 销售A, toOwnerId: null, toPhase: "商机", toNode: "方案报价", reason: "暂放公海", at: 时刻(2) },
    ],
  });

  // 客户丙：他渠运建客户，渠运也在其中建过一个已分给销售A的项目（渠运进另一个组可见客户丙，P-他渠运 对渠运走 P-看-20 遮；另有销售A建的项目 P-销售在丙）
  P_他渠运建 = (await raw.project.create({ data: { name: "P-他渠运", customerId: 客户_他渠运建, ownerId: 销售A, creatorId: 渠运 } })).id;
  P_销售在丙建 = (await raw.project.create({ data: { name: "P-销售在丙", customerId: 客户_他渠运建, ownerId: 销售A, creatorId: 销售A } })).id;
  const P_渠运进组 = (await raw.project.create({ data: { name: "P-渠运进组", customerId: 客户_他渠运建, ownerId: 销售A, creatorId: 他渠运 } })).id;
  await raw.projectMember.create({ data: { projectId: P_渠运进组, userId: 渠运, inviteStatus: "JOINED" } });
  await raw.projectMember.create({ data: { projectId: P_渠运进组, userId: 市管, inviteStatus: "JOINED" } });
  await raw.projectNodeLog.create({ data: { projectId: P_销售在丙建, userId: 销售A, kind: "transfer", fromOwnerId: 销售A, toOwnerId: 销售B, toPhase: "线索", toNode: "潜客培育", reason: "分配测试", at: 时刻(3) } });

  P_销售A建 = (await raw.project.create({ data: { name: "P-销售A建", customerId: 客户_销售A建, ownerId: 销售B, creatorId: 销售A } })).id;

  P_导入_渠运建 = (await raw.project.create({ data: { name: "P-导入渠运", customerId: 客户_带导入, ownerId: 销售A, creatorId: 渠运 } })).id;
  P_导入_销售建 = (await raw.project.create({ data: { name: "P-导入销售", customerId: 客户_带导入, ownerId: 销售A, creatorId: 销售A } })).id;

  // 沟通
  F_销售在渠运项目 = await 造跟进({ customerId: 客户_渠运建, ownerId: 销售A, title: "销售在渠运项目记", 分: 10, projectId: P_渠运建, 带图: true });
  F_销售在自建项目 = await 造跟进({ customerId: 客户_渠运建, ownerId: 销售A, title: "销售在自建项目记", 分: 20, projectId: P_销售自建, 带图: true });
  await 造跟进({ customerId: 客户_市管建, ownerId: 销售A, title: "销售在市管客户记", 分: 15, projectId: (await raw.project.create({ data: { name: "P-市管建", customerId: 客户_市管建, ownerId: 销售A, creatorId: 市管 } })).id, 带图: true });
  F_销售在他渠运项目 = await 造跟进({ customerId: 客户_他渠运建, ownerId: 销售A, title: "销售在他渠运项目记", 分: 30, projectId: P_他渠运建, 带图: true });
  F_销售B在A客户 = await 造跟进({ customerId: 客户_销售A建, ownerId: 销售B, title: "销售B记在A客户", 分: 40, projectId: P_销售A建, 带图: true });

  // 导入旧跟进（写 EntImportBatch + EntImportRow + EntExternalRef）
  const 批 = await raw.entImportBatch.create({ data: { source: "xlsx", userId: 渠运, status: "完成" } });
  const 标导入 = async (id: string, extId: string) => {
    await raw.entImportRow.create({ data: { batchId: 批.id, entity: "followup", externalId: extId, targetId: id, kind: "create", written: "{}" } });
    await raw.entExternalRef.create({ data: { source: "xlsx", entity: "followup", externalId: extId, targetId: id, fingerprint: extId, written: "{}", raw: "{}", batchId: 批.id } });
  };
  F_导入_无项目 = await 造跟进({ customerId: 客户_带导入, ownerId: 销售A, title: "导入-无项目", 分: 50, 带图: false });
  F_导入_渠运本人 = await 造跟进({ customerId: 客户_带导入, ownerId: 渠运, title: "导入-渠运本人", 分: 51, projectId: P_导入_渠运建, 带图: true });
  F_导入_渠运项目 = await 造跟进({ customerId: 客户_带导入, ownerId: 销售A, title: "导入-渠运项目销售记", 分: 52, projectId: P_导入_渠运建, 带图: true });
  F_导入_销售项目 = await 造跟进({ customerId: 客户_带导入, ownerId: 销售A, title: "导入-销售项目销售记", 分: 53, projectId: P_导入_销售建, 带图: true });
  await 标导入(F_导入_无项目, "imp-1");
  await 标导入(F_导入_渠运本人, "imp-2");
  await 标导入(F_导入_渠运项目, "imp-3");
  await 标导入(F_导入_销售项目, "imp-4");

  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  invalidateSettingsCache();
  忘掉企业版范围();
});

beforeEach(() => {
  process.env.CRM_ENTERPRISE = "1";
  invalidateSettingsCache();
  忘掉企业版范围();
});

afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  invalidateSettingsCache();
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

describe("Even E-745：市场成员对自己（市场管理含直属下级）创建的客户看全部沟通和历史变更（只读）", () => {
  it("1. 渠道运营建的客户分给销售后：销售记的带截图沟通看得到正文、截图 200、不带被遮提示，AI/列表/名单口径一致", async () => {
    const r = await 作为(渠运, () => 客户沟通汇总({ id: 渠运, role: "SALES" }, 客户_渠运建));
    expect(r.被遮).toBeUndefined();
    expect(r.rows.map((x) => x.id).sort()).toEqual([F_销售在渠运项目, F_销售在自建项目].sort());
    expect(r.rows.find((x) => x.id === F_销售在渠运项目)?.附件?.length).toBe(1);
    expect(r.rows.find((x) => x.id === F_销售在自建项目)?.附件?.length).toBe(1);
    // 看不到的项目不标可点项目链接（只看摘要/进不了详情）
    expect(r.rows.find((x) => x.id === F_销售在自建项目)?.项目).toBeNull();

    const [两样] = await 作为(渠运, () => 客户页沟通两样({ id: 渠运, role: "SALES" }, 客户_渠运建));
    expect(两样.被遮).toBeUndefined();
    expect(两样.rows.length).toBe(2);

    // 附件下载接口（认附件父记录）放行看
    expect("错" in (await 作为(渠运, () => 认附件父记录({ ...无, followUpId: F_销售在渠运项目 }, false)))).toBe(false);
    expect("错" in (await 作为(渠运, () => 认附件父记录({ ...无, followUpId: F_销售在自建项目 }, false)))).toBe(false);

    // 首页 AI / 渠道页 AI：客户跟进可见条件 + 跨客户跟进可见条件
    const 单条 = await 作为(渠运, () => 客户跟进可见条件({ id: 渠运, role: "SALES" }, 客户_渠运建));
    const 单查 = await 作为(渠运, () => prisma.followUp.findMany({ where: { AND: [{ customerId: 客户_渠运建 }, ...(单条 ? [单条] : [])] }, select: { id: true } }));
    expect(单查.map((x) => x.id).sort()).toEqual([F_销售在渠运项目, F_销售在自建项目].sort());

    const 跨条 = await 作为(渠运, () => 跨客户跟进可见条件({ id: 渠运, role: "SALES" }));
    const 跨查 = await 作为(渠运, () => prisma.followUp.findMany({ where: { AND: [{ customerId: 客户_渠运建 }, ...(跨条 ? [跨条] : [])] }, select: { id: true } }));
    expect(跨查.map((x) => x.id).sort()).toEqual([F_销售在渠运项目, F_销售在自建项目].sort());

    // 客户列表「最近一句」+ 中栏名单 @pane/roster-data.ts
    const 句 = await 作为(渠运, () => 列表最近一句们({ id: 渠运, role: "SALES" }, [{ id: 客户_渠运建, lastFollowAt: 时刻(20) }], true));
    expect(句[客户_渠运建]).toContain("销售在自建项目记正文");
    expect((await 作为(渠运, () => 被遮的沟通们({ id: 渠运, role: "SALES" }, [F_销售在渠运项目, F_销售在自建项目]))).size).toBe(0);
    const 名单 = await 作为(渠运, () => 客户名单数据());
    const 甲行 = 名单.data.rows.find((x) => x.id === 客户_渠运建);
    expect(甲行?.lastNote).toContain("销售在自建项目记正文");
  });

  it("2. 同一渠道运营打开别人建的分给他看的客户（因进组可见）：仍只给条数和时间（P-看-20 不变），截图 404", async () => {
    const r = await 作为(渠运, () => 客户沟通汇总({ id: 渠运, role: "SALES" }, 客户_他渠运建));
    expect(r.rows).toEqual([]);
    expect(r.被遮).toEqual({ 条数: 1, 最近: 时刻(30).toISOString() });
    const 挡 = await 作为(渠运, () => 认附件父记录({ ...无, followUpId: F_销售在他渠运项目 }, false));
    expect("错" in 挡 && 挡.状态).toBe(404);
    const 句 = await 作为(渠运, () => 列表最近一句们({ id: 渠运, role: "SALES" }, [{ id: 客户_他渠运建, lastFollowAt: 时刻(30) }], true));
    expect(句[客户_他渠运建]).toBeUndefined();
  });

  it("3. 市场管理打开直属下级（渠道运营）建的客户：全部正文+截图都能看；非下级建的：照旧（P-看-20 不变）", async () => {
    // 直属下级建的客户甲：市管全看
    const r = await 作为(市管, () => 客户沟通汇总({ id: 市管, role: "SALES" }, 客户_渠运建));
    expect(r.被遮).toBeUndefined();
    expect(r.rows.map((x) => x.id).sort()).toEqual([F_销售在渠运项目, F_销售在自建项目].sort());
    expect(r.rows.every((x) => (x.附件?.length ?? 0) === 1)).toBe(true);
    expect("错" in (await 作为(市管, () => 认附件父记录({ ...无, followUpId: F_销售在渠运项目 }, false)))).toBe(false);
    expect("错" in (await 作为(市管, () => 认附件父记录({ ...无, followUpId: F_销售在自建项目 }, false)))).toBe(false);

    // 自己建的客户乙：市管全看
    const r自 = await 作为(市管, () => 客户沟通汇总({ id: 市管, role: "SALES" }, 客户_市管建));
    expect(r自.被遮).toBeUndefined();
    expect(r自.rows.length).toBe(1);

    // 非直属下级（他渠运）建的客户丙：市管看得到（进组可见），但仍走 P-看-20（别人记的在看不到详情的项目上不可见，截图 404）
    const r非 = await 作为(市管, () => 客户沟通汇总({ id: 市管, role: "SALES" }, 客户_他渠运建));
    expect(r非.rows).toEqual([]);
    const 挡 = await 作为(市管, () => 认附件父记录({ ...无, followUpId: F_销售在他渠运项目 }, false));
    expect("错" in 挡 && 挡.状态).toBe(404);
  });

  it("4. 销售 A 建的客户转给销售 B，B 记的沟通：A 仍只看条数（E-613 不变）", async () => {
    const r = await 作为(销售A, () => 客户沟通汇总({ id: 销售A, role: "SALES" }, 客户_销售A建));
    expect(r.rows).toEqual([]);
    expect(r.被遮).toEqual({ 条数: 1, 最近: 时刻(40).toISOString(), 创建人: true });
    const 挡 = await 作为(销售A, () => 认附件父记录({ ...无, followUpId: F_销售B在A客户 }, false));
    expect("错" in 挡 && 挡.状态).toBe(404);
  });

  it("5. 历史变更：渠道运营在自己建的客户上能看到项目块留痕（分配、进公海）；别人建的客户照旧", async () => {
    const 摘要 = await 作为(渠运, () => 历史变更摘要(客户_渠运建, [P_渠运建, P_销售自建]));
    expect(摘要.项目数).toBe(2);
    expect(摘要.项目).toBeGreaterThanOrEqual(2);

    const 项们 = await 作为(渠运, () => 读项目历史们(客户_渠运建, null));
    expect(项们.ok).toBe(true);
    if (!项们.ok) throw new Error();
    expect(项们.看不到).toBe(0);
    expect(项们.项目们.map((p) => p.名).sort()).toEqual(["P-渠运建", "P-销售自建"].sort());

    const 页1 = await 作为(渠运, () => 读项目历史(客户_渠运建, P_渠运建));
    expect(页1.ok).toBe(true);
    if (!页1.ok) throw new Error();
    expect(页1.行们.some((r) => r.种 === "事件" && r.事件.标 === "转让")).toBe(true);

    const 页2 = await 作为(渠运, () => 读项目历史(客户_渠运建, P_销售自建));
    expect(页2.ok).toBe(true);
    if (!页2.ok) throw new Error();
    expect(页2.行们.some((r) => r.种 === "事件" && r.事件.标 === "公海")).toBe(true);

    // 别人建的客户（丙）：销售自建的项目 P_销售在丙建 看不到、点名被拒
    const 丙们 = await 作为(渠运, () => 读项目历史们(客户_他渠运建, null));
    expect(丙们.ok).toBe(true);
    if (!丙们.ok) throw new Error();
    expect(丙们.项目们.map((p) => p.id)).not.toContain(P_销售在丙建);
    const 拒 = await 作为(渠运, () => 读项目历史(客户_他渠运建, P_销售在丙建));
    expect(拒.ok).toBe(false);
  });

  it("6. 导入的旧跟进：可见结果与改动前（基线）一致", async () => {
    // 基线验证：
    //   - 导入-无项目 (projectNode: null) -> 可见（无附件）
    //   - 导入-渠运本人 (ownerId = 渠运, P_导入_渠运建) -> 可见（含附件）
    //   - 导入-渠运项目销售记 (ownerId = 销售A, P_导入_渠运建) -> 不可见（P-看-20 遮；附件 404）
    //   - 导入-销售项目销售记 (ownerId = 销售A, P_导入_销售建) -> 不可见（项目不可见；附件 404）
    const r = await 作为(渠运, () => 客户沟通汇总({ id: 渠运, role: "SALES" }, 客户_带导入));
    expect(r.被遮).toBeUndefined();
    expect(r.rows.map((x) => x.id).sort()).toEqual([F_导入_无项目, F_导入_渠运本人].sort());
    expect(r.rows.find((x) => x.id === F_导入_渠运本人)?.附件?.length).toBe(1);
    expect(r.rows.find((x) => x.id === F_导入_无项目)?.附件).toBeUndefined();

    const 单条 = await 作为(渠运, () => 客户跟进可见条件({ id: 渠运, role: "SALES" }, 客户_带导入));
    const 单查 = await 作为(渠运, () => prisma.followUp.findMany({ where: { AND: [{ customerId: 客户_带导入 }, ...(单条 ? [单条] : [])] }, select: { id: true } }));
    expect(单查.map((x) => x.id).sort()).toEqual([F_导入_无项目, F_导入_渠运本人].sort());

    const 跨条 = await 作为(渠运, () => 跨客户跟进可见条件({ id: 渠运, role: "SALES" }));
    const 跨查 = await 作为(渠运, () => prisma.followUp.findMany({ where: { AND: [{ customerId: 客户_带导入 }, ...(跨条 ? [跨条] : [])] }, select: { id: true } }));
    expect(跨查.map((x) => x.id).sort()).toEqual([F_导入_无项目, F_导入_渠运本人].sort());

    const 句 = await 作为(渠运, () => 列表最近一句们({ id: 渠运, role: "SALES" }, [{ id: 客户_带导入, lastFollowAt: 时刻(53) }], true));
    expect(句[客户_带导入]).toBeUndefined();

    expect("错" in (await 作为(渠运, () => 认附件父记录({ ...无, followUpId: F_导入_渠运本人 }, false)))).toBe(false);
    const 挡1 = await 作为(渠运, () => 认附件父记录({ ...无, followUpId: F_导入_渠运项目 }, false));
    expect("错" in 挡1 && 挡1.状态).toBe(404);
    const 挡2 = await 作为(渠运, () => 认附件父记录({ ...无, followUpId: F_导入_销售项目 }, false));
    expect("错" in 挡2 && 挡2.状态).toBe(404);
  });

  it("7. 写操作照旧拦：改沟通、删沟通、改客户字段、转让、传/删截图、编辑项目都拦", async () => {
    // 改客户字段 & 转让
    expect((await 作为(渠运, () => patchCustomer(客户_渠运建, "major", "新"))).ok).toBe(false);
    expect((await 作为(渠运, () => assignSalesOwner([客户_渠运建], 渠运, null, undefined, { 说明: "测试" }))).ok).toBe(false);
    // 改沟通 & 删沟通
    expect((await 作为(渠运, () => saveFollowUp({ id: F_销售在渠运项目, customerId: 客户_渠运建, type: "PHONE", status: "已完成", title: "改", content: "改正文", occurredAt: 时刻(10).toISOString() }))).ok).toBe(false);
    expect((await 作为(渠运, () => deleteFollowUp(F_销售在渠运项目, 客户_渠运建))).ok).toBe(false);
    // 传 / 删截图
    expect("错" in (await 作为(渠运, () => 认附件父记录({ ...无, followUpId: F_销售在渠运项目 }, true)))).toBe(true);
    expect("错" in (await 作为(渠运, () => 认附件父记录({ ...无, followUpId: F_销售在渠运项目 }, "删")))).toBe(true);
    expect("错" in (await 作为(渠运, () => 认附件父记录({ ...无, followUpId: F_销售在自建项目 }, true)))).toBe(true);
    // 项目不能进、不能改
    const org = await 读组织();
    expect(能看项目({ id: 渠运 }, { ownerId: 销售A, creatorId: 销售A }, org)).toBe(false);
    expect(能编辑项目({ id: 渠运 }, { ownerId: 销售A, creatorId: 渠运 }, org)).toBe(false);
    void 创建人只读话;
  });

  it("8. 电话：市场成员看这批客户时电话显示与改动前一致（未藏原样、设藏打码）", async () => {
    const 原 = await 作为(渠运, () => 号码脱敏器(渠运));
    expect(原("13800001111")).toBe("13800001111");
    await setSetting(规则.字段权限.key, true);
    await setSetting(字段权限key, { 电话: { channel_ops: "藏" } });
    invalidateSettingsCache();
    try {
      const 藏 = await 作为(渠运, () => 号码脱敏器(渠运));
      expect(藏("13800001111")).toBe("138****1111");
    } finally {
      await raw.setting.deleteMany({ where: { key: { in: [字段权限key, 规则.字段权限.key] } } });
      invalidateSettingsCache();
    }
  });

  it("9. 33,000 条导入跟进不爆 SQL 变量上限：能看到 2 条非导入的，导入的照基线", async () => {
    const cBulk = (await raw.customer.create({
      data: { name: "海量导入客户", phone: "", salesOwnerId: 销售A, creator: { create: { userId: 渠运 } } },
    })).id;
    const pBulk = (await raw.project.create({
      data: { name: "P-海量销售", customerId: cBulk, ownerId: 销售A, creatorId: 销售A },
    })).id;
    const bBulk = await raw.entImportBatch.create({ data: { source: "xlsx", userId: 渠运, status: "完成" } });

    const 总数 = 33000;
    const 批大小 = 1000;
    const 基准时间 = Date.UTC(2026, 10, 20, 0, 0, 0);
    for (let start = 0; start < 总数; start += 批大小) {
      const len = Math.min(批大小, 总数 - start);
      const ids = Array.from({ length: len }, (_, k) => `e745_bulk_${start + k}`);
      await raw.followUp.createMany({
        data: ids.map((id, k) => ({
          id,
          type: "PHONE",
          title: `导入-${start + k}`,
          content: `导入正文-${start + k}`,
          customerId: cBulk,
          ownerId: 销售A,
          occurredAt: new Date(基准时间 + (start + k) * 1000),
        })),
      });
      await raw.entImportRow.createMany({
        data: ids.map((id, k) => ({
          batchId: bBulk.id,
          entity: "followup",
          externalId: `bulk-${start + k}`,
          targetId: id,
          kind: "create",
          written: "{}",
        })),
      });
      const 挂项目 = ids.filter((_, k) => start + k > 0);
      if (挂项目.length) {
        await raw.followUpProject.createMany({
          data: 挂项目.map((id) => ({ followUpId: id, projectId: pBulk, node: "潜客培育" })),
        });
      }
    }

    const fSalesNonImp = await 造跟进({ customerId: cBulk, ownerId: 销售A, title: "海量销售非导入", 分: 58, projectId: pBulk, 带图: true });
    const fQyNonImp = await 造跟进({ customerId: cBulk, ownerId: 渠运, title: "海量渠运非导入", 分: 59, projectId: pBulk });

    const 期望 = ["e745_bulk_0", fSalesNonImp, fQyNonImp].sort();

    const 跨条 = await 作为(渠运, () => 跨客户跟进可见条件({ id: 渠运, role: "SALES" }));
    const 跨查 = await 作为(渠运, () => prisma.followUp.findMany({ where: { AND: [{ customerId: cBulk }, ...(跨条 ? [跨条] : [])] }, select: { id: true } }));
    expect(跨查.map((x) => x.id).sort()).toEqual(期望);

    const 页 = await 作为(渠运, () => 客户沟通汇总({ id: 渠运, role: "SALES" }, cBulk));
    expect(页.被遮).toBeUndefined();
    expect(页.rows.map((x) => x.id).sort()).toEqual(期望);
    expect(页.rows.find((x) => x.id === fSalesNonImp)?.附件?.length).toBe(1);

    const 单条 = await 作为(渠运, () => 客户跟进可见条件({ id: 渠运, role: "SALES" }, cBulk));
    const 单查 = await 作为(渠运, () => prisma.followUp.findMany({ where: { AND: [{ customerId: cBulk }, ...(单条 ? [单条] : [])] }, select: { id: true } }));
    expect(单查.map((x) => x.id).sort()).toEqual(期望);
  }, 30000);
});
