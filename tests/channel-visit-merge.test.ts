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
});
