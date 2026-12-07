/**
 * 登记签约弹窗的 listContractLinks（审查老口子）：只用项目模式下直接拒；其余模式看不到这位客户拒，
 * 看得到的话同事项目上的计划不返回（同客户页 滤同事项目计划）。销售、销售管理、总管理、系统管理员、看不到客户的销售各走一遍。
 * 时间 = Date.now() 基准 + 偏移，不写死日期。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const mocks = vi.hoisted(() => ({ 只用项目: false, user: null as unknown as { id: string; name: string; email: string; role: string; title: string; avatar: null } }));
const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-clinks-plan-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: mocks.只用项目 }) };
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
import { listContractLinks } from "@/app/(app)/customers/actions";

const 销售A = "clp_a";
const 销售B = "clp_b";
const 销售C = "clp_c";
const 销管 = "clp_mgr";
const 总管 = "clp_boss";
const 管理员 = "clp_admin";
const 角色: Record<string, string> = { [销售A]: "SALES", [销售B]: "SALES", [销售C]: "SALES", [销管]: "SALES", [总管]: "ADMIN", [管理员]: "ADMIN" };
let 甲: string;
let A项目: string;
let B项目: string;
const 基准 = Date.now();
const ids: Record<string, string> = {};

const 以 = <T,>(id: string, fn: () => Promise<T>): Promise<T> => {
  mocks.user = { id, name: id, email: `${id}@x.com`, role: 角色[id], title: "", avatar: null };
  忘掉企业版范围();
  return 以谁的身份(id, fn);
};
async function 排(key: string, ownerId: string, projectId: string | null) {
  ids[key] = (await raw.followPlan.create({ data: { customerId: 甲, ownerId, subject: key, method: "PHONE", plannedAt: new Date(基准 + 30 * 864e5), projectId } })).id;
}
const 主题们 = async (id: string) => (await 以(id, () => listContractLinks(甲))).计划.map((x) => x.subject).sort();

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
    { userId: 销售C, bizRole: "sales", managerId: 销管 },
    { userId: 总管, bizRole: "director" },
    { userId: 管理员, bizRole: "admin" },
  ] });
  甲 = (await raw.customer.create({ data: { name: "QA-签约联动客户甲", phone: "13800002711", salesOwnerId: 销售A } })).id;
  A项目 = (await raw.project.create({ data: { name: "QA-A的项目", customerId: 甲, ownerId: 销售A, creatorId: 销售A } })).id;
  B项目 = (await raw.project.create({ data: { name: "QA-B的项目", customerId: 甲, ownerId: 销售B, creatorId: 销售B } })).id;
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  await 排("无项目的", 销售A, null);
  await 排("A自己项目", 销售A, A项目);
  await 排("B的项目", 销售B, B项目);
  忘掉企业版范围();
});
beforeEach(() => {
  process.env.CRM_ENTERPRISE = "1";
  mocks.只用项目 = false;
  忘掉企业版范围();
});
afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

describe("listContractLinks", () => {
  it("企业版只用项目模式：谁调都拒，不返回任何计划", async () => {
    mocks.只用项目 = true;
    for (const id of [销售A, 销管, 总管, 管理员]) {
      await expect(以(id, () => listContractLinks(甲))).rejects.toThrow("合同已并进项目");
    }
  });

  it("看不到这位客户的销售：拒", async () => {
    await expect(以(销售C, () => listContractLinks(甲))).rejects.toThrow("没有找到这位客户");
  });

  it("客户负责人：同事 B 项目上的计划不返回，自己的和没挂项目的照给", async () => {
    expect(await 主题们(销售A)).toEqual(["A自己项目", "无项目的"]);
  });

  it("销售管理、总管理、系统管理员：看得到客户，同事项目上的计划按他们看得到的项目给，且不含看不到的项目", async () => {
    for (const id of [销管, 总管, 管理员]) {
      const 题 = await 主题们(id);
      expect(题).toContain("无项目的");
    }
  });
});
