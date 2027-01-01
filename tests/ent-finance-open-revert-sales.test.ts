/**
 * 财务打开脚本撤回以后销售照样推得动（T-1056）：撤回把本脚本开的键全部还原。脚本另起进程真跑；人和数据都是编的，时钟用固定的 T0。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`redirect:${u}`); }, useRouter: () => ({ push() {}, refresh() {} }), useSearchParams: () => new URLSearchParams(), usePathname: () => "/invoicing" }));
// 登录的人直接换掉 requireUser / getCurrentUser。不桩 next/headers：以谁的身份 之外的读写按「无请求」不限定，用例自己查库才看得到
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 指定人键 } from "@/lib/enterprise/finance-people-core";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 默认组织规则, type 组织规则 } from "@/lib/project-core/org-rules";
import { 改节点 } from "@/lib/project/db";
import { 财务步还差 } from "@/packs/finance/lib/finance-required-db";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 财务: 人, 客户: string;
const T0 = 1_900_000_000_000;
const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: bizRole === "admin" ? "财务" : "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 刷 = () => { invalidateSettingsCache(); 清能力缓存(); };
/** 清完要重新载入：开关是同步读进程缓存的，空缓存 = 全关 */
const 载 = async () => { 刷(); await 载入能力开关(); };
const 推进规则: 组织规则 = { ...默认组织规则, 节点推进: { 开: true, 必填: { 首款到账: ["回款"], 生产备货: ["备货状态"] }, 生效于: null, 范围: "全部" } };
const 建 = (补: Record<string, unknown>) => prisma.project.create({ data: { name: "编造项目甲", customerId: 客户, ownerId: 销售.id, creatorId: 销售.id, amount: 100000, currency: "CNY", contractAmount: 120000, contractCurrency: "CNY", ...补 } as never });
const 首款项目 = () => 建({ phase: "商机", node: "首款到账", signDate: new Date(T0) });
const 结清项目 = (补: Record<string, unknown> = {}) => 建({ phase: "订单", node: "尾款结算", balanceSettled: true, acceptancePassed: true, settleStatus: "待确认", settleAmount: 120000, settleCurrency: "CNY", ...补 });
const 记回款 = (projectId: string) => prisma.entProjectPayment.create({ data: { projectId, paidAt: new Date(T0), currency: "CNY", amount: 120000, userId: 销售.id } });
const 推首款 = (id: string) => 以(销售, () => 改节点(销售, id, { phase: "订单", node: "生产备货", result: null }));

const 临时 = mkdtempSync(path.join(tmpdir(), "T-1056-s-"));
const 备份 = path.join(临时, "bk.db");
writeFileSync(备份, "x");
const 脚 = (...参: string[]) => {
  const r = spawnSync("node_modules/.bin/tsx", ["scripts/finance-open-switches.ts", process.env.DATABASE_URL!.replace(/^file:/, ""), ...参, "--write", "--已备份", 备份, "--依据", "E-测试", "--批准人", "测试批准人"], { encoding: "utf8" });
  刷(); return { 码: r.status, 出: r.stdout + r.stderr };
};
const 打开 = async () => { const r = 脚(); expect(r.码, r.出).toBe(0); await 载(); };
const 撤回 = async () => { const r = 脚("--revert"); expect(r.码, r.出).toBe(0); await 载(); };
const 结清差 = async (id: string) => { await 载(); return 财务步还差(prisma, 推进规则, (await prisma.project.findUniqueOrThrow({ where: { id } })) as never, { 往前: false, 点交付结清: true }); };

beforeEach(async () => {
  await resetDb(); 刷();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director"); 销售 = await 造人("s1", "测试销售甲", "SALES", "sales"); 财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  await setSetting("orgRules", 推进规则);
  // 没设过的默认值是提醒、一律不能低于（E-1631）；本文件的底子明确存成另一种
  await setSetting(指定人键, { 财务: [财务.id] });
  await 写能力开关("finance-mgmt", true);
  客户 = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售.id } })).id;
  await 载(); 忘掉企业版范围();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.restoreAllMocks(); vi.unstubAllEnvs(); 刷(); });
afterAll(async () => { rmSync(临时, { recursive: true, force: true }); await resetDb(); await prisma.$disconnect(); });

describe("撤回以后", () => {
  it("首款到账、有没确认的老回款：打开前推得动，打开着推得动，撤回后也推得动", async () => {
    const [甲, 乙, 丙] = [await 首款项目(), await 首款项目(), await 首款项目()];
    for (const p of [甲, 乙, 丙]) await 记回款(p.id);
    expect((await 推首款(甲.id)).ok, "打开前").toBe(true);
    await 打开();
    expect((await 推首款(乙.id)).ok, "打开着").toBe(true);
    await prisma.entShipment.deleteMany();
    await 撤回();
    expect((await 推首款(丙.id)).ok, "撤回后").toBe(true);
  });
  it("平台单已点按实际到账结清：打开着能点交付结清，撤回后也能", async () => {
    await 打开();
    const p = await 结清项目({ settleStatus: "已确认" });
    await prisma.entProjectFinance.create({ data: { projectId: p.id, platformOrder: true, orderAmount: 120000, orderCurrency: "CNY", actualSettledAt: new Date(T0) } });
    expect(await 结清差(p.id), "打开着").toBeNull();
    await 撤回();
    expect(await 结清差(p.id)).toBeNull();
  });
});
