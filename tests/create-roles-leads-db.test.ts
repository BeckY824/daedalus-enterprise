/**
 * 1212A-71b：老线索表入口 saveLead（仅新建）、convertLead 也过「新建客户限角色」这一关（开着才判）。
 * 企业版只用项目时这两个入口本来就整个拒（只用项目挡老入口），这里用项目模式关着的组织钉住：拦在写库之前，编辑不拦，关着照旧。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { convertLead, saveLead } from "@/app/(app)/leads/actions";
import { 设新建限角色 } from "@/app/(app)/settings/create-roles-actions";
import { 角色不能新建话 } from "@/lib/enterprise/permissions";

afterAll(() => prisma.$disconnect());
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 系统管理员: 人, 销管: 人, 销售: 人;
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: key, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); invalidateSettingsCache(); return 以谁的身份(u.id, fn); };
const 线索 = (号: string) => ({ name: "编的线索", phone: 号, contact: "编的联系人", source: "官网注册", status: "待跟进" });
const 开 = async (on: boolean) => { expect(await 以(系统管理员, () => 设新建限角色(on))).toEqual({ ok: true }); };

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  系统管理员 = await 造人("sysadm", "ADMIN", "director");
  销管 = await 造人("mgr", "MANAGER", "sales_mgr");
  销售 = await 造人("sales", "SALES", "sales");
});

describe("saveLead 仅新建", () => {
  it("开着：只勾销售管理新建被拒、库里不多线索；销售能建；编辑已有线索不拦", async () => {
    const 旧 = await prisma.lead.create({ data: { name: "旧线索", phone: "13900010001", source: "其他", status: "待跟进", ownerId: 销管.id } });
    await 开(true);
    const r = await 以(销管, () => saveLead(线索("13900010002")));
    expect(r).toMatchObject({ ok: false, error: 角色不能新建话 });
    expect(await prisma.lead.count()).toBe(1);
    const 改 = await 以(销管, () => saveLead({ ...线索("13900010001"), id: 旧.id, name: "改了名" }));
    expect((改 as { ok?: boolean }).ok, JSON.stringify(改)).toBe(true);
    const 建 = await 以(销售, () => saveLead(线索("13900010003")));
    expect((建 as { ok?: boolean }).ok, JSON.stringify(建)).toBe(true);
    expect(await prisma.lead.count()).toBe(2);
  });
  it("关着：销售管理照旧能建", async () => {
    const r = await 以(销管, () => saveLead(线索("13900010004")));
    expect((r as { ok?: boolean }).ok, JSON.stringify(r)).toBe(true);
  });
});

describe("convertLead（线索转客户 = 新建客户）", () => {
  it("开着：只勾销售管理转化被拒、不多客户、线索没被转；销售能转", async () => {
    const l1 = await prisma.lead.create({ data: { name: "线索甲", phone: "13900020001", source: "其他", status: "待跟进", ownerId: 销管.id } });
    const l2 = await prisma.lead.create({ data: { name: "线索乙", phone: "13900020002", source: "其他", status: "待跟进", ownerId: 销售.id } });
    await 开(true);
    const r = await 以(销管, () => convertLead(l1.id));
    expect(r).toMatchObject({ ok: false, error: 角色不能新建话 });
    expect(await prisma.customer.count()).toBe(0);
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: l1.id } })).customerId).toBeNull();
    const ok = await 以(销售, () => convertLead(l2.id));
    expect((ok as { ok?: boolean }).ok, JSON.stringify(ok)).toBe(true);
    expect(await prisma.customer.count()).toBe(1);
  });
  it("关着：销售管理照旧能转", async () => {
    const l = await prisma.lead.create({ data: { name: "线索丙", phone: "13900020003", source: "其他", status: "待跟进", ownerId: 销管.id } });
    const r = await 以(销管, () => convertLead(l.id));
    expect((r as { ok?: boolean }).ok, JSON.stringify(r)).toBe(true);
  });
});
