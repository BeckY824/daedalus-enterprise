/** T-1720：点旧的移交申请消息进来，最近发给我的那笔是什么结局（只读，只看自己的，只回状态词） */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 最近移交结局 } from "@/app/(app)/customers/handover-gone-actions";
import { 客户移交中 } from "@/lib/enterprise/handover-waiting";

const 起 = 1_700_000_000_000;
const 刻 = (时: number) => new Date(起 + 时 * 3_600_000);
let 我: string, 甲: string, 乙: string;

async function 建人(email: string) {
  const id = (await raw.user.create({ data: { email, name: `人-${email}`, title: "", role: "SALES", password: "x" } })).id;
  await raw.entMember.create({ data: { userId: id, bizRole: "sales" } });
  return id;
}
const 建笔 = (x: { status: string; 建: number; 了?: number; to?: string; kind?: string }) =>
  raw.entHandover.create({ data: { kind: x.kind ?? "转让", fromUserId: 甲, toUserId: x.to ?? 我, byUserId: 甲, status: x.status, createdAt: 刻(x.建), doneAt: x.了 === undefined ? null : 刻(x.了) } });
const 消息 = (userId: string, id: string, 时 = 1) =>
  raw.entNotice.create({ data: { userId, kind: "客户移交", title: "移交申请", body: "", dedupeKey: `handover:${id}:发起`, createdAt: 刻(时) } });

beforeEach(async () => {
  await resetDb();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  [我, 甲, 乙] = [await 建人("me"), await 建人("jia"), await 建人("yi")];
  mocks.user = { ...mocks.user, id: 我 };
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("最近移交结局", () => {
  it.each(["已撤回", "已确认", "已拒收", "已作废"])("%s：原样回；转让、离职交接都认", async (status) => {
    for (const kind of ["转让", "离职"]) {
      await raw.entHandover.deleteMany({});
      await 建笔({ status, kind, 建: 1, 了: 2 });
      expect(await 最近移交结局()).toBe(status);
    }
  });

  it("先发的后来才接受、最近发的已撤回：说最近发的那笔（没有消息的老行同样按发起时刻）", async () => {
    const 早 = await 建笔({ status: "已确认", 建: 1, 了: 9 });
    const 晚 = await 建笔({ status: "已撤回", 建: 5, 了: 6 });
    expect(await 最近移交结局()).toBe("已撤回");
    await 消息(我, 早.id, 1);
    await 消息(我, 晚.id, 5);
    expect(await 最近移交结局()).toBe("已撤回");
  });

  it("早先接受过一笔，最近一笔改给了别人、对方还没确认：说已改给别人", async () => {
    const 早 = await 建笔({ status: "已确认", 建: 1, 了: 2 });
    const 晚 = await 建笔({ status: "待确认", 建: 5, to: 乙 });
    await 消息(我, 早.id, 1);
    await 消息(我, 晚.id, 5);
    expect(await 最近移交结局()).toBe("已改给别人");
  });

  it("消息指到的那笔已经不在了：退回按发给我的取", async () => {
    await 建笔({ status: "已撤回", 建: 1, 了: 2 });
    await 消息(我, "没有这笔", 5);
    expect(await 最近移交结局()).toBe("已撤回");
  });

  it("发给过我、后来改给别人：说已改给别人", async () => {
    const h = await 建笔({ status: "待确认", 建: 1, to: 乙 });
    await 消息(我, h.id);
    expect(await 最近移交结局()).toBe("已改给别人");
  });

  it("只有别人的移交、消息也不是发给我的：什么都不说", async () => {
    const h = await 建笔({ status: "已撤回", 建: 1, 了: 2, to: 乙 });
    await 消息(乙, h.id);
    expect(await 最近移交结局()).toBeNull();
  });

});

describe("客户详情那句移交中（T-1752）", () => {
  it("还没过审：标审核中，页面写等直属上级审核；过审后等对方确认：不标", async () => {
    const h = await 建笔({ status: "待审核", 建: 1 });
    await raw.entHandover.update({ where: { id: h.id }, data: { customerIds: JSON.stringify(["c1"]) } });
    expect(await 客户移交中(甲, "c1")).toEqual({ id: h.id, 给: "人-me", 位数: 1, 审核中: true });
    await raw.entHandover.update({ where: { id: h.id }, data: { status: "待确认" } });
    expect(await 客户移交中(甲, "c1")).toEqual({ id: h.id, 给: "人-me", 位数: 1 });
  });
});
