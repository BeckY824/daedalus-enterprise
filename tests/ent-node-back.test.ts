import { describe, expect, it, beforeEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "QA", email: "qa-back", role: "SALES", title: "", avatar: null } as { id: string; name: string; email: string; role: string; title: string; avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => mocks.user, requireUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/app/(app)/projects/[id]/ProjectDetail", () => ({ default: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 默认组织规则 } from "@/lib/project-core/org-rules";
import { 有账不能退话, 合同锁退话 } from "@/lib/project/node-back-gate";
import { 隐藏潜客培育不能进 } from "@/lib/project-core/db";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 取项目补画像记录们, 取撤销现况 } from "@/lib/project/profile-receipts";
import { 改项目节点 } from "@/app/(app)/projects/actions";
import { 写能力开关 } from "@/lib/capability-store";
import { 推进下一步 } from "@/lib/project-core/profile-undo-hint";
import { 上一步节点 } from "@/lib/project/node-back";
import { 企业版字典 } from "@/lib/project-core/nodes";

/** 节点卡「更多」里「退回上一步」退到哪：只退同一大阶段的前一个节点 */
describe("退回上一步退到哪", () => {
  const 字典 = 企业版字典;
  const 阶段 = ["线索", "商机", "订单"] as const;

  it("阶段里往后的节点都退到前一个；阶段第一个节点（含订单第一个）不摆", () => {
    for (const phase of 阶段) {
      const 列 = 字典.节点们[phase];
      expect(上一步节点({ phase, node: 列[0] }, 字典, false)).toBeNull();
      for (let i = 1; i < 列.length; i++) expect(上一步节点({ phase, node: 列[i] }, 字典, false)).toBe(列[i - 1]);
    }
  });

  it("有结局的、认不出节点的不摆", () => {
    expect(上一步节点({ phase: "订单", node: 字典.节点们.订单[1], result: "异常状态" }, 字典, false)).toBeNull();
    expect(上一步节点({ phase: "商机", node: "没有这个节点" }, 字典, false)).toBeNull();
  });

  it("隐藏潜客培育开着：线索第二个节点不往潜客培育退", () => {
    const 第二 = { phase: "线索", node: 字典.节点们.线索[1] };
    expect(上一步节点(第二, 字典, false)).toBe(字典.节点们.线索[0]);
    expect(上一步节点(第二, 字典, true)).toBeNull();
  });
});

describe("项目页带给界面的可退到，和照它退一步", () => {
  afterAll(async () => { await prisma.$disconnect(); });
  const 列 = 企业版字典.节点们.订单;
  let 负责人: string, 同事: string, 项目: string;
  const 读 = async (id: string) => {
    mocks.user = { ...mocks.user, id, name: id };
    忘掉企业版范围();
    const 载 = await 以谁的身份(id, () => 读项目详情(mocks.user as never, 项目));
    if (载.种 !== "有") throw new Error(`没给详情：${载.种}`);
    return 载.props.p;
  };

  beforeEach(async () => {
    await resetDb();
    invalidateSettingsCache();
    忘掉企业版范围();
    const 人 = (email: string) => prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } }).then((u) => u.id);
    负责人 = await 人("back-own");
    同事 = await 人("back-mate");
    await prisma.entMember.createMany({ data: [负责人, 同事].map((userId) => ({ userId, bizRole: "sales" })) });
    const 客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13800000003", salesOwnerId: 负责人 } })).id;
    项目 = (await prisma.project.create({ data: { name: "退回项目", customerId: 客户, ownerId: 负责人, creatorId: 负责人, phase: "订单", node: 列[2] } })).id;
    await prisma.projectMember.create({ data: { projectId: 项目, userId: 同事 } });
  });

  it("负责人：带上一个节点；照它退，节点、节点记录、操作日志都对，刷新后继续能退；到订单第一个节点不再带", async () => {
    expect((await 读(负责人)).可退到).toBe(列[1]);
    const r = await 改项目节点(项目, { phase: "订单", node: 列[1] }, null, { 期望在: { phase: "订单", node: 列[2] } }, "改进程");
    expect(r).toMatchObject({ ok: true, 变了: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 项目 } })).node).toBe(列[1]);
    expect(await prisma.projectNodeLog.findFirst({ where: { projectId: 项目, fromNode: 列[2], toNode: 列[1] } })).not.toBeNull();
    expect(await prisma.auditLog.count({ where: { entityId: 项目, summary: { contains: `改到 订单·${列[1]}（退回）` } } })).toBe(1);
    expect((await 读(负责人)).可退到).toBe(列[0]);
    await prisma.project.update({ where: { id: 项目 }, data: { node: 列[0] } });
    expect((await 读(负责人)).可退到).toBeUndefined();
  });

  it("看得到项目但改不了节点的人（进了组的同事）不带，硬退服务端也拒", async () => {
    const p = await 读(同事);
    expect(p.能改节点).toBe(false);
    expect(p.可退到).toBeUndefined();
    expect(await 改项目节点(项目, { phase: "订单", node: 列[1] })).toMatchObject({ ok: false });
  });

  it("首款到账：财务板块开着、合同金额已有时不给退回签订合同；关着照给；没填合同金额照给", async () => {
    await prisma.project.update({ where: { id: 项目 }, data: { phase: "商机", node: "首款到账", contractAmount: 1000 } });
    const 开板块 = async (v: boolean) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", v); invalidateSettingsCache(); };
    await 开板块(true);
    expect((await 读(负责人)).可退到).toBeUndefined();
    await 开板块(false);
    expect((await 读(负责人)).可退到).toBe("签订合同");
    await 开板块(true);
    await prisma.project.update({ where: { id: 项目 }, data: { contractAmount: null } });
    expect((await 读(负责人)).可退到).toBe("签订合同");
  });

  it("合同只录在合同表（项目那格空）：多合同开着时不给退、撤销提示指向发起变更；多合同关着照原样", async () => {
    await prisma.project.update({ where: { id: 项目 }, data: { phase: "商机", node: "首款到账", contractAmount: null } });
    await prisma.entProjectContract.create({ data: { projectId: 项目, kind: "主合同", amount: 1000, currency: "CNY", status: "生效", createdById: 负责人 } });
    const 号 = "00000000-0000-4000-8000-000000000001";
    await prisma.auditLog.create({ data: { userId: 负责人, userName: "back-own", action: "ai_apply", entity: "Ai", entityId: "project_profile", summary: "补画像", detail: JSON.stringify({ 项目, 画像: { 号, 项目, 写入: [{ 键: "budgetLevel", 旧: [], 新: ["预算充足"] }], 可撤: false } }) } });
    const 看 = { id: 负责人, name: "back-own", role: "SALES" };
    const 取 = async () => {
      const 页 = (await 读(负责人)).可退到;
      return 以谁的身份(负责人, async () => ({ 页, 现况: (await 取撤销现况(看, 项目))?.合同锁, 回执: (await 取项目补画像记录们(项目, 看))[0]?.指引.推进 }));
    };
    for (const k of ["finance-mgmt", "finance-board", "multi-contract"]) await 写能力开关(k as never, true);
    invalidateSettingsCache();
    const 开 = await 取();
    expect(开.页).toBeUndefined();
    expect(开.现况).toBe(true);
    expect(开.回执).toContain("发起变更");
    expect(开.回执).not.toContain("退回上一步");
    await 写能力开关("multi-contract" as never, false);
    invalidateSettingsCache();
    const 关 = await 取();
    expect(关.页).toBeDefined();
    expect(关.现况).toBe(false);
    expect(关.回执).toContain("退回上一步");
  });

  describe("退回解开合同金额锁的服务端拦（T-1270）", () => {
    const 签 = { phase: "商机", node: "签订合同" }, 后 = { phase: "商机", node: "首款到账" };
    const 开板块 = async (v: boolean) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", v); invalidateSettingsCache(); };
    const 撤销 = () => 改项目节点(项目, 签, null, { 期望在: 后, 是撤销: true }, "改进程");
    const 退回 = () => 改项目节点(项目, 签, null, { 期望在: 后 }, "改进程"); // 按钮真发的参数
    const 现节点 = async () => (await prisma.project.findUniqueOrThrow({ where: { id: 项目 } })).node;
    const 记回款 = (confirmed: boolean) => prisma.entProjectPayment.create({ data: { projectId: 项目, paidAt: new Date(0), currency: "CNY", amount: 100, confirmedAt: confirmed ? new Date(0) : null } });

    beforeEach(async () => {
      mocks.user = { ...mocks.user, id: 负责人, name: 负责人, role: "SALES" };
      忘掉企业版范围();
      await prisma.project.update({ where: { id: 项目 }, data: { ...后, contractAmount: 1000 } });
      await 开板块(true);
    });

    it("刚签完当场撤销，没到账没开票：撤得了", async () => {
      expect(await 撤销()).toMatchObject({ ok: true, 变了: true });
      expect(await 现节点()).toBe("签订合同");
    });

    it("刚签完当场撤销，已有到账（财务未确认也算）或未作废发票：拒，写原因", async () => {
      const 款 = await 记回款(false);
      expect(await 撤销()).toMatchObject({ ok: false, error: 有账不能退话 });
      await prisma.entProjectPayment.delete({ where: { id: 款.id } });
      await prisma.entProjectInvoice.create({ data: { projectId: 项目, amount: 100, currency: "CNY" } });
      expect(await 撤销()).toMatchObject({ ok: false, error: 有账不能退话 });
      expect(await 现节点()).toBe("首款到账");
    });

    it("首款已确认再退回：拒", async () => {
      await 记回款(true);
      expect(await 退回()).toMatchObject({ ok: false, error: 有账不能退话 });
      expect(await 现节点()).toBe("首款到账");
    });

    it("财务板块没开：有账也照旧退得回", async () => {
      await 记回款(true);
      await 开板块(false);
      expect(await 退回()).toMatchObject({ ok: true, 变了: true });
      expect(await 现节点()).toBe("签订合同");
    });

    it("系统管理员退：同一把尺", async () => {
      await prisma.user.update({ where: { id: 负责人 }, data: { role: "ADMIN" } });
      mocks.user = { ...mocks.user, role: "ADMIN" };
      忘掉企业版范围();
      await 记回款(true);
      expect(await 退回()).toMatchObject({ ok: false, error: 有账不能退话 });
      expect(await 现节点()).toBe("首款到账");
    });

    it("旧页面没刷新点退回（无账、合同金额已有）：拒", async () => {
      expect(await 退回()).toMatchObject({ ok: false, error: 合同锁退话 });
      expect(await 现节点()).toBe("首款到账");
    });

    it("隐藏潜客培育开着：页面改节点退进潜客培育被拒，撤销不拦", async () => {
      const [培育, 下一个] = 企业版字典.节点们.线索;
      await setSetting("orgRules", { ...默认组织规则, 阶段: { ...默认组织规则.阶段, 隐藏潜客培育: true } });
      invalidateSettingsCache();
      await prisma.project.update({ where: { id: 项目 }, data: { phase: "线索", node: 下一个 } });
      const 到 = { phase: "线索", node: 培育 };
      expect(await 改项目节点(项目, 到, null, { 期望在: { phase: "线索", node: 下一个 } }, "改进程")).toMatchObject({ ok: false, error: 隐藏潜客培育不能进 });
      expect(await 现节点()).toBe(下一个);
      expect(await 改项目节点(项目, 到, null, { 期望在: { phase: "线索", node: 下一个 }, 是撤销: true }, "改进程")).toMatchObject({ ok: true, 变了: true });
    });
  });
});

describe("合同锁着时撤销提示不指向退回上一步", () => {
  it("只说合同已签好和发起变更", () => {
    const 句 = 推进下一步({ 合同锁: true, 能管: true, 负责人名: null, 自己负责: true, 能领: false, 自己放的: false });
    expect(句).toContain("要改合同请点“发起变更”");
    expect(句).not.toContain("退回上一步");
  });
});
