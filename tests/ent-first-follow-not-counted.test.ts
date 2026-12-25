/** T-0460 审后修 4：建档带出的首条沟通不算有效沟通 → 建档结果带「未计入」原因（客户端弹同一个弹窗）；附件摘要里有录音 / 通话记录的不报。 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "小王", email: "a@x", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 二期起键, 首条起键 } from "@/lib/enterprise/tri-state-quota";
import { 给客户建项目 } from "@/app/(app)/customers/[id]/project-actions";
import { 以谁的身份 } from "@/lib/enterprise/visibility";

let 销售 = "";
let 号 = 0;
beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  销售 = (await prisma.user.create({ data: { email: "s1", name: "小王", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: 销售, bizRole: "sales", line: "内贸" } });
  mocks.user = { ...mocks.user, id: 销售 };
  await setSetting("enterprise.assign_use", { "dict-assign-0": ["marketing_mgr", "sales_mgr", "sales", "channel_ops", "project_ops"] }); // 销售成员能用「指定分配」
  await setSetting(二期起键, new Date(0).toISOString());
  await setSetting(首条起键, new Date(0).toISOString());
});

const 建 = async (content: string, 附件摘要?: { 录音通话?: boolean; 图片?: boolean }) => {
  号++;
  const cid = (await prisma.customer.create({ data: { contacts: { create: { name: "王经理", isPrimary: true } }, name: `首条客户${号}`, phone: `1393333${String(号).padStart(4, "0")}`, salesOwnerId: 销售 } })).id;
  return 以谁的身份(销售, () => 给客户建项目({
    customerId: cid,
    项目: { name: `首条项目${号}`, amount: 0, currency: "CNY", ownerId: 销售, 分配方式: 0, 业务线: "内贸" },
    跟进: { type: "PHONE", content, occurredAt: "2020-10-20 10:00", 节点: "潜客培育", 明确回复: false },
    ...(附件摘要 ? { 要传附件: true, 附件摘要 } : {}),
  }));
};

describe("建档首条沟通不算有效 → 回原因", () => {
  it("同一个字反复凑数：回 未计入 = 凑字；正常内容不回", async () => {
    const r = await 建("哈哈哈哈哈哈哈哈哈哈哈哈");
    expect(r).toMatchObject({ ok: true, 未计入: "凑字" });
    const 好 = await 建("电话聊了需求，客户下周来厂里看样品");
    expect(好.ok).toBe(true);
    expect("未计入" in 好).toBe(false);
  });
  it("带录音摘要的不报", async () => {
    const r = await 建("哈哈哈哈哈哈哈哈哈哈哈哈", { 录音通话: true });
    expect(r.ok).toBe(true);
    expect("未计入" in r).toBe(false);
  });
});
