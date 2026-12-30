/**
 * 从 concurrency.test.ts 拆出来的：签约查重、删签约后的状态回退、老式跟进记录。
 * 企业版的合同走项目和财务、沟通记在项目上，这几个老入口进不来，照没开企业版跑；断言原样没动。
 */
import "./helpers/ent-off";
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "甲", email: "a@x", role: "ADMIN", title: "管理员", avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, createSession: async () => {}, 岗位登录人: async () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { saveCustomer, saveContract, deleteContract } from "@/app/(app)/customers/actions";
import { saveFollowUp } from "@/app/(app)/customers/[id]/actions";

const 固定 = new Date(1_700_000_000_000); // 注入的固定时钟
/** 固定那天起第几天的几点几分（本地时区） */
const 那天 = (隔: number, 时: number, 分: number) => new Date(固定.getFullYear(), 固定.getMonth(), 固定.getDate() + 隔, 时, 分, 0);

const 现在 = new Date(1_700_000_000_000); // 注入的固定时钟
let jia: { id: string };
let yi: { id: string };

async function newCustomer(name: string, phone: string): Promise<{ id: string }> {
  const res = await saveCustomer({
    name, phone, school: null, grade: null, major: null,
    followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null,
    remark: null, salesOwnerId: jia.id, channelId: null, referrerCustomerId: null,
  });
  if (!res.ok) throw new Error("建档失败：" + res.error);
  return { id: res.id };
}

beforeEach(async () => {
  await resetDb();
  jia = await prisma.user.create({ data: { email: "jia", name: "甲", title: "销售", role: "ADMIN", password: "x" } });
  yi = await prisma.user.create({ data: { email: "yi", name: "乙", title: "销售", role: "SALES", password: "x" } });
  mocks.user = { id: jia.id, name: "甲", email: "jia", role: "ADMIN", title: "管理员", avatar: null };
});
afterAll(async () => { await prisma.$disconnect(); });

describe("编辑别人的记录不该顺手改掉归属", () => {
  it("乙修改甲写的跟进记录，这条记录仍算甲的", async () => {
    const c = await newCustomer("学员", "13800000001");
    const created = await saveFollowUp({
      customerId: c.id, type: "PHONE", title: "首次电话", content: "介绍课程",
      status: "已完成", occurredAt: 现在.toISOString(),
    });
    expect(created.ok).toBe(true);
    const fu = await prisma.followUp.findFirstOrThrow({ where: { customerId: c.id } });
    expect(fu.ownerId).toBe(jia.id);

    // 换成乙登录，只是改个错字
    mocks.user = { id: yi.id, name: "乙", email: "yi", role: "SALES", title: "销售", avatar: null };
    const edited = await saveFollowUp({
      id: fu.id, customerId: c.id, type: "PHONE", title: "首次电话沟通", content: "介绍课程",
      status: "已完成", occurredAt: fu.occurredAt.toISOString(),
    });
    expect(edited.ok).toBe(true);

    const after = await prisma.followUp.findUniqueOrThrow({ where: { id: fu.id } });
    expect(after.title).toBe("首次电话沟通");
    expect(after.ownerId).toBe(jia.id); // 归属没被乙拿走
  });
});

describe("接口直调能写进来的脏数据", () => {
  it("跟进标题选填：不填能存，填了原样保留", async () => {
    /**
     * 标题原本必填却从不在时间线上展示，等于逼销售每条编一句没人看的话，
     * 直接催生「标题栏全填句号」这种数据。后来改为选填 + 有则展示。
     * 数据库列仍是 NOT NULL，空的时候存空串——不为这个改表结构。
     */
    const c = await newCustomer("标题选填", "13800000001");
    const base = { customerId: c.id, type: "PHONE", content: "内容", status: "已完成", occurredAt: 现在.toISOString() };

    expect((await saveFollowUp({ ...base })).ok).toBe(true);
    expect((await saveFollowUp({ ...base, title: "" })).ok).toBe(true);
    expect((await saveFollowUp({ ...base, title: "  " })).ok).toBe(true);
    expect((await saveFollowUp({ ...base, title: "首次电话" })).ok).toBe(true);

    const 全部 = await prisma.followUp.findMany({ where: { customerId: c.id }, orderBy: { title: "asc" } });
    expect(全部).toHaveLength(4);
    expect(全部.filter((f) => f.title === "")).toHaveLength(3); // 空白一律归一成空串
    expect(全部.find((f) => f.title === "首次电话")).toBeTruthy();
  });

  it("跟进记录的类型与状态有白名单，时长不能为负", async () => {
    const c = await newCustomer("学员", "13800000001");
    const base = { customerId: c.id, title: "标题", content: "内容", occurredAt: 现在.toISOString() };
    expect((await saveFollowUp({ ...base, type: "随便写的", status: "已完成" })).ok).toBe(false);
    expect((await saveFollowUp({ ...base, type: "PHONE", status: "随便写的" })).ok).toBe(false);
    expect((await saveFollowUp({ ...base, type: "PHONE", status: "已完成", durationMinutes: -5 })).ok).toBe(false);
    expect((await saveFollowUp({ ...base, type: "PHONE", status: "已完成", durationMinutes: 5 })).ok).toBe(true);
  });
});

describe("签约查重：同学员 + 同金额 + 同一天", () => {
  const 今天 = () => 那天(0, 10, 0);

  it("第二次录同样的一笔会被拦下来确认，且不写库", async () => {
    const c = await newCustomer("签约的", "13800000001");
    expect((await saveContract({ customerId: c.id, amount: 19800, signedAt: 今天(), remark: null })).ok).toBe(true);

    const again = await saveContract({ customerId: c.id, amount: 19800, signedAt: 今天(), remark: null });
    expect(again.ok).toBe(false);
    if (again.ok) throw new Error("unreachable");
    expect("duplicate" in again && again.duplicate.amount).toBe(19800);
    // 关键：拦下来的这一笔不能落库，否则业绩就翻倍了
    expect(await prisma.contract.count({ where: { customerId: c.id } })).toBe(1);
  });

  it("确认「确实是另一笔」后照录，续费分期不受影响", async () => {
    const c = await newCustomer("续费的", "13800000001");
    await saveContract({ customerId: c.id, amount: 19800, signedAt: 今天(), remark: null });
    const forced = await saveContract({ customerId: c.id, amount: 19800, signedAt: 今天(), remark: null, force: true });
    expect(forced.ok).toBe(true);

    const sum = await prisma.contract.aggregate({ where: { customerId: c.id }, _sum: { amount: true } });
    expect(sum._sum.amount).toBe(39600);
  });

  it("金额不同或日期不同都直接放行，不打扰人", async () => {
    const c = await newCustomer("多笔的", "13800000001");
    await saveContract({ customerId: c.id, amount: 19800, signedAt: 今天(), remark: null });
    expect((await saveContract({ customerId: c.id, amount: 5000, signedAt: 今天(), remark: null })).ok).toBe(true);
    expect((await saveContract({
      customerId: c.id, amount: 19800, signedAt: 那天(1, 10, 0), remark: null,
    })).ok).toBe(true);
    expect(await prisma.contract.count({ where: { customerId: c.id } })).toBe(3);
  });

  it("「同一天」按自然日算，同日不同时刻仍算重复", async () => {
    const c = await newCustomer("同日的", "13800000001");
    await saveContract({ customerId: c.id, amount: 19800, signedAt: 那天(0, 9, 0), remark: null });
    const 晚上 = await saveContract({ customerId: c.id, amount: 19800, signedAt: 那天(0, 23, 30), remark: null });
    expect(晚上.ok).toBe(false);
  });

  it("编辑已有的那条时不该把它自己算成重复", async () => {
    const c = await newCustomer("改签约的", "13800000001");
    await saveContract({ customerId: c.id, amount: 19800, signedAt: 今天(), remark: null });
    const ct = await prisma.contract.findFirstOrThrow({ where: { customerId: c.id } });
    const edited = await saveContract({
      id: ct.id, customerId: c.id, amount: 19800, signedAt: 今天(), remark: "补了个备注",
    });
    expect(edited.ok).toBe(true);
  });

  it("金额仍然不能为零或负数", async () => {
    const c = await newCustomer("脏金额", "13800000001");
    expect((await saveContract({ customerId: c.id, amount: 0, signedAt: 今天(), remark: null })).ok).toBe(false);
    expect((await saveContract({ customerId: c.id, amount: -5000, signedAt: 今天(), remark: null })).ok).toBe(false);
  });
});

describe("删除签约后的状态回退", () => {
  async function 带签约的学员() {
    const c = await newCustomer("已签约的", "13800000001");
    await saveContract({ customerId: c.id, amount: 19800, signedAt: 现在, remark: null });
    const after = await prisma.customer.findUniqueOrThrow({ where: { id: c.id } });
    expect(after.followStatus).toBe("已签约");
    const ct = await prisma.contract.findFirstOrThrow({ where: { customerId: c.id } });
    return { c, ct };
  }

  it("删掉最后一笔并指定回退档位，状态跟着退回", async () => {
    const { c, ct } = await 带签约的学员();
    const res = await deleteContract(ct.id, c.id, { followStatus: "意向较高", decisionStatus: "与家人商议" });
    expect(res.ok).toBe(true);
    if (!res.ok) throw new Error("unreachable");
    expect(res.remaining).toBe(0);

    const after = await prisma.customer.findUniqueOrThrow({ where: { id: c.id } });
    expect(after.followStatus).toBe("意向较高");
    expect(after.decisionStatus).toBe("与家人商议");
  });

  it("选择「保持不变」时状态原样停在已签约", async () => {
    const { c, ct } = await 带签约的学员();
    expect((await deleteContract(ct.id, c.id, null)).ok).toBe(true);
    const after = await prisma.customer.findUniqueOrThrow({ where: { id: c.id } });
    expect(after.followStatus).toBe("已签约"); // 金额归零但状态不动，是人自己选的
  });

  it("还有别的签约时，即便传了回退档位也不该动状态", async () => {
    const { c, ct } = await 带签约的学员();
    await saveContract({ customerId: c.id, amount: 5000, signedAt: 现在, remark: null });
    const res = await deleteContract(ct.id, c.id, { followStatus: "意向较高", decisionStatus: "与家人商议" });
    expect(res.ok).toBe(true);
    if (!res.ok) throw new Error("unreachable");
    expect(res.remaining).toBe(1);
    const after = await prisma.customer.findUniqueOrThrow({ where: { id: c.id } });
    expect(after.followStatus).toBe("已签约");
  });

  it("别人已经删过了，第二次要报错而不是假装成功", async () => {
    const { c, ct } = await 带签约的学员();
    expect((await deleteContract(ct.id, c.id, null)).ok).toBe(true);
    const again = await deleteContract(ct.id, c.id, null);
    expect(again.ok).toBe(false);
    if (again.ok) throw new Error("unreachable");
    expect(again.error).toContain("已经不在了");
  });

  it("回退档位有白名单，接口直调塞不进枚举外的值", async () => {
    const { c, ct } = await 带签约的学员();
    const res = await deleteContract(ct.id, c.id, { followStatus: "随便写的", decisionStatus: "了解中" });
    expect(res.ok).toBe(false);
    expect(await prisma.contract.count({ where: { customerId: c.id } })).toBe(1); // 校验不过就不该删
  });
});
