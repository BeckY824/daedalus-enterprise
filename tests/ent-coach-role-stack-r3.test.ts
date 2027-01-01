/**
 * 兼教练与主干口径对齐（P-教练-02 / 25 / 27）：只读客户认全看、数据层别人客户下不能新建（6 种事项含项目）、兼教练不按号码搜、回避豁免不靠叠加。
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
const 业务 = vi.hoisted(() => ({ 项目模式: undefined as boolean | undefined }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => { const b = await m.getBusiness(); return 业务.项目模式 === undefined ? b : { ...b, projectMode: 业务.项目模式 }; } };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 登录.user, getCurrentUser: async () => 登录.user }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { prisma as db, defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 规则 } from "@/lib/biz-core/rules";
import { 读组织 } from "@/lib/biz-core/org";
import { 回避豁免 } from "@/lib/biz-core/pool-owner";
import { 只读客户 } from "@/lib/team-scope";
import { invalidateSettingsCache } from "@/lib/settings";
import { 客户关键词条件, 客户号码条件, 号码藏着 } from "@/lib/biz-core/search-keyword";
import { 找人详 } from "@/lib/agent/find-name";

const 销 = "s3_sales"; // sales + coach
const 管 = "s3_mgr"; // sales_mgr + coach
const 同事 = "s3_peer"; // sales
const 下属 = "s3_sub"; // sales，管 的实线下属
const 非下 = "s3_far"; // sales，不是管的下属
const 老板 = "s3_boss"; // director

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
let 挂的客: { id: string }, 我的客: { id: string }, 同事的客: { id: string }, 下属的客: { id: string }, 非下的客: { id: string }, 公海的客: { id: string }, 进组的客: { id: string };

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["EntBlocker", "ProjectNodeLog", "ProjectMember", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "Task", "FollowPlan", "FollowUp", "ContractOwner", "Contract", "CustomerPool", "Contact", "Lead", "Opportunity"]) {
    try { await raw.$executeRawUnsafe(`DELETE FROM "${t}"`); } catch { /* 表名不在就算了 */ }
  }
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  await raw.$executeRawUnsafe('DELETE FROM "Customer"');
  await raw.$executeRawUnsafe('DELETE FROM "Channel"'); // 同一片里前面的用例可能留下渠道，负责人指着 User，不清就删不动
  await raw.$executeRawUnsafe('DELETE FROM "User"');
  for (const id of [销, 管, 同事, 下属, 非下, 老板]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES", active: true } });
  await raw.entMember.createMany({
    data: [
      { userId: 销, bizRole: "sales,coach" },
      { userId: 管, bizRole: "sales_mgr,coach" },
      { userId: 同事, bizRole: "sales" },
      { userId: 下属, bizRole: "sales", managerId: 管 },
      { userId: 非下, bizRole: "sales" },
      { userId: 老板, bizRole: "director" },
    ],
  });
  我的客 = await 客("我的客户", 销, 号们.销);
  同事的客 = await 客("同事客户", 同事, 号们.同事);
  下属的客 = await 客("下属客户", 下属, 号们.下属);
  非下的客 = await 客("非下客户", 非下, 号们.非下);
  进组的客 = await 客("进组客户", 同事, "13911110005");
  // 同事名下的客户，上面挂着我自己负责的项目：不算只读，照常能在它下面建项目（不误拦反向）
  挂的客 = await 客("挂着我项目的客户", 同事, "13911110006");
  await raw.project.create({ data: { name: "我负责的项目", customerId: 挂的客.id, ownerId: 销, creatorId: 销, phase: "商机", node: "明确需求" } });
  公海的客 = await raw.customer.create({ data: { name: "公海客户", salesOwnerId: 非下, phone: "00000000" } });
  await raw.customerPool.create({ data: { customerId: 公海的客.id } });
  const p = await raw.project.create({ data: { name: "进组项目", customerId: 进组的客.id, ownerId: 同事, creatorId: 同事, phase: "商机", node: "明确需求" } });
  await raw.projectMember.create({ data: { projectId: p.id, userId: 销, inviteStatus: "JOINED" } });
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

describe("P-教练-02 / 25：只读客户 认全看（别人的客户只读）", () => {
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

describe("P-教练-02：数据层别人客户下不能新建（6 种事项，含项目）", () => {
  const 建们 = (客id: string, uid: string) => ({
    联系人: () => db.contact.create({ data: { name: "新联系人", customerId: 客id } }),
    待办: () => db.task.create({ data: { title: "新待办", customerId: 客id, ownerId: uid } }),
    跟进计划: () => db.followPlan.create({ data: { subject: "计划", plannedAt: new Date(), customerId: 客id, ownerId: uid } }),
    线索: () => db.lead.create({ data: { name: "新线索", customerId: 客id } }),
    项目: () => db.project.create({ data: { name: "新项目", customerId: 客id, ownerId: uid, creatorId: uid, phase: "商机", node: "明确需求" } }),
    沟通: () => db.followUp.create({ data: { type: "PHONE", title: "沟通", content: "x", customerId: 客id, ownerId: uid } }),
  });
  it("P-教练-02：销售 + 教练：同事客户下 6 种都拦（直接走数据层，不经页面的 客户事项挡；项目也拦）", async () => {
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
  // P-教练-25：兼教练写按所兼角色并集，不比纯销售写得少——自己负责的项目挂着的同事客户，下面能建项目
  it("自己负责的项目挂着的客户（客户是同事的）：下面照常能建项目（反向不误拦）", async () => {
    const 建 = 建们(挂的客.id, 销);
    expect(await 作为(销, () => 被拦(建.项目))).toBe("放行");
  });
  it("反例：没有自己项目的同事客户下建项目仍被拦（P-教练-02）", async () => {
    expect(await 作为(销, () => 被拦(建们(同事的客.id, 销).项目))).toBe("拦");
    const e = await 作为(销, async () => { try { await 建们(同事的客.id, 销).项目(); } catch (x) { return (x as Error).message; } return ""; });
    expect(e).toContain("销售教练只能看");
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

describe("线索并入同事的客户：看得到也并不过去，事务前就给能看懂的话", () => {
  it("销售 + 教练看得到同事的客户，并入被拒、线索不动；并入自己的客户不受影响", async () => {
    const { mergeLeadInto } = await import("@/app/(app)/leads/actions");
    业务.项目模式 = false; // 项目模式开着时老并入口整个挡，这里测的是关着时的预判
    登录.user = { id: 销, name: 销, email: `${销}@x.com`, role: "SALES", title: "", avatar: null };
    const 线 = (name: string, phone: string) => raw.lead.create({ data: { name, phone, ownerId: 销 } });
    const 别 = await 线("并同事的", 号们.同事);
    const r = await 作为(销, () => mergeLeadInto(别.id, 同事的客.id));
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("同事在跟的") });
    expect((await raw.lead.findUniqueOrThrow({ where: { id: 别.id } })).status).not.toBe("已转化");
    const 己 = await 线("并自己的", 号们.销);
    try { expect(await 作为(销, () => mergeLeadInto(己.id, 我的客.id))).toMatchObject({ ok: true }); } finally { 业务.项目模式 = undefined; }
  });
});

describe("P-教练-27：兼教练不按号码搜（防试出不可见客户号码）：自己的、同事的、下属的一律搜不到 / 被拒", () => {
  const 搜们 = [
    ["完整号", (n: string) => n],
    ["前 7 位", (n: string) => n.slice(0, 7)],
    ["后 4 位", (n: string) => n.slice(-4)],
  ] as const;
  const 命中 = (词: string, 全局: boolean) => 作为(销, async () => {
    const where = await 客户关键词条件(词, 全局, 销);
    return (await db.customer.findMany({ where, select: { id: true } })).map((c) => c.id);
  });
  it("号码藏着：兼教练（销售 + 教练、销售管理 + 教练）是，纯销售不是", async () => {
    expect(await 作为(销, () => 号码藏着(销))).toBe(true);
    expect(await 作为(管, () => 号码藏着(管))).toBe(true);
    expect(await 作为(同事, () => 号码藏着(同事))).toBe(false);
  });
  for (const [名, 取] of 搜们) {
    it(`全局搜索 / 客户列表：${名}搜不到同事的，也搜不到自己的`, async () => {
      for (const 全局 of [true, false]) {
        expect(await 命中(取(号们.同事), 全局), `${名} 同事 全局=${全局}`).not.toContain(同事的客.id);
        expect(await 命中(取(号们.销), 全局), `${名} 自己 全局=${全局}`).not.toContain(我的客.id);
      }
    });
    it(`客户列表手机号筛选：${名}不命中任何客户`, async () => {
      const ids = (w: Awaited<ReturnType<typeof 客户号码条件>>) => (w && "OR" in w ? (w.OR as { id: { in: string[] } }[]).flatMap((x) => x.id.in) : []);
      expect(ids(await 作为(销, () => 客户号码条件(取(号们.同事), 销)))).not.toContain(同事的客.id);
      expect(ids(await 作为(销, () => 客户号码条件(取(号们.销), 销)))).not.toContain(我的客.id);
    });
    it(`AI 查询：${名}按号码找人不命中（标号码藏着）`, async () => {
      expect((await 作为(销, () => 找人详(取(号们.同事), (p) => p, (v) => v, 销))).命中).toEqual([]);
      expect((await 作为(销, () => 找人详(取(号们.销), (p) => p, (v) => v, 销))).命中).toEqual([]);
    });
  }
  it("按名字照旧搜得到同事的客户（只收号码这一条）", async () => {
    expect(await 命中("同事客户", true)).toContain(同事的客.id);
  });
  it("销售管理 + 教练：下属的、非下属的号码都搜不到；纯销售不受影响", async () => {
    const 搜 = (uid: string, 词: string) => 作为(uid, async () => (await db.customer.findMany({ where: await 客户关键词条件(词, true, uid), select: { id: true } })).map((c) => c.id));
    expect(await 搜(管, 号们.下属)).not.toContain(下属的客.id);
    expect(await 搜(管, 号们.非下)).not.toContain(非下的客.id);
    expect(await 搜(同事, 号们.同事)).toContain(同事的客.id);
  });
});

describe("P-教练-25：回避豁免不靠教练叠加", () => {
  it("销售管理 + 教练不豁免；总管理、纯只读管理员仍豁免", async () => {
    const org = await 读组织();
    expect(await 作为(管, () => 回避豁免({ id: 管, role: "SALES" } as never))).toBe(false);
    expect(await 作为(老板, () => 回避豁免({ id: 老板, role: "SALES" } as never))).toBe(true);
    expect(org).toBeTruthy();
  });
});
