/**
 * 客户页同事项目上的计划，服务端写也要拦（P0-3 补，P-看-12、P-界面-62）：页面已把它藏起来，
 * 但客户负责人（销售）传 id 直接改 / 删 / 完成 / 顺手完成 / 撤销记一笔 照旧过得了 客户事项挡。
 * 现在同一口径：挂在同事项目上、不是本人的、项目不在我看得到的那份里 = 拒；没挂项目的、本人的、自己项目上的照旧。
 * 销售、销售管理、总管理、系统管理员各走一遍（真库、真组织架构）。时间 = Date.now() 基准 + 偏移，不写死日期。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const mocks = vi.hoisted(() => ({ user: null as unknown as { id: string; name: string; email: string; role: string; title: string; avatar: null } }));
const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-cplan-write-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, redirect: () => { throw new Error("REDIRECT"); } }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 同事项目计划挡, 同事项目计划话 } from "@/lib/enterprise/plan-project-guard";
import { savePlan, deletePlan, completePlan, saveFollowUp, 撤销记一笔 } from "@/app/(app)/customers/[id]/actions";

const 销售A = "cplw_a";
const 销售B = "cplw_b";
const 销管 = "cplw_mgr";
const 总管 = "cplw_boss";
const 管理员 = "cplw_admin";
const 市场 = "cplw_mkt";
const 角色: Record<string, string> = { [销售A]: "SALES", [销售B]: "SALES", [销管]: "SALES", [市场]: "SALES", [总管]: "ADMIN", [管理员]: "ADMIN" };
let 甲: string;
let A项目: string;
let B项目: string;
const 基准 = Date.now();

const 以 = <T,>(id: string, fn: () => Promise<T>): Promise<T> => {
  mocks.user = { id, name: id, email: `${id}@x.com`, role: 角色[id], title: "", avatar: null };
  忘掉企业版范围();
  return 以谁的身份(id, fn);
};
async function 排(subject: string, ownerId: string, projectId: string | null, 天 = 1) {
  return (await raw.followPlan.create({ data: { customerId: 甲, ownerId, subject, method: "PHONE", plannedAt: new Date(基准 + (30 + 天) * 864e5), projectId } })).id;
}
const 存在 = async (id: string) => (await raw.followPlan.findUnique({ where: { id } })) != null;
const 改参 = (id: string, subject: string) => ({ id, customerId: 甲, subject, plannedAt: new Date(基准 + 40 * 864e5).toISOString(), method: "PHONE" });

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["EntFollowUpMeta", "EntBlocker", "FollowUpProject", "ProjectMember", "ProjectContact", "ProjectCustomer", "ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const id of Object.keys(角色)) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: 角色[id] } });
  await raw.entMember.createMany({ data: [
    { userId: 销管, bizRole: "sales_mgr" },
    { userId: 销售A, bizRole: "sales", managerId: 销管 },
    { userId: 销售B, bizRole: "sales", managerId: 销管 },
    { userId: 市场, bizRole: "marketing_mgr" },
    { userId: 总管, bizRole: "director" },
    { userId: 管理员, bizRole: "admin" },
  ] });
  甲 = (await raw.customer.create({ data: { name: "QA-写计划客户甲", phone: "13800002702", salesOwnerId: 销售A } })).id;
  A项目 = (await raw.project.create({ data: { name: "QA-A的项目", customerId: 甲, ownerId: 销售A, creatorId: 销售A } })).id;
  B项目 = (await raw.project.create({ data: { name: "QA-B的项目", customerId: 甲, ownerId: 销售B, creatorId: 销售B } })).id;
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

describe("销售（客户负责人）动同事项目上的计划：服务端拦", () => {
  it("改：savePlan 改 B 项目上 B 的计划被拒，原文不变", async () => {
    const id = await 排("B项目计划-改", 销售B, B项目);
    const r = await 以(销售A, () => savePlan(改参(id, "被A改了")));
    expect(r.ok).toBe(false);
    expect((await raw.followPlan.findUnique({ where: { id } }))!.subject).toBe("B项目计划-改");
  });
  it("删：deletePlan 被拒，计划还在", async () => {
    const id = await 排("B项目计划-删", 销售B, B项目);
    const r = await 以(销售A, () => deletePlan(id));
    expect(r.ok).toBe(false);
    expect(await 存在(id)).toBe(true);
  });
  it("完成：completePlan 被拒，没完成", async () => {
    const id = await 排("B项目计划-完成", 销售B, B项目);
    const r = await 以(销售A, () => completePlan(id));
    expect(r.ok).toBe(false);
    expect((await raw.followPlan.findUnique({ where: { id } }))!.done).toBe(false);
  });
  it("自己项目上的、自己名下的照旧能删、能改；市场留下的不挂项目计划被拒（E-927）", async () => {
    const 市场的 = await 排("市场留下的客户层计划", 市场, null);
    const A的 = await 排("A项目计划", 销售A, A项目);
    expect((await 以(销售A, () => deletePlan(市场的))).ok).toBe(false);
    expect(await 存在(市场的)).toBe(true);
    expect((await 以(销售A, () => savePlan(改参(A的, "A改自己的")))).ok).toBe(true);
    expect((await 以(销售A, () => completePlan(A的))).ok).toBe(true);
  });
  it("E-925：别人名下不挂项目的计划（销售 B 的客户层计划）：客户负责人 A 改 / 删 / 完成都被拒，计划不变；销售 B 自己照旧能动", async () => {
    const id = await 排("B客户层计划", 销售B, null);
    expect((await 以(销售A, () => savePlan(改参(id, "A想改")))).ok).toBe(false);
    expect((await 以(销售A, () => deletePlan(id))).ok).toBe(false);
    expect((await 以(销售A, () => completePlan(id))).ok).toBe(false);
    const 行 = await raw.followPlan.findUnique({ where: { id } });
    expect(行!.subject).toBe("B客户层计划");
    expect(行!.done).toBe(false);
    expect((await 以(销售B, () => savePlan(改参(id, "B改自己的")))).ok).toBe(true);
  });
  it("B 自己动自己项目上的计划照旧可以（本人的永远留下）", async () => {
    const id = await 排("B自己的", 销售B, B项目);
    expect((await 以(销售B, () => savePlan(改参(id, "B改自己的")))).ok).toBe(true);
  });
});

describe("销售管理、总管理、系统管理员：看得到的项目，同事项目这一道不拦", () => {
  // 他们能不能写由 客户事项挡 管（销售管理、总管理只看、系统管理员只读，另有规矩）；这里只证明新加的这一道对他们放行
  for (const [名, id] of [["销售管理（A、B 的上级）", 销管], ["总管理", 总管], ["系统管理员", 管理员]] as const) {
    it(`${名}：B 项目上的计划，同事项目挡放行；写操作回的话也不是同事项目话`, async () => {
      const 计划id = await 排(`B项目计划-${名}`, 销售B, B项目);
      expect(await 以(id, () => 同事项目计划挡({ id, role: 角色[id] }, 计划id))).toBeNull();
      const r = await 以(id, () => completePlan(计划id));
      if (!r.ok) expect(r.error).not.toBe(同事项目计划话);
    });
  }
  it("销售 A 对同一条：同事项目挡拒（话是同事项目话）", async () => {
    const 计划id = await 排("B项目计划-A", 销售B, B项目);
    expect(await 以(销售A, () => 同事项目计划挡({ id: 销售A, role: "SALES" }, 计划id))).toBe(同事项目计划话);
  });
});

describe("接线：每个会动已有计划的服务端入口都过 同事项目计划挡", () => {
  it("savePlan（改）、deletePlan、completePlan、saveFollowUp 顺手完成计划（客户在手 + 公海各一处）、撤销记一笔", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../src/app/(app)/customers/[id]/actions.ts"), "utf8");
    expect(src.match(/同事项目计划挡\(/g)?.length).toBe(6);
  });
});

const 记参 = (customerId: string, 完成计划: string, projectId?: string) => ({
  customerId, type: "PHONE", content: "电话沟通了下一步安排，客户确认了时间", status: "已完成",
  occurredAt: new Date().toISOString(), ...(projectId ? { projectId } : {}), 附带: { tasks: [], 完成计划 },
});

describe("顺手完成计划、撤销记一笔：同事项目计划也拦（审后必改）", () => {
  it("saveFollowUp 带「完成计划」= B 项目计划：被拒，计划没完成", async () => {
    const id = await 排("B项目计划-顺手完成", 销售B, B项目);
    const r = await 以(销售A, () => saveFollowUp(记参(甲, id, A项目)));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe(同事项目计划话);
    expect((await raw.followPlan.findUnique({ where: { id } }))!.done).toBe(false);
  });
  it("saveFollowUp 公海客户上带 B 项目计划：事务前就拒，计划没完成", async () => {
    const 乙 = (await raw.customer.create({ data: { name: "QA-写计划公海乙", phone: "13800002703", salesOwnerId: 销售B } })).id;
    await raw.customerPool.create({ data: { customerId: 乙 } });
    const 乙B项目 = (await raw.project.create({ data: { name: "QA-乙的B项目", customerId: 乙, ownerId: 销售B, creatorId: 销售B } })).id;
    const id = (await raw.followPlan.create({ data: { customerId: 乙, ownerId: 销售B, subject: "公海B项目计划", method: "PHONE", plannedAt: new Date(基准 + 31 * 864e5), projectId: 乙B项目 } })).id;
    const 乙A项目 = (await raw.project.create({ data: { name: "QA-乙的A项目", customerId: 乙, ownerId: 销售A, creatorId: 销售A } })).id;
    const r = await 以(销售A, () => saveFollowUp(记参(乙, id, 乙A项目)));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe(同事项目计划话);
    expect((await raw.followPlan.findUnique({ where: { id } }))!.done).toBe(false);
  });
  it("撤销记一笔：计划id = B 项目计划被拒，计划没被改回", async () => {
    const 本人记的 = (await raw.followUp.create({ data: { customerId: 甲, ownerId: 销售A, type: "PHONE", title: "", content: "刚记的沟通内容", status: "已完成", occurredAt: new Date() } })).id;
    const id = await 排("B项目计划-撤销计划id", 销售B, B项目);
    await raw.followPlan.update({ where: { id }, data: { done: true, doneAt: new Date() } });
    const r = await 以(销售A, () => 撤销记一笔({ customerId: 甲, 跟进id: 本人记的, 计划id: id }));
    expect(r.ok).toBe(false);
    expect((await raw.followPlan.findUnique({ where: { id } }))!.done).toBe(true);
    expect(await raw.followUp.findUnique({ where: { id: 本人记的 } })).not.toBeNull();
  });
  it("撤销记一笔：下次计划id = B 项目计划不删（只删本人刚排的下一条）", async () => {
    const 本人记的 = (await raw.followUp.create({ data: { customerId: 甲, ownerId: 销售A, type: "PHONE", title: "", content: "刚记的沟通内容二", status: "已完成", occurredAt: new Date() } })).id;
    const 原计划 = await 排("A自己的原计划", 销售A, A项目);
    await raw.followPlan.update({ where: { id: 原计划 }, data: { done: true, doneAt: new Date() } });
    const B的 = await 排("B项目计划-撤销下次", 销售B, B项目);
    const A下次 = await 排("A刚排的下一条", 销售A, A项目);
    const r = await 以(销售A, () => 撤销记一笔({ customerId: 甲, 跟进id: 本人记的, 计划id: 原计划, 下次计划id: B的 }));
    expect(await 存在(B的)).toBe(true);
    // 本人刚排的下一条照旧能撤掉
    const 本人记的二 = (await raw.followUp.create({ data: { customerId: 甲, ownerId: 销售A, type: "PHONE", title: "", content: "刚记的沟通内容三", status: "已完成", occurredAt: new Date() } })).id;
    await raw.followPlan.update({ where: { id: 原计划 }, data: { done: true, doneAt: new Date() } });
    const r2 = await 以(销售A, () => 撤销记一笔({ customerId: 甲, 跟进id: 本人记的二, 计划id: 原计划, 下次计划id: A下次 }));
    expect(r2.ok).toBe(true);
    expect(await 存在(A下次)).toBe(false);
    expect(r.ok).toBe(true);
  });
});

describe("看得到项目的就放行（审后必改）", () => {
  it("A 是 B 项目已进组的组员：能完成 B 项目上的计划（挡放行）", async () => {
    await raw.projectMember.create({ data: { projectId: B项目, userId: 销售A, inviteStatus: "JOINED" } });
    try {
      const id = await 排("B项目计划-组员A", 销售B, B项目);
      expect(await 以(销售A, () => 同事项目计划挡({ id: 销售A, role: "SALES" }, id))).toBeNull();
      const r = await 以(销售A, () => completePlan(id));
      if (!r.ok) expect(r.error).not.toBe(同事项目计划话);
    } finally {
      await raw.projectMember.deleteMany({ where: { projectId: B项目, userId: 销售A } });
    }
  });
  it("同事负责、已交付结清、A 是客户负责人的项目上挂同事计划：A 能完成它（售后补进来的项目和页面一致）", async () => {
    const 结清 = (await raw.project.create({ data: { name: "QA-B已结清项目", customerId: 甲, ownerId: 销售B, creatorId: 销售B, phase: "订单", node: "交付", result: "交付结清" } })).id;
    const id = await 排("B结清项目计划", 销售B, 结清);
    expect(await 以(销售A, () => 同事项目计划挡({ id: 销售A, role: "SALES" }, id))).toBeNull();
    const r = await 以(销售A, () => completePlan(id));
    if (!r.ok) expect(r.error).not.toBe(同事项目计划话);
  });
});
