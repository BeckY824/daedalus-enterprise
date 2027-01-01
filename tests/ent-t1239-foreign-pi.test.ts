/**
 * 外贸单据以 PI 为准（T-1239，E-1652）：结清不查开票（意向选「要票」照查；只提醒、拦两种设置一样）、不出发票识别、开票卡的说明、合同附件收 xlsx。内容全是编造，时刻固定注入。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`redirect:${u}`); }, useRouter: () => ({ push() {}, refresh() {} }), useSearchParams: () => new URLSearchParams(), usePathname: () => "/projects" }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键, 权限组织 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 默认组织规则, type 组织规则 } from "@/lib/project-core/org-rules";
import { 改节点 } from "@/lib/project/db";
import { 看板推进预检 } from "@/app/(app)/projects/actions";
import { 设两道拦, 设低价办法 } from "@/packs/finance/lib/board/settings";
import { 财务步还差 } from "@/packs/finance/lib/finance-required-db";
import { 读开票卡 } from "@/packs/finance/lib/board/invoice-ask-db";
import { 读财务挂载 } from "@/packs/finance/ui/projects/id/finance/load";
import InvoiceAskCard from "@/packs/finance/ui/projects/id/finance/InvoiceAskCard";
import { 凭证卡数据of } from "@/packs/finance/lib/proof-card-db";
import { 处理发票识别 } from "@/packs/finance/lib/invoice-ocr/handle";
import { POST as 识别 } from "@/app/api/invoice/ocr/route";
import { GET as 列, POST as 传 } from "@/app/api/attachments/route";
import { GET as 取 } from "@/app/api/attachments/[id]/route";
import type { SessionUser } from "@/lib/auth";

type 人 = { id: string; name: string; email: string; role: string };
let 销售: 人, 外销: 人, 财务: 人, 客户: string;
const T0 = 1_900_000_000_000;
const 造人 = async (key: string, name: string, role: string, bizRole: string, line?: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(line ? { line } : {}) } });
  return { id: u.id, name, email: `${key}@x`, role };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 刷 = () => { invalidateSettingsCache(); 清能力缓存(); };
const 开 = async (板块: boolean) => { for (const k of ["finance-mgmt", "finance-proof", "invoice-by-amount", "invoice-ocr"] as const) await 写能力开关(k, true); await 写能力开关("finance-board", 板块); 刷(); await 载入能力开关(); };
const 设 = async (拦法: "照旧拦" | "提醒") => { await 设两道拦("交付结清", 拦法); 刷(); await 载入能力开关(); };
const 推进规则: 组织规则 = { ...默认组织规则, 节点推进: { 开: true, 必填: {}, 生效于: null, 范围: "全部" } };
/** 结算已确认、回款已确认收齐、一张发票没有：结清只可能差「已开票」 */
const 项目 = async (bizLine: string | null, 主: 人, 意向?: string) => {
  const p = await prisma.project.create({ data: { name: "编造项目甲", customerId: 客户, ownerId: 主.id, creatorId: 主.id, bizLine, amount: 1000, currency: "CNY", contractAmount: 1000, contractCurrency: "CNY", phase: "订单", node: "尾款结算", balanceSettled: true, acceptancePassed: true, settleStatus: "已确认", settleAmount: 1000, settleCurrency: "CNY" } });
  await prisma.entProjectPayment.create({ data: { projectId: p.id, paidAt: new Date(T0), currency: "CNY", amount: 1000, userId: 主.id, confirmedAt: new Date(T0), confirmedById: 财务.id } });
  if (意向) await prisma.entProjectFinance.create({ data: { projectId: p.id, invoiceWish: 意向 } });
  return p;
};
const 缺 = async (p: Awaited<ReturnType<typeof 项目>>) => (await 财务步还差(prisma, 推进规则, p, { 往前: false, 点交付结清: true }))?.缺 ?? [];

beforeEach(async () => {
  await resetDb(); 刷();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales", "内贸"); 外销 = await 造人("s2", "测试销售乙", "SALES", "sales", "外贸"); 财务 = await 造人("fin", "测试财务甲", "ADMIN", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  await setSetting("orgRules", 推进规则);
  await 设两道拦("首款到账", "照旧拦"); await 设两道拦("交付结清", "照旧拦"); await 设低价办法("附同意可继续");
  客户 = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售.id } })).id;
  刷(); 忘掉企业版范围();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.restoreAllMocks(); vi.unstubAllEnvs(); 刷(); });
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

const 线们 = [["内贸", "内贸", () => 销售, false], ["外贸", "外贸", () => 销售, true], ["没填线、负责人外贸", null, () => 外销, true], ["没填线、负责人内贸", null, () => 销售, false], ["填了内贸、负责人外贸", "内贸", () => 外销, false]] as const;

describe.each([true, false])("结清查不查开票：财务板块 %s", (板块) => {
  it.each(线们)("%s × 要票 / 不要票 / 还没定 / 没标", async (_名, bizLine, 主, 外贸) => {
    await 开(板块);
    for (const 意向 of ["要票", "不要票", "还没定", undefined]) {
      // 板块关着意向选不了、新表不读：内贸照查，外贸照免
      const 免 = 板块 ? 意向 === "不要票" || (外贸 && 意向 !== "要票") : 外贸;
      expect(await 缺(await 项目(bizLine, 主(), 意向)), String(意向)).toEqual(免 ? [] : ["已开票"]);
    }
  });
});

it("外贸单结算没确认、回款没收齐照旧查", async () => {
  for (const 板块 of [true, false]) {
    await 开(板块);
    const p = await 项目("外贸", 销售);
    await prisma.entProjectPayment.deleteMany({ where: { projectId: p.id } });
    const q = await prisma.project.update({ where: { id: p.id }, data: { settleStatus: "待确认" } });
    expect(await 缺(q)).toEqual(["结算财务确认", "回款收齐"]);
  }
});

const 去 = { phase: "订单", node: "尾款结算", result: "交付结清" } as const;

describe.each([true, false])("入口：财务板块 %s", (板块) => {
  it("设成拦：看板拖、点结清，内贸拦、外贸过", async () => {
    await 开(板块);
    const 内 = await 项目("内贸", 销售), 外 = await 项目("外贸", 销售);
    expect(JSON.stringify(await 以(销售, () => 看板推进预检(内.id, 去 as never)))).toContain("已开票");
    expect(JSON.stringify(await 以(销售, () => 看板推进预检(外.id, 去 as never)))).not.toContain("已开票");
    expect(await 以(销售, () => 改节点(销售, 内.id, 去))).toMatchObject({ ok: false });
    expect(await 以(销售, () => 改节点(销售, 外.id, 去))).toMatchObject({ ok: true });
  });

});

describe("入口：只提醒（默认设置；财务板块开着才有这一档，关着一律拦）", () => {
  it("内贸提醒里有「已开票」，外贸单看板、点结清、给财务的通知都没有这句", async () => {
    await 开(true); await 设("提醒");
    const 内 = await 项目("内贸", 销售), 外 = await 项目("外贸", 销售);
    const 通知 = async (id: string) => JSON.stringify(await prisma.entNotice.findMany({ where: { link: { startsWith: `/projects/${id}` } }, select: { title: true } }));
    expect(JSON.stringify(await 以(销售, () => 看板推进预检(内.id, 去 as never)))).toContain("已开票");
    expect(JSON.stringify(await 以(销售, () => 看板推进预检(外.id, 去 as never)))).not.toContain("已开票");
    expect(await 以(销售, () => 改节点(销售, 内.id, 去))).toMatchObject({ ok: true });
    const 外回 = await 以(销售, () => 改节点(销售, 外.id, 去));
    expect(外回).toMatchObject({ ok: true });
    expect(JSON.stringify(外回)).not.toContain("已开票");
    expect(await 通知(内.id)).toContain("已开票");
    expect(await 通知(外.id)).not.toContain("已开票");
  });
});

it.each(["照旧拦", "提醒"] as const)("项目页黄条（%s）和开票卡：外贸不催开票、没选意向时写一句、库里不改值", async (拦法) => {
  await 开(true); await 设(拦法);
  const 挂 = async (id: string) => { const p = (await prisma.project.findUnique({ where: { id } }))!; return 以(销售, async () => 读财务挂载({ me: 销售 as unknown as SessionUser, 规则: 推进规则, org: await 权限组织(), p })); };
  const 句 = "外贸以 PI 为准，结清不查开票；要开票就选要票";
  for (const [线, 意向, 出句] of [["外贸", undefined, true], ["外贸", "要票", false], ["内贸", undefined, false]] as const) {
    const p = await 项目(线, 销售, 意向);
    const 卡 = (await 以(销售, () => 读开票卡(销售, p.id)))!;
    expect(renderToStaticMarkup(createElement(InvoiceAskCard, { projectId: p.id, 数据: 卡 })).includes(句)).toBe(出句);
    expect((await prisma.entProjectFinance.findUnique({ where: { projectId: p.id } }))?.invoiceWish ?? null).toBe(意向 ?? null);
    expect(JSON.stringify(await 挂(p.id)).includes('"已开票"')).toBe(!(线 === "外贸" && !意向));
  }
});

it("发票识别：外贸项目发票卡不给入口、接口回话；内贸照旧", async () => {
  await 开(true);
  const 内 = await 项目("内贸", 销售), 外 = await 项目(null, 外销);
  const 卡 = async (p: typeof 内) => 以(财务, async () => 凭证卡数据of(财务, await 权限组织(), p));
  expect((await 卡(内))?.发票卡.识别开).toBe(true);
  expect(await 卡(外)).toMatchObject({ 发票卡: { 识别开: false, 能写: true } });
  const 打 = (id: string) => 以(财务, () => 识别(new Request(`http://x/api/invoice/ocr?projectId=${id}`, { method: "POST", body: new Uint8Array([1, 2, 3]) })));
  const 外回 = await 打(外.id);
  expect([外回.status, (await 外回.json()).error]).toEqual([422, "外贸以 PI 为准，请手填"]);
  expect((await 打(内.id)).status).toBe(415);
  // 没带项目号 = 和以前一样
  expect((await 处理发票识别(new Request("http://x/api", { method: "POST", body: new Uint8Array([1]) }), { 开着: () => true, 认人: async () => ({ id: "u" }), 能录: async () => true, 记一次: () => true, 外贸: async () => true, 识别依赖: { 认图: async () => [] }, 是太忙: () => false })).status).toBe(415);
});

it("合同附件格传一份 .xlsx（编造内容）能传、能下载", async () => {
  await 开(true);
  const p = await 项目("外贸", 销售);
  const 体 = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4]);
  const 型 = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  const 回 = await 以(销售, () => 传(new Request(`http://x/api/attachments?projectId=${p.id}&tag=合同&name=${encodeURIComponent("编造PI.xlsx")}`, { method: "POST", headers: { "Content-Type": 型 }, body: 体 })));
  expect(回.status).toBe(200);
  const 表 = JSON.stringify(await (await 以(销售, () => 列(new Request(`http://x/api/attachments?projectId=${p.id}&tag=合同`)))).json());
  expect(表).toContain("编造PI.xlsx");
  const a = (await prisma.attachment.findFirst({ where: { projectId: p.id } }))!;
  const 下 = await 以(销售, () => 取(new Request(`http://x/api/attachments/${a.id}`), { params: Promise.resolve({ id: a.id }) }));
  expect(下.status).toBe(200);
  expect(new Uint8Array(await 下.arrayBuffer())).toEqual(体);
});
