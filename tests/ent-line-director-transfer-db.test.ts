/**
 * 1213A-small4 第 1 条：条线总管理转「本线、但不是自己下属」的客户 / 项目——真库 + 真 action，四处入口各走一遍。
 * 口径：条线总管理本线内能转让（P-转-01 ③）；别线的、别线虚线下属的照旧拦。
 *   - 客户页转让 / 列表批量转让：同一个 assignSalesOwner；
 *   - 项目页转让：改项目 换负责人；
 *   - 行内改负责人：patchCustomer（企业版换人一律走转让框，但提示要对：能转的人不能被说成「虚线下属只读」）。
 * 没有日期相关逻辑，不依赖真实今天。
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const 当前 = vi.hoisted(() => ({ 我: { id: "", name: "", email: "", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 当前.我, getCurrentUser: async () => 当前.我 }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { assignSalesOwner, patchCustomer } from "@/app/(app)/customers/actions";
import { 改项目 } from "@/lib/project/db";

const ID = { 总: "ld-dir", 下属: "ld-sub", 同线: "ld-peer", 接手: "ld-recv", 外虚: "ld-outv", 外无关: "ld-outn" } as const;
const 客户号 = { 下属: "ld-c-sub", 同线: "ld-c-peer", 外虚: "ld-c-outv", 外无关: "ld-c-outn" } as const;
const 项目号 = { 同线: "ld-p-peer", 外虚: "ld-p-outv", 外无关: "ld-p-outn" } as const;

const 造人 = async (id: string, role: string, bizRole: string, 额外: Record<string, unknown>) => {
  await prisma.user.create({ data: { id, email: `${id}@x`, name: id, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: id, bizRole, ...额外 } });
};
const 谁 = (id: string, role = "SALES") => ({ id, name: id, email: `${id}@x`, role, title: "", avatar: null });
const 以条线总 = <T,>(fn: () => Promise<T>): Promise<T> => { 当前.我 = 谁(ID.总, "ADMIN"); return 以谁的身份(ID.总, fn); };
const 负责人of = async (c: string) => (await prisma.customer.findUniqueOrThrow({ where: { id: c }, select: { salesOwnerId: true } })).salesOwnerId;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting(规则.按组织看客户.key, true); // 线上开着：按组织范围看 / 写，本线非下属的客户才会落进「只读」名单（不开这条，限定层不拦、用例白过）
  invalidateSettingsCache();
  await 造人(ID.总, "ADMIN", "director", { line: "内贸" });
  await 造人(ID.下属, "SALES", "sales", { line: "内贸", managerId: ID.总 });
  await 造人(ID.同线, "SALES", "sales", { line: "内贸" });
  await 造人(ID.接手, "SALES", "sales", { line: "内贸" });
  await 造人(ID.外虚, "SALES", "sales_mgr", { line: "外贸", dottedManagerId: ID.总 });
  await 造人(ID.外无关, "SALES", "sales", { line: "外贸" });
  for (const [k, 负责] of [["下属", ID.下属], ["同线", ID.同线], ["外虚", ID.外虚], ["外无关", ID.外无关]] as const) {
    await prisma.customer.create({ data: { id: 客户号[k], name: `线客户${k}`, phone: "", salesOwnerId: 负责, bizLine: k.startsWith("外") ? "外贸" : "内贸" } });
  }
  for (const [k, 负责] of [["同线", ID.同线], ["外虚", ID.外虚], ["外无关", ID.外无关]] as const) {
    await prisma.project.create({ data: { id: 项目号[k], name: `线项目${k}`, customerId: 客户号[k], ownerId: 负责, creatorId: 负责, phase: "需求确认" } });
  }
});
afterAll(async () => { vi.unstubAllEnvs(); 忘掉企业版范围(); await prisma.$disconnect(); });

describe("条线总管理转本线、非下属的客户 / 项目", () => {
  it("客户页 / 列表批量（assignSalesOwner）：本线同事名下的客户能转；对照：实线下属照旧能转", async () => {
    const r1 = await 以条线总(() => assignSalesOwner([客户号.下属], ID.接手, null, undefined, { 说明: "测试原因" }));
    expect(r1, "实线下属").toMatchObject({ ok: true });
    expect(await 负责人of(客户号.下属)).toBe(ID.接手);
    const r2 = await 以条线总(() => assignSalesOwner([客户号.同线], ID.接手, null, undefined, { 说明: "测试原因" }));
    expect(r2, "本线非下属").toMatchObject({ ok: true });
    expect(await 负责人of(客户号.同线)).toBe(ID.接手);
  });

  it("批量里混着本线非下属 + 实线下属：一起转成", async () => {
    const r = await 以条线总(() => assignSalesOwner([客户号.下属, 客户号.同线], ID.接手, null, undefined, { 说明: "测试原因" }));
    expect(r).toMatchObject({ ok: true });
    expect(await prisma.customer.count({ where: { salesOwnerId: ID.接手 } })).toBe(2);
  });

  it("别线的 / 别线虚线下属名下的客户照旧拦、一位没动（含混在本线客户里整批拒）", async () => {
    for (const c of [客户号.外无关, 客户号.外虚]) {
      const r = await 以条线总(() => assignSalesOwner([c], ID.接手, null, undefined, { 说明: "测试原因" }));
      expect(r.ok, c).toBe(false);
      expect(await 负责人of(c)).not.toBe(ID.接手);
    }
    const 混 = await 以条线总(() => assignSalesOwner([客户号.同线, 客户号.外虚], ID.接手, null, undefined, { 说明: "测试原因" }));
    expect(混.ok).toBe(false);
    expect(await 负责人of(客户号.同线)).toBe(ID.同线);
  });

  it("项目页转让（改项目 换负责人）：本线同事的项目能转；别线的照旧拦", async () => {
    const 好 = await 以条线总(() => 改项目(谁(ID.总, "ADMIN"), 项目号.同线, { ownerId: ID.接手 }));
    expect(好).toMatchObject({ ok: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 项目号.同线 } })).ownerId).toBe(ID.接手);
    for (const p of [项目号.外无关, 项目号.外虚]) {
      const 拦 = await 以条线总(() => 改项目(谁(ID.总, "ADMIN"), p, { ownerId: ID.接手 }));
      expect(拦.ok, p).toBe(false);
    }
  });

  it("行内改负责人（patchCustomer）：企业版换人一律走转让框，但本线同事名下的不能说成「只读」，要说「请用转让」；别线的照旧拦", async () => {
    const 本线 = await 以条线总(() => patchCustomer(客户号.同线, "salesOwnerId", ID.接手));
    expect(本线.ok).toBe(false);
    if (!本线.ok) expect(本线.error).toContain("请用「转让」");
    expect(await 负责人of(客户号.同线)).toBe(ID.同线);
    const 别线 = await 以条线总(() => patchCustomer(客户号.外虚, "salesOwnerId", ID.接手));
    expect(别线.ok).toBe(false);
    if (!别线.ok) expect(别线.error).not.toContain("请用「转让」");
  });
});
