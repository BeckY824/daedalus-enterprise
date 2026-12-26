/**
 * T-1099：客户名、项目名里夹着的手机号，对不该看号码的人打码（P-教练-05、P-教练-27、P-界面-54）。
 * 纯教练、兼销管的教练、负责人本人各一遍；页面出口查整份读数里没有原号。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
process.env.CRM_CROSS_REQ_CACHE = "0";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-t1099-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } }));
const 开能力 = vi.hoisted(() => new Set<string>());
vi.mock("@/lib/capability", async (原) => {
  const m = await 原<typeof import("@/lib/capability")>();
  return { ...m, 能力: (k: string) => 开能力.has(k) || m.能力(k as never), 新功能开着: (k: string) => 开能力.has(k) || m.新功能开着(k) };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); } }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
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
import { 名字号打码, 名字打码还原 } from "@/lib/name-phone";
import { 公海名打码 } from "@/lib/pool-phone-mask";
import { 名字打码器 } from "@/lib/enterprise/name-mask";
import { 全局搜索, 最近客户 } from "@/app/(app)/global-search";
import { 读项目列表, 读名单项目 } from "@/lib/project/list";
import { 字典of } from "@/lib/project/stage-dict";
import { 客户名单数据 } from "@/app/(app)/@pane/roster-data";
import CustomerDetailPage from "@/app/(app)/customers/[id]/page";
import CustomersPage from "@/app/(app)/customers/page";
import { patchCustomer, saveCustomer } from "@/app/(app)/customers/actions";
import { saveContact } from "@/app/(app)/customers/[id]/actions";
import { 给客户建项目 } from "@/app/(app)/customers/[id]/project-actions";
import { saveChannel } from "@/app/(app)/channels/actions";
import { 读我的通知 } from "@/app/(app)/notice-actions";
import { 点得开的项目 } from "@/lib/favorites";
import ChannelsPage from "@/app/(app)/channels/page";
import { 入口名字把关 } from "@/lib/enterprise/name-restore-gate";
import { 北京日期 } from "./helpers/beijing-date";
import { TOOL_MAP } from "@/lib/agent/tools";
import { getBusiness } from "@/lib/business";
import { 能力表 } from "@/lib/capability";
import { 字段权限key } from "@/lib/enterprise/field-perm";
import { 提议卡打过码 } from "@/lib/enterprise/name-mask";
import { 查合并台账, 导出合并台账Action } from "@/app/(app)/settings/merge-ledger-actions";
import { 客户删除预检, 转走项目预览of, 推荐人候选 } from "@/app/(app)/customers/actions";
import DeleteRequestsPage from "@/app/(app)/delete-requests/page";
import FeishuInboxPage from "@/app/(app)/feishu-inbox/page";
import { 搜飞书挑客户 } from "@/app/(app)/feishu-inbox/actions";
import { 回收站列表动作 } from "@/app/(app)/settings/trash-actions";
import { 分配带走的项目 } from "@/app/(app)/leads/assign-actions";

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

describe("认号码：只打号码样的", () => {
  it.each([
    ["张总13812345678", "张总138****5678"],
    ["wx13812345678", "wx138****5678"],
    ["李 138 1234 5678 样品", "李 138****5678 样品"],
    ["138-1234-5678张", "138****5678张"],
    ["+86 138 1234 5678", "138****5678"],
    ["Ali +971 50 123 4567", "Ali +97****4567"],
    ["Raj 919876543210", "Raj 919****3210"],
    ["全角１３８１２３４５６７８", "全角138****5678"],
    ["两个13812345678/13912345679", "两个138****5678/139****5679"],
  ])("%s", (原, 出) => expect(名字号打码(原)).toBe(出));
  it.each(["2025-2026 年度采购", "项目 NO.000012345678", "金额 1250000.00 元", "订单 20261224001", "采购1000000000元", "型号 XJ-2000-3500-12", "2026.11.22 打样", "第3期 500 台"])("不误伤 %s", (s) => expect(名字号打码(s)).toBe(s));
  it("公海名里夹着的号打公海码", () => {
    expect(公海名打码("张总13812345678", true)).not.toContain("12345678");
    expect(公海名打码("张总13812345678", false)).toBe("张总13812345678");
  });
  it("打码样子交回来换回原号，改了的字照存", () => {
    expect(名字打码还原("张总138****5678（北京）", "张总138 1234 5678")).toBe("张总138 1234 5678（北京）");
    expect(名字打码还原("张总13900000000", "张总13812345678")).toBe("张总13900000000");
  });
});

describe("按看的人", () => {
  it("教练打，负责人原样，兼销管的教练：下属的客户原样、别人的打", async () => {
    const 名 = async (r: 谁) => 以(r, async () => { const 打 = await 名字打码器(人[r]); return [打.名("x13812345678", 甲客), 打.名("x13700001111", 乙客)]; });
    expect(await 名("教练")).toEqual(["x138****5678", "x137****1111"]);
    expect(await 名("甲")).toEqual(["x13812345678", "x13700001111"]);
    expect(await 名("兼管")).toEqual(["x13812345678", "x137****1111"]);
  });
});

describe("兼教练：联系人名按客户认（联系人自己的编号）", () => {
  const 读 = async (客: string, 名: string) => {
    const c = (await raw.contact.findFirst({ where: { name: 名 } })) ?? (await raw.contact.create({ data: { name: 名, customerId: 客 } }));
    return 以("兼管", async () => (await 名字打码器(人.兼管)).深([{ id: c.id, name: c.name }])[0].name);
  };
  it("自己范围里的客户：联系人名照原样", async () => expect(await 读(甲客, "联系甲13555551111")).toBe("联系甲13555551111"));
  it("范围外的客户：联系人名打码", async () => expect(await 读(乙客, "联系乙13555552222")).toBe("联系乙135****2222"));
});

describe("出口：教练拿到的整份读数里没有原号，负责人照旧", () => {
  const 字典 = () => 字典of(true);
  const 出口: [string, () => Promise<unknown>][] = [
    ["全局搜索", () => 全局搜索("探客")],
    ["最近客户", () => 最近客户([甲客])],
    ["客户页左侧名单", () => 客户名单数据()],
    ["项目名单", () => 读名单项目(登录.user as never, 字典())],
    ["项目列表和看板", () => 读项目列表(登录.user as never, {} as never, undefined, { 每列: true, 要列表页: true })],
    ["客户列表页", () => CustomersPage({ searchParams: Promise.resolve({}) } as never)],
    ["客户详情页", () => CustomerDetailPage(参(甲客))],
    ["客户详情页的项目页签", () => CustomerDetailPage({ params: Promise.resolve({ id: 甲客 }), searchParams: Promise.resolve({ project: 甲项 }) } as never)],
    ["X³ 读客户", async () => TOOL_MAP.get("search_customers")!.run({ query: "探客" }, { userId: 登录.user.id, b: await getBusiness(), recordOffset: 0, proposals: [] } as never)],
  ];
  it.each(出口)("%s", async (_n, f) => {
    // 负责人先读：有的页第一次读会顺手补字典默认值，只读的教练写不了
    expect(全文(await 以("甲", f))).toMatch(漏甲);
    const 教 = 全文(await 以("教练", f));
    expect(教).toContain("探");
    expect(教).not.toMatch(漏甲);
  });
});

describe("后补的出口：教练看不到原号", () => {
  it("通知列表和提醒铃", async () => {
    await raw.entNotice.create({ data: { userId: 人.教练, kind: "分配", title: "分到你：探客甲13812345678", body: "项目 探项甲 139 1234 5678", dedupeKey: "t1099" } });
    const r = await 以("教练", () => 读我的通知());
    expect(r.行们.length).toBe(1);
    expect(全文(r)).not.toMatch(漏甲);
  });
  it("收藏的项目：教练打码，负责人原样", async () => {
    const 读 = (r: 谁) => 以(r, () => 点得开的项目({ ...登录.user } as never, [甲项]));
    const 教 = await 读("教练");
    expect(教.length).toBe(1);
    expect(全文(教)).not.toMatch(漏甲);
    expect(全文(await 读("甲"))).toMatch(漏甲);
  });
  it("渠道页", async () => {
    await raw.channel.create({ data: { name: "渠道13912345678", channelOwnerId: 人.甲 } });
    const 页 = await 以("教练", () => ChannelsPage());
    expect(全文(页)).toContain("渠道139****5678");
    expect(全文(页)).not.toContain("13912345678");
  });
});

describe("编辑框回填打过码的名字", () => {
  it("原样交回不落库成星号，改了别的字照存", async () => {
    expect(await 以("甲", () => patchCustomer(甲客, "name", "探客甲138****5678（北京）"))).toMatchObject({ ok: true });
    expect((await raw.customer.findUnique({ where: { id: 甲客 } }))?.name).toBe("探客甲13812345678（北京）");
  });
});

/** 库里不许出现星号名字（种子里没有本来就带星的） */
const 星名 = async () => {
  const 查 = async (f: () => Promise<{ name: string }[]>) => (await f()).map((x) => x.name).filter((n) => n.includes("****"));
  return [
    ...(await 查(() => raw.customer.findMany({ select: { name: true } }))), ...(await 查(() => raw.project.findMany({ select: { name: true } }))),
    ...(await 查(() => raw.contact.findMany({ select: { name: true } }))), ...(await 查(() => raw.channel.findMany({ select: { name: true } }))),
    ...(await 查(() => raw.lead.findMany({ select: { name: true } }))),
  ];
};
const 话 = /打了码/;
/** 动作要么回 { ok:false, error } 要么抛：两种都收成一句话 */
const 回话 = async (f: () => Promise<unknown>) => { try { return JSON.stringify(await f()); } catch (e) { return `抛:${(e as Error).message}`; } };

describe("写库：打码样子换回原名，换不回整笔拒", () => {
  it("新建项目的默认名带星号（客户页新建）→ 存原号", async () => {
    const r = await 回话(() => 以("甲", () => 给客户建项目({
      customerId: 甲客, 项目: { name: "探客甲138****5678 二期", amount: 0, currency: "CNY", ownerId: 人.甲, 业务线: "内贸" },
      跟进: { type: "PHONE", content: "聊了需求，对方想要报价", occurredAt: `${北京日期()} 00:00`, 节点: "潜客培育", 明确回复: false },
    })));
    expect(r).toContain('"ok":true');
    expect(await raw.project.findFirst({ where: { name: "探客甲13812345678 二期" } })).not.toBeNull();
    expect(await 星名()).toEqual([]);
  });
  it("页面动作那条路自己换回原号（加后缀、原样交回渠道名）", async () => {
    const 现名 = (await raw.customer.findUnique({ where: { id: 甲客 } }))!.name;
    const 关 = await 以("甲", () => 入口名字把关("Customer", 甲客, { name: `${名字号打码(现名)} 尾` }));
    expect(关).toEqual({ ok: true, data: { name: `${现名} 尾` } });
    const ch = await raw.channel.create({ data: { name: "老渠道13712349999", channelOwnerId: 人.甲 } });
    const r = await 回话(() => 以("老板", () => saveChannel({ id: ch.id, name: "老渠道137****9999", phone: null, remark: null, channelOwnerId: 人.甲 })));
    expect(r).toContain('"ok":true');
    expect((await raw.channel.findUnique({ where: { id: ch.id } }))?.name).toBe("老渠道13712349999");
  });
  it("编辑框里的简称带星（走企业资料那份）→ 换不回就拒，不落星号", async () => {
    const c = (await raw.customer.findUnique({ where: { id: 甲客 } }))!;
    const r = await 回话(() => 以("甲", () => saveCustomer({ id: 甲客, name: c.name, phone: c.phone, 企业资料: { shortName: "生人135****7777" } } as never)));
    expect(r).toContain('"ok":false');
    expect((await raw.customer.findUnique({ where: { id: 甲客 } }))!.shortName).toBe(c.shortName);
  });
  it("新建联系人名字照客户名带星 → 存原号", async () => {
    const r = await 回话(() => 以("甲", () => saveContact({ customerId: 甲客, name: "探客甲138****5678", phone: "13500001234", isPrimary: false } as never)));
    expect(r).toContain('"ok":true');
    expect(await raw.contact.findFirst({ where: { name: "探客甲13812345678" } })).not.toBeNull();
    expect(await 星名()).toEqual([]);
  });
  it.each<[string, () => Promise<unknown>]>([
    ["新建客户", () => saveCustomer({ name: "陌生135****9999", salesOwnerId: 人.甲, phone: "13500009999" } as never)],
    ["新建联系人", () => saveContact({ customerId: 甲客, name: "陌生135****9999", phone: "13500005678", isPrimary: false } as never)],
    ["编辑客户改成别的打码号", () => patchCustomer(甲客, "name", "探客甲135****9999")],
    ["新建渠道", () => saveChannel({ name: "陌生135****9999", phone: null, remark: null, channelOwnerId: 人.甲 })],
  ])("认不出原号：%s 拒绝并说明", async (_n, f) => {
    const r = await 回话(() => 以(_n === "新建渠道" ? "老板" : "甲", f));
    expect(r).toMatch(话);
    expect(r).not.toContain("抛:");
    expect(await 星名()).toEqual([]);
  });
  // 合并、转线索、导入、X³ 确认、飞书收件都落在这几种写法上：事务里、嵌套、成批、改一批
  it("限定层兜底：事务里、嵌套建、成批、upsert", async () => {
    await 以("甲", async () => {
      await prisma.$transaction(async (tx) => { await tx.project.create({ data: { name: "事务里 探客甲138****5678", customerId: 甲客, ownerId: 人.甲, creatorId: 人.甲, phase: "线索", node: "线索验证" } }); });
      await prisma.customer.update({ where: { id: 甲客 }, data: { contacts: { create: { name: "嵌套 探客甲138****5678" } } } });
      await prisma.project.updateMany({ where: { id: 甲项 }, data: { name: "成批改 139****5678" } });
    });
    for (const f of [
      () => prisma.contact.createMany({ data: [{ name: "成批建陌生135****9999", customerId: 甲客 }] }),
      () => prisma.customer.create({ data: { name: "嵌套外", phone: "", contacts: { create: { name: "里面135****9999" } } } as never }),
      () => prisma.$transaction(async (tx) => { await tx.lead.create({ data: { name: "线索135****9999", source: "其他" } }); }),
      () => prisma.channel.upsert({ where: { name: "x" }, create: { name: "渠道135****9999" } as never, update: {} }),
    ]) await expect(以("甲", async () => await f())).rejects.toThrow(话);
    expect((await raw.project.findUnique({ where: { id: 甲项 } }))?.name).toBe("成批改 139 1234 5678");
    expect(await 星名()).toEqual([]);
  });
  it("库里本来就带星的名字原样改别处、抄过去都不拦", async () => {
    const c = await raw.customer.create({ data: { name: "老数据138****0000", phone: "", salesOwnerId: 人.甲 } });
    await 以("甲", async () => {
      await prisma.customer.update({ where: { id: c.id }, data: { name: "老数据138****0000（北京）" } });
      await prisma.project.create({ data: { name: "老数据138****0000 项目", customerId: c.id, ownerId: 人.甲, creatorId: 人.甲, phase: "线索", node: "线索验证" } });
    });
  });
});

describe("写入提议卡：只改显示的客户名", () => {
  it("教练看到打码名；新客户卡（没编号）要落库的名字不动；别的字段不动", async () => {
    const 卡 = [{ customerId: 甲客, customerName: "探客甲13812345678", to: "13912345678" }, { customerId: "", customerName: "新客13912345678", to: "" }];
    const 出 = await 以("教练", () => 提议卡打过码(卡));
    expect(出).toEqual([{ ...卡[0], customerName: "探客甲138****5678" }, 卡[1]]);
    expect(await 以("甲", () => 提议卡打过码(卡))).toEqual(卡);
  });
});

// 这几处的出口只有管理员或本人进得去：把销售和总经理的电话字段设成「藏」，看的人自己就该打码
describe("电话字段设成藏的人：预览、台账和名单页", () => {
  const 存 = async (key: string, value: string) => { await raw.setting.upsert({ where: { key }, update: { value }, create: { key, value } }); invalidateSettingsCache(); 忘掉企业版范围(); };
  const 藏 = async (开: boolean) => { await 存(规则.字段权限.key, String(开)); await 存(字段权限key, JSON.stringify(开 ? { 电话: { sales: "藏", director: "藏" } } : {})); };
  beforeAll(async () => {
    开能力.add(能力表.删除申请).add(能力表.飞书入站).add("recycle-bin");
    // 挂在甲客下、同事负责的项目：删除和直接转的预览都会点它的名
    await raw.project.create({ data: { name: "同事项13912345678", customerId: 甲客, ownerId: 人.乙, creatorId: 人.乙, phase: "线索", node: "线索验证" } });
  });
  afterAll(async () => { await 藏(false); 开能力.clear(); });

  /** 同一个出口读两遍：没设藏时带原号（证明读得到），设了藏之后没有 */
  const 两遍 = async (r: 谁, f: () => Promise<unknown>) => {
    await 藏(false);
    const 前 = 全文(await 以(r, f));
    expect(前).toMatch(漏甲);
    await 藏(true);
    const 后 = 全文(await 以(r, f));
    expect(后).toContain("****");
    expect(后).not.toMatch(漏甲);
  };

  it("合并台账：查和导出", async () => {
    await raw.entCustomerMerge.create({ data: { kind: "客户", fromId: "nm_from", intoId: 甲客, fromName: "并掉客13912345678", byUserId: 人.老板, status: "已合并", detail: JSON.stringify({ 公海: true, 留下名: "探客甲13812345678" }) } as never });
    await 两遍("老板", () => 查合并台账({}));
    await 两遍("老板", () => 导出合并台账Action({}));
  });
  it("转让框预览：名下项目和同事在推的", () => 两遍("甲", () => 转走项目预览of([甲客], 人.乙, true)));
  it("客户删除预检的拦截话", () => 两遍("甲", () => 客户删除预检([甲客])));
  it("推荐人候选", () => 两遍("甲", () => 推荐人候选()));
  it("分配带走的项目", async () => {
    // 弹的条件：客户在市场手里、接手人是销售、名下另有同事负责的项目
    await raw.user.create({ data: { id: "nm_mk", email: "nm_mk@x.com", name: "市", password: "x", role: "SALES" } });
    await raw.entMember.create({ data: { userId: "nm_mk", bizRole: "channel_ops" } });
    const c = await raw.customer.create({ data: { name: "带走客13812345678", phone: "", salesOwnerId: "nm_mk" } });
    const 建 = async (name: string, ownerId: string) => (await raw.project.create({ data: { name, customerId: c.id, ownerId, creatorId: ownerId, phase: "线索", node: "线索验证" } })).id;
    const 待分 = await 建("待分项", "nm_mk");
    await 建("带走项13912345678", 人.乙);
    await raw.setting.upsert({ where: { key: 规则.线索分配.key }, update: { value: "true" }, create: { key: 规则.线索分配.key, value: "true" } });
    invalidateSettingsCache(); 忘掉企业版范围();
    await 两遍("老板", () => 分配带走的项目([待分], 人.甲));
  });
  // 这页的名字本来就按公海打码出（给看的 里 公海名打码(…, true)），读不到原号；只核整页没有原号
  it("删除申请页", async () => {
    await raw.entDeleteRequest.create({ data: { batchId: "t1099", kind: "project", targetId: 甲项, targetName: "探项甲13812345678", customerId: 甲客, byUserId: 人.甲, reason: "重复" } });
    await 藏(true);
    const 页 = 全文(await 以("老板", () => DeleteRequestsPage()));
    expect(页).toContain("****");
    expect(页).not.toMatch(漏甲);
  });
  it("回收站", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(Date.UTC(2000, 5, 15)));
    try {
      await raw.customer.create({ data: { name: "回收客13812345678", phone: "", salesOwnerId: 人.甲, deletedAt: new Date() } });
      await 两遍("老板", () => 回收站列表动作());
    } finally { vi.useRealTimers(); }
  });
  it("飞书收件页", async () => {
    await raw.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: "t1099", senderExternalId: "t1099", status: "draft", customerId: 甲客, rawContent: "{}" } });
    await 两遍("老板", () => FeishuInboxPage());
  });
  it("飞书挑客户搜索", () => 两遍("甲", () => 搜飞书挑客户("探客")));
});
