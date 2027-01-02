/**
 * 岗位账号（T-1056）逐个入口真打一遍：客户、项目、金额一样拿不到，只有发货待办能进。认人走真的会话票，不 mock lib/auth。
 * 对照：有别的业务角色的人进了财务 / 生产 / 发运名单，看得到的数一个不少。人和数据都是编的。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const 罐 = vi.hoisted(() => ({ 票: undefined as string | undefined }));
const 假头 = vi.hoisted(() => () => ({
  cookies: async () => ({ get: (n: string) => (n === "crm_session" && 罐.票 ? { value: 罐.票 } : undefined), getAll: () => [], has: () => false, set: () => {}, delete: () => {} }),
  headers: async () => new Headers(),
}));
vi.mock("next/headers", 假头);
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
// 页面整页渲染：路由钩子给个空的，redirect / notFound 照真的（进不进得去靠它们）
vi.mock("next/navigation", async (原) => ({ ...(await 原<typeof import("next/navigation")>()), useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }), usePathname: () => "/shipping", useSearchParams: () => new URLSearchParams() }));

import { SignJWT } from "jose";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { readSecret } from "@/lib/secret";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/biz-core/visibility";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 指定人键 } from "@/lib/biz-core/finance-people-core";
import { 看得到的客户数, 看得到的公海数 } from "@/lib/biz-core/scope-sql";
import { 读公海页 } from "@/lib/enterprise/unified-pool-db";

type 人 = { id: string; name: string; role: string };
let 管: 人, 岗: 人, 客户号: string, 项目号: string;
const 造 = async (key: string, bizRole: string, line: string | null = null, role = "SALES"): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, name: u.name, role };
};
/** 签发时刻写死：只和改密时刻比，账号没改过密码 */
const 签发时刻 = 1_900_000_000_000;
const 登录 = async (u: 人) => { 罐.票 = await new SignJWT({ sub: u.id, ims: 签发时刻 }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("1h").sign(new TextEncoder().encode(readSecret())); };
const 清 = () => { invalidateSettingsCache(); 忘掉企业版范围(); };
const 名单 = async (v: object) => { await setSetting(指定人键, v); 清(); };
/** 页面、动作被拦时抛的跳转去处；没被拦返回「放行」 */
const 去处 = async (做: () => Promise<unknown>): Promise<string> => {
  try { await 做(); return "放行"; } catch (e) {
    const d = String((e as { digest?: string }).digest);
    if (!d.startsWith("NEXT_REDIRECT")) throw e;
    return d.split(";")[2];
  }
};
const 空参 = <T>(v: T) => Promise.resolve(v);

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造("dir", "director"); 岗 = await 造("mfg", "");
  const c = await prisma.customer.create({ data: { name: "编的公海客户", phone: "13800000001", salesOwnerId: 管.id } });
  await prisma.customerPool.create({ data: { customerId: c.id, userId: 管.id } });
  const p = await prisma.project.create({ data: { name: "编的项目", customerId: c.id, ownerId: 管.id, creatorId: 管.id } });
  客户号 = c.id; 项目号 = p.id;
  await 名单({ 生产: [岗.id] });
  await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", true); 清();
});
afterEach(() => { 罐.票 = undefined; vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

type 页 = (p: unknown) => Promise<unknown>;
const 页面们: [string, () => Promise<unknown>, () => object][] = [
  ["客户列表", () => import("@/app/(app)/customers/page"), () => ({ searchParams: 空参({}) })],
  ["客户详情（通知链接直开）", () => import("@/app/(app)/customers/[id]/page"), () => ({ params: 空参({ id: 客户号 }), searchParams: 空参({}) })],
  ["公海", () => import("@/app/(app)/pool/page"), () => ({ searchParams: 空参({}) })],
  ["线索", () => import("@/app/(app)/leads/page"), () => ({ searchParams: 空参({}) })],
  ["项目列表", () => import("@/app/(app)/projects/page"), () => ({ searchParams: 空参({}) })],
  ["项目详情（通知链接直开）", () => import("@/app/(app)/projects/[id]/page"), () => ({ params: 空参({ id: 项目号 }), searchParams: 空参({}) })],
  ["联系人", () => import("@/app/(app)/contacts/page"), () => ({ searchParams: 空参({}) })],
  ["首页（X³ 对话）", () => import("@/app/(app)/dashboard/page"), () => ({ searchParams: 空参({}) })],
  ["数据报表", () => import("@/app/(app)/overview/page"), () => ({ searchParams: 空参({}) })],
  ["开票回款", () => import("@/app/(app)/invoicing/page"), () => ({ searchParams: 空参({}) })],
];

describe("岗位账号逐个入口", () => {
  it.each(页面们)("页面 %s：跳发货待办", async (_名, 载, 参) => {
    await 登录(岗);
    const 页面 = ((await 载()) as { default: 页 }).default;
    expect(await 去处(() => 页面(参()))).toBe("/shipping");
  });
  it("只有发货待办进得去", async () => {
    await 登录(岗);
    const { default: 页面 } = await import("@/app/(app)/shipping/page");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const 出 = renderToStaticMarkup(await 页面());
    expect(出).toContain("发货待办");
    expect(出).not.toContain("编的");
  });
  it("搜索、导出：动作直接调也跳走", async () => {
    await 登录(岗);
    const { 全局搜索 } = await import("@/actions/global-search");
    const { 导出客户, 开始完整导出 } = await import("@/app/(app)/customers/export-action");
    const { 导出核对表Action } = await import("@/packs/finance/ui/invoicing/actions");
    for (const 做 of [() => 全局搜索("编的"), () => 导出客户({}), () => 开始完整导出({}), () => 导出核对表Action()]) expect(await 去处(做)).toBe("/shipping");
  });
  it("附件下载和接口直开：一律 401", async () => {
    await 登录(岗);
    const 请 = (u: string, body?: string) => new NextRequest(`http://localhost${u}`, body === undefined ? undefined : { method: "POST", body, headers: { "content-type": "application/json" } });
    type 调 = (q: unknown, c: unknown) => Promise<Response>;
    const 打 = async (f: unknown, u: string, body?: string) => (await (f as 调)(请(u, body), { params: 空参({ id: "x" }) })).status;
    expect({
      附件下载: await 打((await import("@/app/api/attachments/[id]/route")).GET, "/api/attachments/x"),
      附件列表: await 打((await import("@/app/api/attachments/route")).GET, `/api/attachments?projectId=${项目号}`),
      凭证上传: await 打((await import("@/app/api/proof-attachments/route")).POST, "/api/proof-attachments", "{}"),
      客户名单: await 打((await import("@/app/api/roster/customers/route")).GET, "/api/roster/customers"),
      项目名单: await 打((await import("@/app/api/roster/projects/route")).GET, "/api/roster/projects"),
      前后客户: await 打((await import("@/app/api/customers/adjacent/route")).GET, `/api/customers/adjacent?id=${客户号}`),
      合同变更: await 打((await import("@/app/api/finance/contract-change/route")).POST, "/api/finance/contract-change", "{}"),
      同意低价: await 打((await import("@/app/api/finance/price-agree/route")).POST, "/api/finance/price-agree", "{}"),
      对账导入: await 打((await import("@/app/api/invoicing/recon/route")).POST, "/api/invoicing/recon", "{}"),
    }).toEqual({ 附件下载: 401, 附件列表: 401, 凭证上传: 401, 客户名单: 401, 项目名单: 401, 前后客户: 401, 合同变更: 401, 同意低价: 401, 对账导入: 401 });
  });
  it("X³ 问答接口：只回登录失效，不带客户和项目", async () => {
    await 登录(岗);
    const { POST } = await import("@/app/api/ai/stream/route");
    const r = await POST(new Request("http://localhost/api/ai/stream", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mode: "agent", question: "编的公海客户的项目金额是多少" }) }));
    const 文 = await r.text();
    expect(文).toContain("登录已失效");
    expect(文).not.toContain("编的项目");
  });
});

describe("有业务角色的人进了名单：看得到的一个不少", () => {
  it("销售、销售管理、渠道运营、市场管理、老板、系统管理员，加名单前后差 0", async () => {
    const 人们 = {
      销售: await 造("s", "sales", "内贸"), 销售管理: await 造("sm", "sales_mgr", "内贸", "MANAGER"), 渠道运营: await 造("ch", "channel_ops", "内贸"),
      市场管理: await 造("mk", "marketing_mgr", "内贸"), 老板: await 造("boss", "director", "内贸", "ADMIN"), 系统管理员: 管,
    };
    for (const [i, u] of Object.values(人们).entries()) {
      const c = await prisma.customer.create({ data: { name: `编的在手客户${i}`, phone: `1380000010${i}`, salesOwnerId: u.id } });
      await prisma.project.create({ data: { name: `编的在手项目${i}`, customerId: c.id, ownerId: u.id, creatorId: u.id } });
    }
    const 数 = () => Promise.all(Object.entries(人们).map(async ([角, u]) => [角, await 以谁的身份(u.id, async () => ({
      客户: await 看得到的客户数(), 项目: await prisma.project.count(), 公海: await 看得到的公海数(), 公海页: (await 读公海页(u, {}, 1, 20)).总数,
    }))] as const));
    await 名单({});
    const 前 = await 数();
    // 每个角色至少看得到自己在手的那一位和公海那一位，免得 0 对 0 也算过
    for (const [角, n] of 前) expect([角, n.客户 >= 1, n.公海]).toEqual([角, true, 1]);
    const 全员 = Object.values(人们).map((u) => u.id);
    await 名单({ 财务: 全员, 生产: [...全员, 岗.id], 发运: 全员 });
    expect(await 数()).toEqual(前);
    for (const u of Object.values(人们)) { await 登录(u); expect(await 去处(async () => (await import("@/lib/auth")).requireUser())).toBe("放行"); }
  });
});
