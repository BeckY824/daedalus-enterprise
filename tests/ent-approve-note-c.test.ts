/** T-1853 乙一乙：二次新建、退回公海超量，通过时可附一句。时钟用固定注入值。 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => null, currentUser: async () => null, getCurrentUser: async () => null }));

import { resetDb } from "./reset";
import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 提二次新建审批, 审二次新建 } from "@/lib/enterprise/repeat-inquiry-v1";

const T = new Date(1_700_020_000_000);
async function 人(id: string, name: string, bizRole: string, managerId?: string) {
  const u = await prisma.user.create({ data: { id, email: `${id}@x.test`, name, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId: managerId ?? null } });
  return { id: u.id, name: u.name };
}
async function 现场() {
  const 总 = await 人("dir1", "总管", "director");
  const 销管 = await 人("mgr1", "销管", "sales_mgr", 总.id);
  const 乙 = await 人("sales2", "乙", "sales", 销管.id);
  return { 总, 销管, 乙 };
}
beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
});
afterEach(() => { vi.unstubAllEnvs(); });

const 通知 = async (userId: string) => { await 等通知推完(); return prisma.entNotice.findMany({ where: { userId, title: { contains: "申请" } } }); };
const 记录 = (entity: string) => prisma.auditLog.findMany({ where: { entity } });

describe("二次新建：批准附一句", () => {
  it("附了一句：操作记录 detail.附言 有这句，通知末尾接上且手机号打码", async () => {
    const x = await 现场();
    const g = await 提二次新建审批(x.乙, "13800138000", T, {});
    expect((await 审二次新建(x.销管, g.id, true, undefined, "  下次打 13900139000  ")).ok).toBe(true);
    const [r] = await 记录("EntRepeatCreateGate");
    expect(JSON.stringify(r.detail)).toContain("下次打 13900139000");
    const [n] = await 通知(x.乙.id);
    expect(n.body).toMatch(/ 附言：下次打 .*$/);
    expect(n.body).not.toContain("13900139000");
  });
  it("没写照样过、不多记；超 100 字拒且状态不变；不是他批的先说没权限", async () => {
    const x = await 现场();
    const g = await 提二次新建审批(x.乙, "13800138000", T, {});
    const 长 = "字".repeat(101);
    expect(await 审二次新建(x.总, g.id, true, undefined, 长)).toMatchObject({ ok: false, error: expect.stringContaining("不是给你的") });
    expect(await 审二次新建(x.销管, g.id, true, undefined, 长)).toEqual({ ok: false, error: "附的话最多 100 字" });
    expect((await prisma.entRepeatCreateGate.findUnique({ where: { id: g.id } }))?.status).toBe("待审批");
    expect((await 审二次新建(x.销管, g.id, true, undefined, "")).ok).toBe(true);
    expect(await 记录("EntRepeatCreateGate")).toHaveLength(0);
    const [n] = await 通知(x.乙.id);
    expect(n.body).not.toContain("附言");
  });
});
