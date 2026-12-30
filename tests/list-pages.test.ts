/**
 * 列表页服务端取数交给界面的东西（2026-10-04 回归核对 J-018 / J-014）。
 *
 * 三张列表页（线索 / 联系人 / 跟进；商机列表页 10-28 删了）都是服务端组件：取数在 page.tsx 里，结果当 props 交给 *View。
 * 把视图换成桩、直接调 page，就能看它交出去的「共 N 条」和行。
 *
 *   J-018 「共 N 条」原来是 take: 300 取回来的行数——库里 305 条，界面写「共 300 条」。现在单独 count
 *   J-014 联系人页搜索框写着能搜微信，原来不搜；挂在客户上的和「未归属」的都要搜得到
 */
import "./helpers/ent-off"; // 老线索表的列表页，照没开企业版写的；企业版这一页列的是线索阶段的项目
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "我", email: "me@local", role: "ADMIN", title: "管理员", avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/app/(app)/leads/LeadsView", () => ({ default: () => null }));
vi.mock("@/app/(app)/contacts/ContactsView", () => ({ default: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 造本人, 造客户 } from "./r2-data-helpers";
import LeadsPage from "@/app/(app)/leads/page";
import ContactsPage from "@/app/(app)/contacts/page";

type 元素 = { props: Record<string, unknown> };
const 空 = () => Promise.resolve({});

let 我: string;
beforeEach(async () => {
  await resetDb();
  我 = (await 造本人()).id;
  mocks.user = { ...mocks.user, id: 我 };
});
afterAll(async () => { await prisma.$disconnect(); });

const 条数 = 305;
const 一串 = <T,>(生成: (i: number) => T) => Array.from({ length: 条数 }, (_, i) => 生成(i));

describe("J-018 列表页「共 N 条」是真总数，不是 take: 300 的上限", () => {
  it("线索 305 条 → 总数 305", async () => {
    await prisma.lead.createMany({ data: 一串((i) => ({ name: `线索${i}`, ownerId: 我 })) });
    const el = (await LeadsPage({ searchParams: 空() })) as unknown as 元素;
    expect(el.props.总数).toBe(条数);
    expect((el.props.rows as unknown[]).length).toBe(300);
  });

  it("联系人 308 位（挂着的 303 + 未归属 5）→ 总数 308，不是取回来的 300 + 5", async () => {
    const c = await 造客户(我);
    await prisma.contact.createMany({ data: Array.from({ length: 303 }, (_, i) => ({ name: `联系人${i}`, customerId: c.id })) });
    await prisma.unassignedContact.createMany({ data: Array.from({ length: 5 }, (_, i) => ({ id: `散${i}`, name: `散的${i}` })) });
    const el = (await ContactsPage({ searchParams: 空() })) as unknown as 元素;
    expect(el.props.总数).toBe(308);
  });

  // 跟进记录页（/follow-ups）11-15 删了，「跟进 305 条 → 总数 305」那条跟着删
});

describe("联系人页按时间倒序（11-03 C1-9）", () => {
  it("刚加的非关键联系人排第一，不被老的关键联系人挤到后面", async () => {
    const c = await 造客户(我);
    await prisma.contact.createMany({
      data: Array.from({ length: 30 }, (_, i) => ({ name: `关键${i}`, customerId: c.id, isPrimary: true, createdAt: new Date(2026, 9, 1, 0, i) })),
    });
    await prisma.contact.create({ data: { name: "刚加的", customerId: c.id, isPrimary: false } });
    const el = (await ContactsPage({ searchParams: 空() })) as unknown as 元素;
    expect((el.props.rows as { name: string }[])[0].name).toBe("刚加的");
  });
});

describe("线索页来源下拉：设置里的 + 库里用着的，去重（2026-10-28 改成 groupBy；企业版开关关着）", () => {
  it("库里用着、设置里没有的也给出来，每种只出现一次；库里那部分和 distinct 老写法一致", async () => {
    expect(process.env.CRM_ENTERPRISE).toBeUndefined();
    await prisma.lead.createMany({
      data: ["自填甲", "自填甲", "自填乙", "微信", "自填甲", "自填乙"].map((source, i) => ({ name: `线索${i}`, ownerId: 我, source })),
    });
    const el = (await LeadsPage({ searchParams: 空() })) as unknown as 元素;
    const 来源们 = el.props.来源们 as string[];
    expect(new Set(来源们).size).toBe(来源们.length);
    expect(来源们).toEqual(expect.arrayContaining(["自填甲", "自填乙", "微信"]));
    const 老写法 = (await prisma.lead.findMany({ distinct: ["source"], select: { source: true } })).map((l) => l.source);
    const 库里的 = 来源们.filter((s) => 老写法.includes(s));
    expect([...库里的].sort()).toEqual([...老写法].sort());
  });
});

describe("J-014 联系人页按微信号搜", () => {
  it("只有微信号的联系人：挂在客户上的、未归属的，按微信号都搜得到", async () => {
    const c = await 造客户(我, { name: "远山资本" });
    await prisma.contact.create({ data: { name: "王总", customerId: c.id, wechat: "wx_wang_2026" } });
    await prisma.contact.create({ data: { name: "李总", customerId: c.id, wechat: "li_other" } });
    await prisma.unassignedContact.create({ data: { id: "散1", name: "赵姐", wechat: "wx_zhao_2026" } });
    const el = (await ContactsPage({ searchParams: Promise.resolve({ keyword: "_2026" }) })) as unknown as 元素;
    const rows = el.props.rows as { name: string; 未归属: boolean }[];
    expect(rows.map((r) => [r.name, r.未归属])).toEqual([["王总", false], ["赵姐", true]]);
    expect(el.props.总数).toBe(2);
  });

  it("微信号只在联系人号码子表里的（Contact.wechat 空）也搜得到；删了的联系人不算", async () => {
    const c = await 造客户(我, { name: "远山资本" });
    const 王 = await prisma.contact.create({ data: { name: "王总", customerId: c.id } });
    await prisma.contactMethod.create({ data: { customerId: c.id, contactId: 王.id, kind: "wechat", value: "WxSub_Wang9", numberKey: "wxsub_wang9" } });
    const 删 = await prisma.contact.create({ data: { name: "离职的", customerId: c.id, deletedAt: new Date() } });
    await prisma.contactMethod.create({ data: { customerId: c.id, contactId: 删.id, kind: "wechat", value: "WxSub_Gone9", numberKey: "wxsub_gone9" } });
    const 搜 = async (keyword: string) => ((await ContactsPage({ searchParams: Promise.resolve({ keyword }) })) as unknown as 元素).props.rows as { name: string }[];
    expect((await 搜("wxsub_wang9")).map((r) => r.name)).toEqual(["王总"]);
    expect(await 搜("WxSub_Gone9")).toEqual([]);
  });
});
