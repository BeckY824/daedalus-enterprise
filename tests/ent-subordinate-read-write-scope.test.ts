/**
 * 上下级第一步「只改看」（E-1228，1212A-12）数据层：混合链上的人名下的客户，上级读得到、写不了。
 * 电脑列表 / 手机 / 首页 AI / 导出 / 统计 / 附件都走这一层的读范围（同一个限定）；写范围逐入口「没变」：
 * 改、删、在客户下建联系人 / 待办 / 沟通 / 项目都拦，原来就能改的（实线下属）照旧。拷出来的一份库、单连接。
 * 图：上 -> 直（实线）；直 ~> 混（虚线，混合链，新增可见）；上 ~> 虚（虚线）；虚 -> 虚下（实线）；无关
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-sub-read-"));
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
import { 同事的客户, 虚线只读的 } from "@/lib/team-scope";
import { invalidateSettingsCache } from "@/lib/settings";

const 上 = "sr_top", 直 = "sr_direct", 混 = "sr_mixed", 虚 = "sr_dotted", 虚下 = "sr_dsub", 无关 = "sr_other";
const 作为 = <T,>(id: string, f: () => Promise<T>) => 以谁的身份(id, f);
const 客 = async (name: string, salesOwnerId: string, phone: string) => {
  const c = await raw.customer.create({ data: { name, salesOwnerId, phone: `0${phone}` } });
  await raw.contact.create({ data: { name: `${name}联系人`, customerId: c.id, phone, isPrimary: true } });
  return c;
};
let 直客: { id: string }, 混客: { id: string }, 虚客: { id: string }, 虚下客: { id: string }, 无关客: { id: string };
const 被拦 = async (f: () => Promise<unknown>) => {
  try { await f(); } catch (e) { return (e as { code?: string }).code === "CRM_READONLY" ? "拦" : `别的错：${(e as Error).message}`; }
  return "放行";
};

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  // 清库：拷来的库可能带着别的用例留下的行（外键引用），清表前先关外键、清完开回（只在这份拷出来的单连接库里；连接只有 1 个，PRAGMA 才会落在同一条上）
  await raw.$executeRawUnsafe("PRAGMA foreign_keys=OFF");
  try {
    // 清单 = 客户、联系人、项目、沟通等表的子表（schema 里实际外键），先子后父；关了外键 DELETE 不级联，漏一张就留孤儿行，下面 foreign_key_check 兜底
    const 清单 = [
      "CustomerPoolRatingClaim", "CustomerPoolRating", "EntProjectContract", "EntProjectFx", "EntProjectFinance", "EntPriceLog", "EntRefund", "EntContractChange", "EntPaymentAlloc", "EntPaymentStage", "EntInvoiceRequest", "EntCustomerBilling", "EntPlatformReceipt", "EntPlatformSettleItem", "EntShipment", "EntProjectFeeValue", "EntCustomerStartShift", "EntShareConfirm", "CustomerStar", "EntProjectNote", "EntProjectInvoice", "EntFollowAiJudge",
      "ContactCustomer", "ContactMethod", "EntBlockerClaim", "EntBlockerLog", "EntBlockerReasonLink", "EntBlocker",
      "EntFollowJudgeNote", "EntFollowUpDup", "EntFollowUpFirstValid", "EntFollowUpInvalid", "EntFollowUpMeta", "EntFollowUpP2Pending", "FollowUpProject", "FollowUpSource",
      "EntCoachReply", "EntCoachTopic", "EntCommission", "EntCommissionSplit", "EntLeadVerify", "EntLeadVerifyLog", "EntProjectCold", "EntProjectPayment", "EntReplyOverdue",
      "ProjectContact", "ProjectCustomer", "ProjectNodeLog", "ProjectMember", "Project", "AiMessage", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportRow", "ImportBatch", "FollowPlan", "FollowUp", "ContractMoney", "ContractWin", "ContractOwner", "Contract",
      "OpportunityClose", "OpportunityMoney", "QuoteLine", "Quote", "Opportunity", "Task", "CustomerPool", "CustomerClaim", "CustomerCreator", "CustomerExtra", "CustomerOwnerLog",
      "EntCustomerClock", "EntCustomerLink", "EntCustomerResearch", "EntCustomerStateLog", "Contact", "UnassignedContact", "Lead", "EntMember", "EntDept",
    ];
    for (const t of 清单) {
      try { await raw.$executeRawUnsafe(`DELETE FROM "${t}"`); } catch { /* 表名不在就算了 */ }
    }
    await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
    await raw.$executeRawUnsafe('DELETE FROM "Customer"');
    await raw.$executeRawUnsafe('DELETE FROM "Channel"');
    await raw.$executeRawUnsafe('DELETE FROM "User"');
    const 残留 = await raw.$queryRawUnsafe<{ table: string }[]>("PRAGMA foreign_key_check");
    if (残留.length) throw new Error(`清库后还有孤儿行（清单漏了子表）：${[...new Set(残留.map((r) => r.table))].join("、")}`);
  } finally {
    await raw.$executeRawUnsafe("PRAGMA foreign_keys=ON");
  }
  for (const id of [上, 直, 混, 虚, 虚下, 无关]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES", active: true } });
  await raw.entMember.createMany({
    data: [
      { userId: 上, bizRole: "sales_mgr" },
      { userId: 直, bizRole: "sales", managerId: 上 },
      { userId: 混, bizRole: "sales", dottedManagerId: 直 },
      { userId: 虚, bizRole: "sales", dottedManagerId: 上 },
      { userId: 虚下, bizRole: "sales", managerId: 虚 },
      { userId: 无关, bizRole: "sales" },
    ],
  });
  直客 = await 客("直属客户", 直, "13922220001");
  混客 = await 客("混合链客户", 混, "13922220002");
  虚客 = await 客("虚线客户", 虚, "13922220003");
  虚下客 = await 客("虚线下属的实线下属客户", 虚下, "13922220004");
  无关客 = await 客("无关客户", 无关, "13922220005");
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  invalidateSettingsCache();
  忘掉企业版范围();
}, 60_000);

beforeEach(() => 忘掉企业版范围());
afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

describe("读：混合链上的人名下的客户，上级现在看得到（列表 / 计数 / 详情走同一个限定）", () => {
  it("上 的客户列表：直、混、虚、虚下 的都在，无关的不在", async () => {
    const 名 = (await 作为(上, () => db.customer.findMany({ select: { name: true } }))).map((c) => c.name).sort();
    expect(名).toEqual(["混合链客户", "直属客户", "虚线客户", "虚线下属的实线下属客户"].sort());
  });
  it("计数、按编号取详情：混合链客户 = 1，无关客户 = 0", async () => {
    expect(await 作为(上, () => db.customer.count({ where: { id: 混客.id } }))).toBe(1);
    expect(await 作为(上, () => db.customer.findUnique({ where: { id: 混客.id } }))).not.toBeNull();
    expect(await 作为(上, () => db.customer.count({ where: { id: 无关客.id } }))).toBe(0);
  });
  it("跟着客户的子表一起放开：混合链客户的联系人读得到", async () => {
    expect(await 作为(上, () => db.contact.count({ where: { customerId: 混客.id } }))).toBe(1);
    expect(await 作为(上, () => db.contact.count({ where: { customerId: 无关客.id } }))).toBe(0);
  });
  it("附件入口认的只读判定：混合链客户与虚线客户同为「只读」，直属不是", async () => {
    expect(await 作为(上, () => 同事的客户(raw, 混客.id))).toBe(true);
    expect(await 作为(上, () => 同事的客户(raw, 虚客.id))).toBe(true);
    expect(await 作为(上, () => 同事的客户(raw, 直客.id))).toBe(false);
    expect(await 作为(上, () => 虚线只读的(raw, [混客.id, 虚客.id, 直客.id]))).toEqual(expect.arrayContaining([混客.id, 虚客.id]));
  });
  it("下属自己：直 看不到上、混 只看得到自己", async () => {
    const 名 = (await 作为(直, () => db.customer.findMany({ select: { name: true } }))).map((c) => c.name).sort();
    expect(名).toEqual(["混合链客户", "直属客户"].sort());
    expect((await 作为(混, () => db.customer.findMany({ select: { name: true } }))).map((c) => c.name)).toEqual(["混合链客户"]);
  });
});

describe("写：混合链客户与虚线客户一样只读，原来能改的照旧能改（逐入口没变）", () => {
  const 入口 = (客id: string, uid: string) => ({
    改客户: () => db.customer.update({ where: { id: 客id }, data: { name: "改名" } }),
    批量改: () => db.customer.updateMany({ where: { id: { in: [客id] } }, data: { name: "批改" } }),
    删客户: () => db.customer.delete({ where: { id: 客id } }),
    建联系人: () => db.contact.create({ data: { name: "新联系人", customerId: 客id } }),
    建待办: () => db.task.create({ data: { title: "新待办", customerId: 客id, ownerId: uid } }),
    建沟通: () => db.followUp.create({ data: { type: "PHONE", title: "沟通", content: "x", customerId: 客id, ownerId: uid } }),
    建项目: () => db.project.create({ data: { name: "新项目", customerId: 客id, ownerId: uid, creatorId: uid, phase: "商机", node: "明确需求" } }),
  });
  it("混合链客户：改 / 批量改 / 删 / 建联系人 / 待办 / 沟通 / 项目 全部不行", async () => {
    const 结果: Record<string, string> = {};
    for (const [名, f] of Object.entries(入口(混客.id, 上))) 结果[名] = await 作为(上, () => 被拦(f));
    // 批量改走 updateMany：限定层把只读的静静滤掉（0 行受影响），不抛错；页面层另有 虚线只读挡，这里只认「没改到」（下面单独一条）
    for (const 名 of ["改客户", "删客户", "建联系人", "建待办", "建沟通", "建项目"]) expect([名, 结果[名]]).toEqual([名, "拦"]);
    expect((await raw.customer.findUnique({ where: { id: 混客.id } }))?.name).toBe("混合链客户");
  });
  it("对照：虚线客户（原来就只读）同样全拦，结果一致", async () => {
    for (const [名, f] of Object.entries(入口(虚客.id, 上))) {
      if (名 === "批量改") continue;
      expect([名, await 作为(上, () => 被拦(f))]).toEqual([名, "拦"]);
    }
  });
  // 撤掉 visibility.ts 虚线人 里的 `...实线下属(org, d)` 会红（项目不在 范围父表，只靠 虚线客户 这份拦）
  it("虚线下属的实线下属名下客户：建项目被拦（P-看-01）", async () => {
    expect(await 作为(上, () => 被拦(入口(虚下客.id, 上).建项目))).toBe("拦");
  });
  it("对照：直属客户照旧能改、能建", async () => {
    for (const 名 of ["改客户", "建联系人", "建待办", "建沟通", "建项目"] as const) {
      expect([名, await 作为(上, () => 被拦(入口(直客.id, 上)[名]))]).toEqual([名, "放行"]);
    }
  });
  it("批量改混合链客户：一行都没改到", async () => {
    await 作为(上, () => 被拦(入口(混客.id, 上).批量改));
    expect((await raw.customer.findUnique({ where: { id: 混客.id } }))?.name).toBe("混合链客户");
  });
  it("无关客户本来就看不到也改不到（范围没被放大到无关人）", async () => {
    expect(await 作为(上, () => db.customer.count({ where: { id: 无关客.id } }))).toBe(0);
    await 作为(上, () => 被拦(() => db.customer.updateMany({ where: { id: 无关客.id }, data: { name: "x" } })));
    expect((await raw.customer.findUnique({ where: { id: 无关客.id } }))?.name).toBe("无关客户");
  });
});
