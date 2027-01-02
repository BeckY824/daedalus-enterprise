/** T-1853 乙一：通过 / 同意时可附一句；不写照旧，写了进操作记录 detail.附言 和给对方的通知（号码打码） */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "ADMIN", title: "" } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 规则 } from "@/lib/biz-core/rules";
import { 回项目邀请, 批项目入组申请 } from "@/actions/project-member-actions";

type 人 = { id: string; name: string; role: string };
let 负责: 人, 市场: 人, 教练: 人;
let 客户id: string;
const 号 = "13812345678";

async function 造人(name: string, role: string, bizRole: string): Promise<人> {
  const u = await prisma.user.create({ data: { email: name, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, role };
}
const 作为 = <T,>(u: 人, fn: () => Promise<T>) => { mocks.user = { ...mocks.user, ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  负责 = await 造人("负责", "SALES", "sales");
  市场 = await 造人("市场甲", "SALES", "marketing_mgr");
  教练 = await 造人("教练", "SALES", "coach");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  客户id = (await prisma.customer.create({ data: { name: "云帆科技", phone: "13900000001", salesOwnerId: 负责.id } })).id;
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });

const 场们 = [
  { 名: "接受项目邀请", 状: "INVITED", 做: 回项目邀请, 批的人: () => 教练, 收: () => 负责, 原通知: 0 },
  { 名: "通过入组申请", 状: "APPLYING", 做: 批项目入组申请, 批的人: () => 负责, 收: () => 教练, 原通知: 1 },
];

describe.each(场们)("T-1853 $名", (场) => {
  const 备 = async () => {
    const p = await prisma.project.create({ data: { name: "甲项目", customerId: 客户id, ownerId: 负责.id, creatorId: 市场.id, phase: "线索", node: "潜客培育" } });
    const m = await prisma.projectMember.create({ data: { projectId: p.id, userId: 教练.id, inviteStatus: 场.状, invitedById: 场.状 === "INVITED" ? 负责.id : null } });
    return {
      过: (u: 人, 附言?: string) => 作为(u, () => 场.做(m.id, true, undefined, 附言)),
      状态: async () => (await prisma.projectMember.findUniqueOrThrow({ where: { id: m.id } })).inviteStatus,
    };
  };
  const 通知 = () => prisma.entNotice.findMany({ where: { userId: 场.收().id } });
  const 明细 = async () => (await prisma.auditLog.findMany()).map((a) => a.detail ?? "").join("\n");

  it("没写附言：照样通过，通知和操作记录照旧", async () => {
    const x = await 备();
    expect(await x.过(场.批的人(), "  ")).toMatchObject({ ok: true });
    expect(await x.状态()).toBe("JOINED");
    const 知 = await 通知();
    expect(知).toHaveLength(场.原通知);
    expect(知.map((n) => n.body).join()).not.toContain("附言");
    expect(await 明细()).not.toContain("附言");
  });
  it("附了一句：进操作记录和通知，号码打码", async () => {
    const x = await 备();
    expect(await x.过(场.批的人(), `欢迎 ${号}`)).toMatchObject({ ok: true });
    const 知 = await 通知();
    expect(知).toHaveLength(1);
    expect(知[0].body).toContain("附言：欢迎");
    expect(知[0].body).not.toContain(号);
    expect(await 明细()).toContain("欢迎");
    expect(await 明细()).not.toContain(号);
  });
  it("超过 100 字拒掉，状态不变；没权限的人报的是没权限", async () => {
    const x = await 备();
    const 长 = "长".repeat(101);
    const 旁 = await x.过(市场, 长);
    expect(旁.ok).toBe(false);
    expect("error" in 旁 && 旁.error).not.toBe("附的话最多 100 字");
    expect(await x.过(场.批的人(), 长)).toMatchObject({ ok: false, error: "附的话最多 100 字" });
    expect(await x.状态()).toBe(场.状);
    expect(await 通知()).toHaveLength(0);
  });
});
