import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";

/** 读我的通知带现况、已办的补标已读（只标本人、看别人不写库）；顺带在真库上跑一遍并状态表的那句 SQL。素材编造 */
const 身份 = vi.hoisted(() => ({ me: { id: "nl_u1", name: "甲", role: "MEMBER" } as { id: string; name: string; role: string; 视图由?: string } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => 身份.me }));

import { prisma } from "@/lib/prisma";
import { 消息现况们 } from "@/lib/enterprise/notice-live";
import { 放回办结 } from "@/lib/enterprise/notice-settle";
import { 读我的通知 } from "@/app/(app)/notice-actions";

const 旧 = process.env.CRM_ENTERPRISE;
const 人 = ["nl_u1", "nl_u2"];
const 建 = (id: string, userId: string, dedupeKey: string) => prisma.entNotice.create({ data: { id, userId, dedupeKey, kind: "放回审批", title: "有一条待审批", body: "", feishuStatus: "没推" } });
const 清 = async () => { await prisma.entNotice.deleteMany({ where: { userId: { in: 人 } } }); await prisma.user.deleteMany({ where: { id: { in: 人 } } }); };

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  await 清();
  for (const id of 人) await prisma.user.create({ data: { id, name: id, email: `${id}@t.local`, password: "x" } });
});
afterAll(async () => { await 清(); process.env.CRM_ENTERPRISE = 旧; });
beforeEach(async () => {
  身份.me = { id: "nl_u1", name: "甲", role: "MEMBER" };
  await prisma.entNotice.deleteMany({ where: { userId: { in: 人 } } });
});

const 读时 = (id: string) => prisma.entNotice.findUnique({ where: { id }, select: { readAt: true } }).then((r) => r!.readAt);

describe("读我的通知带现况", () => {
  it("状态表那句 SQL 在真库上每一类都跑得通", async () => {
    const 键们 = ["release-cap:x", "delete-request:x", "legacy-transfer:x", "objection:x", "handover:x:发起", "merge-req:x:收到", "share-confirm:ask:x:u", "repeat-todo:x", "invite:x:nl_u1:1", "apply:x:y:1", "invoice-ask:x", "refund-new:x",
      "coach-topic:x:发起", "assign:manual:x:1", "owner-assign:x:nl_u1:1", "verify:x:市场复核:1", "restore-request:x:y:1", "ship-ask:x:1", "price-need:x", "commission-base-price:x"];
    for (const [i, k] of 键们.entries()) await 建(`nl_k${i}`, "nl_u1", k);
    const r = await 消息现况们(身份.me, 键们.map((_, i) => ({ id: `nl_k${i}` })));
    // 放回批一行都查不到是只看（复审①）；别的状态表查不到单子算已办
    expect(r.nl_k0).toEqual({ 态: "只看" });
    expect(r.nl_k1).toEqual({ 态: "已办", 话: "已处理" });
    expect(Object.keys(r)).toHaveLength(键们.length);
  });
  it("放回批在真库上按首行找整批：还有待审批 = 要办、办结不标；批完才标", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.UTC(2001, 2, 5, 2));
    const 刻 = new Date();
    for (const [id, status] of [["nl_r1", "已批准"], ["nl_r2", "待审批"]]) await prisma.entReleaseCap.create({ data: { id, userId: "nl_u2", day: "2001-03-05", kind: "customer", targetId: id, status, createdAt: 刻 } });
    try {
      await 建("nl_a", "nl_u1", "release-cap:nl_r1");
      expect((await 消息现况们(身份.me, [{ id: "nl_a" }])).nl_a).toEqual({ 态: "要办" });
      await 放回办结(["nl_r1"]);
      expect(await 读时("nl_a")).toBeNull();
      await prisma.entReleaseCap.update({ where: { id: "nl_r2" }, data: { status: "已批准" } });
      await 放回办结(["nl_r2"]);
      expect(await 读时("nl_a")).not.toBeNull();
    } finally {
      await prisma.entReleaseCap.deleteMany({ where: { userId: "nl_u2" } });
      vi.useRealTimers();
    }
  });
  it("已办而没读的：带现况、补标已读、未读数按补标后算", async () => {
    await 建("nl_a", "nl_u1", "objection:gone");
    await 建("nl_b", "nl_u1", "auto:unknown:1");
    await 建("nl_c", "nl_u2", "objection:gone");
    const r = await 读我的通知();
    const 行 = Object.fromEntries(r.行们.map((x) => [x.id, x]));
    expect(行.nl_a.现况).toEqual({ 态: "已办", 话: "已处理" });
    expect(行.nl_a.read).toBe(true);
    expect(行.nl_b.现况).toEqual({ 态: "只看" });
    expect(行.nl_b.read).toBe(false);
    expect(r.未读).toBe(1);
    expect(await 读时("nl_a")).not.toBeNull();
    expect(await 读时("nl_c")).toBeNull();
  });
  it("看别人时照样带现况，但一条都不标", async () => {
    await 建("nl_a", "nl_u1", "objection:gone");
    身份.me = { ...身份.me, 视图由: "nl_u2" };
    const r = await 读我的通知();
    expect(r.行们[0].现况).toEqual({ 态: "已办", 话: "已处理" });
    expect(r.行们[0].read).toBe(false);
    expect(r.未读).toBe(1);
    expect(await 读时("nl_a")).toBeNull();
  });
});
