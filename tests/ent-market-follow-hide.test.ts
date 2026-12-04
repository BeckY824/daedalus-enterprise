/**
 * F-047：客户页「沟通记录」汇总时间线带上沟通附件（截图、录音），真库、真组织架构（lib/enterprise/customer-follow-feed.ts 汇总一页）。
 * 市场成员（渠运、市场管理）建线索时在向导上传的截图挂在第一条沟通上；线索分给销售后，市场成员进客户详情只剩这条汇总时间线。
 * 口径：能看到这条沟通就能看它的截图 / 录音（P-看-05 + api/attachments/access.ts 认沟通「看沟通附件 = 看得到沟通挂的项目」）：
 *   - 渠运看自己建、已分给销售的客户：自己建的项目上那条沟通带附件；销售自己建的项目（渠运看不到）上的沟通、附件都不出
 *   - 市场管理同样：自己建的项目上的带；
 *   - 不挂项目的沟通、看不到的项目上的沟通：附件一律不带（接口本来就不给看）
 *   - 每一位：汇总里给了的附件 = 附件接口（认附件父记录）放行看的那些，一张不多、一张不少；传、删接口照旧挡
 *   - 销售负责人看自己的客户：条目和顺序不变，自己项目上的附件照带；同事的项目上的不出
 *   - 翻页（游标）同一处：第二页的附件照样带
 * 用拷出来的一份库、显式单连接，不碰共用的测试库（同 ent-customer-follow-feed-scope.test.ts）。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-mfh-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 客户沟通汇总, 客户页沟通两样 } from "@/lib/enterprise/customer-follow-feed";
import { 认附件父记录 } from "@/app/api/attachments/access";
import { 列表最近一句们, 跨客户跟进可见条件, 客户跟进可见条件 } from "@/lib/enterprise/customer-follow-feed";
import { 被遮沟通条件宽, 被遮项目们, 被遮的沟通们 } from "@/lib/enterprise/market-view-db";
import type { FollowUpRow } from "@/app/(app)/customers/[id]/types";

const 渠运 = "fatt_qy";
const 市管 = "fatt_sg";
const 销售 = "fatt_xs";
const 同事 = "fatt_xs2";

let 甲: string; // 渠运建、分给销售的客户
let 乙: string; // 市场管理建、分给销售的客户
const 项目: Record<string, string> = {};
const 沟通: Record<string, string> = {};
const 附件们: { id: string; followUpId: string }[] = [];

const 时刻 = (分: number) => new Date(Date.UTC(2026, 10, 20, 2, 分));
async function 记(customerId: string, ownerId: string, title: string, 分: number, projectId?: string, 附件 = 0) {
  const f = await raw.followUp.create({ data: { type: "PHONE", title, content: title, customerId, ownerId, occurredAt: 时刻(分) } });
  if (projectId) await raw.followUpProject.create({ data: { followUpId: f.id, projectId, node: "lead" } });
  for (let i = 0; i < 附件; i++) {
    const a = await raw.attachment.create({ data: { followUpId: f.id, name: `${title}-${i}.png`, mime: "image/png", size: 100 + i, sha256: `${f.id}-${i}`, userId: ownerId } });
    附件们.push({ id: a.id, followUpId: f.id });
  }
  沟通[title] = f.id;
  return f.id;
}
const 当 = (id: string) => { mocks.user = { ...mocks.user, id, name: id, email: `${id}@x.com` }; };
const 看汇总 = (谁: string, 客户: string, before?: { occurredAt: string; id: string }) => { 当(谁); return 以谁的身份(谁, () => 客户沟通汇总({ id: 谁 }, 客户, before)); };
const 附件of = (rows: FollowUpRow[]) => Object.fromEntries(rows.filter((r) => r.附件).map((r) => [r.title, r.附件!.map((a) => a.name)]));
beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["EntFollowUpMeta", "EntBlocker", "FollowUpProject", "ProjectMember", "ProjectContact", "ProjectCustomer", "ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "CustomerCreator", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const id of [渠运, 市管, 销售, 同事]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES" } });
  // 市场成员按部门认（market.ts 市场部门们：名字带「市场」的部门），渠运、市场管理都在市场部里（同正式库的摆法）
  const 市场部 = (await raw.entDept.create({ data: { name: "市场部" } })).id;
  await raw.entMember.createMany({ data: [{ userId: 渠运, bizRole: "channel_ops", managerId: 市管, deptId: 市场部 }, { userId: 市管, bizRole: "marketing_mgr", deptId: 市场部 }, { userId: 销售, bizRole: "sales" }, { userId: 同事, bizRole: "sales" }] });

  // 甲：别人（同事）建客户，渠运 / 市管因进组可见；渠运在甲名下建过项目并分给销售，走 P-看-20 / E-585
  甲 = (await raw.customer.create({ data: { name: "QA-别人建的客户", phone: "13800004701", salesOwnerId: 销售, creator: { create: { userId: 同事 } } } })).id;
  乙 = (await raw.customer.create({ data: { name: "QA-市管建的客户", phone: "13800004702", salesOwnerId: 销售, creator: { create: { userId: 市管 } } } })).id;
  const 建 = async (名: string, customerId: string, ownerId: string, creatorId: string) => (项目[名] = (await raw.project.create({ data: { name: 名, customerId, ownerId, creatorId } })).id);
  const 甲进组 = await 建("进组项目", 甲, 销售, 同事);
  await raw.projectMember.createMany({ data: [{ projectId: 甲进组, userId: 渠运, inviteStatus: "JOINED" }, { projectId: 甲进组, userId: 市管, inviteStatus: "JOINED" }] });
  await 建("渠运建的项目", 甲, 销售, 渠运);
  await 建("销售自己建的项目", 甲, 销售, 销售);
  await 建("同事的项目", 甲, 同事, 同事);
  await 建("市管建的项目", 乙, 销售, 市管);

  await 记(甲, 渠运, "潜客培育", 1, 项目["渠运建的项目"], 2);
  await 记(甲, 销售, "销售跟进", 2, 项目["渠运建的项目"]);
  await 记(甲, 销售, "销售项目的沟通", 3, 项目["销售自己建的项目"], 1);
  await 记(甲, 同事, "同事项目的沟通", 4, 项目["同事的项目"], 1);
  // 不挂项目的老跟进上挂了附件（老数据）：接口不给看，汇总也不带
  await 记(甲, 销售, "客户本身的老跟进", 5, undefined, 1);
  await 记(乙, 市管, "市管的潜客培育", 1, 项目["市管建的项目"], 1);
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  忘掉企业版范围();
});

beforeEach(() => {
  process.env.CRM_ENTERPRISE = "1";
  忘掉企业版范围();
});

afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

const 无 = { opportunityId: null, leadId: null, contactId: null, projectId: null };

describe("P-看-20 市场成员看已分给销售的客户：已分出去的项目上别人记的沟通只给条数 + 最近时间，自己记的照常（E-497 + E-585，真库）", () => {
  it("渠运：已分出去的项目上别人记的沟通不出正文 / 截图 / 附件，只给条数和最近一次时间；自己记的照常给正文 + 自己传的截图（E-585）", async () => {
    const r = await 看汇总(渠运, 甲);
    expect(r.rows.map((x) => x.title).sort()).toEqual(["客户本身的老跟进", "潜客培育"]);
    expect(附件of(r.rows)).toEqual({ 潜客培育: ["潜客培育-0.png", "潜客培育-1.png"] });
    // 渠运建的项目上：自己的「潜客培育」（分 1）照给，销售的「销售跟进」（分 2）被遮；销售自己建的项目、同事的项目渠运本来就看不到
    expect(r.被遮).toEqual({ 条数: 1, 最近: 时刻(2).toISOString() });
    expect(JSON.stringify(r)).not.toContain("销售跟进\"");
    const 两样 = await 以谁的身份(渠运, () => 客户页沟通两样({ id: 渠运 }, 甲));
    expect(两样[0].被遮).toEqual(r.被遮);
  });

  it("附件直取：已分出去的项目上别人记的沟通附件接口挡（404）；自己记的放行看；传、删仍挡别人的", async () => {
    当(渠运);
    const 看 = (id: string) => 以谁的身份(渠运, () => 认附件父记录({ ...无, followUpId: 沟通[id] }, false));
    const 挡 = await 看("销售跟进");
    expect("错" in 挡 && 挡.状态).toBe(404);
    const 自己的 = await 看("潜客培育");
    expect("错" in 自己的).toBe(false);
    // 按附件行取（接口 GET /api/attachments/<id> 同一道）：销售那条的附件 404、自己那条的放行
    const 销附件 = 附件们.find((a) => a.followUpId === 沟通["销售项目的沟通"]);
    expect(销附件).toBeDefined();
    const 删 = await 以谁的身份(渠运, () => 认附件父记录({ ...无, followUpId: 沟通["销售跟进"] }, "删"));
    expect("错" in 删).toBe(true);
  });

  it("销售：照旧，不遮；市场管理（11-28 口径 A）：已分给销售的项目他同样进不去详情，同样遮（甲、乙两位客户都是）", async () => {
    const 销 = await 看汇总(销售, 甲);
    expect(销.被遮).toBeUndefined();
    expect(销.rows.map((x) => x.title)).toContain("销售跟进");
    当(销售);
    expect("错" in (await 以谁的身份(销售, () => 认附件父记录({ ...无, followUpId: 沟通["销售跟进"] }, false)))).toBe(false);
    const 管 = await 看汇总(市管, 甲);
    expect(管.被遮).toEqual({ 条数: 2, 最近: 时刻(2).toISOString() });
    expect(管.rows.map((x) => x.title)).toEqual(["客户本身的老跟进"]);
    // 乙：市管自己记的那条照常给（E-585），没有别人记的 = 没有被遮这一格
    const 管乙 = await 看汇总(市管, 乙);
    expect(管乙.被遮).toBeUndefined();
    expect(管乙.rows.map((x) => x.title)).toEqual(["市管的潜客培育"]);
    当(市管);
    const 放 = await 以谁的身份(市管, () => 认附件父记录({ ...无, followUpId: 沟通["市管的潜客培育"] }, false));
    expect("错" in 放).toBe(false);
    // 甲上别人（渠运）记的：市管挡 404
    const 挡 = await 以谁的身份(市管, () => 认附件父记录({ ...无, followUpId: 沟通["潜客培育"] }, false));
    expect("错" in 挡 && 挡.状态).toBe(404);
  });

  it("市场自己负责的客户 / 项目：不遮（项目负责人是自己，进得去详情）", async () => {
    const 自 = (await raw.customer.create({ data: { name: "QA-渠运自己的客户", phone: "13800004711", salesOwnerId: 渠运, creator: { create: { userId: 渠运 } } } })).id;
    const P = (await raw.project.create({ data: { name: "渠运自己的项目", customerId: 自, ownerId: 渠运, creatorId: 渠运 } })).id;
    忘掉企业版范围();
    await 记(自, 同事, "别人在我项目上记的", 30, P);
    const r = await 看汇总(渠运, 自);
    expect(r.被遮).toBeUndefined();
    expect(r.rows.map((x) => x.title)).toContain("别人在我项目上记的");
  });

  it("翻页 / 重读 / AI 条件：已分出去的项目上别人记的挡在外面（自己记的给）；跨客户条件同样", async () => {
    当(渠运);
    const 条件 = await 以谁的身份(渠运, () => 客户跟进可见条件({ id: 渠运 }, 甲));
    const 能 = await raw.followUp.findMany({ where: { AND: [{ customerId: 甲 }, 条件!] }, select: { title: true } });
    expect(能.map((x) => x.title).sort()).toEqual(["客户本身的老跟进", "潜客培育"]);
    const 跨 = await 以谁的身份(渠运, () => 跨客户跟进可见条件({ id: 渠运 }));
    const 跨能 = await raw.followUp.findMany({ where: { AND: [{ customerId: 甲 }, 跨!] }, select: { title: true } });
    expect(跨能.map((x) => x.title).sort()).toEqual(["客户本身的老跟进", "潜客培育"]);
    // 销售：条件里没有这一道（可见的都在）
    const 销条 = await 以谁的身份(销售, () => 跨客户跟进可见条件({ id: 销售 }));
    const 销能 = await raw.followUp.findMany({ where: { AND: [{ customerId: 甲 }, ...(销条 ? [销条] : [])] }, select: { title: true } });
    expect(销能.map((x) => x.title)).toContain("销售跟进");
  });

  it("客户列表「最近一句」：最近一条是别人记在已分出去的项目上的就不给这一句；自己记的给；销售看不受影响", async () => {
    const 行 = [{ id: 甲, lastFollowAt: 时刻(5) }, { id: 乙, lastFollowAt: 时刻(1) }];
    当(渠运);
    const 市 = await 以谁的身份(渠运, () => 列表最近一句们({ id: 渠运 }, 行, true));
    // 甲 最近一条是销售记的不挂项目的老跟进（不挂项目 = 不遮，沿用现状）
    expect(Object.keys(市)).toContain(甲);
    const 销 = await 以谁的身份(销售, () => 列表最近一句们({ id: 销售 }, 行, true));
    expect(销[甲]).toBeTruthy();
    // 造一条销售记在渠运建的项目上、比谁都新的沟通
    await 记(甲, 销售, "最新的销售跟进", 300, 项目["渠运建的项目"]);
    忘掉企业版范围();
    当(渠运);
    const 市2 = await 以谁的身份(渠运, () => 列表最近一句们({ id: 渠运 }, [{ id: 甲, lastFollowAt: 时刻(300) }], true));
    expect(市2[甲]).toBeUndefined();
    当(销售);
    const 销2 = await 以谁的身份(销售, () => 列表最近一句们({ id: 销售 }, [{ id: 甲, lastFollowAt: 时刻(300) }], true));
    expect(销2[甲]).toContain("最新的销售跟进");
    // 渠运自己记的、更新的一条（E-585）：给这一句
    await 记(甲, 渠运, "渠运最新自己记的", 301, 项目["渠运建的项目"]);
    忘掉企业版范围();
    当(渠运);
    const 市3 = await 以谁的身份(渠运, () => 列表最近一句们({ id: 渠运 }, [{ id: 甲, lastFollowAt: 时刻(301) }], true));
    expect(市3[甲]).toContain("渠运最新自己记的");
  });

  it("跨客户 AI：宽条件只排除别人记在已分出去的项目上的沟通，我自己记的不排除；销售没有这个条件", async () => {
    const 渠 = await 以谁的身份(渠运, () => 被遮沟通条件宽(渠运));
    expect(渠).not.toBeNull();
    const 我的 = await raw.followUp.findMany({ where: { ownerId: 渠运, NOT: 渠! }, select: { title: true } });
    expect(我的.map((x) => x.title)).toContain("潜客培育");
    const 别人的 = await raw.followUp.findMany({ where: { ownerId: 销售, NOT: 渠! }, select: { title: true } });
    expect(别人的.map((x) => x.title)).not.toContain("销售跟进");
    const 管 = await 以谁的身份(市管, () => 被遮沟通条件宽(市管));
    const 管的 = await raw.followUp.findMany({ where: { ownerId: 市管, NOT: 管! }, select: { title: true } });
    expect(管的.map((x) => x.title)).toContain("市管的潜客培育");
    expect(await 以谁的身份(销售, () => 被遮沟通条件宽(销售))).toBeNull();
  });

  it("已删项目上的沟通：客户页遮并计数，客户列表「最近一句」、左侧名单同口径（不因项目进回收站而露出）", async () => {
    const 丙 = (await raw.customer.create({ data: { name: "QA-丙", phone: "13800004721", salesOwnerId: 销售, creator: { create: { userId: 同事 } } } })).id;
    const 丙组 = (await raw.project.create({ data: { name: "丙进组", customerId: 丙, ownerId: 销售, creatorId: 同事 } })).id;
    await raw.projectMember.create({ data: { projectId: 丙组, userId: 渠运, inviteStatus: "JOINED" } });
    const 活 = (await raw.project.create({ data: { name: "丙的项目", customerId: 丙, ownerId: 销售, creatorId: 渠运 } })).id;
    const 删 = (await raw.project.create({ data: { name: "丙删掉的项目", customerId: 丙, ownerId: 销售, creatorId: 渠运 } })).id;
    await 记(丙, 销售, "活项目上的沟通", 500, 活);
    const 最新 = await 记(丙, 销售, "已删项目上的沟通", 501, 删);
    await raw.$executeRawUnsafe('UPDATE "Project" SET deletedAt = ? WHERE id = ?', new Date().toISOString(), 删);
    忘掉企业版范围();
    const 页 = await 看汇总(渠运, 丙);
    expect(页.rows).toEqual([]);
    expect(页.被遮).toEqual({ 条数: 2, 最近: 时刻(501).toISOString() });
    当(渠运);
    const 句 = await 以谁的身份(渠运, () => 列表最近一句们({ id: 渠运 }, [{ id: 丙, lastFollowAt: 时刻(501) }], true));
    expect(句[丙]).toBeUndefined();
    expect((await 以谁的身份(渠运, () => 被遮的沟通们({ id: 渠运 }, [最新]))).has(最新)).toBe(true);
    当(销售);
    expect(Object.keys(await 以谁的身份(销售, () => 被遮的沟通们({ id: 销售 }, [最新])))).toEqual([]);
  });

  it("按部门认的市场成员、没有市场角色、兼着销售（P-看-17）：进不去详情的项目上的沟通同样遮，自己负责的不遮", async () => {
    const 兼 = "fatt_jx";
    await raw.user.create({ data: { id: 兼, email: `${兼}@x.com`, name: 兼, password: "x", role: "SALES" } });
    const 市场部 = (await raw.entDept.findFirst({ where: { name: "市场部" } }))!.id;
    await raw.entMember.create({ data: { userId: 兼, bizRole: "sales", deptId: 市场部 } });
    const 己 = (await raw.customer.create({ data: { name: "QA-兼销客户", phone: "13800004731", salesOwnerId: 兼, creator: { create: { userId: 兼 } } } })).id;
    const 己项目 = (await raw.project.create({ data: { name: "兼销自己的项目", customerId: 己, ownerId: 兼, creatorId: 兼 } })).id;
    const 他项目 = (await raw.project.create({ data: { name: "兼销建、已分给同事的项目", customerId: 己, ownerId: 同事, creatorId: 兼 } })).id;
    await 记(己, 同事, "同事在我项目上记的", 600, 己项目);
    await 记(己, 同事, "同事项目上的沟通", 601, 他项目);
    忘掉企业版范围();
    const ids = await 以谁的身份(兼, () => 被遮项目们({ id: 兼 }, [己项目, 他项目]));
    expect([...ids]).toEqual([他项目]);
    // 销售、销管不在市场部的：不遮
    expect([...(await 以谁的身份(同事, () => 被遮项目们({ id: 同事 }, [己项目, 他项目])))]).toEqual([]);
  });

  it("宽条件：部门市场兼销售管理，下属负责的项目上的沟通不遮；自己建、已分给别人的才遮（P-看-17）", async () => {
    const 兼管 = "fatt_jg", 下属 = "fatt_xj";
    for (const id of [兼管, 下属]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES" } });
    const 市场部 = (await raw.entDept.findFirst({ where: { name: "市场部" } }))!.id;
    await raw.entMember.createMany({ data: [{ userId: 兼管, bizRole: "sales_mgr", deptId: 市场部 }, { userId: 下属, bizRole: "sales", managerId: 兼管 }] });
    const c = (await raw.customer.create({ data: { name: "QA-兼销管客户", phone: "13800004741", salesOwnerId: 下属, creator: { create: { userId: 下属 } } } })).id;
    const 下属项目 = (await raw.project.create({ data: { name: "下属自己建的项目", customerId: c, ownerId: 下属, creatorId: 下属 } })).id;
    const 我建分出 = (await raw.project.create({ data: { name: "兼管建、分给下属的项目", customerId: c, ownerId: 下属, creatorId: 兼管 } })).id;
    await 记(c, 兼管, "下属项目上的沟通", 700, 下属项目);
    await 记(c, 下属, "我建分出去的项目上的沟通", 701, 我建分出);
    await 记(c, 兼管, "我建分出去、我自己记的", 702, 我建分出);
    忘掉企业版范围();
    const 条 = await 以谁的身份(兼管, () => 被遮沟通条件宽(兼管));
    expect(条).not.toBeNull();
    const 能 = await raw.followUp.findMany({ where: { customerId: c, NOT: 条! }, select: { title: true } });
    expect(能.map((x) => x.title).sort()).toEqual(["下属项目上的沟通", "我建分出去、我自己记的"]);
  });

  it("不遮的四种（市场管理视角）：组员、公海、实线下属负责的、等我复核的", async () => {
    const c = (await raw.customer.create({ data: { name: "QA-不遮客户", phone: "13800004751", salesOwnerId: 销售, creator: { create: { userId: 渠运 } } } })).id;
    const 建 = async (名: string, ownerId: string, creatorId: string, extra: object = {}) => (await raw.project.create({ data: { name: 名, customerId: c, ownerId, creatorId, ...extra } })).id;
    const 组员项目 = await 建("不遮-我是组员", 销售, 同事);
    await raw.projectMember.create({ data: { projectId: 组员项目, userId: 市管, inviteStatus: "JOINED" } });
    const 公海项目 = await 建("不遮-公海", 销售, 同事, { pooledAt: new Date() });
    const 下属项目 = await 建("不遮-实线下属负责", 渠运, 渠运);
    const 复核项目 = await 建("不遮-等我复核", 销售, 渠运);
    await raw.entLeadVerify.create({ data: { projectId: 复核项目, verdict: "初验无效", pending: "市场复核" } });
    const 对照 = await 建("对照-别人的项目", 销售, 同事);
    忘掉企业版范围();
    const 遮 = await 以谁的身份(市管, () => 被遮项目们({ id: 市管 }, [组员项目, 公海项目, 下属项目, 复核项目, 对照]));
    expect([...遮]).toEqual([对照]);
  });

  it("E-585 记录人分：A（渠运）在已分给销售 B 的客户上自己记 1 条带截图、B 记 1 条带截图——A 看自己那条正文 + 截图，B 那条只计数 + 最近时间；销售 / 销管 / 总管理不受影响", async () => {
    const 总 = "fatt_zg";
    await raw.user.create({ data: { id: 总, email: `${总}@x.com`, name: 总, password: "x", role: "SALES" } });
    await raw.entMember.create({ data: { userId: 总, bizRole: "director" } });
    const 戊 = (await raw.customer.create({ data: { name: "QA-戊", phone: "13800004761", salesOwnerId: 销售, creator: { create: { userId: 同事 } } } })).id;
    const 戊组 = (await raw.project.create({ data: { name: "戊进组", customerId: 戊, ownerId: 销售, creatorId: 同事 } })).id;
    await raw.projectMember.createMany({ data: [{ projectId: 戊组, userId: 渠运, inviteStatus: "JOINED" }, { projectId: 戊组, userId: 市管, inviteStatus: "JOINED" }] });
    const P = (await raw.project.create({ data: { name: "戊的项目", customerId: 戊, ownerId: 销售, creatorId: 渠运 } })).id;
    await 记(戊, 渠运, "A自己记的", 800, P, 1);
    await 记(戊, 销售, "B记的", 801, P, 1);
    忘掉企业版范围();
    const A = await 看汇总(渠运, 戊);
    expect(A.rows.map((x) => x.title)).toEqual(["A自己记的"]);
    expect(附件of(A.rows)).toEqual({ "A自己记的": ["A自己记的-0.png"] });
    expect(A.被遮).toEqual({ 条数: 1, 最近: 时刻(801).toISOString() });
    expect(JSON.stringify(A)).not.toContain("B记的\"");
    expect(JSON.stringify(A)).not.toContain("B记的-0");
    // 截图接口（GET /api/attachments/<id> 同一道 认附件父记录）：A 取自己的放行、取 B 的 404；A 删 B 的也不行
    const 附件id = (标题: string) => 附件们.find((a) => a.followUpId === 沟通[标题])!.id;
    const 取 = async (谁: string, 标题: string, 要改: boolean | "删" = false) => {
      当(谁);
      const a = await raw.attachment.findFirstOrThrow({ where: { id: 附件id(标题) } });
      return 以谁的身份(谁, () => 认附件父记录(a, 要改));
    };
    expect("错" in (await 取(渠运, "A自己记的"))).toBe(false);
    const 挡 = await 取(渠运, "B记的");
    expect("错" in 挡 && 挡.状态).toBe(404);
    expect("错" in (await 取(渠运, "B记的", "删"))).toBe(true);
    // 逐条判（名单 / 列表最近一句）与 AI 条件同一尺
    当(渠运);
    const 遮们 = await 以谁的身份(渠运, () => 被遮的沟通们({ id: 渠运 }, [沟通["A自己记的"], 沟通["B记的"]]));
    expect([...遮们]).toEqual([沟通["B记的"]]);
    // 翻页 / 重读 / AI 查询条件：A 只拿到自己那条
    const 条件 = await 以谁的身份(渠运, () => 客户跟进可见条件({ id: 渠运 }, 戊));
    expect((await raw.followUp.findMany({ where: { AND: [{ customerId: 戊 }, 条件!] }, select: { title: true } })).map((x) => x.title)).toEqual(["A自己记的"]);
    // 销售：两条都看得到、两条截图都放行
    const 销 = await 看汇总(销售, 戊);
    expect(销.被遮).toBeUndefined();
    expect(销.rows.map((x) => x.title).sort()).toEqual(["A自己记的", "B记的"]);
    expect("错" in (await 取(销售, "A自己记的"))).toBe(false);
    expect("错" in (await 取(销售, "B记的"))).toBe(false);
    // 总管理：不受影响
    const 总看 = await 看汇总(总, 戊);
    expect(总看.被遮).toBeUndefined();
    expect(总看.rows.map((x) => x.title).sort()).toEqual(["A自己记的", "B记的"]);
    expect("错" in (await 取(总, "B记的"))).toBe(false);
    // 销管（销售管理，带着 销售 当下属）：不受影响
    const 销管 = "fatt_xg";
    await raw.user.create({ data: { id: 销管, email: `${销管}@x.com`, name: 销管, password: "x", role: "SALES" } });
    await raw.entMember.create({ data: { userId: 销管, bizRole: "sales_mgr" } });
    await raw.entMember.update({ where: { userId: 销售 }, data: { managerId: 销管 } });
    忘掉企业版范围();
    const 管 = await 看汇总(销管, 戊);
    expect(管.被遮).toBeUndefined();
    expect(管.rows.map((x) => x.title).sort()).toEqual(["A自己记的", "B记的"]);
    await raw.entMember.update({ where: { userId: 销售 }, data: { managerId: null } });
    忘掉企业版范围();
    // 市场管理（别人）看：A、B 两条都不是他记的，全遮
    const 市 = await 看汇总(市管, 戊);
    expect(市.rows).toEqual([]);
    expect(市.被遮?.条数).toBe(2);
  });

  it("客户页提示条（源码钉）：全被遮时不再出「还没有沟通记录」、卡片标题数含被遮的、提示条带 title 悬停全文且时间单独不被截", () => {
    const 源 = fs.readFileSync(path.resolve(__dirname, "../src/app/(app)/customers/[id]/RecordView.tsx"), "utf8");
    expect(源).toContain("已分出去的项目上别人记的沟通");
    expect(源).toContain('entries.length === 0 && !(被遮沟通 && filter === "全部")');
    expect(源).toContain("history.rows.length + (被遮沟通?.条数 ?? 0)");
    expect(源).toMatch(/className="rec-hidden-follows"[^>]*title=/);
    const 样式 = fs.readFileSync(path.resolve(__dirname, "../src/app/globals.css"), "utf8");
    expect(样式).toMatch(/\.rec-hidden-follows-m \{[^}]*flex: none/);
  });
});
