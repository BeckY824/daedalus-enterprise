/**
 * 短板 9 单 A：SQL 参数上限（P2029）——大名单过千也不报错、结果和小批一致。名字、号码全是编造的，时刻全由固定注入的时钟往回推，不依赖真实今天
 *   - 我能放弃的（lead-giveup.ts）：8 天内分给我的项目 1200 个，销售照出前 N 条（顶层 in 过千 Prisma 自拆，这里钉住不被「从不抛」吞成空）；总管理不在分配池，照旧空
 *   - 凭证附件编号（invalid-attach-gate.ts）：凭证 id 1200 + 客户 1200，两个 in 不再同句
 *   - 批量改跟进状态（customers/actions.ts bulkFollowStatus）：1200 位，销售（自己的）和总管理（别人的）都改得动，原值、计数一致
 *   - 撤销公海项目（pool/actions.ts）：传 1200 个 id 只收前 500，不报错（上界 500 的证据）
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 自动分配不参与key, 不设配额key, 月份 } from "@/lib/enterprise/lead-assign";
import { 我能放弃的, 首页放弃最多 } from "@/lib/enterprise/lead-giveup";
import { 凭证附件编号 } from "@/lib/enterprise/invalid-attach-gate";
import { bulkFollowStatus } from "@/app/(app)/customers/actions";
import { 撤销公海项目 } from "@/app/(app)/pool/actions";

afterAll(() => prisma.$disconnect());
const N = 1200;
/** 固定注入的时钟（毫秒时间戳，不依赖真实「今天」）；分配时刻都从它往回推 */
const 固定现在 = () => new Date(1_800_000_000_000);
const 号 = (p: string, i: number) => `${p}-${String(i).padStart(5, "0")}`;

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 总管: 人, 市场: 人, 甲: 人, 乙: 人;
const 造人 = async (key: string, role: string, bizRole: string, line: string | null = null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, name: key, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };

/** 给 谁 批量造 数 条「新分给他」的线索：分配时刻 = 现在往回 1 小时起、每条晚 1 秒（第 0 条最新） */
async function 批分来的(谁: 人, 前缀: string, 数: number, 现在: Date) {
  const 分于 = (i: number) => new Date(现在.getTime() - 3_600_000 - i * 1000);
  await prisma.customer.createMany({ data: Array.from({ length: 数 }, (_, i) => ({ id: 号(`c${前缀}`, i), name: `客${前缀}${i}`, phone: "", salesOwnerId: 谁.id })) });
  await prisma.project.createMany({
    data: Array.from({ length: 数 }, (_, i) => ({
      id: 号(`p${前缀}`, i), name: `线${前缀}${i}`, customerId: 号(`c${前缀}`, i), ownerId: 谁.id, creatorId: 市场.id,
      phase: "线索", node: "潜客培育", bizLine: "内贸", flowLine: "内贸", createdAt: 分于(i),
    })),
  });
  await prisma.entLeadAssign.createMany({
    data: Array.from({ length: 数 }, (_, i) => ({
      projectId: 号(`p${前缀}`, i), toUserId: 谁.id, fromUserId: 市场.id, byUserId: 市场.id, line: "内贸", month: 月份(分于(i)), way: "自动分配", createdAt: 分于(i), counted: true,
    })),
  });
  return Array.from({ length: 数 }, (_, i) => 号(`p${前缀}`, i));
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  总管 = await 造人("dir", "ADMIN", "director");
  市场 = await 造人("mkt", "SALES", "marketing_mgr");
  甲 = await 造人("jia", "SALES", "sales", "内贸");
  乙 = await 造人("yi", "SALES", "sales", "内贸");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(规则.线索分配.key, true);
  await setSetting(规则.主动放弃.key, true);
  await setSetting(不设配额key, true);
  await setSetting(自动分配不参与key, { [总管.id]: "禁止", [市场.id]: "禁止" });
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });

describe("我能放弃的：8 天内分给我的项目过千", () => {
  it("销售：1200 个候选也照出最新的 首页放弃最多 条，和只有 5 个时同一套顺序；总管理照旧空", async () => {
    const 现在 = 固定现在();
    const 小 = await 批分来的(乙, "s", 5, 现在);
    const 小批 = await 以(乙, () => 我能放弃的(乙, 现在));
    expect(小批.map((x) => x.projectId)).toEqual(小.slice(0, 首页放弃最多));

    const 大 = await 批分来的(甲, "b", N, 现在);
    const 大批 = await 以(甲, () => 我能放弃的(甲, 现在));
    // 万一哪天 1200 个 id 的 in 报 P2029，会被「从不抛」吞成空：这条会立刻红
    expect(大批.map((x) => x.projectId)).toEqual(大.slice(0, 首页放弃最多));
    expect(大批.map((x) => x.接手于)).toEqual([...大批.map((x) => x.接手于)].sort().reverse());

    expect(await 以(总管, () => 我能放弃的(总管, 现在))).toEqual([]);
  }, 120_000);
});

describe("凭证附件编号：凭证 id 和客户们各 1200", () => {
  it("销售、总管理都不报错；只认本人、已挂上、属于本项目或本批客户的；重复 id 不重复出", async () => {
    const 数 = 1200;
    const 客户ids = Array.from({ length: 数 }, (_, i) => 号("cc", i));
    const 凭证ids = Array.from({ length: 数 }, (_, i) => 号("pf", i));
    const base = (i: number, by: string) => ({ id: 凭证ids[i], customerId: 客户ids[i], attachmentId: 号("att", i), createdById: by, usedAt: new Date() });
    await prisma.entInvalidProof.createMany({
      data: [
        ...Array.from({ length: 数 }, (_, i) => base(i, i < 1000 ? 甲.id : 乙.id)), // 前 1000 本人、后 200 别人的
      ],
    });
    // 再造两条：没挂上的、挂在本项目但客户不在名单里的
    await prisma.entInvalidProof.createMany({
      data: [
        { id: "pf-unused", customerId: 客户ids[0], attachmentId: "att-unused", createdById: 甲.id, usedAt: null },
        { id: "pf-proj", customerId: "cc-other", projectId: "proj-1", attachmentId: "att-proj", createdById: 甲.id, usedAt: new Date() },
      ],
    });
    const 全 = [...凭证ids, "pf-unused", "pf-proj", 凭证ids[0], 5 as unknown];
    for (const u of [甲, 总管]) {
      const 本人 = await 以(u, () => 凭证附件编号(全, { 用户: 甲.id, 客户们: 客户ids }));
      expect(本人).toHaveLength(1000);
      expect(new Set(本人).size).toBe(1000);
      const 带项目 = await 以(u, () => 凭证附件编号(全, { 用户: 甲.id, 项目: "proj-1", 客户们: 客户ids }));
      expect(带项目).toHaveLength(1001);
      expect(带项目).toContain("att-proj");
    }
    // 小数据：同口径
    expect(await 凭证附件编号(["pf-proj"], { 用户: 甲.id, 项目: "proj-1" })).toEqual(["att-proj"]);
    expect(await 凭证附件编号(["pf-proj"], { 用户: 甲.id, 客户们: ["cc-other"] })).toEqual(["att-proj"]);
    expect(await 凭证附件编号(["pf-proj"], { 用户: 甲.id })).toEqual([]);
    expect(await 凭证附件编号(["pf-proj"], { 用户: 乙.id, 项目: "proj-1" })).toEqual([]);
  }, 120_000);
});

describe("批量改跟进状态：1200 位", () => {
  const 改成 = "意向较高";
  async function 造客户(负责: 人, 前缀: string, 数: number, 已是: number) {
    await prisma.customer.createMany({
      data: Array.from({ length: 数 }, (_, i) => ({ id: 号(`f${前缀}`, i), name: `客${前缀}${i}`, phone: "", salesOwnerId: 负责.id, followStatus: i < 已是 ? 改成 : "初次接触" })),
    });
    return Array.from({ length: 数 }, (_, i) => 号(`f${前缀}`, i));
  }
  for (const [身份, 取人, 取负责] of [["销售（自己的客户）", () => 甲, () => 甲], ["总管理（销售的客户）", () => 总管, () => 乙]] as const) {
    it(`${身份}：不报 P2029，改了的 + 本来就是的 + 没找到的 = 勾的，原值齐全`, async () => {
      const u = 取人();
      const 小 = await 造客户(取负责(), "s", 3, 1);
      const 小结 = await 以(u, () => bulkFollowStatus(小, 改成));
      expect(小结).toMatchObject({ ok: true, updated: 2, unchanged: 1, missing: 0 });

      const ids = await 造客户(取负责(), "b", N, 100);
      const 结 = await 以(u, () => bulkFollowStatus(ids, 改成));
      expect(结).toMatchObject({ ok: true, updated: N - 100, unchanged: 100, missing: 0 });
      const 原值 = (结 as { 原值: { id: string; 值: string | null }[] }).原值;
      expect(原值).toHaveLength(N - 100);
      expect(原值.every((x) => x.值 === "初次接触")).toBe(true);
      expect(await prisma.customer.count({ where: { id: { startsWith: "fb-" }, followStatus: 改成 } })).toBe(N);
      // 重复 id、不存在的 id：同原来的算法（重复算一次；不存在的记 missing）
      const 再 = await 以(u, () => bulkFollowStatus([...ids.slice(0, 10), ids[0], "不存在"], 改成));
      // missing = 原 ids 长度 - 改了 - 本来就是（原 ids 含重复的那位和「不存在」，共 2）
      expect(再).toMatchObject({ ok: true, updated: 0, unchanged: 10, missing: 2 });
    }, 180_000);
  }

  const 审计 = () => prisma.auditLog.findMany({ where: { entity: "Customer", action: "assign" } });

  it("只记 1 条审计，原状态条数 = 实际改的位数（本来就是的不进）", async () => {
    const ids = await 造客户(甲, "a", N, 100);
    const 结 = await 以(甲, () => bulkFollowStatus(ids, 改成));
    expect(结).toMatchObject({ ok: true, updated: N - 100 });
    const 条 = await 审计();
    expect(条).toHaveLength(1);
    const d = JSON.parse(条[0].detail ?? "{}") as { 原状态: { id: string; followStatus: string }[] };
    expect(d.原状态).toHaveLength(N - 100);
    expect(条[0].summary).toContain(`${N - 100} 名`);
  }, 180_000);

  it("事务里限定层照样生效：销售在 tx 里改同事的客户 = 0 条（权限不靠事务外）", async () => {
    const 乙的 = await 造客户(乙, "t", 3, 0);
    const n = await 以(甲, () => prisma.$transaction((tx) => tx.customer.updateMany({ where: { id: { in: 乙的 } }, data: { followStatus: 改成 } })));
    expect(n.count).toBe(0);
    expect(await prisma.customer.count({ where: { id: { in: 乙的 }, followStatus: 改成 } })).toBe(0);
  });

  it("中途一段失败：一条都没改、没有审计，错误照抛", async () => {
    const ids = await 造客户(甲, "x", N, 0);
    // 第 2 段（第 501 位起）的更新触发器报错；第 1 段的 500 位已写进事务，必须跟着回滚
    await prisma.$executeRawUnsafe(`CREATE TRIGGER 测试第二段失败 BEFORE UPDATE ON "Customer" WHEN NEW.id = '${ids[600]}' BEGIN SELECT RAISE(ABORT, '第二段失败'); END`);
    try {
      await expect(以(甲, () => bulkFollowStatus(ids, 改成))).rejects.toThrow();
    } finally {
      await prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS 测试第二段失败');
    }
    expect(await prisma.customer.count({ where: { id: { in: ids }, followStatus: 改成 } })).toBe(0);
    expect(await 审计()).toHaveLength(0);
  }, 180_000);
});

describe("撤销公海项目：上界 500 的证据", () => {
  it("销售传 1200 个 id、总管理撤销分配传 1200 个，都不抛 P2029（只收前 500）", async () => {
    const 现在 = 固定现在();
    const ids = await 批分来的(甲, "u", N, 现在);
    await prisma.project.updateMany({ where: { id: { in: ids.slice(0, 500) } }, data: { pooledAt: 现在 } });
    const 销 = await 以(甲, () => 撤销公海项目("领取", ids));
    expect(typeof 销.ok).toBe("boolean");
    // 结果合理：不报错；撤成 + 没撤成 + 刚撤回过 = 只收的前 500 个
    if (!销.ok) throw new Error(销.error);
    expect(销.updated + 销.unchanged + (销.已撤回 ?? 0)).toBe(500);
    const 管 = await 以(总管, () => 撤销公海项目("分配", ids, 甲.id));
    expect(typeof 管.ok).toBe("boolean");
    if (!管.ok) throw new Error(管.error);
    expect(管.updated + 管.unchanged + (管.已撤回 ?? 0)).toBe(500);
  }, 120_000);
});
