/** T-1629 壬：客户合并带走渠道来访，撤回各回各家；撞唯一键的留在原客户 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 执行合并, 撤回合并 } from "@/lib/enterprise/customer-merge";
import { 项目附属改客户 } from "@/lib/enterprise/project-attached";
import { 执行项目合并, 撤回项目合并 } from "@/lib/enterprise/project-merge";

const 时刻 = new Date(1_700_020_000_000);
let 我: { id: string; name: string; role: string };
let a: string;
let b: string;

const 客户 = async (名: string) => (await raw.customer.create({ data: { name: 名, phone: "", salesOwnerId: 我.id } })).id;
const 来访 = async (customerId: string, followUpId: string | null, channelId = "渠道一") =>
  (await raw.entChannelVisit.create({ data: { customerId, channelId, followUpId, at: 时刻, byUserId: 我.id, entry: "录入", state: "活跃" } })).id;
const 归谁 = async (id: string) => (await raw.entChannelVisit.findUniqueOrThrow({ where: { id } })).customerId;
const 合并 = async () => {
  const r = await 执行合并(prisma, a, b, 我);
  if (!r.ok) throw new Error(r.error);
  return r.mergeId;
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const u = await raw.user.create({ data: { email: "yi@x", name: "乙", title: "", role: "SALES", password: "x" } });
  我 = { id: u.id, name: u.name, role: u.role };
  await raw.entMember.create({ data: { userId: u.id, bizRole: "sales" } });
  await setSetting("business", { projectMode: true });
  a = await 客户("测试客户甲");
  b = await 客户("测试客户乙");
});
afterEach(async () => {
  await 等通知推完();
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

describe("合并客户与渠道来访", () => {
  it("两家各有来访：都到留下的那位；撤回后各回各家", async () => {
    const 甲访 = await 来访(a, "沟通甲");
    const 乙访 = await 来访(b, "沟通乙");
    const 无沟通 = await 来访(b, null);
    const id = await 合并();
    expect([await 归谁(甲访), await 归谁(乙访), await 归谁(无沟通)]).toEqual([a, a, a]);
    expect(await 撤回合并(prisma, id, 我)).toMatchObject({ ok: true });
    expect([await 归谁(甲访), await 归谁(乙访), await 归谁(无沟通)]).toEqual([a, b, b]);
  });

  it("撞唯一键：合并照成，撞的那条留在原客户，其余照挪", async () => {
    const 甲访 = await 来访(a, "同一条沟通");
    const 撞的 = await 来访(b, "同一条沟通");
    const 不撞 = await 来访(b, "同一条沟通", "渠道二");
    const id = await 合并();
    expect([await 归谁(甲访), await 归谁(撞的), await 归谁(不撞)]).toEqual([a, b, a]);
    expect(await 撤回合并(prisma, id, 我)).toMatchObject({ ok: true });
    expect([await 归谁(甲访), await 归谁(撞的), await 归谁(不撞)]).toEqual([a, b, b]);
  });

  const 项目 = async (customerId: string) => (await raw.project.create({ data: { name: "编的项目", customerId, ownerId: 我.id, creatorId: 我.id, phase: "线索", node: "明确需求" } })).id;
  const 挂上 = async (id: string, projectId: string) => { await raw.entChannelVisit.update({ where: { id }, data: { projectId } }); return id; };

  it("撤回合并：项目合并后被改过、留在原处，它的来访也留；别的来访照旧回去", async () => {
    const p = await 项目(b);
    const 项目访 = await 挂上(await 来访(b, "沟通乙"), p);
    const 别的 = await 来访(b, null);
    const id = await 合并();
    await raw.project.update({ where: { id: p }, data: { customerId: await 客户("测试客户丙") } });
    expect(await 撤回合并(prisma, id, 我)).toMatchObject({ ok: true });
    expect([await 归谁(项目访), await 归谁(别的)]).toEqual([a, b]);
  });

  it("项目单独换客户：它的来访跟过去、撞唯一键的留下；客户上别的来访不动；换回来也跟着回", async () => {
    const p = await 项目(a);
    const 跟 = await 挂上(await 来访(a, "沟通一"), p);
    const 撞 = await 挂上(await 来访(a, "同一条沟通"), p);
    const 别的 = await 来访(a, null);
    const 对面 = await 来访(b, "同一条沟通");
    const 换 = (从: string, 到: string) => raw.$transaction(async (tx) => {
      await tx.project.update({ where: { id: p }, data: { customerId: 到 } });
      await 项目附属改客户(tx, p, 从, 到);
    });
    const 现在 = async () => [await 归谁(跟), await 归谁(撞), await 归谁(别的), await 归谁(对面)];
    await 换(a, b);
    expect(await 现在()).toEqual([b, a, a, b]);
    await 换(b, a);
    expect(await 现在()).toEqual([a, a, a, b]);
  });

  it("项目乙并进甲：乙的来访指着甲；甲换客户跟着走、换回来跟着回；撤回后回到乙", async () => {
    const 甲 = await 项目(a);
    const 乙 = await 项目(a);
    const 访 = await 挂上(await 来访(a, "沟通乙"), 乙);
    const 指 = async () => (await raw.entChannelVisit.findUniqueOrThrow({ where: { id: 访 } })).projectId;
    const r = await 执行项目合并(prisma, 甲, 乙, 我, { 已核未开票: true, 现在: 时刻 });
    if (!r.ok) throw new Error(r.error);
    expect(await 指()).toBe(甲);
    const 换 = (从: string, 到: string) => raw.$transaction(async (tx) => {
      await tx.project.update({ where: { id: 甲 }, data: { customerId: 到 } });
      await 项目附属改客户(tx, 甲, 从, 到);
    });
    await 换(a, b);
    expect(await 归谁(访)).toBe(b);
    await 换(b, a);
    expect(await 归谁(访)).toBe(a);
    expect(await 撤回项目合并(prisma, r.mergeId, 我, 时刻)).toMatchObject({ ok: true });
    expect(await 指()).toBe(乙);
  });

  it("被并的客户有标无效记录：指到留下那位；撤回还回去", async () => {
    const 记 = (await raw.entPoolInvalidLog.create({ data: { customerId: b, at: 时刻, byUserId: 我.id } })).id;
    const 记归 = async () => (await raw.entPoolInvalidLog.findUniqueOrThrow({ where: { id: 记 } })).customerId;
    const id = await 合并();
    expect(await 记归()).toBe(a);
    expect(await 撤回合并(prisma, id, 我)).toMatchObject({ ok: true });
    expect(await 记归()).toBe(b);
  });
});
