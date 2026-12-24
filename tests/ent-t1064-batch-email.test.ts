/** T-1064：老线索批量转项目新建客户时，有电话的线索邮箱被别家占着就不带过去 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 老线索转项目, 忘掉转项目 } from "@/lib/enterprise/lead-to-project";

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  忘掉企业版范围();
  忘掉转项目();
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });

describe("批量转", () => {
  it("别家占着的、同一批里重的邮箱不带过去，线索原样留着", async () => {
    const 我 = (await raw.user.create({ data: { email: "a@t", name: "管理员", role: "ADMIN", password: "x" } })).id;
    await raw.customer.create({ data: { name: "测试客户乙", phone: "", salesOwnerId: 我, extra: { create: { email: "other@example.com" } } } });
    for (const [name, phone, email] of [["测试线索一", "13800006661", "other@example.com"], ["测试线索二", "13800006662", "same@example.com"], ["测试线索三", "13800006663", "same@example.com"]])
      await raw.lead.create({ data: { name, phone, email, ownerId: 我, source: "其他" } });
    const 计 = await 老线索转项目();
    expect(计).toMatchObject({ 项目: 3, 新客户: 3, 新联系人: 3 });
    expect(await raw.contact.count({ where: { email: "other@example.com" } })).toBe(0);
    expect(await raw.contact.count({ where: { email: "same@example.com" } })).toBe(1);
    expect(await raw.lead.count({ where: { email: { not: null } } })).toBe(3);
    // 没带过去的两位，客户备注里说一声（用的人看得到），不写是哪家
    expect((await raw.customer.findMany({ where: { remark: "邮箱已被别的客户使用，没有带过去" } })).length).toBe(2);
  });
});
