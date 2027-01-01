/**
 * 项目换客户后沟通跟着走、联系人还是原客户的（T-1478）：没动联系人能改；换成别人的照旧拒。
 * 数据全是编的；时钟固定注入。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "x", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 改项目沟通 } from "@/app/(app)/projects/actions";
import { 记项目沟通Action } from "@/actions/project-followup-actions";
import { saveFollowUp } from "@/app/(app)/customers/[id]/actions";
import { 项目换客户, 撤销换客户 } from "@/lib/enterprise/project-move-customer";
import { 北京日 } from "./helpers/beijing-date";

const 天 = 86_400_000;
const T0 = 20_000 * 天 + 2 * 3_600_000;
const 墙 = (n: number) => `${北京日(T0 + n * 天)} 10:00`;
let 我: string, 管: string, 甲: string, 乙: string, 项目: string, 原人: string, 新人: string, 三人: string, 沟通: string;
const 当 = (id: string, name: string, role: string) => { mocks.user = { ...mocks.user, id, name, role }; };
const 过一分 = () => { vi.setSystemTime(new Date(Date.now() + 60_000)); 忘掉企业版范围(); };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(T0));
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  const 人 = async (name: string, role: string, bizRole: string) => {
    const id = (await raw.user.create({ data: { email: name, name, title: "", role, password: "x" } })).id;
    await raw.entMember.create({ data: { userId: id, bizRole } });
    return id;
  };
  管 = await 人("老周", "ADMIN", "director");
  我 = await 人("小王", "SALES", "sales_mgr");
  当(我, "小王", "SALES");
  const 家 = async (name: string, phone: string, 联系人: string) => {
    const c = await raw.customer.create({ data: { name, phone, salesOwnerId: 我, contacts: { create: { name: 联系人, isPrimary: true } } }, include: { contacts: true } });
    return [c.id, c.contacts[0].id];
  };
  [甲, 原人] = await 家("编造公司甲", "13800000001", "编造原人");
  [乙, 新人] = await 家("编造公司乙", "13800000002", "编造新人");
  [, 三人] = await 家("编造公司丙", "13800000003", "编造三人");
  项目 = (await raw.project.create({ data: { customerId: 甲, ownerId: 我, creatorId: 我, name: "编造项目", phase: "线索", node: "潜客培育" } })).id;
  const r = await 记项目沟通Action(项目, { type: "PHONE", content: "聊了报价和交期", occurredAt: 墙(-1), contactId: 原人, 阶段: "线索", 明确回复: true, 下一步: "寄样品", 下一步时间: 墙(5) } as never);
  if (!r.ok || !r.followUpId) throw new Error(JSON.stringify(r));
  沟通 = r.followUpId;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(async () => { await prisma.$disconnect(); });

const 换 = async () => {
  当(管, "老周", "ADMIN");
  const r = await 项目换客户(prisma, 项目, 乙, { id: 管, name: "老周", role: "ADMIN" } as never, new Date(Date.now()));
  if (!r.ok) throw new Error(JSON.stringify(r));
  过一分();
  当(我, "小王", "SALES");
  return r.logId;
};
const 看 = () => raw.followUp.findUniqueOrThrow({ where: { id: 沟通 } });
const 客户页改 = async (客户: string, contactId: string, content: string) => saveFollowUp({ id: 沟通, customerId: 客户, type: "PHONE", content, occurredAt: 墙(-1), status: "已完成", contactId });
const 项目页改 = (content: string) => 改项目沟通(项目, 沟通, { type: "PHONE", content, occurredAt: 墙(-1) } as never);
const 拒 = { ok: false, error: "选的联系人不是这位客户的，请重新选择" };

describe("换客户后改沟通", () => {
  it("只改正文能存、联系人留着：客户页、项目页", async () => {
    await 换();
    expect(await 看()).toMatchObject({ customerId: 乙, contactId: 原人 });
    expect(await 客户页改(乙, 原人, "客户页改过的报价内容")).toMatchObject({ ok: true });
    expect(await 项目页改("项目页改过的报价内容")).toMatchObject({ ok: true });
    expect(await 看()).toMatchObject({ content: "项目页改过的报价内容", contactId: 原人 });
  });

  it("改选新客户联系人能存；第三家的拒；换过之后原来那位也拒", async () => {
    await 换();
    expect(await 客户页改(乙, 三人, "改过的报价内容")).toEqual(拒);
    expect(await 客户页改(乙, 新人, "改过的报价内容")).toMatchObject({ ok: true });
    expect(await 客户页改(乙, 原人, "又改过的报价内容")).toEqual(拒);
    expect((await 看()).contactId).toBe(新人);
  });

  it("新建照旧查", async () => {
    await 换();
    expect(await saveFollowUp({ customerId: 乙, projectId: 项目, type: "PHONE", content: "新聊了一次交期", occurredAt: 墙(-1), status: "已完成", contactId: 原人 } as never)).toEqual(拒);
  });

  it("换客户撤销后还能改", async () => {
    const logId = await 换();
    当(管, "老周", "ADMIN");
    expect(await 撤销换客户(prisma, logId, { id: 管, name: "老周", role: "ADMIN" } as never, new Date(Date.now()))).toEqual({ ok: true });
    过一分();
    当(我, "小王", "SALES");
    expect(await 客户页改(甲, 原人, "撤销后改过的报价内容")).toMatchObject({ ok: true });
  });
});
