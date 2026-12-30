/**
 * T-0562 联动-C（F-085 延伸）：复盘页「任务」页签补下属逾期的项目下一步。
 * 3 层组织（上级 / 下属 / 下属的下属）+ 一个无关人；下属逾期 2 条 + 今天到期 1 条 + 公海客户项目 1 条 + 待确认共享 1 条。
 * 范围 = 看板的人（同这页的计划 / 待办）；时钟固定注入 new Date(1_700_000_000_000)，不取真实今天，不写日历日期；号码用 138 0000 段。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const mocks = vi.hoisted(() => ({ user: null as unknown as { id: string; name: string; email: string; role: string; title: string; avatar: null } }));
const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-link-c-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, redirect: () => { throw new Error("REDIRECT"); } }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 看板的人 } from "@/lib/project/board-member";
import { 复盘项目下一步逾期of } from "@/packs/board/lib/board-project-next-db";
import { 北京今天零点 } from "@/lib/roster-week";

const 现在 = new Date(1_700_000_000_000);
const 零点 = 北京今天零点(现在);
const 小时 = 3_600_000;
const 人们 = [
  { id: "lkc_boss", bizRole: "sales_mgr", managerId: null },
  { id: "lkc_mid", bizRole: "sales_mgr", managerId: "lkc_boss" },
  { id: "lkc_sub", bizRole: "sales", managerId: "lkc_mid" },
  { id: "lkc_out", bizRole: "sales", managerId: null },
];
const 以 = <T,>(id: string, fn: () => Promise<T>): Promise<T> => {
  mocks.user = { id, name: id, email: `${id}@x.com`, role: "SALES", title: "", avatar: null };
  忘掉企业版范围();
  return 以谁的身份(id, fn);
};
/** 复盘页那一段：范围 = 只看 ?? 谁（同 overview/page.tsx） */
const 看 = (id: string) => 以(id, async () => {
  const 人 = await 看板的人(mocks.user, undefined);
  return 复盘项目下一步逾期of(人.只看 ?? 人.谁, mocks.user, 现在);
});
const 建 = (name: string, 时: number, customerId: string, o: { owner?: string; text?: string; deletedAt?: Date } = {}) =>
  raw.project.create({ data: { name, customerId, ownerId: o.owner ?? "lkc_sub", creatorId: o.owner ?? "lkc_sub", nextStepAt: new Date(零点.getTime() + 时), nextStepText: o.text ?? "跟进", ...(o.deletedAt ? { deletedAt: o.deletedAt } : {}) } });

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["EntShareConfirm", "EntFollowUpMeta", "EntBlocker", "FollowUpProject", "ProjectMember", "ProjectContact", "ProjectCustomer", "ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const u of 人们) await raw.user.create({ data: { id: u.id, email: `${u.id}@x.com`, name: u.id, password: "x", role: "SALES" } });
  await raw.entMember.createMany({ data: 人们.map((u) => ({ userId: u.id, bizRole: u.bizRole, managerId: u.managerId })) });
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  const 客户 = (name: string, phone: string) => raw.customer.create({ data: { name, phone, salesOwnerId: "lkc_sub" } }).then((c) => c.id);
  const 普 = await 客户("QA-联动C客户", "13800005621");
  const 公 = await 客户("QA-联动C公海客户", "13800005622");
  await raw.customerPool.create({ data: { customerId: 公 } });
  await 建("逾期甲", -48 * 小时, 普);
  await 建("逾期乙", -2 * 小时, 普);
  await 建("今天到期", 2 * 小时, 普);
  await 建("公海项目", -2 * 小时, 公, { text: "回电 13800005623" });
  const 待 = await 建("待确认共享", -2 * 小时, 普, { deletedAt: 现在 });
  await raw.entShareConfirm.create({ data: { projectId: 待.id, customerId: 普, creatorId: "lkc_sub", state: "待确认", createdAt: 现在 } });
  // 上级自己名下的逾期也属于范围；无关人名下的不能漏给别人
  await 建("无关人逾期", -2 * 小时, 普, { owner: "lkc_out" });
});

afterAll(async () => {
  vi.useRealTimers();
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

describe("T-0562 复盘页任务页签：下属逾期的项目下一步", () => {
  it("上级看到下属逾期 2 条 + 公海那条（打码）；不含今天到期、待确认共享、无关人的", async () => {
    const r = await 看("lkc_boss");
    expect(r.总数).toBe(3);
    expect(r.行.map((x) => x.项目名).sort()).toEqual(["公海项目", "逾期乙", "逾期甲"].sort());
    expect(r.行.length).toBe(r.总数); // 页签数字 = 行数
    const 公 = r.行.find((x) => x.项目名 === "公海项目")!;
    expect(公.在公海).toBe(true);
    expect(公.下一步).not.toContain("13800005623");
    expect(r.行.some((x) => x.项目名.includes("今天") || x.项目名.includes("待确认") || x.项目名.includes("无关"))).toBe(false);
    // 逾期最近的先摆（同日程页逾期段：时间降序）
    expect(r.行.at(-1)!.项目名).toBe("逾期甲");
  });

  it("中间一层也看得到下属的下属；下属自己看到自己的、不含公海项目（口径更正：个人视角不含公海，P-看-03）", async () => {
    expect((await 看("lkc_mid")).总数).toBe(3);
    const r = await 看("lkc_sub");
    expect(r.总数).toBe(2);
    expect(r.行.map((x) => x.项目名).sort()).toEqual(["逾期乙", "逾期甲"]);
    // 只看 = 单个 id 且是我：同样不含公海；换成所选成员（别人）仍保留并打码
    expect((await 以("lkc_sub", () => 复盘项目下一步逾期of("lkc_sub", mocks.user, 现在))).总数).toBe(2);
    expect((await 以("lkc_boss", () => 复盘项目下一步逾期of("lkc_sub", mocks.user, 现在))).总数).toBe(3);
  });

  it("轻取后详情为空（总数 > 0、行为空）时不出空标题", async () => {
    const { default: BoardProjectNext } = await import("@/packs/board/ui/overview/BoardProjectNext");
    expect(BoardProjectNext({ 行: [], 总数: 3, 范围词: "团队", 只有我: false })).toBeNull();
  });

  it("无关人只看到自己名下的，看不到这一圈", async () => {
    const r = await 看("lkc_out");
    expect(r.行.map((x) => x.项目名)).toEqual(["无关人逾期"]);
  });

  it("范围为空（没设业务角色）= 谁都不数", async () => {
    expect(await 以("lkc_boss", () => 复盘项目下一步逾期of([], mocks.user, 现在))).toEqual({ 总数: 0, 行: [] });
  });
});
