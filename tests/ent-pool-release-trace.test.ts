/**
 * 12-02 上线第二、三件（客户 E-628 四、E-615 一）：
 *   2. 改联系人后 2 分钟内放回：打标记，只标不拦；超过 2 分钟不标
 *   3. 管理员（别人的客户）代放回：留痕写明操作人、原负责人、原因；自己放自己的、没有标记的不多记
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "甲", email: "a@x", role: "ADMIN", title: "管理员", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { saveCustomer } from "@/app/(app)/customers/actions";
import { saveContact } from "@/app/(app)/customers/[id]/actions";
import { 记放回留痕, 标记改联系人旧 as 标记改联系人 } from "@/lib/enterprise/pool-release-trace";

let 甲: { id: string; name: string }, 乙: { id: string; name: string };
let cid: string;

beforeEach(async () => {
  await resetDb();
  甲 = await prisma.user.create({ data: { email: "jia", name: "甲", title: "管理员", role: "ADMIN", password: "x" } });
  乙 = await prisma.user.create({ data: { email: "yi", name: "乙", title: "销售", role: "SALES", password: "x" } });
  mocks.user = { id: 甲.id, name: "甲", email: "jia", role: "ADMIN", title: "管理员", avatar: null };
  const r = await saveCustomer({ name: "学员", phone: "13800000001", school: null, grade: null, major: null, followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null, salesOwnerId: 乙.id, channelId: null, referrerCustomerId: null });
  if (!r.ok) throw new Error(r.error);
  cid = r.id;
});
afterAll(async () => { await prisma.$disconnect(); });

const 日志们 = (entity: string, entityId: string) => prisma.auditLog.findMany({ where: { entity, entityId }, orderBy: { at: "asc" } });

describe("放回留痕：代放回与 2 分钟内放回", () => {
  it("管理员代放回：记操作人、原负责人、原因", async () => {
    const r = await 记放回留痕(甲, [{ 类: "Customer", id: cid, 客户id: cid, 原负责人: 乙.id }], "客户要求");
    expect(r.代放回).toEqual([cid]);
    const 行 = (await 日志们("Customer", cid)).find((l) => l.summary.includes("代"));
    expect(行).toBeTruthy();
    expect(行!.userId).toBe(甲.id);
    const 明细 = JSON.parse(行!.detail!) as { 字段: string; 原值: string; 新值: string }[];
    expect(明细.find((x) => x.字段 === "代放回")).toMatchObject({ 原值: "原负责人 乙", 新值: "操作人 甲" });
    expect(明细.find((x) => x.字段 === "放回原因")?.新值).toBe("客户要求");
  });

  it("自己放自己的、没有标记：不多记一行", async () => {
    const r = await 记放回留痕(乙, [{ 类: "Customer", id: cid, 客户id: cid, 原负责人: 乙.id }], null);
    expect(r.代放回).toEqual([]);
    expect(await 日志们("Customer", cid)).toHaveLength(1); // 只有建客户那一条
  });

  it("2 分钟内改过联系人再放回：打标记；超过 2 分钟不打", async () => {
    const c = await saveContact({ customerId: cid, name: "王经理", position: "采购", phone: "13900000001", email: "", wechat: "", isPrimary: true, remark: null });
    if (!c.ok) throw new Error(c.error);
    mocks.user = { id: 乙.id, name: "乙", email: "yi", role: "SALES", title: "销售", avatar: null };
    await saveContact({ id: c.id, customerId: cid, name: "王经理", position: "采购", phone: "13900000009", email: "", wechat: "", isPrimary: true, remark: null });
    const 现在 = new Date();
    await 记放回留痕(乙, [{ 类: "Customer", id: cid, 客户id: cid, 原负责人: 乙.id }], null, 现在);
    const 标 = (await 日志们("Customer", cid)).filter((l) => l.detail?.includes(标记改联系人));
    expect(标).toHaveLength(1);
    // 3 分钟后再放：窗口过了，不再打
    await 记放回留痕(乙, [{ 类: "Customer", id: cid, 客户id: cid, 原负责人: 乙.id }], null, new Date(+现在 + 3 * 60_000));
    expect((await 日志们("Customer", cid)).filter((l) => l.detail?.includes(标记改联系人))).toHaveLength(1);
  });

  it("领取后 2 分钟内放回、没改联系人：不打标", async () => {
    await prisma.customerOwnerLog.create({ data: { customerId: cid, userId: 甲.id, fromOwnerId: null, toOwnerId: 乙.id, kind: "claim" } });
    await 记放回留痕(乙, [{ 类: "Customer", id: cid, 客户id: cid, 原负责人: 乙.id }], null);
    expect((await 日志们("Customer", cid)).filter((l) => l.detail?.includes("标记"))).toHaveLength(0);
  });
});
