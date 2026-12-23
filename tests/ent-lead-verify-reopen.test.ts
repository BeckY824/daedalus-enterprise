/** T-0885：线索判无效结束后「改回进程」，验证结果回到终止前那一刻，不停在「无效线索」。不依赖真实今天 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
const 关口 = vi.hoisted(() => ({ 开: null as boolean | null, 视图: false }));
vi.mock("@/lib/enterprise/reply-overdue", async (原) => { const m = await 原<typeof import("@/lib/enterprise/reply-overdue")>(); return { ...m, 超时自动转开着: async () => 关口.开 ?? m.超时自动转开着() }; });
vi.mock("@/lib/enterprise/view-as", async (原) => { const m = await 原<typeof import("@/lib/enterprise/view-as")>(); return { ...m, 视图中跳过: async () => 关口.视图 || m.视图中跳过() }; });
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 改节点 } from "@/lib/project/db";
import { 销售初判, 市场复核, 读线索验证 } from "@/lib/project/lead-verify";
import { 验证时限扫一遍 } from "@/lib/project/lead-verify-timeout";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 终止项目进程, 改项目节点 } from "@/app/(app)/projects/actions";

type 人 = { id: string; role: string };

describe("线索终止后改回进程，验证结果回到终止前", () => {
  let 老板: 人, 总管: 人, 市场: 人, 市管: 人, 乙: 人, 丙: 人, 销售建: 人;
  let 客户: string;

  async function 建人(email: string, role = "SALES") {
    const u = await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } });
    return { id: u.id, role };
  }
  const 项目 = async (补: Record<string, unknown> = {}) =>
    (await prisma.project.create({ data: { name: "一号项目", customerId: 客户, ownerId: 乙.id, creatorId: 市场.id, phase: "线索", node: "潜客培育", ...补 } })).id;
  const 现 = (id: string) => prisma.project.findUniqueOrThrow({ where: { id } });
  const 状态 = (id: string) => prisma.entLeadVerify.findUnique({ where: { projectId: id } });
  const 痕 = (id: string) => prisma.entLeadVerifyLog.findMany({ where: { projectId: id }, orderBy: { at: "asc" } });
  const 判无效 = (id: string, 谁: 人 = 乙) => 销售初判(谁, id, "无效", { invalidReason: "联系方式无效", verifyNote: "打了三次" });
  const 当 = (谁: 人) => { mocks.user = { ...mocks.user, id: 谁.id, role: 谁.role }; };

  beforeEach(async () => {
    await resetDb();
    invalidateSettingsCache();
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await setSetting("business", { projectMode: true });
    invalidateSettingsCache();
    老板 = await 建人("boss", "ADMIN");
    总管 = await 建人("director");
    市场 = await 建人("mkt");
    市管 = await 建人("mktmgr");
    乙 = await 建人("yi");
    丙 = await 建人("bing");
    销售建 = await 建人("salescreator");
    await prisma.entMember.createMany({
      data: [
        { userId: 老板.id, bizRole: "director" },
        { userId: 总管.id, bizRole: "director" },
        { userId: 市管.id, bizRole: "marketing_mgr" },
        { userId: 市场.id, bizRole: "channel_ops", managerId: 市管.id },
        { userId: 乙.id, bizRole: "sales" },
        { userId: 丙.id, bizRole: "sales" },
        { userId: 销售建.id, bizRole: "sales" },
      ],
    });
    客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "", salesOwnerId: 乙.id, contacts: { create: { name: "甲联系人", phone: "13900001234", isPrimary: true } } } })).id;
  });
  afterEach(() => { 关口.开 = null; 关口.视图 = false; vi.unstubAllEnvs(); invalidateSettingsCache(); });

  const 改回 = async (id: string, node = "潜客培育") => { 当(乙); return 改项目节点(id, { phase: "线索", node, result: null }); };
  const 终止 = async (id: string) => { 当(乙); return 终止项目进程(id, { 无效原因: "联系方式无效" }); };

  it("没验证过的：终止再改回 = 暂未验证；痕留着；再终止再改回还是一样", async () => {
    const id = await 项目({ creatorId: 销售建.id });
    for (let i = 1; i <= 2; i++) {
      expect((await 终止(id)).ok).toBe(true);
      expect(await 状态(id)).toMatchObject({ verdict: "无效线索", finalResult: "无效线索" });
      expect((await 改回(id)).ok).toBe(true);
      expect(await 现(id)).toMatchObject({ node: "潜客培育", result: null });
      expect(await 状态(id)).toMatchObject({ verdict: "暂未判定", finalResult: null, pending: null, invalidReason: null, verifiedById: null });
      expect((await 读线索验证(乙, await 现(id)))?.叫法).toBe("暂未验证");
      expect(await 痕(id)).toHaveLength(i);
    }
  });

  it("终止前判过有效的：改回后仍是有效线索，判的人和时间是原来那次", async () => {
    const id = await 项目({ creatorId: 销售建.id });
    const 时 = new Date(1_000_000);
    await prisma.entLeadVerifyLog.create({ data: { projectId: id, step: "销售初判", verdict: "有效", note: "聊过", userId: 丙.id, at: 时 } });
    await prisma.entLeadVerify.create({ data: { projectId: id, verdict: "有效线索", finalResult: "有效线索", verifiedById: 丙.id, verifiedAt: 时, verifyNote: "聊过" } });
    expect((await 终止(id)).ok).toBe(true);
    expect((await 改回(id)).ok).toBe(true);
    expect(await 状态(id)).toMatchObject({ verdict: "有效线索", finalResult: "有效线索", invalidReason: null, verifiedById: 丙.id, verifiedAt: 时, verifyNote: "聊过" });
  });

  it("终止期间又有人判过的：以后判的为准，不动", async () => {
    const id = await 项目({ creatorId: 销售建.id });
    await 终止(id);
    await prisma.entLeadVerifyLog.create({ data: { projectId: id, step: "项目合并", verdict: "无效", userId: 老板.id } });
    expect((await 改回(id)).ok).toBe(true);
    expect(await 状态(id)).toMatchObject({ verdict: "无效线索", finalResult: "无效线索" });
  });

  it("市场复核判死是终局：改不回，验证结果不动", async () => {
    const id = await 项目();
    await 判无效(id);
    expect((await 市场复核(市管, id, false)).ok).toBe(true);
    expect((await 改节点(老板, id, { phase: "线索", node: "潜客培育", result: null })).ok).toBe(false);
    expect(await 状态(id)).toMatchObject({ verdict: "无效线索", finalResult: "无效线索" });
  });

  it("终止前选过「还需培育」：没写说明的，备注不带计划内容；写了说明的还原说明", async () => {
    for (const verifyNote of ["", "聊过一次"]) {
      const id = await 项目({ creatorId: 销售建.id, node: "线索验证" });
      const 远 = new Date(Date.now() + 5 * 86400_000).toISOString().slice(0, 10);
      expect(await 销售初判(乙, id, "还需培育", { 下一步时间: 远, 计划内容: "问预算", verifyNote })).toMatchObject({ ok: true });
      const 前 = await 状态(id);
      expect((await 终止(id)).ok).toBe(true);
      expect((await 改回(id)).ok).toBe(true);
      expect(await 状态(id)).toMatchObject({ verdict: "暂未判定", verifyNote: 前!.verifyNote });
    }
  });

  it("验证时限这一遍规则关着 / 视图中跳过：标「没跑」，不当跑成", async () => {
    const 标记 = (globalThis as unknown as { __crmNightlyMark: Map<string, string> }).__crmNightlyMark;
    const 工作日 = new Date(Date.UTC(2001, 0, 3, 3)); // 固定的周三北京 11:00
    for (const [开, 视图] of [[false, false], [true, true]]) {
      关口.开 = 开; 关口.视图 = 视图;
      标记.delete("验证时限");
      await 验证时限扫一遍(工作日);
      expect(标记.get("验证时限")).toBe("跳");
    }
  });
});
