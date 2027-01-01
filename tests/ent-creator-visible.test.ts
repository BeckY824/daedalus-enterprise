/**
 * E-602 / F-058 创建人只读：任何身份的创建人（销售、销售管理、渠道运营）都能只读看到「自己创建、现由别人负责、不在公海」的客户。
 * 钉的是：可见（列表、搜索快路、老路对拍）、只读（改 / 转 / 记沟通都拦、话是创建人那句）、只放开客户 + 联系人（沟通、合同、线索不露）、
 * 项目区只列项目名 / 负责人 / 阶段（不放开项目表本身）、没创建过的人快路不变（有市场只读 = false）、名单过上限退回关联条件结果一样。
 * 用拷出来的一份库、显式单连接，不碰共用的测试库。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { businessValueOf } from "@/lib/business-clock";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-creator-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir, 我: null as null | { id: string; name: string; email: string; role: string } };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 临时.我, getCurrentUser: async () => 临时.我 }));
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

import { prisma as db, defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围, 创建人只读话, 创建人或同事只读话 } from "@/lib/biz-core/visibility";
import { 规则 } from "@/lib/biz-core/rules";
import { 只读客户, 只读话, 有市场只读, 虚线只读挡 } from "@/lib/team-scope";
import { assignSalesOwner, patchCustomer } from "@/app/(app)/customers/actions";
import { 客户筛选条件, 关键词分页 } from "@/lib/enterprise/customer-list-query";
import { 创建人看的项目们 } from "@/app/(app)/customers/[id]/project-zone";
import { 客户沟通汇总, 客户沟通汇总一条, 列表最近一句们 } from "@/lib/enterprise/customer-follow-feed";
import { 认附件父记录 } from "@/app/api/attachments/access";

const 老板 = "c_boss";
const 创销 = "c_sales"; // 销售，创建人
const 创管 = "c_mgr"; // 销售管理，创建人
const 下属 = "c_sub"; // 创管的实线下属
const 创运 = "c_ops"; // 渠道运营（市场成员），创建人
const 负责 = "c_owner"; // 别的销售，负责人
const 外人 = "c_other";

const 作为 = <T,>(id: string, f: () => Promise<T>) => 以谁的身份(id, f);
const 名单 = async (id: string) => (await 作为(id, () => db.customer.findMany({ orderBy: { name: "asc" } }))).map((c) => c.name);
const 客户 = (name: string) => raw.customer.findFirstOrThrow({ where: { name }, include: { pool: true } });
const 当 = (id: string) => { 临时.我 = { id, name: id, email: `${id}@x.com`, role: id === 老板 ? "ADMIN" : "SALES" }; };
const 存设置 = async (key: string, v: unknown) => {
  await raw.setting.upsert({ where: { key }, update: { value: JSON.stringify(v) }, create: { key, value: JSON.stringify(v) } });
  忘掉企业版范围();
};

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["ProjectNodeLog", "ProjectMember", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "CustomerCreator", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const id of [老板, 创销, 创管, 下属, 创运, 负责, 外人]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: id === 老板 ? "ADMIN" : "SALES", active: true } });
  await raw.entDept.createMany({ data: [{ id: "d_s", name: "销售部" }, { id: "d_m", name: "市场部" }] });
  await raw.entMember.createMany({
    data: [
      // 1212A-70h：销售 / 销售管理给内贸线（转让的接手人要有线，先过同线判才轮到「创建人只读」那句）；总管理、渠运不设线
      { userId: 老板, bizRole: "director" },
      { userId: 创销, bizRole: "sales", deptId: "d_s", line: "内贸" },
      { userId: 创管, bizRole: "sales_mgr", deptId: "d_s", line: "内贸" },
      { userId: 下属, bizRole: "sales", deptId: "d_s", managerId: 创管, line: "内贸" },
      { userId: 创运, bizRole: "channel_ops", deptId: "d_m" },
      { userId: 负责, bizRole: "sales", deptId: "d_s", line: "内贸" },
      { userId: 外人, bizRole: "sales", deptId: "d_s", line: "内贸" },
    ],
  });
  const 建 = async (name: string, salesOwnerId: string, 创建人?: string) => {
    const c = await raw.customer.create({ data: { name, phone: `139${String(name.charCodeAt(0)).padStart(8, "0")}`, salesOwnerId } });
    if (创建人) await raw.customerCreator.create({ data: { customerId: c.id, userId: 创建人 } });
    return c.id;
  };
  const K1 = await 建("K1销售建的", 负责, 创销);
  await 建("K2销管建的", 负责, 创管);
  await 建("K3销售自己负责", 创销, 创销);
  await 建("K4销管建下属负责", 下属, 创管); // 下属负责：本来就看得到，不算创建人只读
  const K5 = await 建("K5渠运建的", 负责, 创运);
  const K6 = await 建("K6销售建的进了公海", 负责, 创销);
  await raw.customerPool.create({ data: { customerId: K6 } });
  await 建("K7销售建的软删", 负责, 创销).then((id) => raw.customer.update({ where: { id }, data: { deletedAt: new Date() } }));
  await 建("K8无关", 负责);
  void K5;
  await raw.project.create({ data: { name: "PK1", customerId: K1, creatorId: 负责, ownerId: 负责, phase: "商机", node: "明确需求" } });
  await raw.contact.create({ data: { customerId: K1, name: "联系人甲", phone: "13900000001" } });
  await raw.followUp.create({ data: { customerId: K1, title: "别人记的沟通", content: "x", type: "PHONE", ownerId: 负责 } });
  await 存设置(规则.按组织看客户.key, true);
});

beforeEach(() => 忘掉企业版范围());
afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

describe("可见：三种身份的创建人", () => {
  it("销售：自己建、别人负责、不在公海的看得到；公海的、软删的、无关的不算；外人看不到", async () => {
    // K6 在公海：公海客户人人看得到，按公海规则，不算创建人只读
    expect((await 名单(创销)).filter((n) => n !== "K6销售建的进了公海")).toEqual(["K1销售建的", "K3销售自己负责"]);
    expect(await 名单(外人)).not.toContain("K1销售建的");
  });
  it("销售管理：自己建的、下属负责的（本来就看得到）都在；别人负责的创建的看得到", async () => {
    expect((await 名单(创管)).filter((n) => n !== "K6销售建的进了公海")).toEqual(["K2销管建的", "K4销管建下属负责"]);
  });
  it("渠道运营（市场成员，走市场相关客户那支）：自己建的看得到", async () => {
    expect((await 名单(创运)).filter((n) => n !== "K6销售建的进了公海")).toEqual(["K5渠运建的"]);
  });
  it("总管理照旧看全部", async () => {
    expect((await 名单(老板)).length).toBe(7);
  });
});

describe("只读：改、转、记沟通都拦，话是创建人那句", () => {
  it("销售创建人", async () => {
    const k = await 客户("K1销售建的");
    expect(await 作为(创销, () => 只读客户(raw, k))).toBe("全");
    expect(await 作为(创销, () => 只读话(raw))).toBe(创建人只读话);
    await expect(作为(创销, () => db.customer.update({ where: { id: k.id }, data: { major: "x" } }))).rejects.toThrow(/创建人/);
    当(创销);
    expect(await 作为(创销, () => patchCustomer(k.id, "major", "改"))).toEqual({ ok: false, error: 创建人只读话 });
    expect(await 作为(创销, () => assignSalesOwner([k.id], 创销, null, undefined, { 说明: "测试原因" }))).toEqual({ ok: false, error: 创建人只读话 });
    await expect(作为(创销, () => db.followUp.create({ data: { customerId: k.id, title: "x", content: "x", type: "PHONE", ownerId: 创销 } }))).rejects.toThrow();
    expect((await 客户("K1销售建的")).salesOwnerId).toBe(负责);
    expect(await raw.followUp.count({ where: { customerId: k.id } })).toBe(1);
  });
  it("销售管理创建人", async () => {
    const k = await 客户("K2销管建的");
    expect(await 作为(创管, () => 只读客户(raw, k))).toBe("全");
    expect(await 作为(创管, () => 只读话(raw))).toBe(创建人只读话);
    await expect(作为(创管, () => db.customer.update({ where: { id: k.id }, data: { major: "x" } }))).rejects.toThrow(/创建人/);
  });
  it("自己负责的、下属负责的不降：照常能改", async () => {
    const own = await 客户("K3销售自己负责");
    expect(await 作为(创销, () => 只读客户(raw, own))).toBe(false);
    await 作为(创销, () => db.customer.update({ where: { id: own.id }, data: { major: "改了" } }));
    expect((await 客户("K3销售自己负责")).major).toBe("改了");
  });
});

describe("不放大：只放开客户和联系人", () => {
  it("沟通、项目表本身、合同、线索不跟着露", async () => {
    const k = await 客户("K1销售建的");
    expect(await 作为(创销, () => db.followUp.count({ where: { customerId: k.id } }))).toBe(0);
    expect(await 作为(创销, () => db.project.count({ where: { customerId: k.id } }))).toBe(0);
    expect(await 作为(创销, () => db.contract.count({ where: { customerId: k.id } }))).toBe(0);
    expect(await 作为(创销, () => db.contact.count({ where: { customerId: k.id } }))).toBe(1);
  });
  it("项目区只列项目名、负责人、阶段 / 节点；负责人本人、外人、公海的客户不给", async () => {
    const k = await 客户("K1销售建的");
    const 行 = await 作为(创销, () => 创建人看的项目们({ id: 创销 } as never, k.id, []));
    expect(行).toEqual([{ id: expect.any(String), 名: "PK1", 负责人: 负责, 阶段: "商机", 节点: "明确需求" }]);
    expect(Object.keys(行[0]).sort()).toEqual(["名", "id", "节点", "负责人", "阶段"].sort());
    expect(await 创建人看的项目们({ id: 外人 } as never, k.id, [])).toEqual([]);
    expect(await 创建人看的项目们({ id: 负责 } as never, k.id, [])).toEqual([]);
    expect(await 创建人看的项目们({ id: 创销 } as never, k.id, [行[0].id])).toEqual([]);
  });
  it("市场成员走市场那条原规则：项目区不多给负责人 / 阶段 / 节点", async () => {
    const k5 = await 客户("K5渠运建的");
    const p = await raw.project.create({ data: { name: "PK5", customerId: k5.id, creatorId: 负责, ownerId: 负责, phase: "商机", node: "明确需求" } });
    try {
      expect(await 作为(创运, () => 创建人看的项目们({ id: 创运 } as never, k5.id, []))).toEqual([]);
    } finally {
      await raw.project.delete({ where: { id: p.id } });
    }
  });
});

describe("沟通按记录人分（E-613，同市场 P-看-20）：创建人看本人记的正文和截图，别人记的只给条数和最近时间", () => {
  // K1：负责人记 1 条（挂项目 PK1）；创建人本人记 2 条（一条挂项目带截图、一条不挂项目）
  const 记 = async (k: string, 项目: string | null, ownerId: string, title: string, 时: number) => {
    const f = await raw.followUp.create({ data: { customerId: k, title, content: `${title}正文`, type: "PHONE", ownerId, occurredAt: new Date(Date.now() - 时 * 3600_000) } });
    if (项目) await raw.followUpProject.create({ data: { followUpId: f.id, projectId: 项目, node: "明确需求" } });
    return f;
  };
  let K: string, 本人带图: string, 本人无项目: string, 别人带图: string;
  beforeAll(async () => {
    K = (await 客户("K1销售建的")).id;
    const 项目 = (await raw.project.findFirstOrThrow({ where: { customerId: K } })).id;
    const 本1 = await 记(K, 项目, 创销, "本人带图", 5);
    本人带图 = 本1.id;
    await raw.attachment.create({ data: { followUpId: 本1.id, name: "我的.png", mime: "image/png", size: 10, sha256: "own-1", userId: 创销 } });
    本人无项目 = (await 记(K, null, 创销, "本人无项目", 6)).id;
    const 别 = await 记(K, 项目, 负责, "别人带图", 1);
    别人带图 = 别.id;
    await raw.attachment.create({ data: { followUpId: 别.id, name: "别人的.png", mime: "image/png", size: 10, sha256: "other-1", userId: 负责 } });
  });
  it("创建人调 客户沟通汇总：只有本人记的两条（正文 + 本人截图），别人记的只给条数和最近时间", async () => {
    const r = await 作为(创销, () => 客户沟通汇总({ id: 创销, role: "SALES" }, K));
    expect(r.rows.map((x) => x.id).sort()).toEqual([本人带图, 本人无项目].sort());
    const 图 = r.rows.find((x) => x.id === 本人带图)!;
    expect(图.content).toContain("本人带图正文");
    expect(图.附件?.length).toBe(1);
    expect(r.rows.find((x) => x.id === 本人无项目)!.附件).toBeUndefined();
    expect(r.rows.some((x) => x.id === 别人带图 || JSON.stringify(x).includes("别人带图"))).toBe(false);
    // 别人记的 1 条（beforeAll 里原有的没挂项目的老沟通也是负责人记的，一并算）
    const 别人数 = await raw.followUp.count({ where: { customerId: K, ownerId: { not: 创销 } } });
    expect(r.被遮).toEqual({ 条数: 别人数, 最近: (await raw.followUp.aggregate({ where: { customerId: K, ownerId: { not: 创销 } }, _max: { occurredAt: true } }))._max.occurredAt!.toISOString(), 创建人: true });
    // 项目名不给（项目本身看不到）
    expect(r.rows.every((x) => x.项目 === null)).toBe(true);
  });
  it("重读一条：本人记的给，别人记的 null", async () => {
    expect((await 作为(创销, () => 客户沟通汇总一条({ id: 创销, role: "SALES" }, K, 本人带图)))?.id).toBe(本人带图);
    expect(await 作为(创销, () => 客户沟通汇总一条({ id: 创销, role: "SALES" }, K, 别人带图))).toBeNull();
  });
  it("截图接口（认附件父记录）：本人记的那条放行看，别人记的 404；传、删仍拦", async () => {
    当(创销);
    const 看 = (id: string, 要改: boolean | "删" = false) => 作为(创销, () => 认附件父记录({ opportunityId: null, leadId: null, contactId: null, projectId: null, followUpId: id }, 要改));
    expect("错" in (await 看(本人带图))).toBe(false);
    const 挡 = await 看(别人带图);
    expect("错" in 挡 && 挡.状态).toBe(404);
    expect("错" in (await 看(本人带图, true))).toBe(true);
    expect("错" in (await 看(本人带图, "删"))).toBe(true);
    // 没挂项目的本人沟通：接口本来就要挂项目，不放
    expect("错" in (await 看(本人无项目))).toBe(true);
    // 外人照旧不行
    当(外人);
    expect("错" in (await 作为(外人, () => 认附件父记录({ opportunityId: null, leadId: null, contactId: null, projectId: null, followUpId: 本人带图 }, false)))).toBe(true);
  });
  it("负责人本人照常：全部沟通都给、没有被遮那一格", async () => {
    const r = await 作为(负责, () => 客户沟通汇总({ id: 负责, role: "SALES" }, K));
    expect(r.被遮).toBeUndefined();
    expect(r.rows.map((x) => x.id)).toEqual(expect.arrayContaining([别人带图, 本人带图, 本人无项目]));
  });
  it("列表最近一句们：最近一条是别人记的 → 不给句子；本人记的最近一条 → 给；按项目滤 true / false 一样", async () => {
    const 行 = [{ id: K, lastFollowAt: new Date() }];
    for (const 滤 of [true, false]) {
      expect(await 作为(创销, () => 列表最近一句们({ id: 创销, role: "SALES" }, 行, 滤))).toEqual({});
      expect(Object.keys(await 作为(负责, () => 列表最近一句们({ id: 负责, role: "SALES" }, 行, 滤)))).toEqual([K]);
    }
    // 本人再记一条最新的 → 给本人那一句
    const 新 = await raw.followUp.create({ data: { customerId: K, title: "本人最新", content: "本人最新一句", type: "PHONE", ownerId: 创销, occurredAt: new Date() } });
    try {
      for (const 滤 of [true, false]) {
        expect((await 作为(创销, () => 列表最近一句们({ id: 创销, role: "SALES" }, 行, 滤)))[K]).toContain("本人最新");
      }
    } finally {
      await raw.followUp.delete({ where: { id: 新.id } });
    }
  });
  it("写仍全拦：创建人在这位客户上记沟通被拦", async () => {
    const k = await 客户("K1销售建的");
    expect(await 作为(创销, () => 只读客户(raw, k))).toBe("全");
  });
});

describe("本人记的沟通截图收紧（E-613 审查）：不在名单里的客户、软删、回收站项目、项目公海都 404；汇总翻页不带被遮", () => {
  const 项目于 = (customerId: string, name: string, extra: Record<string, unknown> = {}) => raw.project.create({ data: { name, customerId, creatorId: 负责, ownerId: 负责, phase: "商机", node: "明确需求", ...extra } });
  const 记 = async (customerId: string, projectId: string, ownerId: string, title: string, 时 = 1) => {
    const f = await raw.followUp.create({ data: { customerId, title, content: `${title}正文`, type: "PHONE", ownerId, occurredAt: new Date(Date.now() - 时 * 60_000) } });
    await raw.followUpProject.create({ data: { followUpId: f.id, projectId, node: "明确需求" } });
    await raw.attachment.create({ data: { followUpId: f.id, name: `${title}.png`, mime: "image/png", size: 10, sha256: `sha-${f.id}`, userId: ownerId } });
    return f.id;
  };
  const 看 = (id: string) => 作为(创销, () => 认附件父记录({ opportunityId: null, leadId: null, contactId: null, projectId: null, followUpId: id }, false));
  const 是404 = async (id: string) => { const r = await 看(id); return "错" in r && r.状态 === 404; };
  it("本人记在不在名单里的客户（公海、别人的）名下的带图沟通：截图 404", async () => {
    当(创销);
    const 公海客户 = (await 客户("K6销售建的进了公海")).id;
    const 别人客户 = (await 客户("K8无关")).id;
    const a = await 记(公海客户, (await 项目于(公海客户, "PK6")).id, 创销, "公海本人");
    const b = await 记(别人客户, (await 项目于(别人客户, "PK8")).id, 创销, "别人客户本人");
    expect(await 是404(a)).toBe(true);
    expect(await 是404(b)).toBe(true);
  });
  it("客户进公海后 / 沟通软删后：本人那条截图 404", async () => {
    当(创销);
    const k = (await raw.customer.create({ data: { name: "收紧甲", phone: "13900000010", salesOwnerId: 负责 } })).id;
    await raw.customerCreator.create({ data: { customerId: k, userId: 创销 } });
    const f = await 记(k, (await 项目于(k, "PK10")).id, 创销, "本人K10");
    expect("错" in (await 看(f))).toBe(false);
    await raw.followUp.update({ where: { id: f }, data: { deletedAt: new Date() } });
    expect(await 是404(f)).toBe(true);
    await raw.followUp.update({ where: { id: f }, data: { deletedAt: null } });
    expect("错" in (await 看(f))).toBe(false);
    await raw.customerPool.create({ data: { customerId: k } });
    忘掉企业版范围();
    expect(await 是404(f)).toBe(true);
    await raw.customerPool.deleteMany({ where: { customerId: k } });
    忘掉企业版范围();
  });
  it("本人记在回收站项目 / 项目公海项目上：截图 404，正文照给（同市场：本人记的不遮），不带图", async () => {
    当(创销);
    const k = (await raw.customer.create({ data: { name: "收紧乙", phone: "13900000011", salesOwnerId: 负责 } })).id;
    await raw.customerCreator.create({ data: { customerId: k, userId: 创销 } });
    const 好 = await 项目于(k, "PK11好");
    const 删 = await 项目于(k, "PK11删", { deletedAt: new Date() });
    const 海 = await 项目于(k, "PK11海", { pooledAt: new Date() });
    const 好f = await 记(k, 好.id, 创销, "本人好项目");
    const 删f = await 记(k, 删.id, 创销, "本人删项目");
    const 海f = await 记(k, 海.id, 创销, "本人海项目");
    expect("错" in (await 看(好f))).toBe(false);
    expect(await 是404(删f)).toBe(true);
    expect(await 是404(海f)).toBe(true);
    const r = await 作为(创销, () => 客户沟通汇总({ id: 创销, role: "SALES" }, k));
    const 行 = (id: string) => r.rows.find((x) => x.id === id);
    expect(行(好f)?.附件?.length).toBe(1);
    expect(行(删f)?.content).toContain("本人删项目正文");
    expect(行(删f)?.附件).toBeUndefined();
    expect(行(海f)?.content).toContain("本人海项目正文");
    expect(行(海f)?.附件).toBeUndefined();
  });
  it("汇总翻页：本人记 55 条，第二页（带 before）不带被遮那格、hasMore 正确", async () => {
    当(创销);
    const k = (await raw.customer.create({ data: { name: "收紧丙", phone: "13900000012", salesOwnerId: 负责 } })).id;
    await raw.customerCreator.create({ data: { customerId: k, userId: 创销 } });
    const p = (await 项目于(k, "PK12")).id;
    await raw.followUp.createMany({ data: Array.from({ length: 55 }, (_, i) => ({ customerId: k, title: `本${i}`, content: "x", type: "PHONE", ownerId: 创销, occurredAt: new Date(Date.now() - (i + 10) * 60_000) })) });
    await 记(k, p, 负责, "别人K12", 0);
    const 第一 = await 作为(创销, () => 客户沟通汇总({ id: 创销, role: "SALES" }, k));
    expect(第一.rows.length).toBe(50);
    expect(第一.hasMore).toBe(true);
    expect(第一.被遮?.条数).toBe(1);
    expect(第一.被遮?.创建人).toBe(true);
    const 末 = 第一.rows[49];
    const 第二 = await 作为(创销, () => 客户沟通汇总({ id: 创销, role: "SALES" }, k, { occurredAt: new Date(businessValueOf(末.occurredAt)).toISOString(), id: 末.id }));
    expect(第二.rows.length).toBe(5);
    expect(第二.hasMore).toBe(false);
    expect(第二.被遮).toBeUndefined();
    expect(第二.rows.every((x) => x.content === "x")).toBe(true);
  });
});

describe("创建人负责着名下在推项目：不再算只读", () => {
  it("创建人负责的在推项目挂在别人负责的客户上：客户不降只读，项目上记沟通成功", async () => {
    const 号 = await raw.customer.create({ data: { name: "K9创建人负责项目", phone: "13900000099", salesOwnerId: 负责 } });
    await raw.customerCreator.create({ data: { customerId: 号.id, userId: 创销 } });
    const 项目 = await raw.project.create({ data: { name: "PK9", customerId: 号.id, creatorId: 创销, ownerId: 创销, phase: "商机", node: "明确需求" } });
    try {
      忘掉企业版范围();
      const k = await 客户("K9创建人负责项目");
      expect(await 作为(创销, () => 只读客户(raw, k))).toBe(false);
      expect((await 作为(创销, () => db.customer.findUnique({ where: { id: k.id } })))?.id).toBe(k.id);
      expect(await 名单(创销)).toContain("K9创建人负责项目");
      await 作为(创销, () => db.followUp.create({ data: { customerId: k.id, title: "项目上记的", content: "x", type: "PHONE", ownerId: 创销 } }));
      expect(await raw.followUp.count({ where: { customerId: k.id } })).toBe(1);
    } finally {
      await raw.followUp.deleteMany({ where: { customerId: 号.id } });
      await raw.project.delete({ where: { id: 项目.id } });
      await raw.customerCreator.deleteMany({ where: { customerId: 号.id } });
      await raw.customer.delete({ where: { id: 号.id } });
      忘掉企业版范围();
    }
  });

  it("实线下属负责着该客户名下的在推项目：创建人读得到、不 404", async () => {
    const 号 = await raw.customer.create({ data: { name: "K10下属负责项目", phone: "13900000100", salesOwnerId: 负责 } });
    await raw.customerCreator.create({ data: { customerId: 号.id, userId: 创管 } });
    const 项目 = await raw.project.create({ data: { name: "PK10", customerId: 号.id, creatorId: 下属, ownerId: 下属, phase: "商机", node: "明确需求" } });
    try {
      忘掉企业版范围();
      expect((await 作为(创管, () => db.customer.findUnique({ where: { id: 号.id } })))?.id).toBe(号.id);
      expect(await 名单(创管)).toContain("K10下属负责项目");
      const k = await 客户("K10下属负责项目");
      expect(await 作为(创管, () => 只读客户(raw, k))).toBe(false);
    } finally {
      await raw.project.delete({ where: { id: 项目.id } });
      await raw.customerCreator.deleteMany({ where: { customerId: 号.id } });
      await raw.customer.delete({ where: { id: 号.id } });
      忘掉企业版范围();
    }
  });
});

describe("搜索与快路：快路和老路一致，没创建过的人快路不变", () => {
  it("销售创建人：快路带名单，搜得到；和老路同一批", async () => {
    当(创销);
    await 作为(创销, async () => {
      expect(await 有市场只读(raw)).toBe(false);
      const 快 = await 关键词分页({ keyword: "K1" }, 1, 20);
      expect(快).not.toBeNull();
      const 老 = (await db.customer.findMany({ where: await 客户筛选条件({ keyword: "K1" }), select: { id: true } })).map((r) => r.id);
      expect(快!.ids.slice().sort()).toEqual(老.slice().sort());
      expect(快!.ids.length).toBe(1);
    });
  });
  it("外人搜不到", async () => {
    当(外人);
    await 作为(外人, async () => {
      const 快 = await 关键词分页({ keyword: "K1" }, 1, 20);
      expect(快?.ids ?? []).toEqual([]);
    });
  });
  it("没创建过别人负责客户的人：有市场只读 = false，快路不退", async () => {
    当(下属);
    expect(await 作为(下属, () => 有市场只读(raw))).toBe(false);
    expect(await 作为(创管, () => 有市场只读(raw))).toBe(false);
  });
});

describe("名单过上限（2,000 客户规模）：退回关联条件、结果一致、不慢", () => {
  it("销售管理创建 2,000 位别人负责的客户", async () => {
    await raw.customer.createMany({ data: Array.from({ length: 2000 }, (_, i) => ({ id: `big_${i}`, name: `大批${String(i).padStart(4, "0")}`, phone: `137${String(i).padStart(8, "0")}`, salesOwnerId: 负责 })) });
    await raw.customerCreator.createMany({ data: Array.from({ length: 2000 }, (_, i) => ({ customerId: `big_${i}`, userId: 创管 })) });
    忘掉企业版范围();
    await 作为(创管, async () => {
      expect(await 有市场只读(raw)).toBe(true); // 过上限：快路让给 Prisma
      const t0 = Date.now();
      const n = await db.customer.count();
      const 页 = await db.customer.findMany({ where: { name: { startsWith: "大批" } }, take: 50, orderBy: { name: "asc" } });
      const ms = Date.now() - t0;
      expect(n).toBe(2000 + 3); // K2、K4、公海的 K6
      expect(页.length).toBe(50);
      expect(ms).toBeLessThan(2000);
      const 只读 = await 只读客户(raw, { id: "big_5", salesOwnerId: 负责, pool: null });
      expect(只读).toBe("全");
    });
  });
});

describe("批量操作被挡的话", () => {
  it("选中创建人只读的客户：单选给创建人那句；自己负责的不被挡", async () => {
    const a = await 客户("K1销售建的");
    const own = await 客户("K3销售自己负责");
    expect(await 作为(创销, () => 虚线只读挡(raw, [a.id]))).toBe(创建人只读话);
    expect(await 作为(创销, () => 虚线只读挡(raw, [own.id]))).toBeNull();
  });
});

describe("混合只读话", () => {
  it("导出常量文字固定", () => {
    expect(创建人只读话).toContain("创建人");
    expect(创建人或同事只读话).toContain("创建的");
  });
  it("只读话 对只有创建只读的人给创建人那句", async () => {
    expect(await 作为(创销, () => 只读话(raw))).toBe(创建人只读话);
  });
});

describe("客户列表「我参与的」页签带创建人只读客户（E-602 补缺口）", () => {
  const 名们 = async (scope: "joined" | "mine") => (await db.customer.findMany({ where: await 客户筛选条件({ scope }), select: { name: true } })).map((r) => r.name).sort();
  it("纯销售创建人：我参与的里有 K1，没有公海 / 软删 / 自己负责 / 别人建的", async () => {
    当(创销);
    await 作为(创销, async () => {
      const 参 = await 名们("joined");
      expect(参).toContain("K1销售建的");
      for (const 不 of ["K2销管建的", "K3销售自己负责", "K6销售建的进了公海", "K7销售建的软删", "K8无关"]) expect(参).not.toContain(不);
      // 自己负责的 K3 只在我负责的，不重复
      expect(await 名们("mine")).toContain("K3销售自己负责");
      expect(await 名们("mine")).not.toContain("K1销售建的");
    });
  });
  it("行是只读的", async () => {
    当(创销);
    await 作为(创销, async () => {
      const k1 = await db.customer.findFirst({ where: { name: "K1销售建的" }, select: { id: true, salesOwnerId: true } });
      expect(await 只读客户(db, k1!)).toBeTruthy();
    });
  });
  it("没创建过的外人：我参与的里没有", async () => {
    当(外人);
    await 作为(外人, async () => expect(await 名们("joined")).toEqual([]));
  });
});
