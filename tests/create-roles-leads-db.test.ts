/**
 * 1212A-71b：老线索表入口 saveLead（仅新建）、convertLead 也过「新建客户限角色」这一关（开着才判）。
 * 企业版锁定项目模式，这两个入口本来就整个拒（只用项目挡老入口）；新拦放在它前面，开着时先说角色这句，关着照旧说老入口那句，编辑不过这道拦。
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

const 老入口话 = "企业版用新线索（项目）建：请在「新建线索」里录";

describe("saveLead 仅新建", () => {
  it("开着：只勾销售管理新建被拒（说角色这句）、库里不多线索；编辑已有线索不过这道拦", async () => {
    const 旧 = await prisma.lead.create({ data: { name: "旧线索", phone: "13900010001", source: "其他", status: "待跟进", ownerId: 销管.id } });
    await 开(true);
    const r = await 以(销管, () => saveLead(线索("13900010002")));
    expect(r).toMatchObject({ ok: false, error: 角色不能新建话 });
    expect(await prisma.lead.count()).toBe(1);
    const 改 = await 以(销管, () => saveLead({ ...线索("13900010001"), id: 旧.id, name: "改了名" }));
    expect((改 as { error?: string }).error).not.toBe(角色不能新建话);
  });
  it("开着：销售不被这道拦（企业版只用项目，老入口本来就拒，说的是老入口那句）", async () => {
    await 开(true);
    const r = await 以(销售, () => saveLead(线索("13900010003")));
    expect((r as { error?: string }).error).toBe(老入口话);
    expect(await prisma.lead.count()).toBe(0);
  });
  it("关着：销售管理不被这道拦，行为同原来（老入口那句）", async () => {
    const r = await 以(销管, () => saveLead(线索("13900010004")));
    expect((r as { error?: string }).error).toBe(老入口话);
  });
});

describe("convertLead（线索转客户 = 新建客户）", () => {
  it("开着：只勾销售管理转化被拒、不多客户、线索没被转；销售不被这道拦", async () => {
    const l1 = await prisma.lead.create({ data: { name: "线索甲", phone: "13900020001", source: "其他", status: "待跟进", ownerId: 销管.id } });
    const l2 = await prisma.lead.create({ data: { name: "线索乙", phone: "13900020002", source: "其他", status: "待跟进", ownerId: 销售.id } });
    await 开(true);
    const r = await 以(销管, () => convertLead(l1.id));
    expect(r).toMatchObject({ ok: false, error: 角色不能新建话 });
    expect(await prisma.customer.count()).toBe(0);
    expect((await prisma.lead.findUniqueOrThrow({ where: { id: l1.id } })).customerId).toBeNull();
    expect(((await 以(销售, () => convertLead(l2.id))) as { error?: string }).error).toBe(老入口话);
  });
  it("关着：销售管理不被这道拦，行为同原来（老入口那句）", async () => {
    const l = await prisma.lead.create({ data: { name: "线索丙", phone: "13900020003", source: "其他", status: "待跟进", ownerId: 销管.id } });
    expect(((await 以(销管, () => convertLead(l.id))) as { error?: string }).error).toBe(老入口话);
  });
});
