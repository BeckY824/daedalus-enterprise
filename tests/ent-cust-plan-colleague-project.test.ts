/**
 * 客户详情页待办计划只留我看得到的（P0-3，P-看-12、P-界面-62、P-转-10）：销售看客户甲，同事 B 在甲名下自己的项目上的计划不给标题 / 负责人 / 链接，只数条数；
 * 没挂项目的（含市场转销售后市场留下的）、挂在我看得到的项目上的、本人的照旧给。销售、销售管理、总管理、系统管理员各走一遍（真库、真组织架构）。
 * 可见项目 id 用 客户页沟通两样 第三样（和沟通记录同一份，不另查库）。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-cplan-scope-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 在推项目条件 } from "@/lib/project/active";
import { 客户页沟通两样 } from "@/lib/enterprise/customer-follow-feed";
import { 滤同事项目计划, 数同事在推项目的计划, 藏无项目of } from "@/lib/enterprise/plan-owner-view";
import { 权限组织 } from "@/lib/enterprise/org";
import { 跨客户计划可见条件, 计划项目被省略 } from "@/lib/enterprise/customer-follow-feed";
import { 取详情, 未完成轻列表, 取计划页 } from "@/lib/plans-page";
import { 读每组 } from "@/lib/plans-groups";
import { 跨客户待办可见条件 } from "@/lib/enterprise/customer-follow-feed";
import { 同事项目计划挡, 同事待办挡, 别人待办话, 同事待办话 } from "@/lib/enterprise/plan-project-guard";


const 销售A = "cplan_a";
const 销售B = "cplan_b";
const 销管 = "cplan_mgr";
const 总管 = "cplan_boss";
const 管理员 = "cplan_admin";
const 市场 = "cplan_mkt";
let 甲: string;
let A项目: string;
let B项目: string;
const 基准 = 1_900_000_000_000; // 固定注入的时钟（毫秒常量），计划时间 = 基准 + 偏移
const 计划: Record<string, string> = {};

async function 排(subject: string, ownerId: string, projectId: string | null, 天: number) {
  计划[subject] = (await raw.followPlan.create({ data: { customerId: 甲, ownerId, subject, method: "PHONE", plannedAt: new Date(基准 + (365 + 天) * 864e5), projectId } })).id;
}
/** 页面的做法：看得到的项目 id（第三样）+ 滤；取 20 条按计划时间 */
async function 页(me: { id: string; role?: string }, 藏无项目?: { 例外人: ReadonlySet<string> } | null) {
  const [, , 可见] = await 以谁的身份(me.id, () => 客户页沟通两样(me, 甲));
  const 全 = await raw.followPlan.findMany({ where: { customerId: 甲, done: false }, orderBy: [{ plannedAt: "asc" }, { id: "asc" }], take: 20 });
  const { 留下, 隐藏数 } = 滤同事项目计划(全, 可见, me.id, 藏无项目);
  return { 可见, 标题们: 留下.map((p) => p.subject), 隐藏数 };
}

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["EntFollowUpMeta", "EntBlocker", "FollowUpProject", "ProjectMember", "ProjectContact", "ProjectCustomer", "ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const id of [销售A, 销售B, 销管, 市场]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES" } });
  for (const id of [总管, 管理员]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "ADMIN" } });
  await raw.entMember.createMany({ data: [
    { userId: 销管, bizRole: "sales_mgr" },
    { userId: 销售A, bizRole: "sales", managerId: 销管 },
    { userId: 销售B, bizRole: "sales", managerId: 销管 },
    { userId: 市场, bizRole: "marketing_mgr" },
    { userId: 总管, bizRole: "director" },
    { userId: 管理员, bizRole: "admin" },
  ] });
  甲 = (await raw.customer.create({ data: { name: "QA-计划客户甲", phone: "13800002701", salesOwnerId: 销售A } })).id;
  A项目 = (await raw.project.create({ data: { name: "QA-A的项目", customerId: 甲, ownerId: 销售A, creatorId: 销售A } })).id;
  B项目 = (await raw.project.create({ data: { name: "QA-B的项目", customerId: 甲, ownerId: 销售B, creatorId: 销售B } })).id;
  await 排("A项目计划", 销售A, A项目, 1);
  await 排("B项目计划", 销售B, B项目, 2);
  await 排("市场留下的客户层计划", 市场, null, 3); // P-转-10：市场转销售后留在市场手里、没挂项目
  await 排("A客户层计划", 销售A, null, 4);
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  忘掉企业版范围();
});
beforeEach(() => {
  process.env.CRM_ENTERPRISE = "1";
  忘掉企业版范围();
});
afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

describe("客户页待办计划：同事项目上的只数条数（P-看-12、P-界面-62）", () => {
  it("销售：自己项目的、没挂项目的（含市场留下的）照给；同事项目的计划标题不给，只数 1 条", async () => {
    const r = await 页({ id: 销售A });
    expect(r.可见.has(A项目)).toBe(true);
    expect(r.可见.has(B项目)).toBe(false);
    expect(r.标题们).toEqual(["A项目计划", "市场留下的客户层计划", "A客户层计划"]);
    expect(r.标题们).not.toContain("B项目计划");
    expect(r.隐藏数).toBe(1);
  });
  it("销售管理（A、B 的上级）：两个项目都看得到，不隐藏", async () => {
    const r = await 页({ id: 销管 });
    expect(r.可见.has(A项目) && r.可见.has(B项目)).toBe(true);
    expect(r.标题们).toContain("B项目计划");
    expect(r.隐藏数).toBe(0);
  });
  it("总管理：全部看得到，不隐藏", async () => {
    const r = await 页({ id: 总管, role: "ADMIN" });
    expect(r.可见.has(A项目) && r.可见.has(B项目)).toBe(true);
    expect(r.标题们).toHaveLength(4);
    expect(r.隐藏数).toBe(0);
  });
  it("系统管理员：全部看得到，不隐藏", async () => {
    const r = await 页({ id: 管理员, role: "ADMIN" });
    expect(r.可见.has(A项目) && r.可见.has(B项目)).toBe(true);
    expect(r.标题们).toHaveLength(4);
    expect(r.隐藏数).toBe(0);
  });
  it("P-转-10 防回退：市场转销售后，市场留下的没挂项目的计划，销售仍看得到、不进隐藏数", async () => {
    const r = await 页({ id: 销售A });
    expect(r.标题们).toContain("市场留下的客户层计划");
  });
  it("E-925：客户负责人（销售 A）看别人名下不挂项目的计划：同事的、市场留下的都藏起来进条数（E-927），自己的照给", async () => {
    await 排("B客户层计划", 销售B, null, 7);
    const r = await 页({ id: 销售A }, { 例外人: new Set<string>() });
    expect(r.标题们).toEqual(["A项目计划", "A客户层计划"]);
    expect(r.标题们).not.toContain("B客户层计划");
    expect(r.标题们).not.toContain("市场留下的客户层计划");
    expect(r.隐藏数).toBe(3); // B 项目计划 + 市场留下的 + B 客户层计划
    const 全 = await raw.followPlan.findMany({ where: { customerId: 甲, done: false } });
    const { 隐藏 } = 滤同事项目计划(全, new Set([A项目]), 销售A, { 例外人: new Set<string>() });
    // 不挂项目的（别人名下）算进条数，挂在项目上的仍只数还在推的（这里 B 项目在推）
    expect(数同事在推项目的计划(隐藏, new Set([B项目]))).toBe(3);
    expect(数同事在推项目的计划(隐藏, new Set<string>())).toBe(2);
  });
  it("滤同事项目计划 不传 藏无项目 = 默认不藏无项目的（谁该传由 藏无项目of 定，见下面各角色用例）", async () => {
    const r = await 页({ id: 销管 });
    expect(r.标题们).toContain("B客户层计划");
    expect(r.隐藏数).toBe(0);
  });
  describe("藏无项目of：哪些角色触发隐藏（页面 / AI 客户详情 / AI 通用查数 / 服务端挡共用）", () => {
    const 角色们 = [["销售", 销售A], ["销售管理", 销管], ["系统管理员（总管理）", 总管]] as const;
    it("系统管理员当客户负责人 → 不藏；服务端放", async () => {
      const org = await 权限组织();
      expect(藏无项目of(org, { id: 总管, role: "ADMIN" }, 总管, [销售B, 市场])).toBeNull();
      await raw.customer.update({ where: { id: 甲 }, data: { salesOwnerId: 总管 } });
      try {
        const id = (await raw.followPlan.findFirst({ where: { customerId: 甲, subject: "B客户层计划" } }))!.id;
        expect(await 同事项目计划挡({ id: 总管, role: "ADMIN" }, id)).toBeNull();
      } finally { await raw.customer.update({ where: { id: 甲 }, data: { salesOwnerId: 销售A } }); }
    });
    it("销售管理当客户负责人 → 下属不挂项目的计划要藏、要挡；市场留下的也藏、也挡（E-927）", async () => {
      const org = await 权限组织();
      const 藏 = 藏无项目of(org, { id: 销管 }, 销管, [销售B, 市场]);
      expect(藏).not.toBeNull();
      expect([...藏!.例外人]).toEqual([]);
      await raw.customer.update({ where: { id: 甲 }, data: { salesOwnerId: 销管 } });
      try {
        const 全 = await raw.followPlan.findMany({ where: { customerId: 甲, projectId: null, done: false } });
        expect(滤同事项目计划(全, new Set(), 销管, 藏).留下.map((p) => p.subject).sort()).toEqual([]);
        const b = (await raw.followPlan.findFirst({ where: { customerId: 甲, subject: "B客户层计划" } }))!.id;
        const m = 计划["市场留下的客户层计划"];
        expect(await 同事项目计划挡({ id: 销管 }, b)).toContain("看不到");
        expect(await 同事项目计划挡({ id: 销管 }, m)).toContain("看不到");
      } finally { await raw.customer.update({ where: { id: 甲 }, data: { salesOwnerId: 销售A } }); }
    });
    it("销售管理 / 总管理 / 系统管理员 / 销售 B 不是客户负责人 → 不藏、服务端放", async () => {
      const org = await 权限组织();
      for (const [, id] of [...角色们, ["销售B", 销售B]] as const) {
        if (id === 销售A) continue;
        expect(藏无项目of(org, { id }, 销售A, [销售B, 市场])).toBeNull();
      }
      const b = (await raw.followPlan.findFirst({ where: { customerId: 甲, subject: "B客户层计划" } }))!.id;
      expect(await 同事项目计划挡({ id: 销管 }, b)).toBeNull();
      expect(await 同事项目计划挡({ id: 总管, role: "ADMIN" }, b)).toBeNull();
    });
    it("项目负责人 B 不是客户负责人 → 不藏；客户负责人 A 对 B 的不挂项目计划藏、对市场留下的也藏（E-927）", async () => {
      const org = await 权限组织();
      expect(藏无项目of(org, { id: 销售B }, 销售A, [销售A])).toBeNull();
      const 藏 = 藏无项目of(org, { id: 销售A }, 销售A, [销售B, 市场]);
      expect([...藏!.例外人]).toEqual([]);
      const b = (await raw.followPlan.findFirst({ where: { customerId: 甲, subject: "B客户层计划" } }))!.id;
      expect(await 同事项目计划挡({ id: 销售A }, b)).toContain("看不到");
      expect(await 同事项目计划挡({ id: 销售A }, 计划["市场留下的客户层计划"])).toContain("看不到");
    });
    it("渠运留下的 → 也藏（E-927，例外人恒空）", async () => {
      const 渠 = "cplan_chan";
      await raw.user.create({ data: { id: 渠, email: `${渠}@x.com`, name: 渠, password: "x", role: "SALES" } });
      await raw.entMember.create({ data: { userId: 渠, bizRole: "channel_ops" } });
      忘掉企业版范围();
      const org = await 权限组织();
      expect([...藏无项目of(org, { id: 销售A }, 销售A, [渠, 销售B])!.例外人]).toEqual([]);
    });
    it("未知客户负责人 / 组织读不到 → 不藏", async () => {
      expect(藏无项目of(null, { id: 销售A }, 销售A, [销售B])).toBeNull();
      expect(藏无项目of(await 权限组织(), { id: 销售A }, null, [销售B])).toBeNull();
    });
  });
  describe("AI 通用查数查「跟进计划」：同客户页口径（跨客户计划可见条件）", () => {
    const 查 = async (me: { id: string; role?: string }) => {
      const 条件 = await 以谁的身份(me.id, () => 跨客户计划可见条件(me));
      const 行 = await raw.followPlan.findMany({ where: { customerId: 甲, ...(条件 ? { AND: [条件] } : {}) } });
      return 行.map((p) => p.subject);
    };
    it("客户负责人 A：查不到同事项目上的、不挂项目的同事计划主题；自己的照给、市场留下的也不给（E-927）", async () => {
      const 们 = await 查({ id: 销售A });
      expect(们).toContain("A项目计划");
      expect(们).toContain("A客户层计划");
      expect(们).not.toContain("市场留下的客户层计划");
      expect(们).not.toContain("B项目计划");
      expect(们).not.toContain("B客户层计划");
    });
    it("系统管理员照常：全部看得到（不加滤）", async () => {
      expect(await 以谁的身份(总管, () => 跨客户计划可见条件({ id: 总管, role: "ADMIN" }))).toBeNull();
      const 们 = await 查({ id: 总管, role: "ADMIN" });
      expect(们).toEqual(expect.arrayContaining(["B项目计划", "B客户层计划", "A项目计划"]));
    });
    it("销售管理不是客户负责人：看得到下属项目的计划、下属不挂项目的计划", async () => {
      const 们 = await 查({ id: 销管 });
      expect(们).toEqual(expect.arrayContaining(["B项目计划", "B客户层计划"]));
    });
    it("名单接近上限（480 个同事项目有计划）：不抛 P2029，同事项目的计划仍不给；两边都超门槛（看得到 520、看不到 600）走宁少给并打标记", async () => {
      const 造 = async (n: number, 前缀: string, 负责人 = 销售B) => {
        const ids: string[] = [];
        for (let i = 0; i < n; i += 100) {
          const 批 = Array.from({ length: Math.min(100, n - i) }, (_, k) => `${前缀}${i + k}`);
          await raw.project.createMany({ data: 批.map((id) => ({ id, name: id, customerId: 甲, ownerId: 负责人, creatorId: 负责人 })) });
          await raw.followPlan.createMany({ data: 批.map((id) => ({ customerId: 甲, ownerId: 负责人, subject: `量-${id}`, method: "PHONE", plannedAt: new Date(基准), projectId: id })) });
          ids.push(...批);
        }
        return ids;
      };
      const 批ids = await 造(480, "bulkp-");
      try {
        const 条件 = await 以谁的身份(销售A, () => 跨客户计划可见条件({ id: 销售A }));
        expect(条件).not.toBeNull();
        expect(计划项目被省略.has(条件!)).toBe(false);
        const 行 = await raw.followPlan.findMany({ where: { AND: [条件!] } });
        const 们 = 行.map((p) => p.subject);
        expect(们).toContain("A项目计划");
        expect(们.some((x) => x.startsWith("量-"))).toBe(false);
        // 看得到的一边接近上限（490 个本人项目，对面只有 480 个同事项目）：走 notIn 一边，不抛，本人项目的计划都给
        批ids.push(...(await 造(490, "bulkm-", 销售A)));
        const 条件1 = await 以谁的身份(销售A, () => 跨客户计划可见条件({ id: 销售A }));
        expect(计划项目被省略.has(条件1!)).toBe(false);
        const 本人量 = (await raw.followPlan.findMany({ where: { AND: [条件1!] } })).filter((p) => p.subject.startsWith("量-bulkm-")).length;
        expect(本人量).toBe(490);
        expect((await raw.followPlan.findMany({ where: { AND: [条件1!] } })).some((p) => p.subject.startsWith("量-bulkp-"))).toBe(false);
        批ids.push(...(await 造(120, "bulkq-")), ...(await 造(520, "bulka-", 销售A))); // 看得到的 520、看不到的 600，两边都过 500
        const 条件2 = await 以谁的身份(销售A, () => 跨客户计划可见条件({ id: 销售A }));
        expect(计划项目被省略.has(条件2!)).toBe(true);
        const 们2 = (await raw.followPlan.findMany({ where: { AND: [条件2!] } })).map((p) => p.subject);
        expect(们2.some((x) => x.startsWith("量-bulkp-") || x.startsWith("量-bulkq-"))).toBe(false);
        expect(们2).toContain("A客户层计划");
        expect(们2).not.toContain("B客户层计划");
        expect(们2).not.toContain("市场留下的客户层计划");
      } finally {
        await raw.followPlan.deleteMany({ where: { projectId: { in: 批ids } } });
        await raw.project.deleteMany({ where: { id: { in: 批ids } } });
      }
    });
    it("条线总管理（director、设了业务线、无系统管理员标记）当客户负责人：别人名下不挂项目的计划被藏，市场留下的也藏（E-927）", async () => {
      const 线总 = "cplan_linedir";
      await raw.user.create({ data: { id: 线总, email: `${线总}@x.com`, name: 线总, password: "x", role: "SALES" } });
      const 客户 = (await raw.customer.create({ data: { name: "QA-计划客户线总", phone: "13800002799", salesOwnerId: 线总 } })).id;
      await raw.entMember.create({ data: { userId: 线总, bizRole: "director", line: "内贸" } });
      await raw.followPlan.createMany({ data: [
        { customerId: 客户, ownerId: 销售B, subject: "线总-B无项目", method: "PHONE", plannedAt: new Date(基准) },
        { customerId: 客户, ownerId: 市场, subject: "线总-市场留下", method: "PHONE", plannedAt: new Date(基准) },
      ] });
      try {
        忘掉企业版范围();
        const 条件 = await 以谁的身份(线总, () => 跨客户计划可见条件({ id: 线总 }));
        expect(条件).not.toBeNull();
        const 们 = (await raw.followPlan.findMany({ where: { customerId: 客户, AND: [条件!] } })).map((p) => p.subject);
        expect(们).not.toContain("线总-B无项目");
        expect(们).not.toContain("线总-市场留下");
      } finally {
        await raw.followPlan.deleteMany({ where: { customerId: 客户 } });
        await raw.customer.delete({ where: { id: 客户 } });
        await raw.entMember.deleteMany({ where: { userId: 线总 } });
        await raw.user.delete({ where: { id: 线总 } });
        忘掉企业版范围();
      }
    });
    it("接线：AI 通用查数对「跟进计划」套同一条件", () => {
      const src = fs.readFileSync(path.resolve(__dirname, "../src/lib/agent/tools.ts"), "utf8");
      expect(src).toContain('规格.表 === "跟进计划"');
      expect(src).toContain("跨客户计划可见条件(await 读我(ctx.userId))");
      expect(src).toContain("计划项目被省略.has(可见计划)");
    });
  });
  it("本人的计划永远留下：B 的计划挂在 B 项目上，B 自己看得到；A 的不受影响", async () => {
    const { 留下, 隐藏数 } = 滤同事项目计划([{ ownerId: 销售B, projectId: B项目 }], new Set<string>(), 销售B);
    expect(留下).toHaveLength(1);
    expect(隐藏数).toBe(0);
  });
  it("隐藏数只数还在推的同事项目：已结束 / 在公海里的同事项目上的计划不数", async () => {
    const 结束 = (await raw.project.create({ data: { name: "QA-B已结束项目", customerId: 甲, ownerId: 销售B, creatorId: 销售B, result: "流失" } })).id;
    const 公海 = (await raw.project.create({ data: { name: "QA-B公海项目", customerId: 甲, ownerId: 销售B, creatorId: 销售B, pooledAt: new Date(基准) } })).id;
    await 排("B已结束项目计划", 销售B, 结束, 5);
    await 排("B公海项目计划", 销售B, 公海, 6);
    const 全 = await raw.followPlan.findMany({ where: { customerId: 甲, done: false }, orderBy: [{ plannedAt: "asc" }, { id: "asc" }], take: 20 });
    const { 隐藏 } = 滤同事项目计划(全, new Set([A项目]), 销售A);
    expect(隐藏.map((p) => p.subject).sort()).toEqual(["B公海项目计划", "B已结束项目计划", "B项目计划"]);
    const 在推 = new Set((await raw.project.findMany({ where: { id: { in: [...new Set(隐藏.map((p) => p.projectId!))] }, ...在推项目条件 }, select: { id: true } })).map((x) => x.id));
    expect(数同事在推项目的计划(隐藏, 在推)).toBe(1);
  });
  describe("待办（Task）同藏（E-925 二）：同事的待办客户负责人看不到、服务端也挡", () => {
    const 待办: Record<string, string> = {};
    const 造待办 = async (title: string, ownerId: string, done = false) => {
      待办[title] = (await raw.task.create({ data: { customerId: 甲, ownerId, title, done, doneAt: done ? new Date(基准) : null, dueAt: new Date(基准 + 400 * 864e5) } })).id;
    };
    beforeAll(async () => {
      await 造待办("A自己待办", 销售A);
      await 造待办("B待办", 销售B);
      await 造待办("市场留下待办", 市场);
      await 造待办("渠运留下已完成待办", 市场, true);
    });
    afterAll(async () => { await raw.task.deleteMany({ where: { id: { in: Object.values(待办) } } }); });
    /** 页面的做法（page.tsx）：要藏时留本人的，被藏的未完成条数并进「同事还有 N 条待办」 */
    async function 页待办(me: { id: string; role?: string }, 负责人: string) {
      const org = await 权限组织();
      const 藏 = 藏无项目of(org, me, 负责人, [销售B, 市场]);
      const 全 = await raw.task.findMany({ where: { customerId: 甲 }, orderBy: { id: "asc" } });
      const 被藏 = 藏 ? 全.filter((t) => t.ownerId !== me.id) : [];
      const 留 = 藏 ? 全.filter((t) => t.ownerId === me.id) : 全;
      return { 标题们: 留.map((t) => t.title).sort(), 条数: 被藏.filter((t) => !t.done).length };
    }
    it("销售 A 是负责人：B / 市场留下的待办不出现，未完成的数条数（已完成的不传也不数）", async () => {
      expect(await 页待办({ id: 销售A }, 销售A)).toEqual({ 标题们: ["A自己待办"], 条数: 2 });
    });
    it("销售 B 看自己的待办：不是负责人，不藏", async () => {
      expect((await 页待办({ id: 销售B }, 销售A)).标题们).toContain("B待办");
      expect((await 页待办({ id: 销售B }, 销售A)).条数).toBe(0);
    });
    it("系统管理员当负责人不藏；销售管理 / 总管理非负责人不藏", async () => {
      expect((await 页待办({ id: 总管, role: "ADMIN" }, 总管)).条数).toBe(0);
      expect((await 页待办({ id: 总管, role: "ADMIN" }, 总管)).标题们).toHaveLength(4);
      expect((await 页待办({ id: 销管 }, 销售A)).标题们).toHaveLength(4);
      expect((await 页待办({ id: 总管, role: "ADMIN" }, 销售A)).标题们).toHaveLength(4);
    });
    it("服务端挡：负责人对同事 / 市场的待办拒（话术同页面）；本人、非负责人、系统管理员放", async () => {
      expect(await 同事待办挡({ id: 销售A }, 待办["B待办"])).toBe(同事待办话);
      expect(await 同事待办挡({ id: 销售A }, 待办["市场留下待办"])).toBe(同事待办话);
      expect(await 同事待办挡({ id: 销售A }, 待办["A自己待办"])).toBeNull();
      // 12-07 收紧：待办只有本人能动——项目负责人 / 销售管理对别人的待办也拒（别人待办话），本人放行
      expect(await 同事待办挡({ id: 市场 }, 待办["市场留下待办"])).toBeNull();
      expect(await 同事待办挡({ id: 市场 }, 待办["B待办"])).toBe(别人待办话);
      expect(await 同事待办挡({ id: 销售B }, 待办["B待办"])).toBeNull();
      expect(await 同事待办挡({ id: 销售B }, 待办["A自己待办"])).toBe(别人待办话);
      expect(await 同事待办挡({ id: 销管 }, 待办["B待办"])).toBe(别人待办话);
      expect(await 同事待办挡({ id: 总管, role: "ADMIN" }, 待办["B待办"])).toBeNull();
      await raw.customer.update({ where: { id: 甲 }, data: { salesOwnerId: 总管 } });
      try { expect(await 同事待办挡({ id: 总管, role: "ADMIN" }, 待办["B待办"])).toBeNull(); }
      finally { await raw.customer.update({ where: { id: 甲 }, data: { salesOwnerId: 销售A } }); }
    });
    it("接线：页面过滤并进条数、toggle / delete / save(id) / 签约顺手完成 都过 同事待办挡、AI 客户详情同口径", () => {
      const rd = (f: string) => fs.readFileSync(path.resolve(__dirname, "..", f), "utf8");
      const page = rd("src/app/(app)/customers/[id]/page.tsx");
      expect(page).toContain("customer.tasks = customer.tasks.filter((t) => t.ownerId === me.id)");
      expect(page).toContain("被藏待办.filter((t) => !t.done).length");
      const act = rd("src/app/(app)/customers/[id]/actions.ts");
      expect(act).toContain("await 同事待办挡(user, input.id)");
      expect(act).toContain("(await 勾完成挡(me, \"task\", id)) ?? (await 同事待办挡(me, id))");
      expect(act).toContain("(await 事项挡(me, null, \"task\", id)) ?? (await 同事待办挡(me, id))");
      expect(rd("src/app/(app)/customers/actions.ts")).toContain("同事待办挡(me, tid)");
      expect(rd("src/lib/agent/tools.ts")).toContain("c.tasks = c.tasks.filter((t) => t.ownerId === ctx.userId)");
    });
  });
  it("页面接线：客户页滤过再标归属，RecordView 只显示条数（标题、负责人、链接不带）", () => {
    const page = fs.readFileSync(path.resolve(__dirname, "../src/app/(app)/customers/[id]/page.tsx"), "utf8");
    const rv = fs.readFileSync(path.resolve(__dirname, "../src/app/(app)/customers/[id]/RecordView.tsx"), "utf8");
    expect(page.indexOf("滤同事项目计划(全待办计划")).toBeGreaterThan(0);
    expect(page.indexOf("滤同事项目计划(全待办计划")).toBeLessThan(page.indexOf("标计划归属(待办计划"));
    expect(page).toContain("同事待办数={同事待办数}");
    expect(rv).toMatch(/同事还有 \{同事待办数\} 条待办/);
    expect(page).toContain("滤同事项目计划(全待办计划, 可见项目, me.id, 藏无项目)");
  });
});

describe("计划页同口径（E-925 / E-928 单 B）：全部成员 / 已完成不列同事的计划与待办", () => {
  const 待办们: string[] = [];
  const 造 = async (title: string, ownerId: string, done = false) => {
    待办们.push((await raw.task.create({ data: { customerId: 甲, ownerId, title, done, doneAt: done ? new Date(基准) : null, dueAt: new Date(基准 + 400 * 864e5) } })).id);
  };
  beforeAll(async () => {
    await 造("页-A待办", 销售A); await 造("页-B待办", 销售B); await 造("页-市场待办", 市场); await 造("页-B已完成待办", 销售B, true);
  });
  afterAll(async () => { await raw.task.deleteMany({ where: { id: { in: 待办们 } } }); });
  const 条件们 = async (me: { id: string; role?: string }) => 以谁的身份(me.id, async () => ({ 计划: await 跨客户计划可见条件(me), 待办: await 跨客户待办可见条件(me) }));
  const 列 = async (me: { id: string; role?: string }) => {
    const 可见 = await 条件们(me);
    const { plans, tasks } = await 取详情(raw, "全部", false, 可见);
    const 完 = await raw.task.findMany({ where: { done: true, ...(可见.待办 ? { AND: 可见.待办 } : {}) } });
    const 轻 = await 未完成轻列表(raw, undefined, 可见);
    return { 计划: plans.map((p) => p.subject), 待办: tasks.map((t) => t.title), 已完成待办: 完.map((t) => t.title), 轻条数: 轻.length };
  };
  it("销售 A（负责人）：B / 市场的不挂项目计划与待办、同事项目上的计划都不列；自己的在；已完成同事待办不列；轻列表条数同口径", async () => {
    const r = await 列({ id: 销售A });
    expect(r.计划).toContain("A项目计划"); expect(r.计划).toContain("A客户层计划");
    expect(r.计划).not.toContain("B项目计划"); expect(r.计划).not.toContain("市场留下的客户层计划");
    expect(r.待办).toEqual(["页-A待办"]);
    expect(r.已完成待办).not.toContain("页-B已完成待办");
    expect(r.轻条数).toBe(r.计划.length + r.待办.length);
  });
  it("销售 B（不是负责人）：自己的待办在；B 自己项目上的计划在", async () => {
    const r = await 列({ id: 销售B });
    expect(r.待办).toContain("页-B待办");
    expect(r.计划).toContain("B项目计划");
  });
  it("系统管理员 / 销售管理 / 总管理（非负责人）：全列，条件为 null", async () => {
    expect((await 条件们({ id: 总管, role: "ADMIN" })).待办).toBeNull(); // 系统管理员：不用藏
    // 销售管理：条件只在「客户负责人是他自己」时才滤，这位客户负责人是 A，所以下属的照常看
    for (const me of [{ id: 总管, role: "ADMIN" }, { id: 销管 }]) {
      const r = await 列(me);
      expect(r.待办).toEqual(expect.arrayContaining(["页-A待办", "页-B待办", "页-市场待办"]));
      expect(r.计划).toContain("B项目计划");
    }
  });
  it("被滤的人（销售 A）与不滤的人（系统管理员）不串缓存：带条件不走共用键，不带条件才走", async () => {
    const 键: string[] = [];
    const 共用 = <T,>(k: string, 算: () => Promise<T>) => { 键.push(k); return 算(); };
    const A = await 条件们({ id: 销售A });
    await 取计划页(raw, 读每组(undefined), 销售A, 共用, A);
    expect(键).toEqual([]);
    const 无 = await 条件们({ id: 总管, role: "ADMIN" });
    await 取计划页(raw, 读每组(undefined), 总管, 共用, 无);
    expect(键).toEqual(["计划页轻列表"]);
  });
  it("接线：计划页 completedPlans / completedTasks / 取计划页、翻页补取都带条件", () => {
    const rd = (f: string) => fs.readFileSync(path.resolve(__dirname, "..", f), "utf8");
    const page = rd("src/app/(app)/follow-ups/plans/page.tsx");
    expect(page).toContain("...(可见.计划 ? { AND: 可见.计划 } : {})");
    expect(page).toContain("...(可见.待办 ? { AND: 可见.待办 } : {})");
    expect(page).toContain("缓存着, 可见))()");
    expect(rd("src/app/(app)/follow-ups/plans/plan-rows.ts")).toContain("取详情(prisma, keys, undefined, 可见)");
  });
});
