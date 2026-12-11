/**
 * 项目合并时被并项目上待处理的入组申请 / 邀请（P-教练-28 + 12-06 实操发现）：
 *   被并项目上的 APPLYING（教练申请入组）、INVITED（邀请待回）在合并事务里作废（删行，同「拒绝」的写法），不迁到留下的项目；
 *   「待我批」不再数到；已进组（JOINED）照旧留在被并项目上。测试数据都是编的，时钟取 Date.now() 加偏移。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 待我批的申请 } from "@/lib/project/db";
import { 执行项目合并 } from "@/lib/enterprise/project-merge";

const 起点 = Date.now();
let 乙 = { id: "", name: "", role: "SALES" };
let 教练甲 = "", 教练乙 = "", 组员丙 = "";

const 造人 = async (key: string, name: string, bizRole: string) => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line: null } });
  return u;
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const y = await 造人("s1", "测试销售甲", "sales");
  乙 = { id: y.id, name: y.name, role: "SALES" };
  教练甲 = (await 造人("c1", "测试教练甲", "coach")).id;
  教练乙 = (await 造人("c2", "测试教练乙", "coach")).id;
  组员丙 = (await 造人("m1", "测试组员丙", "sales")).id;
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(async () => { await 等通知推完(); vi.unstubAllEnvs(); invalidateSettingsCache(); 忘掉企业版范围(); });

describe("项目合并：被并项目上的入组申请 / 邀请", () => {
  it("APPLYING + INVITED 都作废、不迁到留下的项目、待我批不再数到；JOINED 照旧留在被并项目", async () => {
    const c = await prisma.customer.create({ data: { name: "编造客户", phone: "13900000003", salesOwnerId: 乙.id } });
    const 造 = (name: string) => prisma.project.create({ data: { name, customerId: c.id, ownerId: 乙.id, creatorId: 乙.id, bizLine: "内贸" } });
    const A = await 造("留下"), B = await 造("被并");
    const 晚 = new Date(起点 - 60_000); // 刚申请不久，没过 7 天
    await prisma.projectMember.createMany({ data: [
      { projectId: B.id, userId: 教练甲, inviteStatus: "APPLYING", createdAt: 晚 },
      { projectId: B.id, userId: 教练乙, inviteStatus: "INVITED", invitedById: 乙.id, createdAt: 晚 },
      { projectId: B.id, userId: 组员丙, inviteStatus: "JOINED", invitedById: 乙.id, createdAt: 晚 },
    ] });
    expect((await 以谁的身份(乙.id, () => 待我批的申请(乙))).map((x) => x.projectId)).toEqual([B.id]);

    const r = await 执行项目合并(prisma, A.id, B.id, 乙, { 已核未开票: true, 现在: new Date(起点) });
    if (!r.ok) throw new Error(r.error);

    const 在B = await prisma.projectMember.findMany({ where: { projectId: B.id }, select: { userId: true, inviteStatus: true } });
    expect(在B).toEqual([{ userId: 组员丙, inviteStatus: "JOINED" }]);
    expect(await prisma.projectMember.count({ where: { projectId: A.id } })).toBe(0);
    忘掉企业版范围();
    expect(await 以谁的身份(乙.id, () => 待我批的申请(乙))).toEqual([]);
    // 留痕：被并项目那条操作日志写明作废了几条
    const 日志 = await prisma.auditLog.findFirstOrThrow({ where: { entity: "Project", entityId: B.id, action: "merge" } });
    expect(日志.summary).toContain("待批的入组申请 / 待回的邀请已作废");
    expect(日志.summary).toContain("2 条");
  });
});
