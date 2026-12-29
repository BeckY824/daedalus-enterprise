/**
 * T-1685 再次新建被拒要说原因。数据全是编造的。不装假时钟：库里 createdAt 的默认值走真实时钟，时间一律按老客户那行落库的时刻（库刻）前后偏移，不写日期、不自己取现在。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));

import { resetDb } from "./reset";
import { prisma } from "@/lib/prisma";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 读重复咨询栏 } from "@/lib/enterprise/repeat-inquiry-v1-board";
import { 二次新建挡号码, 审二次新建 } from "@/lib/enterprise/repeat-inquiry-v1";

const 天 = 86_400_000;
const 号 = "13900001685";
const 库刻 = async (偏 = 0) => new Date((await prisma.customer.findFirstOrThrow()).createdAt.getTime() + 偏);
const 批人 = { id: "boss1", name: "上级" }, 申 = { id: "sales2", name: "乙" };

beforeEach(async () => {
  await resetDb();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  for (const [u, bizRole, managerId] of [[批人, "sales_mgr", null], [申, "sales", 批人.id]] as const) {
    await prisma.user.create({ data: { id: u.id, email: `${u.id}@x.test`, name: u.name, title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId } });
  }
  const c = await prisma.customer.create({ data: { name: "编的老客户", phone: 号, salesOwnerId: 批人.id } });
  await prisma.project.create({ data: { name: "编的项目", customerId: c.id, ownerId: 批人.id, creatorId: 批人.id, createdAt: await 库刻(-天) } });
  await prisma.entDupeHit.create({ data: { userId: 申.id, keyType: "手机号", keyValue: 号, customerId: c.id, repeatChoice: "填理由新建", repeatReason: "编的理由" } });
});
afterEach(() => { vi.unstubAllEnvs(); });

const 交 = () => 二次新建挡号码(申, [号], {});
const 待审 = () => prisma.entRepeatCreateGate.findFirstOrThrow({ where: { status: "待审批" } });
const 再交 = async () => (await 交())!;
const 结果通知 = async () => (await prisma.entNotice.findFirstOrThrow({ where: { userId: 申.id }, orderBy: { createdAt: "desc" } })).body;

describe("T-1685 拒绝原因", () => {
  it("拒绝必填、最多 200 字；不合格的不改状态", async () => {
    await 交();
    const g = await 待审();
    for (const 空 of ["  ", "\u200b", "\u2060 "]) expect(await 审二次新建(批人, g.id, false, 空)).toEqual({ ok: false, error: "请写拒绝原因" });
    expect(await 审二次新建(批人, g.id, false, "长".repeat(201))).toEqual({ ok: false, error: "原因最多 200 字" });
    expect((await 待审()).id).toBe(g.id);
    expect(await 审二次新建(批人, g.id, false, "长".repeat(200))).toEqual({ ok: true });
  });

  it("一批一拒同时点：只有一个算数，原因跟着算数的那一下", async () => {
    await 交();
    const g = await 待审();
    const [拒, 批] = await Promise.all([审二次新建(批人, g.id, false, "编的原因"), 审二次新建(批人, g.id, true)]);
    expect([拒.ok, 批.ok].filter(Boolean)).toHaveLength(1);
    const 后 = await prisma.entRepeatCreateGate.findUniqueOrThrow({ where: { id: g.id } });
    expect([后.status, 后.rejectReason]).toEqual(拒.ok ? ["已拒绝", "编的原因"] : ["已批准", null]);
    expect(await 审二次新建(批人, g.id, false, "后到的")).toMatchObject({ ok: false });
    expect((await prisma.entRepeatCreateGate.findUniqueOrThrow({ where: { id: g.id } })).rejectReason).toBe(后.rejectReason);
  });

  it("对方收到的消息带原因，原因里的号码遮掉", async () => {
    await 交();
    await 审二次新建(批人, (await 待审()).id, false, "是同一家，电话 13900139000");
    const 文 = await 结果通知();
    expect(文).toContain("原因：是同一家");
    expect(文).not.toContain("13900139000");
  });

  it("再交：提示和审批卡都写上次被拒，照旧转审批", async () => {
    await 交();
    await 审二次新建(批人, (await 待审()).id, false, "是同一家");
    expect(await 再交()).toContain("上次被拒：是同一家");
    expect((await 读重复咨询栏(批人)).待审[0].上次被拒).toBe("上次被拒：是同一家");
  });

  it("老记录没有原因：提示和审批卡都不写", async () => {
    await 交();
    await prisma.entRepeatCreateGate.update({ where: { id: (await 待审()).id }, data: { status: "已拒绝", decidedById: 批人.id, decidedAt: await 库刻() } });
    expect(await 再交()).not.toContain("上次被拒");
    expect((await 读重复咨询栏(批人)).待审[0].上次被拒).toBe("");
  });

  it("上次是批准的：不写（更早被拒过也不写）", async () => {
    await 交();
    await 审二次新建(批人, (await 待审()).id, false, "是同一家");
    await 再交();
    await 审二次新建(批人, (await 待审()).id, true);
    // 批准之后建过新客户 = 这张批准用过了，再建照旧拦
    await prisma.customer.create({ data: { name: "编的新客户", phone: 号, salesOwnerId: 申.id } });
    expect(await 再交()).not.toContain("上次被拒");
    expect((await 读重复咨询栏(批人)).待审[0].上次被拒).toBe("");
  });
});

describe("审批卡的新客户名和理由（T-1680 审后）", () => {
  const 卡 = async () => (await 读重复咨询栏(批人)).待审[0];

  it("手工建档交的内容最外层就是客户：审批卡和通知都写那个名字", async () => {
    await 二次新建挡号码(申, [号], { name: "编的新客户" });
    expect((await 卡()).新客户名).toBe("编的新客户");
    expect((await prisma.entNotice.findFirstOrThrow({ where: { userId: 批人.id } })).body).toContain("编的新客户");
  });

  it("待审批时又提交一次：理由只取这张申请提交前的，不旧名字配新理由", async () => {
    await 二次新建挡号码(申, [号], { name: "编的旧名" });
    await prisma.entDupeHit.create({ data: { userId: 申.id, keyType: "手机号", keyValue: 号, customerId: (await prisma.customer.findFirstOrThrow()).id, repeatChoice: "填理由新建", repeatReason: "编的新理由", createdAt: await 库刻(天) } });
    await 二次新建挡号码(申, [号], { name: "编的新名" });
    expect([(await 卡()).新客户名, (await 卡()).理由]).toEqual(["编的旧名", "编的理由"]);
  });
});
