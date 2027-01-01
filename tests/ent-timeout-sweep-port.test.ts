/**
 * 超时回收的登记口（T-1798）：统一公海经 project-core/timeout-sweep-port 调回收。没登记时公海照样出行、打日志、不收项目；
 * 办事流程层一加载就登记上，同一批数据会收。本文件的静态引用里不能带 lib/flows/timeout-reclaim。
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 默认组织规则 } from "@/lib/project-core/org-rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 无负责人占位Id } from "@/lib/no-owner-db";
import { 读公海页 } from "@/lib/enterprise/unified-pool-db";

const 基 = new Date(1_700_020_000_000); // 注入的固定时钟
const 二十四天前 = new Date(基.getTime() - 24 * 86_400_000);

afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.restoreAllMocks(); invalidateSettingsCache(); 忘掉企业版范围(); });

describe("超时回收登记口", () => {
  it("没登记：统一公海照样出行、日志里有「超时回收没接上」、没有项目被收；登记上后同一批数据会收", async () => {
    await resetDb();
    invalidateSettingsCache();
    忘掉企业版范围();
    vi.stubEnv("CRM_ENTERPRISE", "1");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(基);
    const u = await prisma.user.create({ data: { email: "dir@x", name: "编造总监", title: "", role: "ADMIN", password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole: "director" } });
    const me = { id: u.id, name: u.name, role: u.role };
    await setSetting("business", { projectMode: true });
    await setSetting("orgRules", { ...默认组织规则, 超时回收: { 开: true, 起算日: null, 节点天数: { 潜客培育: 3 } } });
    const 公海客户 = await prisma.customer.create({ data: { name: "编造公海户", phone: "13800000001", salesOwnerId: await 无负责人占位Id(prisma) } });
    await prisma.customerPool.create({ data: { customerId: 公海客户.id, reason: "手动" } });
    const 客户 = await prisma.customer.create({ data: { name: "编造在手户", phone: "13800000002", salesOwnerId: u.id } });
    const 项目 = await prisma.project.create({ data: { name: "编造项目", customerId: 客户.id, ownerId: u.id, creatorId: u.id, createdAt: 二十四天前 } });
    invalidateSettingsCache();
    const 打过: string[] = [];
    vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => { 打过.push(a.map(String).join(" ")); });
    const 开 = () => 以谁的身份(u.id, () => 读公海页(me, {} as never, 1, 50));
    const 收了 = async () => (await prisma.project.findUniqueOrThrow({ where: { id: 项目.id } })).pooledAt !== null;

    delete (globalThis as { __timeoutSweep?: unknown }).__timeoutSweep;
    const 页 = await 开();
    expect(页.行.length).toBeGreaterThanOrEqual(1);
    expect(打过.join("\n")).toContain("超时回收没接上");
    expect(await 收了()).toBe(false);

    await import("@/lib/flows/timeout-reclaim");
    忘掉企业版范围();
    await 开();
    expect(await 收了()).toBe(true);
  });
});
