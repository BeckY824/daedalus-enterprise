/**
 * E-846 / E-850 必改 1（真读详情，补 ent-e846-creator-readonly 里只有源码文本断言的那条）：
 * 节点配了「合同已生效」必填，创建人（市场成员，只读视图）读到的必填 / 必填差为空，反推不出合同状态、钱填没填；负责人照旧给还差。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 默认组织规则, type 组织规则 } from "@/lib/project/org-rules";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";

const 开着 = (必填: Record<string, string[]>): 组织规则 => ({ ...默认组织规则, 节点推进: { 开: true, 必填, 生效于: new Date(Date.now() - 3600_000).toISOString() } });

let 创建人: string, 负责人: string, 项目id: string;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("business", { projectMode: true });
  const 造 = async (n: string, bizRole: string) => {
    const u = await prisma.user.create({ data: { email: n, name: n, title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole } });
    return u.id;
  };
  创建人 = await 造("chan", "channel_ops");
  负责人 = await 造("owner", "sales");
  await setSetting("orgRules", 开着({ 签约审批: ["合同已生效", "合同金额"] }));
  const c = await prisma.customer.create({ data: { name: "客户甲", phone: "13800001111", salesOwnerId: 负责人 } });
  项目id = (await prisma.project.create({ data: { name: "签约审批项目", customerId: c.id, ownerId: 负责人, creatorId: 创建人, phase: "商机", node: "签约审批", contractStatus: "起草中" } })).id;
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });

const 读 = async (谁: string) => {
  mocks.user = { ...mocks.user, id: 谁 };
  const r = await 以谁的身份(谁, () => 读项目详情(mocks.user as never, 项目id));
  if (r.种 !== "有") throw new Error(`读不到：${r.种}`);
  return r.props.p;
};

describe("创建人只读读详情：必填 / 必填差为空", () => {
  it("负责人读：节点配了合同已生效 / 合同金额，必填里有还差（对照，证明这个场景确实会下发）", async () => {
    const p = await 读(负责人);
    expect(p.必填).toBeTruthy();
    expect(p.必填?.还差).toEqual(expect.arrayContaining(["合同已生效"]));
  });
  it("创建人（市场成员）读：必填为空，整份详情里也没有合同已生效 / 起草中", async () => {
    const p = await 读(创建人);
    expect(p.钱不给).toBe(true);
    expect(p.必填 ?? null).toBeNull();
    const 串 = JSON.stringify(p);
    expect(串).not.toContain("起草中");
    expect(串).not.toContain("合同已生效");
  });
});
