/**
 * 企业版顶部全局搜索（U-项目-04）的角色范围，真库、走真的组织架构范围（visibility.ts + 加上限定），不 mock 范围：
 *   - 销售 A 只搜得到自己的客户、项目、联系人；销售 B 的一条都不出
 *   - A 的直属上级搜得到 A 的，搜不到 B 的
 *   - 总管理员全搜得到
 *   - 回收站里的不出；一个字不搜；不是企业版一律给空（桌面端 / 团队版 ⌘K 只跳页面）
 * 用拷出来的一份库、显式单连接，不碰共用的测试库（同 ent-contact-link-scope.test.ts）。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-gsearch-scope-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => 登录.user, requireUser: async () => 登录.user }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能看项目, 能编辑项目, 能转让项目, 权限项目选, 带已加入 } from "@/lib/enterprise/permissions";
import { 全局搜索, 最近客户, type 全局搜索结果 } from "@/app/(app)/global-search";

const 销售A = "gs_a";
const 销售B = "gs_b";
const 上级 = "gs_mgr";
const 老板 = "gs_boss";
const 渠道 = "gs_ch";
const 只读 = "gs_ro";
const 市场 = "gs_mk";
const 停用的 = "gs_gone";
const 链外同事 = "gs_far";
const 链外停用 = "gs_gone_far";

const 搜 = (id: string, q: string, role = "SALES") => {
  登录.user = { ...登录.user, id, name: id, email: `${id}@x.com`, role };
  return 以谁的身份(id, () => 全局搜索(q));
};
const 名字们 = (r: 全局搜索结果) => ({
  客户: r.客户.map((x) => x.name).sort(),
  项目: r.项目.map((x) => x.name).sort(),
  联系人: r.联系人.map((x) => x.name).sort(),
});

let 甲: string;
let 号码名公海: string;

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "ProjectMember", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const id of [销售A, 销售B, 上级]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES" } });
  await raw.user.create({ data: { id: 老板, email: `${老板}@x.com`, name: 老板, password: "x", role: "ADMIN" } });
  for (const id of [渠道, 只读, 市场]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES" } });
  await raw.entMember.createMany({
    data: [{ userId: 渠道, bizRole: "channel_ops" }, { userId: 只读, bizRole: "admin" }, { userId: 市场, bizRole: "marketing_mgr" }, { userId: 上级, bizRole: "sales_mgr" }, { userId: 销售A, managerId: 上级 }, { userId: 销售B }, { userId: 老板, bizRole: "director" }],
  });
  // 停用的下属（上级链里留着、数据层读得到）和链外同事：销售管理搜项目时，详情进不去的不能露项目名 / 客户名
  await raw.user.create({ data: { id: 停用的, email: `${停用的}@x.com`, name: 停用的, password: "x", role: "SALES", active: false } });
  await raw.user.create({ data: { id: 链外同事, email: `${链外同事}@x.com`, name: 链外同事, password: "x", role: "SALES" } });
  // 链外停用账号：他停用前的上级是销售 B（不在销售管理的写集合内）
  await raw.user.create({ data: { id: 链外停用, email: `${链外停用}@x.com`, name: 链外停用, password: "x", role: "SALES", active: false } });
  await raw.entMember.createMany({ data: [{ userId: 停用的, managerId: 上级 }, { userId: 链外同事 }, { userId: 链外停用, managerId: 销售B }] });
  for (const [人, 标] of [[停用的, "停用"], [链外同事, "链外"], [销售A, "链内"], [链外停用, "链外停用"]] as const) {
    const c = (await raw.customer.create({ data: { name: `QZ范围-${标}公司`, phone: `1380000${标.length}${人.length}0`, salesOwnerId: 人 } })).id;
    await raw.project.create({ data: { customerId: c, ownerId: 人, creatorId: 人, name: `QZ范围-${标}项目`, phase: "商机", node: "明确需求" } });
  }
  甲 = (await raw.customer.create({ data: { name: "QA搜索-甲公司", phone: "13800003001", salesOwnerId: 销售A } })).id;
  const 乙 = (await raw.customer.create({ data: { name: "QA搜索-乙公司", phone: "13800003002", salesOwnerId: 销售B } })).id;
  await raw.project.create({ data: { customerId: 甲, ownerId: 销售A, creatorId: 销售A, name: "QA搜索-甲一期", phase: "商机", node: "明确需求" } });
  await raw.project.create({ data: { customerId: 乙, ownerId: 销售B, creatorId: 销售B, name: "QA搜索-乙一期", phase: "商机", node: "明确需求" } });
  const 甲的人 = (await raw.contact.create({ data: { customerId: 甲, name: "QA搜索-甲联系人", phone: "13900003001" } })).id;
  const 乙的人 = (await raw.contact.create({ data: { customerId: 乙, name: "QA搜索-乙联系人", phone: "13900003002" } })).id;
  await raw.contactCustomer.createMany({ data: [{ contactId: 甲的人, customerId: 甲 }, { contactId: 乙的人, customerId: 乙 }] });
  // 微信号只在联系人号码子表里（Contact.wechat 空）；乙那条用来验越权，删了的联系人那条验不算
  await raw.contactMethod.createMany({ data: [
    { customerId: 甲, contactId: 甲的人, kind: "wechat", value: "WxSubGs_Jia9", numberKey: "wxsubgs_jia9" },
    { customerId: 乙, contactId: 乙的人, kind: "wechat", value: "WxSubGs_Yi9", numberKey: "wxsubgs_yi9" },
  ] });
  const 删的人 = (await raw.contact.create({ data: { customerId: 甲, name: "QA搜索-离职的", deletedAt: new Date() } })).id;
  await raw.contactMethod.create({ data: { customerId: 甲, contactId: 删的人, kind: "wechat", value: "WxSubGs_Gone9", numberKey: "wxsubgs_gone9" } });
  // 公海里一位名字就是号码的客户（销售 A 名下）：最近访问里要打码
  号码名公海 = (await raw.customer.create({ data: { name: "13800009001", phone: "13800009001", salesOwnerId: 销售A } })).id;
  await raw.customerPool.create({ data: { customerId: 号码名公海 } });
  // 回收站里的一位（企业版软删）：谁搜都不出
  await raw.customer.create({ data: { name: "QA搜索-已删公司", phone: "13800003009", salesOwnerId: 销售A, deletedAt: new Date() } });
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  忘掉企业版范围();
});

beforeEach(() => {
  process.env.CRM_ENTERPRISE = "1";
  忘掉企业版范围();
});

afterAll(async () => {
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

const 只有甲 = { 客户: ["QA搜索-甲公司"], 项目: ["QA搜索-甲一期"], 联系人: ["QA搜索-甲联系人"] };
const 只有乙 = { 客户: ["QA搜索-乙公司"], 项目: ["QA搜索-乙一期"], 联系人: ["QA搜索-乙联系人"] };

describe("全局搜索按角色限定范围（U-项目-04）", () => {
  it("销售 A 只出自己的客户、项目、联系人；B 的一条不出，回收站里的不出", async () => {
    expect(名字们(await 搜(销售A, "QA搜索"))).toEqual(只有甲);
  });

  it("销售 B 只出自己的", async () => {
    expect(名字们(await 搜(销售B, "QA搜索"))).toEqual(只有乙);
  });

  it("按名字搜 B 的客户、项目、联系人，A 一条都搜不到（不能越权）", async () => {
    for (const q of ["乙公司", "乙一期", "乙联系人", "13900003002"]) {
      expect(名字们(await 搜(销售A, q))).toEqual({ 客户: [], 项目: [], 联系人: [] });
    }
  });

  it("A 的直属上级搜得到 A 的，搜不到 B 的", async () => {
    expect(名字们(await 搜(上级, "QA搜索"))).toEqual(只有甲);
  });

  it("销售管理：停用下属（离职上级是他）的项目搜得到；在职链外同事、链外停用账号（离职上级不是他）的搜不到", async () => {
    const r = await 搜(上级, "QZ范围");
    expect(r.项目.map((x) => x.name).sort()).toEqual(["QZ范围-停用项目", "QZ范围-链内项目"]);
    expect(JSON.stringify(r.项目)).not.toMatch(/链外/);
  });

  it("停用下属的项目：原上级点开只读能看（能看项目），不能编辑、不能转让；链外的看不到", async () => {
    const org = await 权限组织();
    const 行 = async (名: string) => { const p = await raw.project.findFirstOrThrow({ where: { name: 名 }, select: { id: true, name: true, ...权限项目选 } }); return 带已加入(p); };
    const 停 = await 行("QZ范围-停用项目");
    expect(能看项目({ id: 上级 }, 停, org)).toBe(true);
    expect(能编辑项目({ id: 上级 }, 停, org)).toBe(false);
    expect(能转让项目({ id: 上级 }, 停, org)).toBe(false);
    expect(能看项目({ id: 上级 }, await 行("QZ范围-链外停用项目"), org)).toBe(false);
    expect(能看项目({ id: 上级 }, await 行("QZ范围-链外项目"), org)).toBe(false);
    // 销售 B（不是他的上级）看不到停用下属的；销售 A 也看不到
    expect(能看项目({ id: 销售B }, 停, org)).toBe(false);
    expect(能看项目({ id: 销售A }, 停, org)).toBe(false);
  });

  it("总管理员搜得到链外、停用下属、链外停用账号的项目", async () => {
    expect((await 搜(老板, "QZ范围", "ADMIN")).项目.map((x) => x.name).sort()).toEqual(["QZ范围-停用项目", "QZ范围-链内项目", "QZ范围-链外停用项目", "QZ范围-链外项目"]);
  });

  it("凑不满场景：30 个判不过的排在前面、2 个能看的在后面，仍搜得到那 2 个", async () => {
    for (let i = 0; i < 30; i++) {
      const c = (await raw.customer.create({ data: { name: `QM凑数-远${i}公司`, phone: `1370000${String(i).padStart(4, "0")}`, salesOwnerId: 链外同事 } })).id;
      await raw.project.create({ data: { customerId: c, ownerId: 链外同事, creatorId: 链外同事, name: `QM凑数-远${i}项目`, phase: "商机", node: "明确需求" } });
    }
    for (let i = 0; i < 2; i++) {
      const c = (await raw.customer.create({ data: { name: `QM凑数-近${i}公司`, phone: `1370001${String(i).padStart(4, "0")}`, salesOwnerId: 销售A } })).id;
      await raw.project.create({ data: { customerId: c, ownerId: 销售A, creatorId: 销售A, name: `QM凑数-近${i}项目`, phase: "商机", node: "明确需求" } });
    }
    await raw.$executeRawUnsafe(`UPDATE "Project" SET updatedAt = 1000 WHERE name LIKE 'QM凑数-近%'`);
    const r = await 搜(上级, "QM凑数");
    expect(r.项目.map((x) => x.name).sort()).toEqual(["QM凑数-近0项目", "QM凑数-近1项目"]);
  });

  it("总管理员全搜得到", async () => {
    expect(名字们(await 搜(老板, "QA搜索", "ADMIN"))).toEqual({
      客户: ["QA搜索-乙公司", "QA搜索-甲公司"].sort(),
      项目: ["QA搜索-乙一期", "QA搜索-甲一期"].sort(),
      联系人: ["QA搜索-乙联系人", "QA搜索-甲联系人"].sort(),
    });
  });

  it("按客户名也搜得到名下项目；结果带去处：客户、项目进详情，联系人去所属客户", async () => {
    const r = await 搜(销售A, "甲公司");
    expect(r.项目.map((x) => x.name)).toEqual(["QA搜索-甲一期"]);
    // 11-12 客户详情合并第 2 批：进得了客户详情的项目直接去客户页那个项目页签（不再先到 /projects/<id> 再跳）
    expect(r.项目[0].去).toBe(`/customers/${甲}?project=${r.项目[0].id}`);
    expect(r.客户[0].去).toBe(`/customers/${甲}`);
    const 人 = await 搜(销售A, "13900003001");
    expect(人.联系人.map((x) => [x.name, x.去])).toEqual([["QA搜索-甲联系人", `/customers/${甲}`]]);
  });

  it("联系人号码子表里的微信号也搜得到（大小写不分）；别人的、删了的联系人不出", async () => {
    expect((await 搜(销售A, "wxsubgs_jia9")).联系人.map((x) => [x.name, x.去])).toEqual([["QA搜索-甲联系人", `/customers/${甲}`]]);
    expect(名字们(await 搜(老板, "WxSubGs_Yi9", "ADMIN")).联系人).toEqual(["QA搜索-乙联系人"]);
    expect((await 搜(销售A, "WxSubGs_Yi9")).联系人).toEqual([]);
    expect((await 搜(老板, "WxSubGs_Gone9", "ADMIN")).联系人).toEqual([]);
  });

  it("一个字不搜；不是企业版一律给空", async () => {
    expect(名字们(await 搜(老板, "Q", "ADMIN"))).toEqual({ 客户: [], 项目: [], 联系人: [] });
    process.env.CRM_ENTERPRISE = "";
    expect(名字们(await 搜(老板, "QA搜索", "ADMIN"))).toEqual({ 客户: [], 项目: [], 联系人: [] });
  });
});

describe("⌘K 空态最近访问的客户（K2-6）：浏览器只给 id，名字按当前用户权限现查", () => {
  const 近 = (id: string, ids: string[], role = "SALES") => {
    登录.user = { ...登录.user, id, name: id, email: `${id}@x.com`, role };
    return 以谁的身份(id, () => 最近客户(ids));
  };
  it("自己的出名字；别人的、已删的、不存在的自动不显示；顺序按给的；最多 5 位", async () => {
    const 乙 = (await raw.customer.findFirstOrThrow({ where: { name: "QA搜索-乙公司" }, select: { id: true } })).id;
    const 删 = (await raw.customer.findFirstOrThrow({ where: { name: "QA搜索-已删公司" }, select: { id: true } })).id;
    const r = await 近(销售A, [乙, 删, "不存在的id", 甲]);
    expect(r.map((x) => [x.name, x.去])).toEqual([["QA搜索-甲公司", `/customers/${甲}`]]);
    const 老板看 = await 近(老板, [乙, 甲], "ADMIN");
    expect(老板看.map((x) => x.name)).toEqual(["QA搜索-乙公司", "QA搜索-甲公司"]);
    expect(await 近(销售A, [])).toEqual([]);
    expect((await 近(老板, Array.from({ length: 30 }, () => 甲).concat([乙]), "ADMIN")).length).toBeLessThanOrEqual(5);
  });
  it("公海里名字是号码的客户：最近访问里打码，不露整串号码", async () => {
    const r = await 近(销售A, [号码名公海]);
    expect(r.length).toBe(1);
    expect(r[0].name).not.toContain("13800009001");
    expect(r[0].name).toContain("*");
  });
  it("渠道运营、只读管理员、市场角色调用：范围和他们看客户的范围一致，不抛错、不多出别人的", async () => {
    const 乙 = (await raw.customer.findFirstOrThrow({ where: { name: "QA搜索-乙公司" }, select: { id: true } })).id;
    const 看得到 = async (id: string) => (await 以谁的身份(id, () => 搜(id, "QA搜索"))).客户.map((x) => x.name).sort();
    for (const id of [渠道, 只读, 市场]) {
      const 搜到 = await 看得到(id);
      const r = await 近(id, [甲, 乙]);
      expect(r.map((x) => x.name).sort(), id).toEqual(搜到);
    }
  });
  it("不是企业版给空", async () => {
    delete process.env.CRM_ENTERPRISE;
    expect(await 近(老板, [甲], "ADMIN")).toEqual([]);
  });
});

describe("公海按业务线开关：别线公海客户在搜索里只给名字（P-公海-21，E-881 一）", () => {
  const 内销 = "gs_line_in";
  const 建 = async (名: string, 线: string | null, 号: string, 公海: boolean, 负责人: string | null) => {
    const c = await raw.customer.create({ data: { name: 名, phone: `1390${String(Math.abs([...名].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) | 0, 7))).padStart(7, "0").slice(0, 7)}`, bizLine: 线, salesOwnerId: 负责人 ?? 老板 } });
    const 人 = await raw.contact.create({ data: { customerId: c.id, name: `${名}-人`, position: "采购总监", phone: 号 } });
    await raw.contactCustomer.create({ data: { contactId: 人.id, customerId: c.id } });
    if (公海) await raw.customerPool.create({ data: { customerId: c.id } });
    return c.id;
  };
  let 别线组员客户: string;
  beforeAll(async () => {
    await raw.user.create({ data: { id: 内销, email: `${内销}@x.com`, name: 内销, password: "x", role: "SALES" } });
    await raw.entMember.create({ data: { userId: 内销, line: "内贸" } });
    await 建("线测-别线公海", "外贸", "021-67890123", true, null);
    await 建("线测-本线公海", "内贸", "021-67890124", true, null);
    await 建("线测-名下", "内贸", "021-67890125", false, 内销);
    await 建("线测-判不出线", null, "021-67890126", true, null);
    别线组员客户 = await 建("线测-别线组员", "外贸", "021-67890127", true, null);
    const 项目 = await raw.project.create({ data: { name: "线测-组员项目", customerId: 别线组员客户, ownerId: 老板, creatorId: 老板 } });
    await raw.projectMember.create({ data: { projectId: 项目.id, userId: 内销, inviteStatus: "JOINED" } });
    忘掉企业版范围();
  });
  const 设开关 = async (on: boolean | null) => {
    const { setSetting, invalidateSettingsCache } = await import("@/lib/settings");
    if (on === null) await raw.setting.deleteMany({ where: { key: "enterprise.pool_by_line.on" } });
    else await setSetting("enterprise.pool_by_line.on", on);
    invalidateSettingsCache();
  };
  const 联系人们 = async (q: string) => (await 搜(内销, q)).联系人.map((x) => ({ 名: x.name, 注: x.附注 ?? "" }));
  afterAll(async () => { await 设开关(null); });

  it("开：别线公海整号命中 —— 联系人不出，客户名出在客户那一组，没有职位、号码", async () => {
    await 设开关(true);
    const r = await 搜(内销, "021-67890123");
    expect(r.联系人).toEqual([]);
    expect(r.客户.map((x) => x.name)).toEqual(["线测-别线公海"]);
    expect(r.客户[0].附注).toBeNull();
    expect(JSON.stringify(r)).not.toMatch(/采购总监|67890123|021-/);
  });
  it("开：别线公海联系人按名字命中 / 号码片段命中，同样只给客户名", async () => {
    await 设开关(true);
    for (const q of ["线测-别线公海-人", "67890123"]) {
      const r = await 搜(内销, q);
      expect(r.联系人.map((x) => x.name)).not.toContain("线测-别线公海-人");
      expect(JSON.stringify(r)).not.toMatch(/采购总监|021-67890123/);
    }
  });
  it("开：本线公海、名下、判不出线的联系人照旧（职位、号码照现有口径）；本人是项目组员的别线客户照显", async () => {
    await 设开关(true);
    const 本 = await 联系人们("021-67890124");
    expect(本.map((x) => x.名)).toEqual(["线测-本线公海-人"]);
    expect(本[0].注).toContain("采购总监");
    expect((await 联系人们("67890125"))[0].注).toContain("021-67890125");
    expect((await 联系人们("021-67890126")).map((x) => x.名)).toEqual(["线测-判不出线-人"]);
    const 组 = await 联系人们("021-67890127");
    expect(组.map((x) => x.名)).toEqual(["线测-别线组员-人"]);
    expect(组[0].注).toContain("采购总监");
  });
  it("开：系统管理员不限线，什么都照显", async () => {
    await 设开关(true);
    const r = await 搜(老板, "021-67890123", "ADMIN");
    expect(r.联系人.map((x) => x.name)).toEqual(["线测-别线公海-人"]);
  });
  it.each([["没设", null], ["显式关", false]] as const)("关（%s）：与开关出现前的 main 一致 —— 别线公海联系人照旧出名字和职位，号码按公海口径打码", async (_n, v) => {
    await 设开关(v);
    const r = await 搜(内销, "线测-别线公海-人");
    expect(r.联系人.map((x) => x.name)).toEqual(["线测-别线公海-人"]);
    expect(r.联系人[0].附注).toContain("采购总监");
    expect(r.联系人[0].附注).toContain("线测-别线公海");
  });
});
