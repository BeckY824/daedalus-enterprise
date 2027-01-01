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
const 提示词: string[] = vi.hoisted(() => []);
vi.mock("@/lib/llm", async (原) => ({ ...(await 原<object>()), llmEnabled: async () => true, chatJSON: async (...a: unknown[]) => { 提示词.push(JSON.stringify(a)); return null; } }));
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
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/biz-core/visibility";
import { 规则 } from "@/lib/biz-core/rules";
import { invalidateSettingsCache } from "@/lib/settings";
import { 名字号打码, 名字打码还原 } from "@/lib/name-phone";
import { 公海名打码 } from "@/lib/pool-phone-mask";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 名字打码器 } from "@/lib/biz-core/name-mask";
import { 全局搜索, 最近客户 } from "@/actions/global-search";
import { 读项目列表, 读名单项目 } from "@/lib/project/list";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";
import { 字典of } from "@/lib/project-core/stage-dict";
import { 客户名单数据 } from "@/app/(app)/@pane/roster-data";
import CustomerDetailPage from "@/app/(app)/customers/[id]/page";
import CustomersPage from "@/app/(app)/customers/page";
import { patchCustomer, saveCustomer } from "@/app/(app)/customers/actions";
import { saveContact } from "@/app/(app)/customers/[id]/actions";
import { 给客户建项目 } from "@/app/(app)/customers/[id]/project-actions";
import { saveChannel } from "@/packs/channels/ui/actions";
import ContactsPage from "@/app/(app)/contacts/page";
import { 读我的通知 } from "@/actions/notice-actions";
import { 点得开的项目 } from "@/lib/enterprise/favorites";
import ChannelsPage from "@/app/(app)/channels/page";
import { 入口名字把关 } from "@/lib/enterprise/name-restore-gate";
import { 北京日期 } from "./helpers/beijing-date";
import { TOOL_MAP } from "@/lib/agent/tools";
import { 生成战前速览 } from "@/lib/agent/prebrief";
import { 读对话 } from "@/actions/chat-threads";
import { 客户关键词条件 } from "@/lib/biz-core/search-keyword";
import { getBusiness } from "@/lib/business";
import { 能力表 } from "@/lib/capability";
import { 字段权限key } from "@/lib/biz-core/field-perm";
import { 提议卡打过码, 行备注打过码 } from "@/lib/biz-core/name-mask";
import { 读客户历史 } from "@/app/(app)/customers/[id]/history-actions";
import { 合并单打过码 } from "@/lib/enterprise/merge-mask";
import { 查合并台账, 导出合并台账Action } from "@/app/(app)/settings/merge-ledger-actions";
import { 客户删除预检, 转走项目预览of } from "@/app/(app)/customers/actions";
import { 推荐人候选 } from "@/actions/customer-check-actions";
import DeleteRequestsPage from "@/app/(app)/delete-requests/page";
import FeishuInboxPage from "@/app/(app)/feishu-inbox/page";
import { 搜飞书挑客户 } from "@/packs/feishu/ui/feishu-inbox/actions";
import { 回收站列表动作 } from "@/app/(app)/settings/trash-actions";
import { 分配带走的项目 } from "@/app/(app)/leads/assign-actions";
import { loadFollowHistory, loadCustomerFeed, readFollowHistoryRow, readCustomerFeedRow } from "@/actions/follow-history-actions";
import { 回执客户名, 回执名字 } from "@/packs/feishu/lib/feishu-receipt-names";
import { 判项目 } from "@/packs/feishu/lib/feishu-project-pick";
import { 要问联系人, 卡上记进程 } from "@/packs/feishu/lib/feishu-contact-pick";
import { 按编号认 } from "@/packs/feishu/lib/feishu-write-mark";
import { 读公海页 } from "@/lib/enterprise/unified-pool-db";
import { 无负责人占位邮箱 } from "@/lib/pool";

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
    ["项目列表和看板", () => 读项目列表(登录.user as never, {} as never, 公海超时收回, undefined, { 每列: true, 要列表页: true })],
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

describe("兼教练自己负责的主渠道（T-1382）", () => {
  const 号 = "13900001234", 码 = "139****1234";
  let 我主: string, 他主: string, 他子: string, 我子: string;
  beforeAll(async () => {
    const 主 = async (name: string, ownerId: string) => (await raw.entChannelMain.create({ data: { name, ownerId } })).id;
    const 子 = async (mainId: string, 主名: string, 尾: string, channelOwnerId: string) =>
      (await raw.channel.create({ data: { name: `${主名}-${尾}`, platform: 主名, mainId, channelOwnerId } })).id;
    我主 = await 主(`我主${号}`, 人.兼管);
    他主 = await 主(`他主${号}`, 人.甲);
    他子 = await 子(我主, `我主${号}`, "他子", 人.甲);
    我子 = await 子(他主, `他主${号}`, "我子", 人.兼管);
  });
  const 读 = <T,>(d: T, r: 谁 = "兼管") => 以(r, async () => (await 名字打码器(人[r])).深(d));
  const 主行 = () => [{ id: 我主, name: `我主${号}` }, { id: 他主, name: `他主${号}` }];

  it("主渠道是自己的、子渠道是别人的：主渠道名全号，子渠道名打码", async () => {
    const [行] = await 读([{ id: 他子, mainId: 我主, name: `我主${号}-他子`, platform: `我主${号}` }]);
    expect([行.name, 行.platform]).toEqual([`我主${码}-他子`, `我主${号}`]);
    expect((await 读(主行()))[0].name).toBe(`我主${号}`);
  });
  it("渠道页整份读数：自己的主渠道全号，别人的打码", async () => {
    const 页 = 全文(await 以("兼管", () => ChannelsPage()));
    expect(页).toContain(`"name":"我主${号}"`);
    expect(页).toContain(`"name":"他主${码}"`);
    expect(页).toContain(`我主${码}-他子`);
  });
  it("主渠道是别人的、子渠道是自己的：子渠道全号、抽屉那格全号，主渠道清单打码", async () => {
    const [行] = await 读([{ id: 我子, mainId: 他主, name: `他主${号}-我子`, platform: `他主${号}` }]);
    expect([行.name, 行.platform]).toEqual([`他主${号}-我子`, `他主${号}`]);
    expect((await 读(主行()))[1].name).toBe(`他主${码}`);
  });
  it("X³ 按来源统计线索数和转化率：自己的渠道全号，别人的打码（T-1205）", async () => {
    for (const [渠, 名] of [[我子, "来源甲"], [他子, "来源乙"]] as const) {
      const c = await raw.customer.create({ data: { name: 名, phone: "", salesOwnerId: 人.兼管, channelId: 渠 } });
      await raw.project.create({ data: { name: 名, customerId: c.id, ownerId: 人.兼管, creatorId: 人.兼管, phase: "线索", node: "线索验证" } });
    }
    for (const metric of ["leads_count", "lead_conversion"]) {
      const 出 = 全文((await 以("兼管", async () => TOOL_MAP.get("query_metric")!.run({ metric, groupBy: "source" }, { userId: 人.兼管, userName: "兼管", b: { ...(await getBusiness()), projectMode: true }, recordOffset: 0, proposals: [] } as never))) as object);
      expect(出, metric).toContain(`他主${号}-我子`);
      expect(出, metric).toContain(`我主${码}-他子`);
    }
  });
  it("筛选下拉 {value,label}：自己的渠道、自己的主渠道全号，别人的打码", async () => {
    const 出 = await 读([{ value: 我子, label: `他主${号}-我子` }, { value: 他子, label: `我主${号}-他子` }, { value: 我主, label: `我主${号}` }, { value: 他主, label: `他主${号}` }]);
    expect(出.map((x) => x.label)).toEqual([`他主${号}-我子`, `我主${码}-他子`, `我主${号}`, `他主${码}`]);
  });
  it("只有主渠道的入口（main:）：自己的全号，别人的打码", async () => {
    const 出 = await 读([{ id: `main:${我主}`, mainId: 我主, name: `我主${号}` }, { id: `main:${他主}`, mainId: 他主, name: `他主${号}` }]);
    expect(出.map((x) => x.name)).toEqual([`我主${号}`, `他主${码}`]);
  });
  it("不是兼教练的（纯教练）负责主渠道：照旧打码", async () => {
    await raw.entChannelMain.update({ where: { id: 我主 }, data: { ownerId: 人.教练 } });
    expect((await 读(主行(), "教练"))[0].name).toBe(`我主${码}`);
  });
  it("负责人换人：下次读按新负责人算", async () => {
    await raw.entChannelMain.update({ where: { id: 我主 }, data: { ownerId: 人.甲 } });
    expect((await 读(主行()))[0].name).toBe(`我主${码}`);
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

describe("沟通正文里手写的号（T-1209）：只对纯教练打", () => {
  const 原 = "回访电话 13900004321，微信：abc_88888";
  let 记: string;
  beforeAll(async () => {
    记 = (await raw.followUp.create({ data: { customerId: 甲客, ownerId: 人.甲, type: "跟进", title: "回访", content: 原, participants: "王总 13900004321", occurredAt: new Date("2015-03-08T02:00:00.000Z") } })).id;
  });
  const 读 = (r: 谁) => 以(r, async () => [await loadFollowHistory(甲客), await loadCustomerFeed(甲客), await readFollowHistoryRow(甲客, 记), await readCustomerFeedRow(甲客, 记)]);
  const 行 = (出: Awaited<ReturnType<typeof 读>>) => 出.map((x) => { const y = x as { rows?: { id: string; content: string | null; participants: string | null }[]; row?: { content: string | null; participants: string | null } }; const z = y.row ?? y.rows!.find((f) => f.id === 记)!; return [z.content, z.participants]; });
  const 打过 = (出: (string | null)[][]) => { for (const [内, 参与] of 出) { expect(内).toContain("139****4321"); expect(内).not.toContain("abc_88888"); expect(参与).toBe("王总 139****4321"); } };
  const 照旧 = (出: (string | null)[][]) => expect(出).toEqual(Array(4).fill([原, "王总 13900004321"]));
  const 改角色 = async (bizRole: string) => { await raw.entMember.update({ where: { userId: 人.教练 }, data: { bizRole } }); 忘掉企业版范围(); invalidateSettingsCache(); };

  it("标题、备注、战前速览、旧对话回放（T-1209 丙）：纯教练看不到原号，自己写的、负责人照旧", async () => {
    await 改角色("coach");
    const 话 = "前台座机 87654321，采购加微 zz_wx99，报价 128000 元";
    const 原号 = ["87654321", "zz_wx99"];
    const 建 = async (ownerId: string, title: string, content = 话) => (await raw.followUp.create({ data: { customerId: 甲客, ownerId, type: "跟进", title, content, occurredAt: new Date("2015-03-10T02:00:00.000Z") } })).id;
    const id = await 建(人.甲, 话);
    const 自 = await 建(人.教练, "自记 座机 87650000", "自己记的");
    const 标题 = async (r: 谁, 条 = id) => 以(r, async () => [(await readFollowHistoryRow(甲客, 条)), (await readCustomerFeedRow(甲客, 条))].map((x) => (x as { row: { title: string } }).row.title));
    for (const t of await 标题("教练")) { for (const 号 of 原号) expect(t).not.toContain(号); expect(t).toContain("128000"); }
    expect(await 标题("甲")).toEqual([话, 话]);
    expect(await 标题("教练", 自)).toEqual(Array(2).fill("自记 座机 87650000"));
    const 查 = async (r: 谁, 补: object) => (await 以(r, async () => TOOL_MAP.get("query_records")!.run({ 表: "跟进记录", ...补 }, { userId: 人[r], userName: r, b: { ...(await getBusiness()), projectMode: true }, recordOffset: 0, proposals: [] } as never))) as { data: { 总数?: number } };
    const 含 = (值: string) => ({ 条件: [{ 字段: "标题", 运算: "包含", 值 }] });
    for (const 号 of 原号) { expect((await 查("教练", { ...含(号), 只计数: true })).data.总数, 号).toBe(0); expect((await 查("甲", { ...含(号), 只计数: true })).data.总数, 号).toBe(1); }
    const 行们 = JSON.stringify(await 查("教练", { ...含("报价"), 列: ["标题"] }));
    expect(行们).toContain("128000");
    for (const 号 of 原号) expect(行们).not.toContain(号);
    const 问客 = JSON.stringify(await 以("教练", () => TOOL_MAP.get("get_customer")!.run({ id: 甲客 }, { userId: 人.教练, b: DEFAULT_BUSINESS, records: [], proposals: [] } as never)));
    for (const 号 of 原号) expect(问客.match(new RegExp(`.{60}${号}.{10}`))?.[0] ?? "").toBe("");
    const 备 = (await raw.customer.findUniqueOrThrow({ where: { id: 甲客 } })).remark;
    await raw.customer.update({ where: { id: 甲客 }, data: { remark: "备注座机 87651111" } });
    const 速览 = async (r: 谁) => { 提示词.length = 0; await 以(r, () => 生成战前速览({ customerId: 甲客 }, 人[r])); return 提示词.join(); };
    开能力.add("prebrief");
    const 教 = await 速览("教练");
    expect(教).toContain("128000");
    for (const 号 of [...原号, "87651111"]) expect(教).not.toContain(号);
    const 本 = await 速览("甲");
    expect(本).toContain("128000"); // 速览本来就抹联系方式，负责人那份不要求留号
    开能力.delete("prebrief");
    await raw.customer.update({ where: { id: 甲客 }, data: { remark: 备 } });
    const 链 = "/customers/cm4dge000rntrhc7vx4tzjuo2x", 回话 = `见 [编造客户](${链})：${话}，图 /phone/13900001234-13900001234`; // 编号里碰巧有 vx 加几位，不能当微信号打坏
    const 回放 = async (r: 谁) => {
      const c = await raw.aiConversation.create({ data: { ownerId: 人[r], title: "回放", messages: { create: [{ role: "user", text: "问 座机 87652222", createdAt: new Date("2015-03-10T02:00:00.000Z") }, { role: "assistant", text: 回话, steps: JSON.stringify([{ name: "get_customer", detail: 回话, href: 链 }]), createdAt: new Date("2015-03-10T02:00:01.000Z") }] } } });
      const 出 = (await 以(r, () => 读对话(c.id)))!;
      expect((await raw.aiMessage.findFirstOrThrow({ where: { conversationId: c.id, role: "assistant" } })).text).toBe(回话);
      await raw.aiConversation.delete({ where: { id: c.id } });
      return 出.messages;
    };
    const [问, 答] = await 回放("教练");
    expect(问.text).toContain("87652222");
    for (const 号 of 原号) expect(JSON.stringify(答)).not.toContain(号);
    expect(答.text).toContain("128000");
    expect(答.text).toContain(`](${链})`);
    expect(JSON.stringify(答)).not.toContain("13900001234"); // 夹在路径里的整号照打
    expect(JSON.stringify(答.steps).split(链).length).toBe(3);
    expect((await 回放("甲"))[1].text).toBe(回话);
    await raw.followUp.deleteMany({ where: { id: { in: [id, 自] } } });
  });

  it("纯教练四个出口都打", async () => 打过(行(await 读("教练"))));
  it("教练兼系统管理员照打", async () => { await 改角色("coach,admin"); 打过(行(await 读("教练"))); });
  it.each(["coach,sales_mgr", "coach,sales", "coach,director"])("%s：一字不变", async (角) => {
    await 改角色(角);
    const [内, 参与] = 行(await 读("教练"))[0];
    expect([内, 参与]).toEqual([原, "王总 13900004321"]);
    await 改角色("coach");
  });
  it("负责人、总管理：一字不变", async () => { 照旧(行(await 读("甲"))); 照旧(行(await 读("老板"))); });
  it("X³ 问客户（get_customer）整份读数：纯教练看不到座机、微信号，原文里的也不行；负责人照旧", async () => {
    const id = (await raw.followUp.create({ data: { customerId: 甲客, ownerId: 人.甲, type: "跟进", title: "二访", content: "前台座机 87654321，采购加微 zz_wx99，报价 128000 元", occurredAt: new Date("2015-03-09T02:00:00.000Z"), source: { create: { text: "客户说电话 87654321，加微 zz_wx99" } } } })).id;
    const 问 = async (r: 谁) => JSON.stringify(await 以(r, () => TOOL_MAP.get("get_customer")!.run({ id: 甲客 }, { userId: 人[r], b: DEFAULT_BUSINESS, records: [], proposals: [] } as never)));
    const 教 = await 问("教练");
    for (const 原号 of ["87654321", "zz_wx99", "13900004321", "abc_88888"]) expect(教).not.toContain(原号);
    expect(教).toContain("128000");
    const 本 = await 问("甲");
    for (const 原号 of ["87654321", "zz_wx99"]) expect(本).toContain(原号);
    await raw.followUp.delete({ where: { id } });
  });
  const 搜 = async (r: 谁, keyword: string) => (await 以(r, () => TOOL_MAP.get("search_followups")!.run({ keyword }, { userId: 人[r] } as never))) as { data: { 总数: number; 记录: { 内容: string }[] } };
  it("X³ 搜沟通：纯教练搜普通词看到的正文打码；搜别人正文里的号码搜不到；销售照旧", async () => {
    await 改角色("coach");
    const 普 = (await 搜("教练", "回访电话")).data;
    expect(普.总数).toBeGreaterThan(0);
    expect(JSON.stringify(普.记录)).not.toMatch(/13900004321|abc_88888/);
    // 整号、片段、贴着称呼、微信号，都不能靠「搜得到」试出打掉的那几位
    for (const w of ["13900004321", "139 0000-4321", "390000", "00004", "电话13900004321", "电话 1390000", "abc_88888", "ABC_88"]) expect((await 搜("教练", w)).data.总数, w).toBe(0);
    // 「微信」会当同义词一起搜，对上的是看得见的字：猜对、猜错条数一样，试不出来
    expect((await 搜("教练", "微信：abc_8")).data.总数).toBe((await 搜("教练", "微信：zzz_9")).data.总数);
    // 排第几也试不出来：猜对的那行不能跳到最前
    const 新 = (await raw.followUp.create({ data: { customerId: 甲客, ownerId: 人.甲, type: "跟进", title: "回访", content: "微信上聊了排期", occurredAt: new Date("2015-03-09T02:00:00.000Z") } })).id;
    const 序 = async (w: string) => (await 搜("教练", w)).data.记录.map((x) => x.内容);
    expect(await 序("微信：abc_8")).toEqual(await 序("微信：zzz_9"));
    await raw.followUp.delete({ where: { id: 新 } });
    // 按「内容包含」查表也一样
    const 查 = async (r: 谁, 值: string, 字段 = "内容") => (await 以(r, async () => TOOL_MAP.get("query_records")!.run({ 表: "跟进记录", 条件: [{ 字段, 运算: "包含", 值 }], 只计数: true }, { userId: 人[r], userName: r, b: { ...(await getBusiness()), projectMode: true }, recordOffset: 0, proposals: [] } as never))) as { data: { 总数?: number } };
    for (const w of ["390000", "13900004321", "abc_8"]) expect((await 查("教练", w)).data.总数, w).toBe(0);
    expect((await 查("教练", "回访电话")).data.总数).toBeGreaterThan(0);
    expect((await 查("甲", "390000")).data.总数).toBeGreaterThan(0);
    expect((await 搜("教练", "4321")).data.总数).toBeGreaterThan(0); // 尾四位页面上看得见，照样搜得到
    expect((await 搜("甲", "13900004321")).data.总数).toBeGreaterThan(0);
  });
  it("X³ 查表：教练不能拿内容、标题做「不是」、排序、分组；销售照旧", async () => {
    await 改角色("coach");
    const 查 = async (r: 谁, 补: object) => (await 以(r, async () => TOOL_MAP.get("query_records")!.run({ 表: "跟进记录", 条件: [], ...补 }, { userId: 人[r], userName: r, b: { ...(await getBusiness()), projectMode: true }, recordOffset: 0, proposals: [] } as never))) as { data: { error?: string } };
    for (const 字段 of ["内容", "标题"]) for (const 补 of [{ 条件: [{ 字段, 运算: "不等于", 值: 原 }], 只计数: true }, { 排序: { 字段, 降序: true } }, { 分组: 字段 }]) {
      expect((await 查("教练", 补)).data.error, JSON.stringify(补)).toContain("只能按");
      expect(JSON.stringify((await 查("甲", 补)).data)).not.toContain("只能按");
    }
    expect((await 查("教练", { 排序: { 字段: "发生时间", 降序: true } })).data.error).toBeUndefined();
  });
  it("只在码里对上的有一千多条：不报错、都不算", async () => {
    await 改角色("coach");
    await raw.followUp.createMany({ data: Array.from({ length: 1200 }, () => ({ customerId: 甲客, ownerId: 人.甲, type: "跟进", title: "批量", content: "电话 13900008888 已打", occurredAt: new Date("2015-03-07T02:00:00.000Z") })) });
    expect((await 搜("教练", "390000")).data.总数).toBe(0);
    await raw.followUp.deleteMany({ where: { title: "批量" } });
  });
  it("纯教练搜、筛客户和联系人备注试不出号码；销售照旧（T-1368）", async () => {
    await 改角色("coach");
    const 前 = (await raw.customer.findUniqueOrThrow({ where: { id: 甲客 } })).remark;
    await raw.customer.update({ where: { id: 甲客 }, data: { remark: "备用号 13900007766 排期" } });
    const 联 = (await raw.contact.create({ data: { customerId: 甲客, name: "备注人", remark: "私人号 13900007755" } })).id;
    const 中 = async (r: 谁, 词: string) => 以(r, async () => (await raw.customer.count({ where: { AND: [{ id: 甲客 }, await 客户关键词条件(词, false, 人[r])] } })));
    for (const w of ["390000776", "13900007766"]) { expect(await 中("教练", w), w).toBe(0); expect(await 中("甲", w), w).toBe(1); }
    for (const w of ["排期", "7766"]) expect(await 中("教练", w), w).toBe(1);
    const 查 = async (r: 谁, 表: string, 补: object) => (await 以(r, async () => TOOL_MAP.get("query_records")!.run({ 表, 条件: [], 只计数: true, ...补 }, { userId: 人[r], userName: r, b: { ...(await getBusiness()), projectMode: true }, recordOffset: 0, proposals: [] } as never))) as { data: { 总数?: number; error?: string } };
    const 含 = (值: string) => ({ 条件: [{ 字段: "备注", 运算: "包含", 值 }] });
    for (const [表, 号] of [["客户", "13900007766"], ["联系人", "13900007755"]]) {
      expect((await 查("教练", 表, 含(号))).data.总数, 表).toBe(0);
      expect((await 查("甲", 表, 含(号))).data.总数, 表).toBe(1);
      for (const 补 of [{ 条件: [{ 字段: "备注", 运算: "不等于", 值: 号 }] }, { 分组: "备注", 只计数: false }]) expect((await 查("教练", 表, 补)).data.error, JSON.stringify(补)).toContain("不能用");
    }
    await raw.contact.delete({ where: { id: 联 } });
    await raw.customer.update({ where: { id: 甲客 }, data: { remark: 前 } });
  });
  it("X³ 查表返回行、列表与导出行的备注：纯教练打码，销售原样（T-1368）", async () => {
    await 改角色("coach");
    const 备 = "排期备忘，微信：abc_66666";
    const 旧 = (await raw.customer.findUniqueOrThrow({ where: { id: 甲客 } })).remark;
    await raw.customer.update({ where: { id: 甲客 }, data: { remark: 备 } });
    const 查 = async (r: 谁) => 全文((await 以(r, async () => TOOL_MAP.get("query_records")!.run({ 表: "客户", 条件: [{ 字段: "备注", 运算: "包含", 值: "排期备忘" }] }, { userId: 人[r], userName: r, b: { ...(await getBusiness()), projectMode: true }, recordOffset: 0, proposals: [] } as never))));
    const 行 = async (r: 谁) => (await 以(r, () => 行备注打过码([{ id: 甲客, remark: 备 }])))[0].remark;
    expect(await 查("教练")).toContain("排期备忘");
    expect(await 查("教练")).not.toContain("abc_66666");
    expect(await 查("甲")).toContain("abc_66666");
    expect(await 行("教练")).not.toContain("abc_66666");
    expect(await 行("甲")).toBe(备);
    await raw.customer.update({ where: { id: 甲客 }, data: { remark: 旧 } });
  });
  it("自己写的原样", async () => {
    await 改角色("coach");
    await raw.followUp.update({ where: { id: 记 }, data: { ownerId: 人.教练 } });
    照旧(行(await 读("教练")));
    const 我的 = (await 搜("教练", "13900004321")).data; // 自己写的：搜得到、原样
    expect(我的.总数).toBe(1);
    expect(我的.记录[0].内容).toContain("13900004321");
  });
  it("历史变更里备注的前后值、合并带来的备注（T-1368）：纯教练打码，负责人原样", async () => {
    await 改角色("coach");
    const 备 = "备用号 13900004323，微信：abc_88888";
    const 痕 = (await raw.auditLog.create({ data: { entity: "Customer", entityId: 甲客, action: "update", userId: 人.甲, userName: "甲", summary: "修改客户：备注", detail: JSON.stringify([{ 字段: "备注", 原值: "", 新值: 备 }]) } })).id;
    const 读史 = async (r: 谁) => 全文(await 以(r, () => 读客户历史(甲客, "资料修改")));
    const 读单 = async (r: 谁) => (await 以(r, () => 合并单打过码([{ 从: "某家", 被并备注: 备 }], 甲客)))[0].被并备注;
    for (const 出 of [await 读史("教练"), await 读单("教练")]) {
      expect(出).toContain("备用号");
      expect(出).not.toContain("13900004323");
      expect(出).not.toContain("abc_88888");
    }
    expect(await 读史("甲")).toContain("abc_88888");
    expect(await 读单("甲")).toBe(备);
    await raw.auditLog.delete({ where: { id: 痕 } });
  });
  it("客户、联系人备注（T-1368）：纯教练看客户页打码，负责人原样，存库原文", async () => {
    await 改角色("coach");
    const 备 = "备用号 13900004322，微信：abc_77777";
    const 旧 = (await raw.customer.findUniqueOrThrow({ where: { id: 甲客 } })).remark;
    await raw.customer.update({ where: { id: 甲客 }, data: { remark: 备 } });
    const 联 = (await raw.contact.create({ data: { customerId: 甲客, name: "备注人", remark: 备 } })).id;
    const 读页 = async (r: 谁) => 全文(await 以(r, () => CustomerDetailPage({ params: Promise.resolve({ id: 甲客 }), searchParams: Promise.resolve({}) } as never)));
    const 教 = await 读页("教练");
    expect(教).toContain("139****4322");
    expect(教).not.toMatch(/13900004322|abc_77777/);
    expect(await 读页("甲")).toContain(备);
    expect((await raw.customer.findUniqueOrThrow({ where: { id: 甲客 } })).remark).toBe(备);
    await raw.contact.delete({ where: { id: 联 } });
    await raw.customer.update({ where: { id: 甲客 }, data: { remark: 旧 } });
  });
});

describe("备注打码补格（T-1368）", () => {
  const 备 = "备用号 13900004324，微信：abc_55555";
  let 旧: string | null, 联: string;
  const 改角色 = async (who: 谁, bizRole: string) => { await raw.entMember.update({ where: { userId: 人[who] }, data: { bizRole } }); 忘掉企业版范围(); invalidateSettingsCache(); };
  const 设备注 = async (remark: string) => { await raw.customer.update({ where: { id: 甲客 }, data: { remark } }); await raw.contact.update({ where: { id: 联 }, data: { remark } }); };
  const 读页 = async (r: 谁) => 全文(await 以(r, () => CustomerDetailPage({ params: Promise.resolve({ id: 甲客 }), searchParams: Promise.resolve({}) } as never)));
  beforeAll(async () => {
    旧 = (await raw.customer.findUniqueOrThrow({ where: { id: 甲客 } })).remark;
    联 = (await raw.contact.create({ data: { customerId: 甲客, name: "补格备注人", remark: 备 } })).id;
    await 设备注(备);
    await 改角色("教练", "coach");
  });
  afterAll(async () => {
    await raw.contact.delete({ where: { id: 联 } });
    await raw.customer.update({ where: { id: 甲客 }, data: { remark: 旧 } });
  });

  it("销售管理、总管理、财务看客户备注、联系人备注：原样", async () => {
    await 改角色("兼管", "sales_mgr");
    // 财务：没有单独的业务角色，是职位写「财务」的只读管理员
    await 改角色("教练", "admin");
    await raw.user.update({ where: { id: 人.教练 }, data: { title: "财务" } });
    忘掉企业版范围();
    try {
      for (const r of ["兼管", "老板", "教练"] as const) {
        const 页 = await 读页(r);
        // 客户备注、联系人备注各一份
        expect(页.split(备).length - 1, r).toBeGreaterThanOrEqual(2);
        expect(页, r).not.toContain("139****4324");
      }
    } finally { await raw.user.update({ where: { id: 人.教练 }, data: { title: "" } }); await 改角色("兼管", "coach,sales_mgr"); await 改角色("教练", "coach"); }
  });

  it("兼教练的销售看客户备注、联系人备注：原样", async () => {
    await 改角色("教练", "coach,sales");
    try {
      const 页 = await 读页("教练");
      expect(页.split(备).length - 1).toBeGreaterThanOrEqual(2);
      expect(页).not.toContain("139****4324");
    } finally { await 改角色("教练", "coach"); }
  });

  it("备注里的日期、金额、订单号：纯教练看也不打", async () => {
    const 文 = `${北京日期(-3)} 沟通，合同额 1280000 元，订单号 4200001234567890`;
    await 设备注(文);
    try {
      const 页 = await 读页("教练");
      expect(页.split(文).length - 1).toBeGreaterThanOrEqual(2);
    } finally { await 设备注(备); }
  });

  it("纯教练改客户备注、联系人备注：被拒，库里不变；负责人改得动", async () => {
    const 存 = async () => [(await raw.customer.findUniqueOrThrow({ where: { id: 甲客 } })).remark, (await raw.contact.findUniqueOrThrow({ where: { id: 联 } })).remark];
    const 改客 = (r: 谁) => 以(r, () => patchCustomer(甲客, "remark", "改过的备注"));
    const 改联 = (r: 谁) => 以(r, () => saveContact({ id: 联, customerId: 甲客, name: "补格备注人", remark: "改过的备注", isPrimary: false } as never));
    try {
      for (const 改 of [改客, 改联]) {
        expect(await 改("教练").catch((e: Error) => ({ ok: false, error: e.message }))).toMatchObject({ ok: false });
        expect(await 存()).toEqual([备, 备]);
      }
      // 对照：同样的入参，负责人写得进去，上面的拒不是入参不对
      for (const 改 of [改客, 改联]) expect(await 改("甲")).toMatchObject({ ok: true });
      expect(await 存()).toEqual(["改过的备注", "改过的备注"]);
    } finally { await 设备注(备); }
  });

  it("联系人页列表里的备注：纯教练打码，负责人原样", async () => {
    const 读列表 = async (r: 谁) => 全文(await 以(r, () => ContactsPage({ searchParams: Promise.resolve({}) } as never)));
    const 教 = await 读列表("教练");
    expect(教).toContain("补格备注人");
    expect(教).toContain("139****4324");
    expect(教).not.toMatch(/13900004324|abc_55555/);
    expect(await 读列表("甲")).toContain(备);
  });

  const 查表 = async (r: 谁, 表: string, 补: object) => (await 以(r, async () => TOOL_MAP.get("query_records")!.run({ 表, 条件: [], 只计数: true, ...补 }, { userId: 人[r], userName: r, b: { ...(await getBusiness()), projectMode: true }, recordOffset: 0, proposals: [] } as never))) as { data: { 总数?: number; error?: string } };

  it("X³ 按备注「不等于」某号码、按备注排序：纯教练被拒，负责人能查", async () => {
    for (const 表 of ["客户", "联系人"]) for (const 补 of [{ 条件: [{ 字段: "备注", 运算: "不等于", 值: "13900004324" }] }, { 排序: { 字段: "备注", 降序: true }, 只计数: false }]) {
      expect((await 查表("教练", 表, 补)).data.error, 表 + JSON.stringify(补)).toContain("不能用");
      expect((await 查表("甲", 表, 补)).data.error, 表 + JSON.stringify(补)).toBeUndefined();
    }
  });

  it("经关联问备注（联系人条件里带客户备注是某号码）：纯教练试不出来，负责人查得到", async () => {
    const 问 = (运算: string, 值: string) => ({ 关联: { 路径: "联系人.客户", 条件: [{ 字段: "备注", 运算, 值 }] } });
    for (const 补 of [问("包含", "13900004324"), 问("包含", "390000"), 问("等于", 备)]) {
      const 教 = (await 查表("教练", "联系人", 补)).data;
      expect(教.error, JSON.stringify(补)).toContain("不能用");
      expect(教.总数, JSON.stringify(补)).toBeUndefined();
      expect((await 查表("甲", "联系人", 补)).data.总数, JSON.stringify(补)).toBeGreaterThan(0);
    }
    // 反着问也一样
    expect((await 查表("教练", "联系人", 问("不等于", "13900004324"))).data.error).toContain("不能用");
  });
});

// ---- T-1193：飞书卡、审计、公海建议卡和入池原因 ----
const 码客 = "回执客13900001111", 码项 = "回执项13900002222";
const 公海占位 = async () => (await raw.user.upsert({ where: { email: 无负责人占位邮箱 }, update: {}, create: { id: "nm_pool", email: 无负责人占位邮箱, name: "无", password: "x", role: "SALES" } })).id;
const 造客 = async (属: 谁 | null, name: string) => (await raw.customer.create({ data: { name, phone: "", salesOwnerId: 属 ? 人[属] : await 公海占位() } })).id;
const 造项 = async (customerId: string, name: string, 属: 谁) => (await raw.project.create({ data: { name, customerId, ownerId: 人[属], creatorId: 人[属], phase: "线索", node: "线索验证" } })).id;
const 现在毫秒 = 1_000_000;

describe("T-1193 飞书回执卡：本人负责", () => {
  it("客户名、单个项目名全号", async () => {
    const c = await 造客("甲", 码客);
    await 造项(c, 码项, "甲");
    expect(await 以("甲", () => 回执客户名(c))).toBe(码客);
    expect(await 以("甲", () => 判项目({ ...登录.user } as never, c, 现在毫秒))).toMatchObject({ 种: "单个", 项目名: 码项 });
  });
});

describe("T-1193 飞书回执卡：教练看别人客户", () => {
  it("客户名、回执名字打码；喂模型那份存原名", async () => {
    const c = await 造客("甲", "教回客13900001111");
    const p = await 造项(c, "教回项13900002222", "甲");
    const f = await raw.followUp.create({ data: { customerId: c, ownerId: 人.甲, type: "PHONE", title: "沟通", content: "聊过", occurredAt: new Date(现在毫秒) } });
    await raw.followUpProject.create({ data: { followUpId: f.id, projectId: p, node: "线索验证" } });
    expect(await 以("教练", () => 回执客户名(c))).toBe("教回客139****1111");
    expect(await 以("教练", () => 回执名字(c, f.id))).toEqual({ 客户名: "教回客139****1111", 项目名: "教回项139****2222" });
    expect(await 以("教练", () => 回执客户名(c, true))).toBe("教回客13900001111");
  });
});

/** 销售的电话字段设成藏：本人能记，名字上的号照样要打 */
const 藏销售电话 = async (开: boolean) => {
  if (开) 开能力.add(能力表.项目); else 开能力.clear();
  for (const [key, value] of [[规则.字段权限.key, String(开)], [字段权限key, JSON.stringify(开 ? { 电话: { sales: "藏" } } : {})]]) await raw.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
  invalidateSettingsCache(); 忘掉企业版范围();
};
const 造入站 = async (external: string) => (await raw.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: external, senderExternalId: "s-t1193", status: "draft" } })).id;

describe("T-1193 飞书卡的项目、联系人按钮", () => {
  beforeAll(() => 藏销售电话(true));
  afterAll(() => 藏销售电话(false));
  it("按钮显示打码，点了记到那一个项目", async () => {
    const c = await 造客("甲", "钮客13900001111");
    await 造项(c, "钮项一13900002222", "甲");
    await 造项(c, "钮项二13900003333", "甲");
    for (const name of ["钮人一13900004444", "钮人二13900005555"]) await raw.contact.create({ data: { name, customerId: c } });
    const 入 = await 造入站("t1193-钮");
    const 判 = await 以("甲", () => 判项目({ ...登录.user } as never, c, 现在毫秒));
    expect(判?.种).toBe("多个");
    expect(全文(判)).toContain("钮项一139****2222");
    expect(全文(判)).not.toMatch(/13900002222|13900003333/);
    const 问 = (await 以("甲", () => 要问联系人({ ...登录.user } as never, 入, c)))!;
    expect(全文(问.联系人)).toContain("钮人一139****4444");
    expect(全文(问.联系人)).not.toMatch(/1390000\d{4}/);
    const 项 = 问.联系人.进程项目们[1];
    const r = await 以("甲", () => 卡上记进程({ ...登录.user } as never, 入, { 联系人: 问.联系人, 要点: "聊过进度" } as never, c, 1));
    expect(r).not.toHaveProperty("败");
    expect((await raw.entProjectNote.findMany({ where: { project: { customerId: c } } })).map((n) => n.projectId)).toEqual([项.id]);
  });
});

describe("T-1193 记进程的审计摘要", () => {
  beforeAll(() => 藏销售电话(true));
  afterAll(() => 藏销售电话(false));
  it("按钮打过码，审计存原项目名", async () => {
    const c = await 造客("甲", "审客13900001111");
    await 造项(c, "审项13900006666", "甲");
    const 入 = await 造入站("t1193-审");
    const 问 = (await 以("甲", () => 要问联系人({ ...登录.user } as never, 入, c)))!;
    expect(问.联系人.进程项目们[0].name).toBe("审项139****6666");
    await 以("甲", () => 卡上记进程({ ...登录.user } as never, 入, { 联系人: 问.联系人, 要点: "聊过进度" } as never, c, 0));
    const 审 = await raw.auditLog.findFirst({ where: { entity: "EntProjectNote", summary: { contains: "审项" } } });
    expect(审?.summary).toContain("审项13900006666");
  });
});

describe("T-1193 公海客户的联系人建议卡", () => {
  it("姓名、备注、地址打码", async () => {
    const c = await 造客(null, "海建客");
    await raw.customerPool.create({ data: { customerId: c, userId: null, reason: "回收原因：没回音" } });
    await raw.contact.create({ data: { name: "海建人13900001111", remark: "备用 13900002222", address: "门卫 13900003333", customerId: c } });
    const proposals: unknown[] = [];
    await 以("甲", async () => TOOL_MAP.get("propose_contact_update")!.run({ contact: "海建人", 改: [{ field: "name", value: "新名" }, { field: "remark", value: "新备注" }, { field: "address", value: "新地址" }], reason: "测" }, { userId: 人.甲, userName: "甲", b: { ...(await getBusiness()), projectMode: true }, recordOffset: 0, proposals } as never));
    expect(proposals.length).toBe(1);
    expect(全文(proposals)).toContain("海建人139****1111");
    expect(全文(proposals)).not.toMatch(/13900001111|13900002222|13900003333/);
  });
});

describe("T-1193 公海入池原因带号码", () => {
  it("读公海页返回行里打码", async () => {
    const c = await 造客(null, "海因客");
    await raw.customerPool.create({ data: { customerId: c, userId: 人.甲, reason: "回收原因：打 13900007777 没人接" } });
    const 页 = await 以("甲", () => 读公海页({ ...登录.user } as never, {}, 1, 200));
    const 行 = 页.行.find((r) => r.customerId === c);
    expect(行?.入池原因).toContain("139****7777");
    expect(全文(行)).not.toContain("13900007777");
  });
});

describe("同一条飞书消息重复处理：回执按编号认到的名字", () => {
  beforeAll(() => 藏销售电话(true));
  afterAll(() => 藏销售电话(false));
  it("客户名、项目名都打码", async () => {
    const c = await 造客("甲", "重客13900001111");
    const 项 = await 造项(c, "重项13900002222", "甲");
    const f = await raw.followUp.create({ data: { customerId: c, ownerId: 人.甲, type: "跟进", title: "回访", content: "聊过", occurredAt: new Date(0) } });
    await raw.followUpProject.create({ data: { followUpId: f.id, projectId: typeof 项 === "string" ? 项 : (项 as { id: string }).id, node: "需求确认" } });
    const 入 = await 造入站("t1193-重");
    await raw.inboundCommunicationIngest.update({ where: { id: 入 }, data: { followUpId: f.id } });
    const 认 = await 以("甲", () => 按编号认({ ...登录.user }, 入));
    expect(认).toMatchObject({ 种: "认到", 客户名: "重客139****1111", 项目名: "重项139****2222" });
  });
});
