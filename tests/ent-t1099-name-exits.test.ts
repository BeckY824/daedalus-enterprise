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
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 登录.user, 岗位登录人: async () => null, getCurrentUser: async () => 登录.user }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw, prisma } from "@/lib/prisma";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/biz-core/visibility";
import { 规则 } from "@/lib/biz-core/rules";
import { invalidateSettingsCache } from "@/lib/settings";
import { 撞号结论 } from "@/lib/enterprise/contact-dedupe";
import { 客户名查重 } from "@/lib/enterprise/dupe-ledger";
import { 数转走的项目 } from "@/lib/enterprise/carry-over-db";
import { 读的我 } from "@/lib/team-scope";
import { 查占写档案 } from "@/lib/enterprise/customer-extra-save";
import { 字段权限key } from "@/lib/biz-core/field-perm";
import { 待确认 } from "@/lib/biz-core/handover-db";
import { 待确认的交接, 确认交接 } from "@/app/(app)/customers/handover-actions";
import { 撤回合并单 } from "@/app/(app)/customers/merge-actions";
import { 名字在别处 } from "@/lib/agent/find-name";
import { 落点保住脚本 } from "@/lib/link-focus-head";
import { convertLead } from "@/app/(app)/leads/actions";
import { 一键建培育项目, 建项目带走的项目 } from "@/app/(app)/customers/[id]/project-actions";
import { businessDayjs } from "@/lib/business-clock";
import { 读名单项目 } from "@/lib/project/list";
import { 点得开的项目 } from "@/lib/enterprise/favorites";
import { 名字打码器 } from "@/lib/biz-core/name-mask";
import { 字典of } from "@/lib/project-core/stage-dict";
import CustomerDetailPage from "@/app/(app)/customers/[id]/page";
import { detachContact, undoDetachContact, deleteUnassignedContact, restoreContact } from "@/app/(app)/customers/[id]/actions";
import { 查重领取框数据 } from "@/app/(app)/customers/pool-actions";
import { mergeLeadInto } from "@/app/(app)/leads/actions";
import { 读我的通知 } from "@/actions/notice-actions";
import { 列对话, 读对话 } from "@/app/(app)/dashboard/threads";
import { 名字打过码 } from "@/lib/biz-core/name-mask";
import { 并进来的合并单, 项目合并单们 } from "@/app/(app)/customers/merge-actions";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import Markdown from "@/components/Markdown";
import { 按客户编号读操作日志 } from "@/app/(app)/settings/audit-customer-actions";
import { 读联系人闸 } from "@/lib/enterprise/follow-contact-actions";
import { saveTask, savePlan, saveFollowUp } from "@/app/(app)/customers/[id]/actions";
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

/**
 * 实操查出：市场身份只因隔级下级建过项目才看得到的客户，只带项目编号的读数（项目名单行、收藏）漏打码。
 * 五种人 × 名单和收藏；下发的行里不多带客户编号。
 */
describe("只带项目编号的读数：项目名单、收藏的项目", () => {
  const 号 = /13812349999|13912349999/;
  let 项: string;
  beforeAll(async () => {
    // 实操查出的那种：市场管理兼销售管理（纯市场身份进不了已分出去项目的详情，名单里本来就没有）
    for (const id of ["nm_mm2", "nm_t1", "nm_t2"]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES" } });
    await raw.entMember.createMany({ data: [
      { userId: "nm_mm2", bizRole: "marketing_mgr,sales_mgr" },
      { userId: "nm_t1", bizRole: "channel_ops", managerId: "nm_mm2" },
      { userId: "nm_t2", bizRole: "channel_ops", managerId: "nm_t1" },
    ] });
    const c = (await raw.customer.create({ data: { name: "名单客13812349999", phone: "", salesOwnerId: "nm_x" } })).id;
    项 = (await raw.project.create({ data: { name: "名单项13912349999", customerId: c, ownerId: "nm_x", creatorId: "nm_t2", phase: "线索", node: "潜客培育" } })).id;
    invalidateSettingsCache(); 忘掉企业版范围();
  });
  const 读 = (id: string, 哪项 = 项) => {
    登录.user = { ...登录.user, id, name: id, role: "SALES" };
    return 以谁的身份(id, async () => ({
      名单: (await 读名单项目({ ...登录.user }, 字典of(true))).rows.filter((r) => r.id === 哪项),
      收藏: await 点得开的项目({ ...登录.user } as never, [哪项]),
    }));
  };
  it.each([
    ["市场（只因隔级下级建过项目）", "nm_mm2", true],
    ["纯教练", 人.教练, true],
    ["兼教练", 人.兼管, true],
    ["本人", 人.甲, false],
    ["管理员", 人.老板, false],
  ] as const)("%s", async (_n, id, 打) => {
    // 本人看自己名下那个项目（甲项），其余四种看隔级建的那个
    const 本 = id === 人.甲;
    const r = await 读(id, 本 ? 甲项 : 项);
    for (const 行 of [r.名单, r.收藏]) {
      expect(行.length).toBe(1);
      if (打) { expect(全文(行)).toContain("139****9999"); expect(全文(行)).not.toMatch(号); }
      else expect(全文(行)).toContain(本 ? "探项甲 139 1234 5678" : "名单项13912349999");
    }
    expect(r.名单[0]).not.toHaveProperty("customerId");
  });
  it("市场：联系人名只带联系人编号也打码", async () => {
    const 客 = (await raw.project.findUniqueOrThrow({ where: { id: 项 } })).customerId;
    const x = await raw.contact.create({ data: { name: "名单联13712349999", customerId: 客 } });
    登录.user = { ...登录.user, id: "nm_mm2" };
    const 出 = await 以谁的身份("nm_mm2", async () => (await 名字打码器("nm_mm2")).深([{ id: x.id, name: x.name }]));
    expect(出[0].name).toBe("名单联137****9999");
  });
  const 跑工具 = async (id: string, name: string, args: Record<string, unknown>, 项目式 = true) => {
    登录.user = { ...登录.user, id, name: id, role: "SALES" };
    const t = (await import("@/lib/agent/tools")).TOOL_MAP.get(name)!;
    const b = await (await import("@/lib/business")).getBusiness();
    const proposals: unknown[] = []; // 出卡的工具把卡放这里；卡一起给用例看
    return 以谁的身份(id, async () => { const 回 = await t.run(args, { userId: id, userName: id, b: { ...b, projectMode: 项目式 }, recordOffset: 0, proposals } as never); return 全文(proposals.length ? [回, proposals] : 回); });
  };
  it("待复核的线索：项目名按看的人打码", async () => {
    const 设 = async (key: string, value: string) => { await raw.setting.upsert({ where: { key }, update: { value }, create: { key, value } }); invalidateSettingsCache(); 忘掉企业版范围(); };
    await raw.entLeadVerify.create({ data: { projectId: 项, pending: "总管理终判" } });
    try {
      const 读复核 = async () => {
        登录.user = { ...登录.user, id: 人.老板, name: "老板", role: "SALES" };
        const { 待我复核的 } = await import("@/lib/project/lead-verify");
        return (await 以谁的身份(人.老板, () => 待我复核的({ id: 人.老板, role: "SALES" }))).find((r) => r.projectId === 项)?.项目;
      };
      expect(await 读复核()).toBe("名单项13912349999");
      await 设(规则.字段权限.key, "true"); await 设(字段权限key, JSON.stringify({ 电话: { director: "藏" } }));
      expect(await 读复核()).toBe("名单项139****9999");
    } finally { await 设(规则.字段权限.key, "false"); await raw.entLeadVerify.delete({ where: { projectId: 项 } }); }
  });
  it("X³ query_records：只因隔级下级建过项目才看得到的，项目、联系人、客户、合同几张表的名字都打码，客户编号不下发", async () => {
    const 客 = (await raw.project.findUniqueOrThrow({ where: { id: 项 } })).customerId;
    await raw.contract.create({ data: { customerId: 客, amount: 1, signedAt: new Date() } });
    for (const [表, 项目式] of [["项目", true], ["联系人", true], ["客户", true], ["签约", false]] as const) {
      const 出 = await 跑工具("nm_mm2", "query_records", { 表 }, 项目式);
      if (表 !== "签约") expect(出, 表).toContain("****"); // 合同行本身不带名字
      expect(出, 表).not.toMatch(/13[789]12349999/);
      if (表 !== "客户") expect(出, 表).not.toContain(客); // 客户表的行本来就带自己的编号（读客户详情要用）
    }
  });
  it("X³ query_metric 签约明细：隔级下级建的打码、直属下级建的给全名，编号不下发；没带编号的行从严打", async () => {
    const 造 = async (名: string, 建: string) => {
      const c = (await raw.customer.create({ data: { name: `签约客${名}`, phone: "", salesOwnerId: "nm_x" } })).id;
      const p = (await raw.project.create({ data: { name: `签约项${名}`, customerId: c, ownerId: "nm_x", creatorId: 建, phase: "订单", node: "交付验收", signDate: new Date(), contractAmount: 12, contractCurrency: "CNY" } })).id;
      await raw.projectNodeLog.create({ data: { projectId: p, userId: 建, toPhase: "订单", toNode: "交付验收" } });
      return { c, p };
    };
    const 隔 = await 造("13612340001", "nm_t2"), 直 = await 造("13612340002", "nm_t1");
    忘掉企业版范围();
    try {
      const 出 = await 跑工具("nm_mm2", "query_metric", { metric: "contract_count", listParts: true });
      for (const k of ["签约客", "签约项"]) { expect(出).toContain(`${k}136****0001`); expect(出).toContain(`${k}13612340002`); }
      expect(出).not.toContain("13612340001");
      expect(出).not.toContain(隔.c); expect(出).not.toContain(直.c);
      const { 说不清 } = await import("@/lib/biz-core/name-mask");
      const 打 = await 以谁的身份("nm_mm2", () => 名字打码器("nm_mm2"));
      expect(打.深([{ 客户: "没编号13612340003" }, { customerId: 直.c, 客户: "有编号13612340002" }], 说不清)).toEqual([{ 客户: "没编号136****0003" }, { customerId: 直.c, 客户: "有编号13612340002" }]);
    } finally {
      for (const x of [隔, 直]) { await raw.projectNodeLog.deleteMany({ where: { projectId: x.p } }); await raw.project.delete({ where: { id: x.p } }); await raw.customer.delete({ where: { id: x.c } }); }
      忘掉企业版范围();
    }
  });
  it("飞书收件页：客户、项目、候选按各自那位客户认：市场隔级的打码，兼教练自己名下的给全、别人的打，编号不多下发", async () => {
    const FeishuInboxPage = (await import("@/app/(app)/feishu-inbox/page")).default;
    const 客 = (await raw.project.findUniqueOrThrow({ where: { id: 项 } })).customerId;
    开能力.add("feishu-inbound");
    const 看 = async (id: string, customerId: string, projectId: string, 候选: string[]) => {
      await raw.user.update({ where: { id }, data: { feishuOpenId: `ou_${id}` } });
      await raw.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `收件-${id}`, senderExternalId: `ou_${id}`, status: "draft", customerId, projectId, rawContent: "{}", draftJson: JSON.stringify({ 文: "聊", 卡: null, 候选, 原因: "" }) } });
      登录.user = { ...登录.user, id, name: id, role: "SALES" };
      const { 行们 } = ((await 以谁的身份(id, () => FeishuInboxPage())) as { props: { 行们: { 客户: { name: string }; 项目: { name: string }; 候选: { name: string }[] }[] } }).props;
      expect(行们).toHaveLength(1);
      expect(全文(行们)).not.toContain("customerId");
      return [行们[0].客户.name, 行们[0].项目.name, ...行们[0].候选.map((c) => c.name)];
    };
    try {
      expect(await 看("nm_mm2", 客, 项, [客])).toEqual(["名单客138****9999", "名单项139****9999", "名单客138****9999"]);
      expect(await 看(人.兼管, 甲客, 甲项, [甲客, 乙客])).toEqual(["探客甲13812345678", "探项甲 139 1234 5678", "探客甲13812345678", "探客乙137****1111"]);
    } finally { 开能力.delete("feishu-inbound"); await raw.inboundCommunicationIngest.deleteMany({ where: { externalMessageId: { startsWith: "收件-" } } }); }
  });
  it("X³ query_records：按名字分组的键、挂在项目下的表的备注，市场隔级也打码", async () => {
    const 组 = await 跑工具("nm_mm2", "query_records", { 表: "项目", 分组: "名称" });
    expect(组).toContain("名单项139****9999");
    expect(组).not.toContain("13912349999");
    await raw.projectNodeLog.create({ data: { projectId: 项, userId: "nm_t2", toPhase: "线索", toNode: "潜客培育", reason: "回访打给13612346666" } });
    const 子 = await 跑工具("nm_mm2", "query_records", { 表: "节点记录" });
    expect(子).toContain("136****6666");
    expect(子).not.toContain("13612346666");
  });
  it("待复核的线索：没有在等的不建打码器", async () => {
    await raw.entLeadVerify.deleteMany({});
    const 查 = vi.spyOn(raw.contact, "findMany");
    try {
      登录.user = { ...登录.user, id: "nm_mm2" };
      const { 待我复核的 } = await import("@/lib/project/lead-verify");
      expect(await 以谁的身份("nm_mm2", () => 待我复核的({ id: "nm_mm2", role: "SALES" }))).toEqual([]);
      expect(查).not.toHaveBeenCalled();
    } finally { 查.mockRestore(); }
  });
  it("待复核的线索：看不到号的复核人按原名能找到，卡和话里是打码名", async () => {
    const 设 = async (key: string, value: string) => { await raw.setting.upsert({ where: { key }, update: { value }, create: { key, value } }); invalidateSettingsCache(); 忘掉企业版范围(); };
    await raw.user.create({ data: { id: "nm_rv", email: "nm_rv@x.com", name: "nm_rv", password: "x", role: "SALES" } });
    await raw.entMember.create({ data: { userId: "nm_rv", bizRole: "marketing_mgr" } });
    const c = (await raw.customer.create({ data: { name: "复核客", phone: "", salesOwnerId: "nm_x", creator: { create: { userId: "nm_rv" } } } })).id;
    const p = (await raw.project.create({ data: { name: "复核项13512347777", customerId: c, ownerId: "nm_x", creatorId: "nm_x", phase: "线索", node: "线索验证" } })).id;
    await raw.entLeadVerify.create({ data: { projectId: p, pending: "市场复核" } });
    try {
      await 设(规则.字段权限.key, "true"); await 设(字段权限key, JSON.stringify({ 电话: { marketing_mgr: "藏" } }));
      const 出 = await 跑工具("nm_rv", "propose_lead_verify", { project: "13512347777", 判: "有效", reason: "有明确需求" });
      expect(出).toContain("复核项135****7777");
      expect(出).not.toContain("复核项13512347777");
    } finally { await 设(规则.字段权限.key, "false"); await raw.entLeadVerify.delete({ where: { projectId: p } }); }
  });
  it("X³ query_records：兼教练自己下属名下给全名，别人的打码", async () => {
    const 出 = await 跑工具(人.兼管, "query_records", { 表: "项目" });
    expect(出).toContain("探项甲 139 1234 5678");
    expect(出).toContain("探客甲13812345678");
    expect(出).not.toMatch(/13600002222|13700001111/);
  });
  it("X³ my_recap：兼教练本人名下给全名，别人的打码，客户编号不下发", async () => {
    const 己 = (await raw.customer.create({ data: { name: "回顾己13655556666", phone: "", salesOwnerId: 人.兼管 } })).id;
    await raw.customerCreator.create({ data: { customerId: 己, userId: 人.兼管 } });
    for (const customerId of [己, 乙客]) await raw.followUp.create({ data: { customerId, ownerId: 人.兼管, type: "PHONE", title: "", content: "回顾聊过", occurredAt: new Date() } });
    忘掉企业版范围();
    const 出 = await 跑工具(人.兼管, "my_recap", {});
    expect(出).toContain("回顾己13655556666");
    expect(出).toContain("探客乙137****1111");
    expect(出).not.toContain("13700001111");
    expect(出).not.toContain(己);
    expect(出).not.toContain(乙客);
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
import { TOOLS, TOOL_MAP } from "@/lib/agent/tools";
import { getBusiness } from "@/lib/business";
import { 造打码器 } from "@/lib/biz-core/name-mask";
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

describe("自由文字和认不出客户的出口：通知铃、对话标题、客户日志、联系人名", () => {
  const 号 = /13612348888/;
  let 客: string;
  const 换 = (id: string) => { 登录.user = { ...登录.user, id, name: id, role: "SALES" }; };
  beforeAll(async () => {
    客 = (await raw.customer.findFirstOrThrow({ where: { name: "名单客13812349999" } })).id;
    for (const u of ["nm_mm2", 人.甲]) {
      await raw.entNotice.createMany({ data: [
        { userId: u, kind: "撞号", title: "指向建过项目的客户13612348888", body: "正文13612348888", link: `/customers/${客}`, dedupeKey: `${u}a` },
        { userId: u, kind: "撞号", title: "认不出是谁13612348888", body: "正文13612348888", link: null, dedupeKey: `${u}b` },
      ] });
      await raw.aiConversation.create({ data: { ownerId: u, title: "聊聊13612348888" } });
    }
  });
  it.each([["市场", "nm_mm2", true], ["本人", 人.甲, false]] as const)("通知铃、对话标题：%s", async (_n, id, 打) => {
    换(id);
    const r = await 以谁的身份(id, async () => ({ 铃: (await 读我的通知()).行们, 题: await 列对话() }));
    const 文 = [...r.铃.flatMap((x) => [x.title, x.body]), ...r.题.map((x) => x.title)].filter((x) => /136(1234|\*{4})8888/.test(x));
    expect(文.length).toBe(5);
    for (const s of 文) if (打) expect(s).not.toMatch(号); else expect(s).toMatch(号);
  });
  it("客户操作日志：市场兼销售管理看下属记的那几行打码", async () => {
    await raw.customer.update({ where: { id: 客 }, data: { customerNo: 987 } });
    await raw.auditLog.create({ data: { userId: "nm_t2", userName: "nm_t2", action: "update", entity: "Customer", entityId: 客, summary: "改了「名单客13812349999」" } });
    换("nm_mm2");
    const 出 = 全文(await 以谁的身份("nm_mm2", () => 按客户编号读操作日志("987")));
    expect(出).toContain("138****9999");
    expect(出).not.toContain("13812349999");
  });
  it("设置页操作日志：编号不是客户 / 项目 / 联系人的行，市场兼销售管理看到的打码", async () => {
    await raw.auditLog.create({ data: { userId: "nm_t2", userName: "nm_t2", action: "create", entity: "FollowUp", entityId: "nm_fu_1", summary: "记了沟通「日志客13512348888」", detail: "打给13512348888" } });
    换("nm_mm2");
    const { default: 设置页 } = await import("@/app/(app)/settings/SettingsBody");
    const 出 = 全文(await 以谁的身份("nm_mm2", () => (设置页 as unknown as (p: object) => Promise<unknown>)({})));
    expect(出).toContain("记了沟通「日志客135****8888」");
    expect(出).not.toContain("13512348888");
  });
  it("记沟通带上的联系人名：兼教练看同事客户打码", async () => {
    const x = await raw.contact.create({ data: { name: "闸联13612348888", customerId: 乙客 } });
    const 出 = await 以("兼管", () => 读联系人闸(乙客, "PHONE", x.id));
    expect(出).toMatchObject({ contactId: x.id });
    expect(全文(出)).not.toMatch(号);
  });
});

describe("飞书选人卡、挂靠只读卡、X³ 项目建议卡", () => {
  const 原号 = /13700001111|13600002222/;
  it("飞书选人卡候选按钮：兼教练看同事客户打码，负责人原样", async () => {
    const 读 = (r: 谁) => 以(r, async () => 全文(await (await import("@/lib/enterprise/customer-candidate-label")).候选按钮文们([乙客], { id: 人[r] })));
    const 出 = await 读("兼管");
    expect(出).toContain("探客乙");
    expect(出).not.toMatch(原号);
    expect(await 读("乙")).toContain("探客乙13700001111");
  });
  it("合并客户框：兼教练拿自己的客户并同事的，并排里对方客户名打码、自己的给全名；负责人对方看自己的照给", async () => {
    const 自客 = (await raw.customer.create({ data: { name: "探客兼13611112222", phone: "", salesOwnerId: 人.兼管 } })).id;
    const { 预览合并, 预览合并申请 } = await import("@/app/(app)/customers/merge-actions");
    const 名格 = (p: { 并排: { 格: string; 留下: string; 并掉: string }[] } | null | undefined) => p?.并排.find((r) => r.格 === "客户名称");
    try {
      忘掉企业版范围();
      const a = await 以("兼管", () => 预览合并(自客, 乙客));
      const b = await 以("兼管", () => 预览合并申请(自客, 乙客));
      for (const 格 of [a.ok ? 名格(a.预览) : null, b.ok ? 名格(b.预览.预览) : null]) {
        if (格) { expect(格.留下).toBe("探客兼13611112222"); expect(格.并掉).toBe("探客乙137****1111"); }
      }
      expect([a.ok && 名格(a.预览), b.ok && 名格(b.预览.预览)].some(Boolean)).toBe(true);
    } finally { await raw.customer.delete({ where: { id: 自客 } }); 忘掉企业版范围(); }
  });
  it("挂靠只读卡：申请人是兼教练时客户名打码", async () => {
    const 行 = await raw.entDupeHit.create({ data: { userId: 人.兼管, customerId: 乙客, keyType: "客户名", keyValue: "探客乙", action: "申请挂靠", status: "已批准", decidedAt: new Date() } });
    const { 读挂靠只读卡 } = await import("@/lib/enterprise/attach-approval");
    const 出 = 全文(await 以("兼管", () => 读挂靠只读卡({ id: 人.兼管 }, 行.id)));
    expect(出).toContain("探客乙");
    expect(出).not.toMatch(原号);
  });
  it("我的挂靠申请：「撞的」和「客户名」两列一致打码，按号码撞上的照写", async () => {
    const 行 = { userId: 人.兼管, customerId: 乙客, action: "申请挂靠", status: "已批准", decidedAt: new Date(), actionAt: new Date() };
    const a = await raw.entDupeHit.create({ data: { ...行, keyType: "客户名", keyValue: "撞名客13612348888" } });
    const { 我的挂靠申请 } = await import("@/lib/enterprise/attach-approval");
    const 出 = (await 以("兼管", () => 我的挂靠申请({ id: 人.兼管 } as never))).find((x) => x.id === a.id)!;
    expect(出.撞的).toBe("客户名：撞名客136****8888");
    await raw.entDupeHit.delete({ where: { id: a.id } });
  });
  it("X³ 项目建议卡和模型看到的话：兼教练看同事项目打码，负责人原样", async () => {
    const { 项目写工具 } = await import("@/lib/agent/project-tools");
    const { DEFAULT_BUSINESS } = await import("@/lib/business");
    const 工具 = 项目写工具.find((t) => t.name === "propose_project_node")!;
    const 出卡 = (r: 谁) => 以(r, async () => {
      const ctx = { userId: 人[r], userName: r, b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [] as unknown[] };
      const 回 = await 工具.run({ project: "探项乙", 目标: "线索流失", 原因: "没有预算", reason: "没有预算" }, ctx as never);
      expect(ctx.proposals).toHaveLength(1);
      return 全文([回, ctx.proposals]);
    });
    const 出 = await 出卡("兼管");
    expect(出).toContain("探项乙");
    expect(出).not.toMatch(原号);
    expect(await 出卡("乙")).toContain("探项乙13600002222");
  });
});

describe("X³ 报错话、写入卡、读数里的自由文字", () => {
  const ctxOf = async (r: 谁) => ({ userId: 人[r], userName: r, b: { ...(await (await import("@/lib/business")).getBusiness()), projectMode: true }, recordOffset: 0, proposals: [] as unknown[] });
  const 跑 = (r: 谁, 名: string, args: Record<string, unknown>) => 以(r, async () => {
    const { TOOL_MAP } = await import("@/lib/agent/tools");
    const ctx = await ctxOf(r);
    return 全文([await TOOL_MAP.get(名)!.run(args, ctx as never), ctx.proposals]);
  });
  it("项目工具的报错话：没找到回款、已结束，兼教练看同事项目打码，负责人原样", async () => {
    const 原号 = /13600002222/;
    const 删款 = (r: 谁) => 跑(r, "propose_payment_delete", { project: "探项乙" });
    expect(await 删款("兼管")).toContain("探项乙136****2222");
    expect(await 删款("乙")).toContain("探项乙13600002222");
    const 项 = (await raw.project.findFirst({ where: { customerId: 乙客 } }))!;
    await raw.project.update({ where: { id: 项.id }, data: { result: "线索流失" } });
    try {
      const 记 = (r: 谁) => 跑(r, "propose_project_followup", { project: "探项乙", content: "聊了" });
      const 出 = await 记("兼管");
      expect(出).toContain("探项乙136****2222");
      expect(出).not.toMatch(原号);
      expect(await 记("乙")).toContain("探项乙13600002222");
    } finally { await raw.project.update({ where: { id: 项.id }, data: { result: null } }); }
  });
  it("线索复核建议卡：市场管理复核隔级下级建的线索，项目名打码", async () => {
    // 隔级下级建的（直属建的本来就看全名）：项目在同事手里
    const 客 = await raw.customer.create({ data: { name: "复核客", phone: "", salesOwnerId: 人.甲 } });
    const 项 = await raw.project.create({ data: { name: "待核项13622223333", customerId: 客.id, ownerId: 人.甲, creatorId: "nm_s2", phase: "线索", node: "线索验证" } });
    await raw.entLeadVerify.create({ data: { projectId: 项.id, pending: "市场复核", verdict: "初验无效", invalidReason: "联系方式无效", verifiedById: 人.甲 } });
    忘掉企业版范围();
    登录.user = { ...登录.user, id: "nm_mm" };
    const 出 = await 以谁的身份("nm_mm", async () => {
      const { TOOL_MAP } = await import("@/lib/agent/tools");
      const ctx = { userId: "nm_mm", userName: "市", b: { ...(await (await import("@/lib/business")).getBusiness()), projectMode: true }, recordOffset: 0, proposals: [] as unknown[] };
      expect((await (await import("@/lib/biz-core/name-mask")).名字打码器("nm_mm")).打(项.id), "这条对他该打码").toBe(true);
      const r = await TOOL_MAP.get("propose_lead_verify")!.run({ project: "待核项", projectId: 项.id, 判: "有效", reason: "核过" }, ctx as never);
      expect(ctx.proposals.length, 全文(r)).toBe(1);
      return 全文([r, ctx.proposals]);
    });
    expect(出).toContain("待核项136****3333");
    expect(出).not.toContain("13622223333");
  });
  it("改联系人的建议卡：「现在是什么」里的姓名、备注也打码，负责人原样", async () => {
    await raw.contact.create({ data: { name: "卡联13655556666", remark: "备13655557777", customerId: 乙客 } });
    const 改 = (r: 谁) => 跑(r, "propose_contact_update", { contact: "卡联", 改: [{ field: "name", value: "新名" }, { field: "remark", value: "新备注" }], reason: "改名" });
    const 出 = await 改("兼管");
    expect(出).toContain("卡联136****6666");
    expect(出).toContain("备136****7777");
    expect(出).not.toMatch(/1365555(6666|7777)/);
    expect(await 改("乙")).toContain("备13655557777");
  });
  it("对话改名：改名框带的是打过码的标题，存回去还是原号", async () => {
    const { 重命名对话 } = await import("@/app/(app)/dashboard/threads");
    const { id } = await raw.aiConversation.create({ data: { ownerId: 人.兼管, title: "问13655558888的事" } });
    expect(await 以("兼管", () => 重命名对话(id, "再问136****8888的事"))).toEqual({ ok: true });
    expect((await raw.aiConversation.findUnique({ where: { id } }))!.title).toBe("再问13655558888的事");
  });
  it("客户类写入建议卡和模型看到的话：兼教练看同事客户打码", async () => {
    const 记 = (r: 谁) => 跑(r, "propose_followup", { id: 乙客, content: "聊了", reason: "刚聊过" });
    const 出 = await 记("兼管");
    expect(出).toContain("探客乙137****1111");
    expect(出).not.toContain("13700001111");
    expect(await 记("乙")).toContain("探客乙13700001111");
  });
  it("读数里的自由文字：兼教练看同事的去号，自己下属名下的给全", async () => {
    const 备 = async (客户: string, 主: "甲" | "乙", 号: string) => {
      await raw.customer.update({ where: { id: 客户 }, data: { remark: `备注${号}1` } });
      await raw.followUp.create({ data: { customerId: 客户, ownerId: 人[主], type: "PHONE_CALL", title: "沟通", content: `沟通${号}2`, occurredAt: new Date() } });
      await raw.followPlan.create({ data: { customerId: 客户, ownerId: 人.兼管, subject: `计划${号}3`, plannedAt: new Date(), method: "电话沟通" } });
      await raw.project.updateMany({ where: { customerId: 客户 }, data: { nextStepText: `下步${号}4`, nextStepAt: new Date() } });
    };
    await 备(甲客, "甲", "1391000000");
    await 备(乙客, "乙", "1392000000");
    const 查: [string, Record<string, unknown>, string[]][] = [
      ["get_customer", { id: 甲客 }, ["13910000001", "13910000002", "13910000004"]],
      ["get_customer", { id: 乙客 }, ["13920000001", "13920000002", "13920000004"]],
      ["get_my_plans", {}, ["13910000003", "13920000003"]],
      ["search_followups", { keyword: "沟通" }, ["13910000002", "13920000002"]],
      ["list_projects", { scope: "all" }, ["13910000004", "13920000004"]],
      ["query_records", { 表: "跟进记录" }, ["13910000002", "13920000002"]],
    ];
    const 漏: string[] = [], 少: string[] = [];
    for (const [名, args, 号们] of 查) {
      const 出 = await 跑("兼管", 名, args);
      for (const 号 of 号们) {
        if (号.startsWith("1392")) { if (出.includes(号) || !出.includes("139****000")) 漏.push(`${名} ${号}`); }
        else if (!出.includes(号)) 少.push(`${名} ${号}`);
      }
    }
    expect({ 漏, 少 }).toEqual({ 漏: [], 少: [] });
    // 同一条计划标题在「我待跟的」原定、接力抬头、首页建议句、复盘看板
    await raw.followPlan.updateMany({ where: { ownerId: 人.兼管, customerId: { in: [甲客, 乙客] } }, data: { plannedAt: new Date(Date.now() - 3 * 86_400_000) } });
    const { 带到期, 接力抬头 } = await import("@/lib/enterprise/customer-due-list");
    const { loadWatchlistPage } = await import("@/lib/sentinel-data");
    const 我 = { id: 人.兼管, role: "SALES" };
    const 处 = await 以("兼管", async () => ({
      原定: await 带到期(true, 我.id, [甲客, 乙客].map((id) => ({ id, salesOwnerId: "别人" }))),
      抬头: [(await 接力抬头(我, 甲客))?.原定, (await 接力抬头(我, 乙客))?.原定],
      建议: await loadWatchlistPage(undefined, { ownerId: 我.id }),
      看板: await 名字打过码([甲客, 乙客].map((customerId, i) => ({ kind: "plan", customerId, 内容: `计划${["1391000000", "1392000000"][i]}3` }))),
    }));
    // 沟通没写正文、拿标题顶上时也打
    await raw.followUp.create({ data: { customerId: 乙客, ownerId: 人.兼管, type: "PHONE_CALL", title: "找13920000009谈", content: "", occurredAt: new Date() } });
    expect((await 以("兼管", () => 接力抬头(我, 乙客, new Date(Date.now() + 1000))))?.上次).toMatch(/找139\*{4}0009谈/);
    for (const [名, v] of Object.entries(处)) { expect(全文(v), 名).toContain("13910000003"); expect(全文(v), 名).not.toContain("13920000003"); expect(全文(v), 名).toContain("139****0003"); }
    expect(全文(await 以("兼管", () => 名字打过码({ customerId: 乙客, kind: "follow", 内容: "客户说打 13920000003" })))).toContain("13920000003"); // 人写的正文不动
  });
});

describe("X³ 回顾、渠道、盯盘、签约读数", () => {
  it("我的回顾里自己记的摘录给全；渠道备注兼教练看去号；几个工具不报错", async () => {
    const { TOOL_MAP } = await import("@/lib/agent/tools");
    const b = await (await import("@/lib/business")).getBusiness();
    await raw.channel.create({ data: { name: "探渠", remark: "对接13930000001", channelOwnerId: 人.甲 } });
    await raw.followUp.create({ data: { customerId: 甲客, ownerId: 人.兼管, type: "PHONE_CALL", title: "回访13940000001", content: "回访", occurredAt: new Date() } });
    const 跑 = (名: string) => 以("兼管", async () => 全文(await TOOL_MAP.get(名)!.run({}, { userId: 人.兼管, userName: "兼管", b, recordOffset: 0, proposals: [] } as never)));
    expect(await 跑("my_recap")).toContain("13940000001");
    const 渠 = await 跑("list_channels");
    expect(渠).toContain("对接139****0001");
    for (const 名 of ["get_watchlist", "list_contracts"]) expect(await 跑(名)).toContain("summary");
  });
});

import ShippingPage from "@/app/(app)/shipping/page";
import { 取首页待办 } from "@/app/(app)/dashboard/todo-actions";
import { 老客户清单 } from "@/lib/research/similar";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 项目页去向 } from "@/lib/biz-core/project-page-where";
import { 财务板块键 } from "@/lib/project-core/finance-board/switch";
import { setSetting } from "@/lib/settings";
import { 指定人键 } from "@/lib/biz-core/finance-people-core";
import { 我的异议 } from "@/lib/enterprise/objection";
import { 待手工退回们 } from "@/lib/enterprise/objection-judge";
import { 写能力开关, 载入能力开关 } from "@/lib/capability-store";

describe("读数库与边角：发货待办、首页待办、像的老客户、市场转向地址、合并申请另一个项目", () => {
  const 号 = /13812349999|13912349999/;
  let 客: string, 项: string;
  const 换 = (id: string) => { 登录.user = { ...登录.user, id, name: id, role: "SALES" }; };
  const 市 = <T,>(f: () => Promise<T>, id = "nm_mm2") => { 换(id); return 以谁的身份(id, f); };
  beforeAll(async () => {
    客 = (await raw.customer.findFirstOrThrow({ where: { name: "名单客13812349999" } })).id;
    项 = (await raw.project.findFirstOrThrow({ where: { customerId: 客 } })).id;
    await raw.customer.update({ where: { id: 客 }, data: { followStatus: "意向较高" } });
    await raw.followPlan.create({ data: { customerId: 客, ownerId: "nm_mm2", subject: "回访", plannedAt: new Date(), method: "电话" } });
  });
  it("首页待办抽屉的客户名", async () => {
    const 出 = 全文(await 市(() => 取首页待办()));
    expect(出).toContain("138****9999");
    expect(出).not.toMatch(号);
  });
  it("背调「像的老客户」清单", async () => {
    const 出 = 全文((await 市(async () => 老客户清单(await getBusiness()))).filter((x) => x.id === 客));
    expect(出).toContain("138****9999");
    expect(出).not.toMatch(号);
  });
  it("发货待办页：市场身份同时在生产名单里，客户名照给全名（发货要照着寄），客户编号不下发", async () => {
    for (const k of ["finance-mgmt", 财务板块键] as const) await 写能力开关(k, true);
    await 载入能力开关();
    try {
      await setSetting(指定人键, { 生产: ["nm_mm2"] });
      invalidateSettingsCache(); 忘掉企业版范围();
      await raw.entShipment.create({ data: { projectId: 项, requestedAt: new Date(), status: "已发货" } });
      const 出 = 全文(await 市(() => ShippingPage()));
      expect(出).toMatch(号);
      expect(出).not.toContain("****");
      expect(出).not.toContain(客);
    } finally {
      for (const k of ["finance-mgmt", 财务板块键] as const) await 写能力开关(k, false);
      await 载入能力开关();
    }
  });
  it("转让异议页：原负责人看不了这位的号码，对象、转让原因都打码", async () => {
    const 行 = { customerId: 客, kind: "客户", objectorUserId: "nm_mm2", operatorUserId: "nm_x", toOwnerId: "nm_x", targetName: "名单客13812349999", expiresAt: new Date(Date.now() + 86_400_000) };
    await raw.entTransferObjection.createMany({ data: [{ ...行, targetKey: "a", ownerLogId: "nm_o1" }, { ...行, targetKey: "b", ownerLogId: "nm_o2", status: "待裁定", submittedAt: new Date() }] });
    try {
      const { 能提, 已提 } = await 市(() => 我的异议("nm_mm2"));
      expect([能提[0].对象, 已提[0].对象]).toEqual(["名单客138****9999", "名单客138****9999"]);
      await raw.entTransferObjection.updateMany({ where: { objectorUserId: "nm_mm2" }, data: { status: "待手工退回" } });
      const 退 = await 市(() => 待手工退回们());
      expect(退).toHaveLength(2);
      expect(全文(退)).toContain("138****9999");
      expect(全文(退)).not.toMatch(号);
    } finally { await raw.entTransferObjection.deleteMany({ where: { objectorUserId: "nm_mm2" } }); }
  });
  it("市场成员点进已分出去的项目：转向地址里不带完整号，仍能按名字那段搜到", async () => {
    for (const [id, role, managerId] of [["nm_mm3", "marketing_mgr", null], ["nm_t3", "channel_ops", "nm_mm3"], ["nm_t4", "channel_ops", "nm_t3"]] as const) {
      await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES" } });
      await raw.entMember.create({ data: { userId: id, bizRole: role, managerId } });
    }
    const c = (await raw.customer.create({ data: { name: "转向客", phone: "", salesOwnerId: "nm_x" } })).id;
    const p = (await raw.project.create({ data: { name: "转向项13912349999", customerId: c, ownerId: "nm_x", creatorId: "nm_t4", phase: "线索", node: "潜客培育" } })).id;
    invalidateSettingsCache(); 忘掉企业版范围();
    const 出 = await 市(() => 项目页去向({ ...登录.user }, p), "nm_mm3");
    expect(出).toEqual({ 种: "转向", 到: `/customers?q=${encodeURIComponent("转向项")}&hl=${p}` });
  });
  it("项目页顶上的合并申请：另一个项目的名字", async () => {
    const 另 = (await raw.project.create({ data: { name: "并走项13912349999", customerId: 客, ownerId: "nm_x", creatorId: "nm_t2", phase: "线索", node: "潜客培育" } })).id;
    await raw.entProjectMergeRequest.create({ data: { fromProjectId: 另, fromOwnerId: "nm_x", intoProjectId: 项, intoOwnerId: "nm_x", customerId: 客, byUserId: "nm_x", confirmerRole: "上级", snapshot: "{}", expiresAt: new Date(Date.now() + 86_400_000) } });
    忘掉企业版范围();
    const r = await 市(() => 读项目详情({ ...登录.user }, 项));
    if (r.种 !== "有") throw new Error(r.种);
    const 出 = r.props.p.跨并待确认?.另一个;
    expect(出).toContain("139****9999");
  });
});

describe("打码余下：整句里的名字、合并单、自己的渠道、星号、重开对话", () => {
  const 句们 = () => ({ customerId: 乙客, note: "系统：并入 → 「探客乙13700001111」", reason: "无效原因：重复；并入「探项乙13600002222」", finalNote: "系统：并入「探项乙13600002222」", 并入话: "NO.00001「探客乙13700001111」已并入这位客户，原来的链接都会跳到这里" });
  it("系统并入句（键名认不出）按看的人打码，负责人原样", async () => {
    const 出 = 全文(await 以("兼管", () => 名字打过码(句们())));
    expect(出).toContain("****");
    expect(出).not.toMatch(/13700001111|13600002222/);
    const 原 = 句们();
    expect(await 以("乙", () => 名字打过码(原))).toBe(原);
  });
  it("历史变更的合并单标题（从、到）：客户单和项目单", async () => {
    const 项 = async (name: string) => (await raw.project.create({ data: { name, customerId: 乙客, ownerId: 人.乙, creatorId: 人.乙, phase: "线索", node: "线索验证" } })).id;
    const 留 = await 项("合留项13600003333"), 并 = await 项("合并项13600004444");
    const 客 = await raw.customer.create({ data: { name: "被并客13600005555", phone: "", salesOwnerId: 人.乙, deletedAt: new Date() } });
    await raw.entCustomerMerge.create({ data: { kind: "客户", fromId: 客.id, intoId: 乙客, byUserId: 人.乙, fromName: "被并客13600005555", detail: "{}" } });
    await raw.entCustomerMerge.create({ data: { kind: "项目", fromId: 并, intoId: 留, byUserId: 人.乙, fromName: "合并项13600004444", detail: "{}" } });
    for (const [f, 号] of [[() => 并进来的合并单(乙客), /13600005555/], [() => 项目合并单们(留), /13600004444/]] as [() => Promise<unknown>, RegExp][]) {
      const 出 = 全文(await 以("兼管", f));
      expect(出).toContain("****");
      expect(出).not.toMatch(号);
      expect(全文(await 以("乙", f))).toMatch(号);
    }
  });
  it("渠道名：自己负责的给全名，别人的打码（渠道页、X³ 同一套）", async () => {
    const 建渠 = (name: string, channelOwnerId: string) => raw.channel.create({ data: { name, channelOwnerId, remark: "备注 13600006666" } });
    const 我 = await 建渠("我的渠13600007777", 人.兼管), 他 = await 建渠("他的渠13600008888", 人.乙);
    const 页 = 全文(await 以("兼管", () => 名字打过码({ channels: [{ id: 我.id, name: 我.name }, { id: 他.id, name: 他.name }] })));
    expect(页).toContain("我的渠13600007777");
    expect(页).not.toMatch(/13600008888/);
    const b = await (await import("@/lib/business")).getBusiness();
    const 出 = 全文(await 以("兼管", () => TOOL_MAP.get("list_channels")!.run({}, { userId: 人.兼管, b, recordOffset: 0 } as never)));
    expect(出).toContain("我的渠13600007777");
    expect(出).not.toMatch(/13600008888|13600006666/);
    const 找 = 全文(await 以("兼管", () => TOOL_MAP.get("find_person")!.run({ name: "的渠" }, { userId: 人.兼管, b, recordOffset: 0 } as never)));
    expect(找).toContain("我的渠13600007777"); // 按名字找人也认得出自己的渠道
    expect(找).not.toMatch(/13600008888|13600006666/);
  });
  it("回答里打了码的号码四个星号原样显示，名字外面套加粗、表格里也是", () => {
    for (const text of ["见 **探客138****5678** 和 139****1111。", "138****5678 和 139****1111", "**138****5678**", "| 名称 | 数 |\n| --- | --- |\n| **探客138****5678** | 1 |"]) {
      const html = renderToStaticMarkup(createElement(Markdown, { text }));
      for (const 号 of text.match(/\d{3}\*{4}\d{4}/g)!) expect(html.replace(/<[^>]+>/g, "")).toContain(号);
    }
    expect(renderToStaticMarkup(createElement(Markdown, { text: "**探客138****5678**" }))).toContain("<strong>");
  });
  it("?c= 重开旧对话：步骤明细和当场那份一致，本人名下的给全名", async () => {
    const label = 'find_person({"name":"联13600009990"})';
    const c = await raw.aiConversation.create({ data: { title: "问", ownerId: 人.兼管, messages: { create: [{ role: "assistant", text: "好", steps: JSON.stringify([{ id: "tool-1", label, status: "done", detail: "查到 联13600009990" }]) }] } } });
    const 出 = await 以("兼管", () => 读对话(c.id));
    expect(全文(出!.messages[0].steps)).toContain("联13600009990");
    expect(全文(出!.messages[0].steps)).not.toContain("****");
  });
});

describe("打码余下审后：人写正文、渠道备注、拦话、嵌套、登录落点", () => {
  it("人写的正文、备注不按「并入」句子打；系统句的键照打", async () => {
    const 句 = "客户说已并入「某客户13800001111」";
    const 写 = () => ({ customerId: 乙客, content: 句, remark: 句, note: 句, reason: 句, 随便新字段: "系统：并入「某客户13800001111」" });
    const 原 = 写();
    expect(await 以("兼管", () => 名字打过码(原))).toBe(原);
    const 出 = 全文(await 以("兼管", () => 名字打过码({ customerId: 乙客, summary: "合并客户：已并入「探客13800001111」", 已失效: "已并入「探客13800001111」", 验证全文: "12-01 张 · 合并项目 · 无效（无效原因：重复；系统：并入 → 「探项13800001111」）" })));
    expect(出).not.toContain("13800001111");
  });
  it("人写的备注以系统句开头也原样；系统写的各种合并句照旧打码", async () => {
    const 号 = "13900000001";
    const 人写 = [`已并入「某客户${号}」，下周再问`, `说明：系统：并入的事再问 ${号}`, `撤回并入「某客户${号}」的事下周问`, `合并客户：已并入「某客户${号}」后他说不做了`, `无效原因：太贵；并入「某客户${号}」之后再看`];
    for (const note of 人写) {
      const 原 = { customerId: 乙客, note };
      expect(await 以("兼管", () => 名字打过码(原)), note).toBe(原);
    }
    const 系统 = [`系统：并入「项${号}」`, `系统：并入 → 「项${号}」`, `说明：系统：并入 → 「项${号}」`, `无效原因：重复；并入「项${号}」`, `撤回并入「项${号}」`, `合并客户：已并入「客${号}」NO.00002`,
      `合并项目：已并入「项${号}」，结束为重复线索（不退还已占线索名额）；组员一并过去`, `合成联系人：把「人${号}」合成进这位联系人，7 天内可撤回`, `合成联系人：「人${号}」合成进「人乙」`, `已并入「客${号}」`, `NO.00001「客${号}」已并入这位客户，原来的链接都会跳到这里`];
    for (const summary of 系统) expect(全文(await 以("兼管", () => 名字打过码({ customerId: 乙客, summary }))), summary).not.toContain(号);
  });
  it("X³ 渠道备注里的号：自己的渠道 query_records、find_person 也不放开", async () => {
    await raw.channel.create({ data: { name: "备注渠", channelOwnerId: 人.兼管, remark: "备注 13600001234" } });
    const b = await (await import("@/lib/business")).getBusiness();
    const ctx = { userId: 人.兼管, b, recordOffset: 0 } as never;
    const 查 = 全文(await 以("兼管", () => TOOL_MAP.get("query_records")!.run({ 表: "渠道" }, ctx)));
    const 找 = 全文(await 以("兼管", () => 名字在别处("备注渠", (p) => p, { 我: 人.兼管 })));
    for (const 出 of [查, 找]) { expect(出).toContain("备注 136****1234"); expect(出).not.toContain("13600001234"); }
  });
  it("接手时的拦话：客户名按看的人打", async () => {
    await raw.entMember.update({ where: { userId: 人.兼管 }, data: { line: "内贸" } }); 忘掉企业版范围(); // 过掉前面的跨业务线那道
    const h = await raw.entHandover.create({ data: { kind: "移交", way: "客户", reason: "测", fromUserId: 人.乙, toUserId: 人.兼管, byUserId: 人.乙, customerIds: JSON.stringify([乙客]), projectIds: "[]", counts: "{}", status: 待确认 } });
    const o = await raw.entTransferObjection.create({ data: { customerId: 乙客, kind: "客户", targetKey: "customer", targetName: "x", objectorUserId: 人.甲, operatorUserId: 人.老板, toOwnerId: 人.乙, status: "待裁定", expiresAt: new Date(Date.now() + 86_400_000) } });
    const r = 全文(await 以("兼管", () => 确认交接(h.id)));
    await raw.entTransferObjection.delete({ where: { id: o.id } });
    await raw.entHandover.delete({ where: { id: h.id } });
    await raw.entMember.update({ where: { userId: 人.兼管 }, data: { line: null } }); 忘掉企业版范围();
    expect(r).toContain("异议待裁定");
    expect(r).toContain("137****1111");
    expect(r).not.toContain("13700001111");
  });
  it("撤回合并的拦话：客户单（留下那家又并走、已换人）和项目单", async () => {
    const 建 = (name: string, salesOwnerId: string, deletedAt: Date | null = null) => raw.customer.create({ data: { name, phone: "", salesOwnerId, deletedAt } });
    const 单 = async (kind: string, fromId: string, intoId: string) => (await raw.entCustomerMerge.create({ data: { kind, fromId, intoId, byUserId: 人.兼管, fromName: "x", detail: "{}" } })).id;
    const Z = await 建("拦Z13600002001", 人.乙), A = await 建("拦A13600002002", 人.乙, new Date()), B = await 建("拦B", 人.兼管, new Date());
    await 单("客户", A.id, Z.id);
    const 一 = await 单("客户", B.id, A.id);
    const C = await 建("拦C13600002003", 人.乙), D = await 建("拦D", 人.兼管, new Date());
    const 二 = await 单("客户", D.id, C.id);
    const 项 = async (name: string) => (await raw.project.create({ data: { name, customerId: C.id, ownerId: 人.乙, creatorId: 人.乙, phase: "线索", node: "线索验证" } })).id;
    const 三 = await 单("项目", await 项("拦并项"), await 项("拦留项13600002004"));
    for (const [id, 码] of [[一, ["136****2001", "136****2002"]], [二, ["136****2003"]], [三, ["136****2004"]]] as const) {
      const r = 全文(await 以("兼管", () => 撤回合并单(id)));
      for (const x of 码) expect(r).toContain(x);
      expect(r).not.toMatch(/1360000200\d/);
    }
  });
  it("自己的渠道里嵌别人的客户：客户名照打", async () => {
    const 渠 = await raw.channel.create({ data: { name: "嵌渠", channelOwnerId: 人.兼管 } });
    const 出 = 全文(await 以("兼管", () => 名字打过码({ channels: [{ id: 渠.id, name: "嵌渠13600003001", 名单: [{ id: 乙客, name: "探客乙13700001111" }] }] })));
    expect(出).toContain("嵌渠13600003001");
    expect(出).not.toContain("13700001111");
  });
  it("没登录直开 /customers/…?project= 的旧锚点：登录那一跳记得住项目", () => {
    let 记 = "";
    new Function("location", "sessionStorage", 落点保住脚本)({ hash: "#project-price", pathname: "/login", search: `?next=${encodeURIComponent("/customers/c1?project=p1")}` }, { setItem: (_: string, v: string) => { 记 = v; } });
    expect(JSON.parse(记 || "{}").p).toBe("p1");
  });
});

describe("打过码的标题编辑后交回：认回原号，认不出照写；跨线拦话按看的人打", () => {
  const 原号 = "13812345678", 码 = "138****5678";
  const 期 = () => businessDayjs().add(3, "day").format("YYYY-MM-DD");
  it("待办：只改截止时间库里标题原样；改别的字号还是原号；认不出的星号照存不拒", async () => {
    const t = await raw.task.create({ data: { title: `回访 ${原号}`, customerId: 甲客, ownerId: 人.甲 } });
    const 存 = async (title: string) => {
      expect(await 以("甲", () => saveTask({ id: t.id, customerId: 甲客, title, dueAt: 期() }))).toMatchObject({ ok: true });
      return (await raw.task.findUniqueOrThrow({ where: { id: t.id } })).title;
    };
    expect(await 存(`回访 ${码}`)).toBe(`回访 ${原号}`);
    expect(await 存(`再次回访 ${码}`)).toBe(`再次回访 ${原号}`);
    expect(await 存("系统建的 150****0001")).toBe("系统建的 150****0001");
    expect(await 存("系统建的 150****0001 改")).toBe("系统建的 150****0001 改");
  });
  it("待办标题里两个号打码后一样：前后字没挪就各回各的，不换成名下别人的号；删掉一个、挪了位置认不准就不存、说清", async () => {
    const [一, 二, 三] = ["13811115678", "13822225678", "13833335678"], 同 = "138****5678";
    const 联 = await raw.contact.create({ data: { name: `同样子 ${三}`, customerId: 甲客 } });
    const t = await raw.task.create({ data: { title: `回访 ${一} 和 ${二}`, customerId: 甲客, ownerId: 人.甲 } });
    const 存 = (title: string) => 以("甲", () => saveTask({ id: t.id, customerId: 甲客, title, dueAt: 期() }));
    const 库 = async () => (await raw.task.findUniqueOrThrow({ where: { id: t.id } })).title;
    expect(await 存(`回访 ${同} 和 ${同}`)).toMatchObject({ ok: true });
    expect(await 库()).toBe(`回访 ${一} 和 ${二}`);
    expect(await 存(`再次回访 ${同} 和 ${同} 问交期`)).toMatchObject({ ok: true });
    expect(await 库()).toBe(`再次回访 ${一} 和 ${二} 问交期`);
    for (const 改 of [`只打 ${同}`, `和 ${同} 再次回访 ${同}`]) {
      const 拒 = await 存(改);
      expect(拒, 改).toMatchObject({ ok: false });
      expect(全文(拒)).toContain("认不出原号，没有保存");
    }
    expect(await 库()).toBe(`再次回访 ${一} 和 ${二} 问交期`);
    await raw.contact.delete({ where: { id: 联.id } });
  });
  it("别人的名字里存着一样的星号：待办标题的原号照样换回，不写成星号", async () => {
    const 联 = await raw.contact.create({ data: { name: `存星 ${码}`, customerId: 甲客 } });
    const t = await raw.task.create({ data: { title: `回访 ${原号}`, customerId: 甲客, ownerId: 人.甲 } });
    try { for (const [改, 应] of [[`回访 ${码}`, `回访 ${原号}`], [`再次回访 ${码}`, `再次回访 ${原号}`]]) {
      expect(await 以("甲", () => saveTask({ id: t.id, customerId: 甲客, title: 改, dueAt: 期() }))).toMatchObject({ ok: true });
      expect((await raw.task.findUniqueOrThrow({ where: { id: t.id } })).title).toBe(应);
    } } finally { await raw.contact.delete({ where: { id: 联.id } }); }
  });
  it("跟进计划主题", async () => {
    const p = await raw.followPlan.create({ data: { subject: `约访 ${原号}`, plannedAt: new Date(期()), method: "电话", customerId: 甲客, ownerId: 人.甲 } });
    expect(await 以("甲", () => savePlan({ id: p.id, customerId: 甲客, subject: `上门约访 ${码}`, plannedAt: 期(), method: "电话" }))).toMatchObject({ ok: true });
    expect((await raw.followPlan.findUniqueOrThrow({ where: { id: p.id } })).subject).toBe(`上门约访 ${原号}`);
  });
  it("沟通标题", async () => {
    const f = await raw.followUp.create({ data: { type: "PHONE", title: `通话 ${原号}`, content: "聊了报价和交期安排", customerId: 甲客, ownerId: 人.甲 } });
    expect(await 以("甲", () => saveFollowUp({ id: f.id, customerId: 甲客, type: "PHONE", title: `通话 ${码}`, content: "聊了报价和交期安排，改了一处", status: "已完成", occurredAt: businessDayjs().subtract(1, "hour").toISOString() }))).toMatchObject({ ok: true });
    expect((await raw.followUp.findUniqueOrThrow({ where: { id: f.id } })).title).toBe(`通话 ${原号}`);
  });
  it("话术标题、场景名", async () => {
    const 场 = await raw.entScriptScene.create({ data: { name: `场景 ${原号}`, sortOrder: 99 } });
    const s = await raw.entScript.create({ data: { title: `话术 ${原号}`, body: "要点", createdById: 人.甲 } });
    await 以("甲", async () => {
      await prisma.entScript.update({ where: { id: s.id }, data: { title: `话术新 ${码}` } });
      await prisma.entScriptScene.update({ where: { id: 场.id }, data: { name: `场景新 ${码}` } });
    });
    expect((await raw.entScript.findUniqueOrThrow({ where: { id: s.id } })).title).toBe(`话术新 ${原号}`);
    expect((await raw.entScriptScene.findUniqueOrThrow({ where: { id: 场.id } })).name).toBe(`场景新 ${原号}`);
    await raw.entScript.delete({ where: { id: s.id } }); await raw.entScriptScene.delete({ where: { id: 场.id } });
  });
  it("接手被跨业务线拦下的那句：兼教练看同事客户打码", async () => {
    await raw.customer.update({ where: { id: 乙客 }, data: { bizLine: "内贸" } });
    await raw.entMember.update({ where: { userId: 人.兼管 }, data: { line: "外贸" } });
    忘掉企业版范围();
    const h = await raw.entHandover.create({ data: { kind: "移交", way: "客户", reason: "测", fromUserId: 人.乙, toUserId: 人.兼管, byUserId: 人.老板, customerIds: JSON.stringify([乙客]), projectIds: "[]", counts: "{}", status: 待确认 } });
    const 出 = 全文(await 以("兼管", () => 确认交接(h.id)));
    await raw.entHandover.delete({ where: { id: h.id } });
    await raw.customer.update({ where: { id: 乙客 }, data: { bizLine: null } });
    await raw.entMember.update({ where: { userId: 人.兼管 }, data: { line: null } });
    忘掉企业版范围();
    expect(出).toContain("业务线");
    expect(出).toContain("探客乙");
    expect(出).not.toMatch(/13700001111/);
  });
});
