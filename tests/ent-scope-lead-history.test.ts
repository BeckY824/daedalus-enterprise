/**
 * 企业版普通销售看不到同事的：线索搜索、来源线索、客户详情、AI 查客户、跟进历史、删除预检、金额排序（T-1726 乙补，
 * 接替随桌面端一起删掉的三条「真实业务员限定」）。甲、乙两个普通销售，「按组织看客户」开着
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ notFound: () => { throw Error("NOT_FOUND"); }, redirect: (to: string) => { throw Error(`REDIRECT ${to}`); } }));
const mocks = vi.hoisted(() => ({ user: { id: "", role: "SALES", name: "" } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/llm", async (原) => ({ ...(await 原<object>()), llmEnabled: async () => false }));
vi.mock("@/app/(app)/customers/[id]/RecordView", () => ({ default: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 规则 } from "@/lib/biz-core/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import LeadsPage from "@/app/(app)/leads/page";
import CustomersPage from "@/app/(app)/customers/page";
import DetailPage from "@/app/(app)/customers/[id]/page";
import { loadFollowHistory, readFollowHistoryRow } from "@/app/(app)/customers/[id]/follow-history-actions";
import { 客户删除预检 } from "@/app/(app)/customers/actions";
import { 金额排序ids } from "@/lib/enterprise/customer-list-query";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

type 人 = { id: string; role: string; name: string };
let 甲: 人, 乙: 人;
const 那时 = new Date(0); // 只要个固定时刻，这几条都不按时间筛

const 以 = <T,>(谁: 人, fn: () => Promise<T>): Promise<T> => {
  mocks.user = 谁;
  return 以谁的身份(谁.id, fn);
};
const 建客户 = async (name: string, 负责人: 人, extra: { referrerCustomerId?: string } = {}) =>
  (await prisma.customer.create({ data: { name, phone: "", salesOwnerId: 负责人.id, creator: { create: { userId: 负责人.id } }, ...extra } })).id;
const 打开 = (id: string) => 以(甲, () => DetailPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) }));
const AI查 = (id: string) =>
  以(甲, () => TOOLS.find((t) => t.name === "get_customer")!.run({ id }, { userId: 甲.id, userName: 甲.name, b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [] }));

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  const 建 = async (name: string): Promise<人> => {
    const u = await prisma.user.create({ data: { email: name, name, title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales" } });
    return { id: u.id, role: u.role, name };
  };
  甲 = await 建("甲");
  乙 = await 建("乙");
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting(规则.按组织看客户.key, true);
  忘掉企业版范围();
});
afterEach(() => {
  忘掉企业版范围();
  vi.unstubAllEnvs();
});

describe("企业版普通销售看不到同事的", () => {
  it("线索页带关键词：同名同号的两条，按名字、按号码都只出自己的", async () => {
    // 企业版「线索」页列的是线索阶段的项目，号码在客户的联系人身上
    const 建线索 = async (负责人: 人) => {
      const c = await prisma.customer.create({ data: { name: "同名客户", phone: "", salesOwnerId: 负责人.id, creator: { create: { userId: 负责人.id } }, contacts: { create: { name: "联系人", phone: "13800001111" } } } });
      return (await prisma.project.create({ data: { name: "同名线索", customerId: c.id, ownerId: 负责人.id, creatorId: 负责人.id, phase: "线索" } })).id;
    };
    const mine = await 建线索(甲);
    await 建线索(乙);
    // 名字走关键词，号码走「手机号」筛选（项目列表的关键词不认号码）
    for (const sp of [{ keyword: "同名线索" }, { phone: "13800001111" }]) {
      const page = await 以(甲, () => LeadsPage({ searchParams: Promise.resolve(sp) }));
      const props = page.props as unknown as { 总数: number; 行: { id: string }[] };
      expect(props.总数).toBe(1);
      expect(props.行.map((r) => r.id)).toEqual([mine]);
    }
  });

  it("打开自己的客户：看得到来源线索", async () => {
    const id = await 建客户("甲的客户", 甲);
    await prisma.lead.create({ data: { id: "origin-mine", name: "自己的来源线索", customerId: id, ownerId: 甲.id } });
    expect((await 打开(id)).props.sourceLead).toMatchObject({ id: "origin-mine", name: "自己的来源线索" });
  });

  it("线索在自己名下、客户在同事名下：详情 NOT_FOUND，AI 查客户回未找到、不带线索名", async () => {
    const id = await 建客户("乙的客户", 乙);
    await prisma.lead.create({ data: { name: "挂在别人客户上的线索", customerId: id, ownerId: 甲.id } });
    await expect(打开(id)).rejects.toThrow("NOT_FOUND");
    const 回 = JSON.stringify(await AI查(id));
    expect(回).toContain("当前可访问范围内未找到");
    expect(回).not.toContain("挂在别人客户上的线索");
  });

  it("拿同事的客户编号、跟进编号读跟进历史：读不到内容", async () => {
    const mine = await 建客户("甲的客户", 甲);
    const peer = await 建客户("乙的客户", 乙);
    const f = await prisma.followUp.create({ data: { customerId: peer, ownerId: 乙.id, type: "PHONE", title: "同事的沟通标题", content: "同事的沟通内容", occurredAt: 那时 } });
    const 回们 = [
      await 以(甲, () => loadFollowHistory(peer)),
      await 以(甲, () => readFollowHistoryRow(peer, f.id)),
      await 以(甲, () => readFollowHistoryRow(mine, f.id)),
    ];
    expect(JSON.stringify(回们)).not.toContain("同事的沟通");
  });

  it("介绍来的客户在同事名下：删除预检拦下，提示不带那位客户的名字", async () => {
    const mine = await 建客户("甲的介绍人", 甲);
    await 建客户("乙名下被介绍的", 乙, { referrerCustomerId: mine });
    const r = await 以(甲, () => 客户删除预检([mine]));
    expect(r.ok).toBe(false);
    const 话 = r.ok ? "" : r.error;
    expect(话).toContain("甲的介绍人");
    expect(话).not.toContain("乙名下被介绍的");
  });

  it("按金额排序：同事的大金额客户不进列表、不把自己的挤掉", async () => {
    const mine = await 建客户("甲的小客户", 甲);
    const peer = await 建客户("乙的大客户", 乙);
    await prisma.contract.createMany({
      data: [
        { customerId: mine, amount: 1, signedAt: 那时 },
        { customerId: peer, amount: 999999, signedAt: 那时 },
      ],
    });
    const page = await 以(甲, () => CustomersPage({ searchParams: Promise.resolve({ sort: "amount-desc", scope: "all", pageSize: "1" }) }));
    const props = 找列表(page)!;
    expect(props.total).toBe(1);
    expect(props.rows.map((r) => r.id)).toEqual([mine]);
    // 页面默认「我负责的」另有一层收窄；不带任何条件直接排，限定本身也得挡住
    expect(await 以(甲, () => 金额排序ids({}, "amount-desc", DEFAULT_BUSINESS.currency))).toEqual([mine]);
  });
});

type 列表 = { total: number; rows: { id: string }[] };
/** 页面外面包着几层，往里找带 rows 的那个元素 */
function 找列表(el: unknown): 列表 | null {
  if (Array.isArray(el)) return el.map(找列表).find(Boolean) ?? null;
  const props = (el as { props?: Record<string, unknown> } | null)?.props;
  if (!props) return null;
  if (Array.isArray(props.rows)) return props as unknown as 列表;
  return 找列表(props.children);
}
