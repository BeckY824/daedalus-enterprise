/**
 * 教练叠加返工（P2-L3f，12-03）：只读客户补「全看」、数据层别人客户下不能新建（AI / server action 两条路）、号码只搜得到写得到的客户、回避豁免不靠叠加。
 * 拷出来的一份库、单连接。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-coach-stack3-"));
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
import { 教练看全部 } from "@/lib/enterprise/permissions";
import { 回避豁免 } from "@/lib/project/pool-owner";
import { 只读客户 } from "@/lib/team-scope";
import { invalidateSettingsCache } from "@/lib/settings";

const 销 = "s3_sales"; // sales + coach
const 管 = "s3_mgr"; // sales_mgr + coach
const 同事 = "s3_peer"; // sales
const 下属 = "s3_sub"; // sales，管 的实线下属
const 非下 = "s3_far"; // sales，不是管的下属
const 老板 = "s3_boss"; // director
const 组员 = "s3_member"; // sales，进了「进组项目」（非教练）
const 市场 = "s3_mkt"; // channel_ops
const 虚上 = "s3_dotted"; // sales_mgr，虚线管 虚下
const 虚下 = "s3_dsub"; // sales，虚线下属
const 管理兼教 = "s3_admincoach"; // director + coach（系统管理员兼教练）
const 总管兼教 = "s3_dircoach"; // director + coach，挂了条线（总管理兼教练）

const 作为 = <T,>(id: string, f: () => Promise<T>) => 以谁的身份(id, f);
const 存设置 = async (key: string, v: unknown) => {
  await raw.setting.upsert({ where: { key }, update: { value: JSON.stringify(v) }, create: { key, value: JSON.stringify(v) } });
  invalidateSettingsCache();
  忘掉企业版范围();
};
const 号们 = { 销: "13911110001", 同事: "13911110002", 下属: "13911110003", 非下: "13911110004" };
const 客 = async (name: string, salesOwnerId: string, phone: string) => {
  const c = await raw.customer.create({ data: { name, salesOwnerId, phone: `0${phone}` } });
  await raw.contact.create({ data: { name: `${name}联系人`, customerId: c.id, phone, isPrimary: true } });
  return c;
};
let 我的客: { id: string }, 同事的客: { id: string }, 下属的客: { id: string }, 非下的客: { id: string }, 公海的客: { id: string }, 进组的客: { id: string }, 虚下的客: { id: string };

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  // 清库：拷来的库可能带着别的用例留下的行（外键引用），清表前先关外键、清完开回（只在这份拷出来的单连接库里；连接只有 1 个，PRAGMA 才会落在同一条上）
  await raw.$executeRawUnsafe("PRAGMA foreign_keys=OFF");
  try {
    // 清单 = 客户、联系人、项目、沟通等表的子表（schema 里实际外键），先子后父；关了外键 DELETE 不级联，漏一张就留孤儿行，下面 foreign_key_check 兜底
    const 清单 = [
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
  for (const id of [销, 管, 同事, 下属, 非下, 老板, 组员, 市场, 虚上, 虚下, 管理兼教, 总管兼教]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES", active: true } });
  await raw.entMember.createMany({
    data: [
      { userId: 销, bizRole: "sales,coach" },
      { userId: 管, bizRole: "sales_mgr,coach" },
      { userId: 同事, bizRole: "sales" },
      { userId: 下属, bizRole: "sales", managerId: 管 },
      { userId: 非下, bizRole: "sales" },
      { userId: 老板, bizRole: "director" },
      { userId: 组员, bizRole: "sales" },
      { userId: 市场, bizRole: "channel_ops" },
      { userId: 虚上, bizRole: "sales_mgr" },
      { userId: 虚下, bizRole: "sales", dottedManagerId: 虚上 },
      { userId: 管理兼教, bizRole: "director,coach" },
      { userId: 总管兼教, bizRole: "director,coach", line: "线A" },
    ],
  });
  我的客 = await 客("我的客户", 销, 号们.销);
  同事的客 = await 客("同事客户", 同事, 号们.同事);
  下属的客 = await 客("下属客户", 下属, 号们.下属);
  非下的客 = await 客("非下客户", 非下, 号们.非下);
  进组的客 = await 客("进组客户", 同事, "13911110005");
  公海的客 = await raw.customer.create({ data: { name: "公海客户", salesOwnerId: 非下, phone: "00000000" } });
  await raw.customerPool.create({ data: { customerId: 公海的客.id } });
  const p = await raw.project.create({ data: { name: "进组项目", customerId: 进组的客.id, ownerId: 同事, creatorId: 同事, phase: "商机", node: "明确需求" } });
  await raw.projectMember.create({ data: { projectId: p.id, userId: 销, inviteStatus: "JOINED" } });
  await raw.projectMember.create({ data: { projectId: p.id, userId: 组员, inviteStatus: "JOINED" } });
  虚下的客 = await 客("虚下客户", 虚下, "13911110006");
  await 存设置(规则.按组织看客户.key, true);
}, 60_000);

beforeEach(() => 忘掉企业版范围());
afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

const 被拦 = async (f: () => Promise<unknown>) => {
  try { await f(); } catch (e) { return (e as { code?: string }).code === "CRM_READONLY" ? "拦" : `别的错：${(e as Error).message}`; }
  return "放行";
};

describe("教练兼销售：只读客户 认全看", () => {
  it("销售 + 教练：自己的 / 公海的 = false，同事的 = 全", async () => {
    const 问 = (c: { id: string }, owner: string | null) => 作为(销, () => 只读客户(raw, { id: c.id, salesOwnerId: owner })) ;
    expect(await 问(我的客, 销)).toBe(false);
    expect(await 作为(销, () => 只读客户(raw, { id: 公海的客.id, salesOwnerId: 非下, pool: {} }))).toBe(false);
    expect(await 问(同事的客, 同事)).toBe("全");
    expect(await 问(进组的客, 同事)).toBe("全");
  });
  it("销售管理 + 教练：下属的 = false，非下属的 = 全", async () => {
    expect(await 作为(管, () => 只读客户(raw, { id: 下属的客.id, salesOwnerId: 下属 }))).toBe(false);
    expect(await 作为(管, () => 只读客户(raw, { id: 非下的客.id, salesOwnerId: 非下 }))).toBe("全");
  });
  it("AI 路：做项目卡 删同事的客户 / 改同事客户的联系人，前置判断就拦下", async () => {
    const { 做项目卡 } = await import("@/lib/agent/apply-project");
    const { DEFAULT_BUSINESS } = await import("@/lib/business-config");
    const 卡 = (kind: string, c: { id: string }, targetId: string) => ({ id: "x", customerId: c.id, customerName: "x", reason: "测试", kind, targetId, targetName: "x", 改: [{ field: "position", value: "采购总监" }] }) as never;
    const 联系人 = await raw.contact.findFirst({ where: { customerId: 同事的客.id } });
    const 我 = { id: 销, name: 销, role: "SALES" };
    const 删 = await 作为(销, () => 做项目卡(卡("customer_delete", 同事的客, 同事的客.id), 我, DEFAULT_BUSINESS as never));
    expect(删).toMatchObject({ ok: false });
    expect(await raw.customer.count({ where: { id: 同事的客.id } })).toBe(1);
    const 改 = await 作为(销, () => 做项目卡(卡("contact_update", 同事的客, 联系人!.id), 我, DEFAULT_BUSINESS as never));
    expect(改).toMatchObject({ ok: false });
    expect((await raw.contact.findUnique({ where: { id: 联系人!.id } }))?.position ?? null).toBeNull();
  });
});

describe("教练兼销售：数据层别人客户下不能新建", () => {
  const 建们 = (客id: string, uid: string) => ({
    联系人: () => db.contact.create({ data: { name: "新联系人", customerId: 客id } }),
    待办: () => db.task.create({ data: { title: "新待办", customerId: 客id, ownerId: uid } }),
    跟进计划: () => db.followPlan.create({ data: { subject: "计划", plannedAt: new Date(), customerId: 客id, ownerId: uid } }),
    线索: () => db.lead.create({ data: { name: "新线索", customerId: 客id } }),
    项目: () => db.project.create({ data: { name: "新项目", customerId: 客id, ownerId: uid, creatorId: uid, phase: "商机", node: "明确需求" } }),
    沟通: () => db.followUp.create({ data: { type: "PHONE", title: "沟通", content: "x", customerId: 客id, ownerId: uid } }),
  });
  it("销售 + 教练：同事客户下 6 种都拦（直接走数据层，不经页面的 客户事项挡）", async () => {
    for (const [名, 建] of Object.entries(建们(同事的客.id, 销))) expect([名, await 作为(销, () => 被拦(建))]).toEqual([名, "拦"]);
  });
  it("销售 + 教练：自己的客户下照常能建", async () => {
    for (const [名, 建] of Object.entries(建们(我的客.id, 销))) expect([名, await 作为(销, () => 被拦(建))]).toEqual([名, "放行"]);
  });
  it("进了组的项目挂的客户：和别的组员一样，数据层不给直接建（沟通走项目入口）", async () => {
    const 建 = 建们(进组的客.id, 销);
    expect(await 作为(销, () => 被拦(建.沟通))).toBe("拦");
    expect(await 作为(销, () => 被拦(建.联系人))).toBe("拦");
    expect(await 作为(销, () => 被拦(建.待办))).toBe("拦");
  });
  it("交互式事务里也拦（不能在事务里另查，开事务前算好）；事务里新建的客户下接着建放行", async () => {
    const r = await 作为(销, () => db.$transaction(async (tx) => {
      const a = await 被拦(() => tx.contact.create({ data: { name: "事务内", customerId: 同事的客.id } }));
      const c = await tx.customer.create({ data: { name: "事务内新客户", salesOwnerId: 销, phone: "0139" } });
      const b = await 被拦(() => tx.contact.create({ data: { name: "事务内联系人", customerId: c.id } }));
      return { a, b };
    }));
    expect(r).toEqual({ a: "拦", b: "放行" });
  });
  it("销售管理 + 教练：下属客户下放行，非下属客户下拦", async () => {
    expect(await 作为(管, () => 被拦(() => db.contact.create({ data: { name: "下属下", customerId: 下属的客.id } })))).toBe("放行");
    expect(await 作为(管, () => 被拦(() => db.contact.create({ data: { name: "非下下", customerId: 非下的客.id } })))).toBe("拦");
  });
  it("纯销售和老板不受影响", async () => {
    expect(await 作为(同事, () => 被拦(() => db.contact.create({ data: { name: "自己的", customerId: 同事的客.id } })))).toBe("放行");
    expect(await 作为(老板, () => 被拦(() => db.contact.create({ data: { name: "老板", customerId: 同事的客.id } })))).toBe("放行");
  });
});

describe("反向守卫：不是教练的人，别人客户下建项目数据层照旧放行（审查 8）", () => {
  const 建项目 = (客id: string, uid: string) => () => db.project.create({ data: { name: "反向守卫项目", customerId: 客id, ownerId: uid, creatorId: uid, phase: "商机", node: "明确需求" } });
  it("非教练的项目组员：在进组的项目客户下建项目照旧放行（教练并入 Project 的拦只给兼教练）", async () => {
    expect(await 作为(组员, () => 被拦(建项目(进组的客.id, 组员)))).toBe("放行");
  });
  it("市场成员：别人客户下建项目放行", async () => {
    expect(await 作为(市场, () => 被拦(建项目(同事的客.id, 市场)))).toBe("放行");
  });
  it("虚线上级：虚线下属的客户（只读）下建项目放行；联系人等挂客户的仍拦", async () => {
    expect(await 作为(虚上, () => 被拦(建项目(虚下的客.id, 虚上)))).toBe("放行");
    expect(await 作为(虚上, () => 被拦(() => db.contact.create({ data: { name: "虚线下建", customerId: 虚下的客.id } })))).toBe("拦");
  });
  it("系统管理员兼教练、总管理兼教练：不带教练标记，同事客户下建项目、联系人都放行", async () => {
    const org = await 读组织();
    for (const id of [管理兼教, 总管兼教]) {
      expect([id, 教练看全部({ id, role: "SALES" } as never, org)]).toEqual([id, false]);
      expect([id, await 作为(id, () => 被拦(建项目(同事的客.id, id)))]).toEqual([id, "放行"]);
      expect([id, await 作为(id, () => 被拦(() => db.contact.create({ data: { name: "管理建", customerId: 同事的客.id } })))]).toEqual([id, "放行"]);
    }
  });
});

describe("回避豁免不因兼教练而放开", () => {
  it("销售管理 + 教练不豁免；总管理、纯只读管理员仍豁免", async () => {
    const org = await 读组织();
    expect(await 作为(管, () => 回避豁免({ id: 管, role: "SALES" } as never))).toBe(false);
    expect(await 作为(老板, () => 回避豁免({ id: 老板, role: "SALES" } as never))).toBe(true);
    expect(org).toBeTruthy();
  });
});

describe("客户事项挡 / 页面能改沟通 / 页面能删沟通：传已取的客户行 = 不传（只省查询）", () => {
  it("各角色 × 自己的 / 同事的 / 下属的 / 公海的客户，结果一致", async () => {
    const { 客户事项挡, 页面能改沟通, 页面能删沟通 } = await import("@/lib/enterprise/follow-perm");
    const 客户们 = [我的客, 同事的客, 下属的客, 非下的客, 公海的客, 进组的客, 虚下的客];
    for (const id of [销, 管, 同事, 老板, 市场, 虚上, 管理兼教, 总管兼教, 组员]) {
      const 我 = { id, name: id, role: "SALES" } as never;
      for (const c of 客户们) {
        const 行 = await raw.customer.findUnique({ where: { id: c.id }, select: { salesOwnerId: true, pool: { select: { customerId: true } } } });
        const 已取 = { salesOwnerId: 行!.salesOwnerId, 在公海: !!行!.pool };
        const 不传 = await 作为(id, async () => [await 客户事项挡(我, c.id), await 页面能改沟通(我, c.id), await 页面能删沟通(我, c.id)]);
        const 传了 = await 作为(id, async () => [await 客户事项挡(我, c.id, undefined, 已取), await 页面能改沟通(我, c.id, 已取), await 页面能删沟通(我, c.id, 已取)]);
        expect([id, c.id, 传了]).toEqual([id, c.id, 不传]);
      }
    }
  });
  it("视图切换中调用（me 带视图由、范围是被看的人）：传与不传一致", async () => {
    const { 客户事项挡, 页面能改沟通, 页面能删沟通 } = await import("@/lib/enterprise/follow-perm");
    const 客户们 = [我的客, 同事的客, 下属的客, 非下的客, 公海的客, 进组的客, 虚下的客];
    for (const id of [销, 管, 同事, 市场, 虚上]) {
      const 我 = { id, name: id, role: "SALES", 视图由: { id: 老板, name: 老板 } } as never;
      for (const c of 客户们) {
        const 行 = await raw.customer.findUnique({ where: { id: c.id }, select: { salesOwnerId: true, pool: { select: { customerId: true } } } });
        const 已取 = { salesOwnerId: 行!.salesOwnerId, 在公海: !!行!.pool };
        const 不传 = await 作为(id, async () => [await 客户事项挡(我, c.id), await 页面能改沟通(我, c.id), await 页面能删沟通(我, c.id)]);
        const 传了 = await 作为(id, async () => [await 客户事项挡(我, c.id, undefined, 已取), await 页面能改沟通(我, c.id, 已取), await 页面能删沟通(我, c.id, 已取)]);
        expect([id, c.id, 传了]).toEqual([id, c.id, 不传]);
      }
    }
  });
  it("客户负责人 active:false：传与不传一致（用完改回）", async () => {
    const { 客户事项挡, 页面能改沟通, 页面能删沟通 } = await import("@/lib/enterprise/follow-perm");
    await raw.user.update({ where: { id: 同事 }, data: { active: false } });
    忘掉企业版范围();
    try {
      for (const id of [销, 管, 同事, 老板, 虚上]) {
        const 我 = { id, name: id, role: "SALES" } as never;
        for (const c of [同事的客, 进组的客]) {
          const 行 = await raw.customer.findUnique({ where: { id: c.id }, select: { salesOwnerId: true, pool: { select: { customerId: true } } } });
          expect(行!.salesOwnerId).toBe(同事);
          const 已取 = { salesOwnerId: 行!.salesOwnerId, 在公海: !!行!.pool };
          const 不传 = await 作为(id, async () => [await 客户事项挡(我, c.id), await 页面能改沟通(我, c.id), await 页面能删沟通(我, c.id)]);
          const 传了 = await 作为(id, async () => [await 客户事项挡(我, c.id, undefined, 已取), await 页面能改沟通(我, c.id, 已取), await 页面能删沟通(我, c.id, 已取)]);
          expect([id, c.id, 传了]).toEqual([id, c.id, 不传]);
        }
      }
    } finally {
      await raw.user.update({ where: { id: 同事 }, data: { active: true } });
      忘掉企业版范围();
    }
  });
  it("传了就不再查客户：已取里写的负责人说了算", async () => {
    const { 客户事项挡 } = await import("@/lib/enterprise/follow-perm");
    const 我 = { id: 销, name: 销, role: "SALES" } as never;
    expect(await 作为(销, () => 客户事项挡(我, 同事的客.id, undefined, { salesOwnerId: 销, 在公海: false }))).toBeNull();
    expect(await 作为(销, () => 客户事项挡(我, 我的客.id, undefined, { salesOwnerId: null, 在公海: true }))).toBe("这位客户在公海里，先领取再改");
  });
});
