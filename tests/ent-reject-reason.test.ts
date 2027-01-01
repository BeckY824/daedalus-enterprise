/** T-1853：邀请拒绝、入组申请拒绝、市场复核 / 总管理终判判无效都要写一句理由；理由进操作记录和通知（号码打码）。判有效、同意不用写 */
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
import { 市场复核Action, 总管理终判Action } from "@/actions/project-verify-actions";

type 人 = { id: string; name: string; role: string };
let 老板: 人, 负责: 人, 市场: 人, 教练: 人;
let 客户id: string;
const 号 = "13812345678";
const 句 = `对不上 ${号}`;

async function 造人(name: string, role: string, bizRole: string): Promise<人> {
  const u = await prisma.user.create({ data: { email: name, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, role };
}
const 作为 = <T,>(u: 人, fn: () => Promise<T>) => { mocks.user = { ...mocks.user, ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };
const 建 = async () =>
  (await prisma.project.create({ data: { name: "甲项目", customerId: 客户id, ownerId: 负责.id, creatorId: 市场.id, phase: "线索", node: "潜客培育" } })).id;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  老板 = await 造人("老板", "ADMIN", "director");
  负责 = await 造人("负责", "SALES", "sales");
  市场 = await 造人("市场甲", "SALES", "marketing_mgr");
  教练 = await 造人("教练", "SALES", "coach");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  客户id = (await prisma.customer.create({ data: { name: "云帆科技", phone: "13900000001", salesOwnerId: 负责.id } })).id;
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });

type 场 = {
  名: string; 缺: string; 拒的人: () => 人; 旁人: () => 人; 收: () => 人;
  备: () => Promise<{ 拒: (u: 人, 理由?: string) => Promise<unknown>; 过: (u: 人) => Promise<unknown>; 状态: () => Promise<unknown> }>;
};
const 组员场 = (inviteStatus: "INVITED" | "APPLYING", 做: (id: string, 同意: boolean, 理由?: string) => Promise<unknown>) => async () => {
  const projectId = await 建();
  const m = await prisma.projectMember.create({ data: { projectId, userId: 教练.id, inviteStatus, invitedById: inviteStatus === "INVITED" ? 负责.id : null } });
  return {
    拒: (u: 人, 理由?: string) => 作为(u, () => 做(m.id, false, 理由)),
    过: (u: 人) => 作为(u, () => 做(m.id, true)),
    状态: async () => (await prisma.projectMember.findUnique({ where: { id: m.id } }))?.inviteStatus ?? null,
  };
};
const 验证场 = (pending: string, 做: (id: string, 有效: boolean, 理由?: string) => Promise<unknown>) => async () => {
  const id = await 建();
  await prisma.entLeadVerify.create({ data: { projectId: id, verdict: "初验无效", pending, invalidReason: "信息不实", verifiedById: 负责.id, verifiedAt: new Date(1_000_000_000_000) } });
  return {
    拒: (u: 人, 理由?: string) => 作为(u, () => 做(id, false, 理由)),
    过: (u: 人) => 作为(u, () => 做(id, true)),
    状态: async () => [(await prisma.entLeadVerify.findUnique({ where: { projectId: id } }))?.pending, (await prisma.project.findUniqueOrThrow({ where: { id } })).result],
  };
};
const 场们: 场[] = [
  { 名: "邀请拒绝", 缺: "请写一句驳回理由", 拒的人: () => 教练, 旁人: () => 市场, 收: () => 负责, 备: 组员场("INVITED", 回项目邀请) },
  { 名: "入组申请拒绝", 缺: "请写一句驳回理由", 拒的人: () => 负责, 旁人: () => 市场, 收: () => 教练, 备: 组员场("APPLYING", 批项目入组申请) },
  { 名: "市场复核判无效", 缺: "请写一句判无效的理由", 拒的人: () => 市场, 旁人: () => 教练, 收: () => 负责, 备: 验证场("市场复核", 市场复核Action) },
  { 名: "总管理终判判无效", 缺: "请写一句判无效的理由", 拒的人: () => 老板, 旁人: () => 教练, 收: () => 负责, 备: 验证场("总管理终判", 总管理终判Action) },
];

describe.each(场们)("T-1853 $名", (场) => {
  it("空的、只有空格的拒掉，状态不变、没通知", async () => {
    const x = await 场.备();
    const 原 = await x.状态();
    for (const 理由 of [undefined, "", "   "]) expect(await x.拒(场.拒的人(), 理由)).toMatchObject({ ok: false, error: 场.缺 });
    expect(await x.状态()).toEqual(原);
    expect(await prisma.entNotice.count({ where: { userId: 场.收().id } })).toBe(0);
  });
  it("写了能拒，操作记录有这句，通知带这句且号码打码", async () => {
    const x = await 场.备();
    const 原 = await x.状态();
    expect(await x.拒(场.拒的人(), 句)).toMatchObject({ ok: true });
    expect(await x.状态()).not.toEqual(原);
    const 记 = (await prisma.auditLog.findMany()).map((a) => a.summary).join("\n");
    expect(记).toContain("对不上");
    const 知 = (await prisma.entNotice.findMany({ where: { userId: 场.收().id } })).map((n) => `${n.title} ${n.body}`).join("\n");
    expect(知).toContain("对不上");
    expect(知).not.toContain(号);
  });
  it("不该拍板的人不写理由，报的是没权限，不是缺理由", async () => {
    const x = await 场.备();
    const r = (await x.拒(场.旁人())) as { ok: boolean; error?: string };
    expect(r.ok).toBe(false);
    expect(r.error).toBeTruthy();
    expect(r.error).not.toBe(场.缺);
  });
  it("同意 / 判有效不写理由也成", async () => {
    const x = await 场.备();
    expect(await x.过(场.拒的人())).toMatchObject({ ok: true });
  });
});
