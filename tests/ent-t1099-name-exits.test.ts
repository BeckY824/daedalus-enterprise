/**
 * T-1099 动作返回值的出口（页面套壳管不到）：看不到完整号的人读不到原号，看得到的人照原样。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
process.env.CRM_CROSS_REQ_CACHE = "0";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-t1099x-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } }));
const 开能力 = vi.hoisted(() => new Set<string>());
const 业务 = vi.hoisted(() => ({ projectMode: true }));
vi.mock("@/lib/capability", async (原) => {
  const m = await 原<typeof import("@/lib/capability")>();
  return { ...m, 能力: (k: string) => 开能力.has(k) || m.能力(k as never), 新功能开着: (k: string) => 开能力.has(k) || m.新功能开着(k) };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); } }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), ...业务 }) };
});
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 登录.user, getCurrentUser: async () => 登录.user }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw, prisma } from "@/lib/prisma";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { invalidateSettingsCache } from "@/lib/settings";
import { 撞号结论 } from "@/lib/enterprise/contact-dedupe";
import { 客户名查重 } from "@/lib/enterprise/dupe-ledger";
import { 数转走的项目 } from "@/lib/carry-over-db";
import { 读的我 } from "@/lib/team-scope";
import { 查占写档案 } from "@/lib/customer-extra-save";
import { 字段权限key } from "@/lib/enterprise/field-perm";
import { 待确认 } from "@/lib/enterprise/handover-db";
import { 待确认的交接 } from "@/app/(app)/customers/handover-actions";
import { convertLead } from "@/app/(app)/leads/actions";
import { 一键建培育项目, 建项目带走的项目 } from "@/app/(app)/customers/[id]/project-actions";
import { businessDayjs } from "@/lib/business-clock";
import CustomerDetailPage from "@/app/(app)/customers/[id]/page";
import { detachContact, undoDetachContact, deleteUnassignedContact, restoreContact } from "@/app/(app)/customers/[id]/actions";
import { 查重领取框数据 } from "@/app/(app)/customers/pool-actions";
import { mergeLeadInto } from "@/app/(app)/leads/actions";
import { 分配带走的项目, 批量客户自动分配预看, 批量客户自动分配, 我分出去的线索 } from "@/app/(app)/leads/assign-actions";

const 人 = { 老板: "nm_boss", 教练: "nm_coach", 兼管: "nm_cm", 甲: "nm_a", 乙: "nm_b" } as const;
type 谁 = keyof typeof 人;
const 以 = <T,>(r: 谁, f: () => Promise<T>) => { 登录.user = { ...登录.user, id: 人[r], name: r, role: "SALES" }; return 以谁的身份(人[r], f); };
/** 原号（连写、带空格、带横线三种写法都算漏） */
const 漏甲 = /1[ -]?3[ -]?8[ -]?1234[ -]?5678|13912345678|139 1234 5678/;
const 全文 = (x: unknown) => JSON.stringify(x, (k, v) => (k === "_owner" || k === "_store" ? undefined : v instanceof Map ? [...v] : v));
let 甲客: string, 乙客: string, 甲项: string;
const 参 = (id: string) => ({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) }) as never;

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1"; delete process.env.DESKTOP_LOCAL;
  for (const t of ["EntCoachReply", "EntCoachTopic", "EntNotice", "AuditLog", "EntBlocker", "ProjectNodeLog", "ProjectMember", "FollowUpProject", "Project", "Setting", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "Contact", "Lead", "CustomerPool", "CustomerClaim", "CustomerCreator", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`).catch(() => {});
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const [名, id] of Object.entries(人)) await raw.user.create({ data: { id, email: `${id}@x.com`, name: 名, password: "x", role: "SALES" } });
  await raw.entMember.createMany({ data: [
    { userId: 人.老板, bizRole: "director" },
    { userId: 人.教练, bizRole: "coach" },
    { userId: 人.兼管, bizRole: "coach,sales_mgr" },
    { userId: 人.甲, bizRole: "sales", managerId: 人.兼管 },
    { userId: 人.乙, bizRole: "sales" },
  ] });
  const 建 = async (属: 谁, 名: string, 项名: string) => {
    const c = await raw.customer.create({ data: { name: 名, phone: "", salesOwnerId: 人[属] } });
    const p = await raw.project.create({ data: { name: 项名, customerId: c.id, ownerId: 人[属], creatorId: 人[属], phase: "线索", node: "线索验证" } });
    甲项 ??= p.id;
    return c.id;
  };
  甲客 = await 建("甲", "探客甲13812345678", "探项甲 139 1234 5678");
  乙客 = await 建("乙", "探客乙13700001111", "探项乙13600002222");
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  invalidateSettingsCache(); 忘掉企业版范围();
}, 60_000);
afterAll(async () => { delete process.env.CRM_ENTERPRISE; 忘掉企业版范围(); await raw.$disconnect(); fs.rmSync(临时.dir, { recursive: true, force: true }); });

describe("共用读数处", () => {
  const 查号 = (r: 谁, 客: () => string) => 以(r, async () => 全文(await 撞号结论(prisma, [客()], 人[r], await 读的我(raw))));
  it("号码查重（撞号结论）：教练、兼教练看同事客户打码，含提示句；负责人原样", async () => {
    for (const r of ["教练", "兼管"] as const) {
      const 出 = await 查号(r, () => 乙客);
      expect(出).toContain("探客乙");
      expect(出).not.toMatch(/13700001111/);
    }
    expect(await 查号("乙", () => 乙客)).toContain("探客乙13700001111");
  });
  it("事务客户认得出来（事务里不另读库）", async () => expect(await prisma.$transaction(async (tx) => "$transaction" in tx)).toBe(false));
  it("客户名查重（撞上客户）：兼教练打码，普通销售原样", async () => {
    const 查 = (r: 谁) => 以(r, async () => 全文(await 客户名查重(人[r], await 读的我(raw), "探客乙13700001111")));
    const 出 = await 查("兼管");
    expect(出).toContain("探客乙");
    expect(出).not.toMatch(/13700001111/);
    expect(await 查("甲")).toContain("探客乙13700001111");
  });
  it("转走项目预览的读数（carry-over-db）：教练打码，负责人原样", async () => {
    const 数 = (r: 谁) => 以(r, async () => 全文(await 数转走的项目([甲客], 人.乙)));
    const 教 = await 数("教练");
    expect(教).toContain("探项甲");
    expect(教).not.toMatch(漏甲);
    expect(await 数("甲")).toMatch(漏甲);
  });
});

describe("动作返回值：交接、一键建、撞号句、线索撞号", () => {
  const 存 = async (key: string, value: string) => { await raw.setting.upsert({ where: { key }, update: { value }, create: { key, value } }); invalidateSettingsCache(); };
  const 藏 = async (开: boolean) => { await 存(规则.字段权限.key, String(开)); await 存(字段权限key, JSON.stringify(开 ? { 电话: { sales: "藏" } } : {})); };
  afterAll(() => 藏(false));
  /** 同一个出口读两遍：没设藏时带原号，设了藏之后打码 */
  const 两遍 = async (r: 谁, f: () => Promise<unknown>) => {
    await 藏(false);
    expect(全文(await 以(r, f))).toMatch(/138\d{8}|139 ?\d{4} ?\d{4}|137\d{8}/);
    await 藏(true);
    const 后 = 全文(await 以(r, f));
    expect(后).toContain("****");
    expect(后).not.toMatch(漏甲);
    expect(后).not.toMatch(/13700001111/);
  };
  it("待确认的交接：客户名", async () => {
    await raw.entHandover.create({ data: { kind: "离职", way: "客户", reason: "测", fromUserId: 人.乙, toUserId: 人.甲, byUserId: 人.老板, customerIds: JSON.stringify([乙客]), projectIds: "[]", counts: "{}", status: 待确认 } });
    await 两遍("甲", () => 待确认的交接());
  });
  it("撞号句（撞号结论在事务里组的提示，事务外打码）：兼教练打码，负责人原样", async () => {
    await 藏(false);
    await raw.customerExtra.create({ data: { customerId: 乙客, wechat: "tanwx001" } });
    const 撞 = (r: 谁) => 以(r, async () => 全文(await 查占写档案(甲客, { wechat: "tanwx001" }, 人[r])));
    const 出 = await 撞("兼管");
    expect(出).toContain("探客乙");
    expect(出).not.toMatch(/13700001111/);
  });
  it("线索转客户撞号：兼教练打码，总监原样", async () => {
    await 藏(false);
    await raw.contact.create({ data: { customerId: 乙客, name: "联", phone: "13600009999" } });
    const 转 = async (r: 谁) => {
      const l = await raw.lead.create({ data: { name: "撞号测试有限公司", phone: "13600009999", ownerId: 人[r] } });
      业务.projectMode = false;
      try { return await 以(r, async () => 全文(await convertLead(l.id))); } finally { 业务.projectMode = true; }
    };
    const 出 = await 转("兼管");
    expect(出).toContain("探客乙");
    expect(出).not.toMatch(/13700001111/);
    expect(await 转("老板")).toContain("探客乙13700001111");
  });
  it("一键建培育项目返回的项目名", async () => {
    const c = await raw.customer.create({ data: { name: "一键客13812345678", phone: "", salesOwnerId: 人.甲 } });
    await 两遍("甲", () => 一键建培育项目(c.id));
  });
});

describe("动作返回值：领取框、并线索、分配预看和带走的项目", () => {
  const 市 = { 市管: "nm_mm", 市直: "nm_s1", 市隔: "nm_s2", 外市: "nm_x" } as const;
  const 以市 = <T,>(f: () => Promise<T>) => { 登录.user = { ...登录.user, id: 市.市管, name: "市管", role: "SALES" }; return 以谁的身份(市.市管, f); };
  const 存 = async (key: string, value: string) => { await raw.setting.upsert({ where: { key }, update: { value }, create: { key, value } }); invalidateSettingsCache(); 忘掉企业版范围(); };
  const 藏 = async (开: boolean) => { await 存(规则.字段权限.key, String(开)); await 存(字段权限key, JSON.stringify(开 ? { 电话: { sales: "藏", marketing_mgr: "藏", director: "藏" } } : {})); };
  /** 设藏之前带原号（证明读得到），设了藏之后打码 */
  const 两遍 = async (f: () => Promise<unknown>) => {
    await 藏(false);
    expect(全文(await f())).toMatch(/13[89]\d{8}/);
    await 藏(true);
    const 后 = 全文(await f());
    expect(后).toContain("****");
    expect(后).not.toMatch(/13[89]\d{8}/);
  };
  let 市客: string, 非市场手里: string;
  const 建客 = async (name: string, salesOwnerId: string, creator?: string) =>
    (await raw.customer.create({ data: { name, phone: "", salesOwnerId, ...(creator ? { creator: { create: { userId: creator } } } : {}) } })).id;
  const 建项 = async (customerId: string, name: string, ownerId: string, creatorId = ownerId) =>
    (await raw.project.create({ data: { name, customerId, ownerId, creatorId, phase: "线索", node: "线索验证" } })).id;
  beforeAll(async () => {
    for (const [名, id] of Object.entries(市)) await raw.user.create({ data: { id, email: `${id}@x.com`, name: 名, password: "x", role: "SALES" } });
    await raw.entMember.createMany({ data: [
      { userId: 市.市管, bizRole: "marketing_mgr" },
      { userId: 市.市直, bizRole: "channel_ops", managerId: 市.市管 },
      { userId: 市.市隔, bizRole: "channel_ops", managerId: 市.市直 },
      { userId: 市.外市, bizRole: "channel_ops" },
    ] });
    await 存(规则.线索分配.key, "true");
    市客 = await 建客("市场客13812340001", 市.市管);
    非市场手里 = await 建客("转出客13812340002", 人.甲, 市.市管);
  });
  afterAll(async () => { await 藏(false); });

  it("查重领取框：公海客户名、联系人名打码", async () => {
    await 藏(false);
    const c = await 建客("领取客13812340003", 人.乙);
    await raw.customerPool.create({ data: { customerId: c, reason: "测" } });
    await raw.contact.create({ data: { customerId: c, name: "领联13912340004", phone: "13600007777" } });
    const 框 = await 以市(() => 查重领取框数据("手机号", "13600007777"));
    expect(框).toMatchObject({ ok: true, 新建线索项目: true });
    const 出 = 全文(框);
    expect(出).toContain("领取客138****");
    expect(出).toContain("领联139****");
    expect(出).not.toMatch(/13812340003|13912340004/);
  });
  it("并线索：对不上那句里的客户名", async () => {
    const c = await 建客("对不上客13812340005", 人.甲);
    const l = await raw.lead.create({ data: { name: "并线索有限公司", phone: "13600008888", ownerId: 人.甲 } });
    业务.projectMode = false;
    try { await 两遍(async () => { const r = await 以("甲", () => mergeLeadInto(l.id, c)); expect(全文(r)).toContain("对不上"); return r; }); }
    finally { 业务.projectMode = true; }
  });
  it("建项目带走的项目", async () => {
    await 建项(市客, "带走项13912340006", 人.乙);
    await 两遍(() => 以市(() => 建项目带走的项目(市客, { 分配方式: 0, ownerId: 人.甲 })));
  });
  it("批量自动分配预看：分不了的那几位", () => 两遍(() => 以市(async () => {
    const r = await 批量客户自动分配预看([非市场手里]);
    expect(r).toMatchObject({ ok: true, 不可: [{ customerId: 非市场手里 }] });
    return r;
  })));
  it("批量自动分配结果行", () => 两遍(() => 以市(async () => {
    const r = await 批量客户自动分配([非市场手里]);
    expect(r).toMatchObject({ ok: true, 结果: [{ customerId: 非市场手里, ok: false }] });
    return r;
  })));
  it("我分出去的线索", async () => {
    const p = await 建项(市客, "分出项13912340007", 人.乙);
    // 写入的月份和列表读的「本月」要是同一刻：钉住时钟，跨月那一下不飘
    const 时 = new Date();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(时);
    try {
      await raw.entLeadAssign.create({ data: { projectId: p, toUserId: 人.乙, byUserId: 市.市管, month: businessDayjs(时).format("YYYY-MM") } });
      await 两遍(() => 以市(() => 我分出去的线索()));
    } finally { vi.useRealTimers(); }
  });
  // 只因下级的下级建过项目才看得到（T-0527）：这一类要按每位客户认，一次带走几位时说不成「哪一位」
  it("分配带走的项目：一次几位只因市场隔级建项目看得到的客户，也打码", async () => {
    await 藏(false);
    const 选: string[] = [];
    for (const i of [1, 2]) {
      const c = await 建客(`隔级客1381234010${i}`, 市.外市);
      await 建项(c, `隔级建${i}`, 市.外市, 市.市隔);
      await 建项(c, `同事项1391234020${i}`, 人.乙);
      选.push(await 建项(c, `待分${i}`, 市.外市, 市.市隔));
    }
    忘掉企业版范围();
    const r = await 以市(() => 分配带走的项目(选, 人.甲));
    expect(r.项目数).toBeGreaterThanOrEqual(2);
    expect(全文(r)).toContain("隔级客138****");
    expect(全文(r)).not.toMatch(/1381234010\d|1391234020\d/);
  });
});

/** 审查第 1 轮必改 2 条：库里本来带星的名字搬得动；别家客户的名字按它自己认人 */
describe("带星原名照搬、别家名字按对方打码", () => {
  const 星 = "王工138****5678";
  const 建客 = (name: string, 属: 谁, 别 = {}) => raw.customer.create({ data: { name, phone: "", salesOwnerId: 人[属], ...别 } });

  it("移出、撤销移出、撤销删除未归属：原名照搬；改过名字的快照照旧拦", async () => {
    const c = await 建客("审客甲", "甲");
    const x = await raw.contact.create({ data: { name: 星, customerId: c.id } });
    expect((await 以("甲", () => detachContact(x.id))).ok).toBe(true);
    expect((await 以("甲", () => undoDetachContact(x.id, false))).ok).toBe(true);
    expect((await raw.contact.findUnique({ where: { id: x.id } }))?.name).toBe(星);
    await 以("甲", () => detachContact(x.id));
    const 删 = await 以("老板", () => deleteUnassignedContact(x.id));
    if (!删.ok) throw new Error(删.error);
    const 假 = await 以("老板", () => restoreContact({ ...删.快照, name: "李工139****0000" }));
    expect(JSON.stringify(假)).toMatch(/打了码/);
    expect((await 以("老板", () => restoreContact(删.快照))).ok).toBe(true);
    expect((await raw.unassignedContact.findUnique({ where: { id: x.id } }))?.name).toBe(星);
  });

  it("兼教练看自己的客户：介绍人、关联客户是别人的打码，是自己的不打", async () => {
    const 开 = async (介: string, 对: string) => {
      const 主 = await 建客("审客主", "兼管", { referrerCustomerId: 介 });
      await raw.entCustomerLink.create({ data: { customerId: 主.id, otherId: 对, userId: 人.兼管 } });
      忘掉企业版范围();
      return 以("兼管", async () => 全文(await CustomerDetailPage(参(主.id))));
    };
    const 别 = await 建客("别家13912345678", "乙");
    const 出 = await 开(别.id, 别.id);
    expect(出).toContain("别家139****5678");
    expect(出).not.toContain("别家13912345678");
    const 己 = await 建客("自家13776543210", "兼管");
    expect(await 开(己.id, 己.id)).not.toContain("自家137****3210");
  });
});

import { saveUnassignedContact } from "@/app/(app)/customers/[id]/actions";
import { 读现值 } from "@/lib/agent/current-values";
import { TOOLS } from "@/lib/agent/tools";
import { getBusiness } from "@/lib/business";
import { 造打码器 } from "@/lib/enterprise/name-mask";
import { 合并客户 as 合并客户2 } from "@/app/(app)/customers/merge-actions";
import CustomersPage2 from "@/app/(app)/customers/page";
describe("第二轮审查：合并补简称、列表里的别家客户名、带星原名照搬", () => {
  const 建客 = (name: string, 属: 谁, 别 = {}) => raw.customer.create({ data: { name, phone: "", salesOwnerId: 人[属], ...别 } });
  const 试 = async (f: () => Promise<unknown>) => { try { return 全文(await f()); } catch (e) { return `抛:${(e as Error).message}`; } };
  const 并 = async (简: string, n: string) => {
    const A = await 建客(`留下${n}有限公司`, "甲"), B = await 建客(`并掉${n}有限公司`, "甲", { shortName: 简 });
    for (const c of [A, B]) await raw.customerCreator.create({ data: { customerId: c.id, userId: 人.甲 } });
    忘掉企业版范围();
    const r = await 试(() => 以("老板", () => 合并客户2(A.id, B.id, { 已核对: true })));
    console.log("合并", 简, r);
    return { r, 简称: (await raw.customer.findUnique({ where: { id: A.id } }))?.shortName };
  };
  it("合并对照：简称不带星，补得过去", async () => { const x = await 并("平常简称", "一"); expect(x.r).toContain('"ok":true'); expect(x.简称).toBe("平常简称"); });
  it("合并：被并方简称本来带星", async () => { const x = await 并("王工138****5678", "二"); expect(x.r).toContain('"ok":true'); expect(x.简称).toBe("王工138****5678"); });
  it("线索本来带星：转客户照搬", async () => {
    const l = await raw.lead.create({ data: { name: "星索138****5678", contact: "李工139****0000", phone: "13800000313", ownerId: 人.甲 } });
    业务.projectMode = false;
    try { const r = await 试(() => 以("甲", () => convertLead(l.id, undefined, true as never))); console.log("转", r); expect(r).toContain('"ok":true'); } finally { 业务.projectMode = true; }
  });
  const 备 = async () => {
    const 别 = await 建客("外家13912340001", "乙");
    const 主 = await 建客("列表主", "兼管", { referrerCustomerId: 别.id, attributionCustomerId: 别.id });
    忘掉企业版范围(); return { 别, 主 };
  };
  it("客户列表：介绍人、归属客户是别人的", async () => {
    await 备();
    const 出 = await 以("兼管", async () => 全文(await CustomersPage2({ searchParams: Promise.resolve({}) } as never)));
    console.log("列表", [...出.matchAll(/"([^"]{1,30})":"(外家[^"]*)"/g)].map((m) => m[0]).join(" | "));
    expect(出).toContain("列表主"); expect(出).not.toContain("外家13912340001");
  });
  it("并线索：线索联系人名本来带星，照搬", async () => {
    const c = await 建客("并线星客户", "甲");
    await raw.contact.create({ data: { name: "原联系人", customerId: c.id, phone: "13600008888", isPrimary: true } });
    const l = await raw.lead.create({ data: { name: "并线索138****1111", contact: "赵工139****2222", phone: "13600008888", ownerId: 人.甲 } });
    忘掉企业版范围();
    业务.projectMode = false; try { expect(await 试(() => 以("甲", () => mergeLeadInto(l.id, c.id)))).toContain('"ok":true'); } finally { 业务.projectMode = true; } expect((await raw.contact.findMany({ where: { customerId: c.id } })).map((x) => x.name).join()).not.toBe("");
  });
  it("挂未归属：原名带星没改，挂得上", async () => {
    const c = await 建客("挂回星客户", "甲");
    const u = await raw.unassignedContact.create({ data: { id: "zz-un-1", name: "孙工138****3333", phone: "13600009999", ownerId: 人.甲 } });
    忘掉企业版范围();
    expect(await 试(() => 以("甲", () => saveUnassignedContact({ id: u.id, name: u.name, phone: "13600009999", customerId: c.id } as never)))).toContain('"ok":true');
    expect((await raw.contact.findUnique({ where: { id: u.id } }))?.name).toBe("孙工138****3333");
  });
  it("X³ 读客户：推荐来源是别人的打码", async () => {
    const { 主 } = await 备();
    const t = TOOLS.find((x) => x.name === "get_customer")!;
    const 出 = await 试(() => 以("兼管", async () => t.run({ id: 主.id }, { userId: 人.兼管, b: await getBusiness(), recordOffset: 0 } as never)));
    expect(出).toContain("推荐来源"); expect(出).not.toContain("外家13912340001");
  });
  it("现值（提议卡、换人）里的介绍人打码", async () => {
    const { 主 } = await 备();
    const 出 = await 以("兼管", () => 读现值(主.id));
    expect(出?.referrerName).toContain("139****0001");
  });
  it("联系人页「也挂在」、数据页签约明细：别家客户名打码", () => {
    const 打 = 造打码器((id) => id === "别");
    expect(打.深({ 明细: { d: [{ id: "合同", 学员id: "别", 学员: "外家13912340001" }] } }).明细.d[0].学员).toBe("外家139****0001");
  });
});
