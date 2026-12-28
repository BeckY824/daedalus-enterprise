/**
 * T-1360 守门：计划页一批判项目名能不能看（批量可见项目ids）和客户页逐位判（客户页可见项目ids）两处写法，
 * 各角色 × 项目各状态逐格一致。改任一边的可见口径，这里红了就要两边一起改
 */
import { it, expect, vi, afterAll } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 规则 } from "@/lib/enterprise/rules";
import { 项目字们 } from "@/lib/enterprise/todo-project";
import { 客户页可见项目ids } from "@/lib/enterprise/customer-follow-feed";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";

const T0 = new Date(1_800_000_000_000); // 固定时钟
const 原开关 = process.env.CRM_ENTERPRISE;
afterAll(() => { if (原开关 === undefined) delete process.env.CRM_ENTERPRISE; else process.env.CRM_ENTERPRISE = 原开关; });

it("各角色 × 各状态：批量 = 逐位", async () => {
  process.env.CRM_ENTERPRISE = "1";
  vi.useFakeTimers({ toFake: ["Date"], now: T0 });
  await resetDb();
  await raw.setting.create({ data: { key: 规则.按组织看客户.key, value: "true" } });
  const 人: Record<string, string> = {};
  const 角: [string, string, string | null, string | null, string?][] = [
    ["总管", "ADMIN", "director", null], ["销管", "MANAGER", "sales_mgr", "外贸"], ["甲", "SALES", "sales", "外贸", "销管"], ["乙", "SALES", "sales", "外贸", "销管"],
    ["内贸销", "SALES", "sales", "内贸"], ["教练", "SALES", "coach", null], ["管理员", "SALES", "admin", null], ["线管理员", "SALES", "admin", "外贸"], ["市场", "SALES", "market", "外贸"], ["渠道", "SALES", "channel_ops", null], ["没角色", "SALES", null, null],
  ];
  for (const [n, role, bizRole, line, 上] of 角) {
    人[n] = (await raw.user.create({ data: { name: n, email: `${n}@t.local`, password: "x", role: role as never } })).id;
    if (bizRole) await raw.entMember.create({ data: { userId: 人[n], bizRole, line, managerId: 上 ? 人[上] : null } });
  }
  const 条: { id: string; customerId: string; tagProjectId: string }[] = [];
  let i = 0;
  for (const 客主 of ["甲", "乙", "总管"]) for (const 项主 of ["甲", "内贸销"])
    for (const 态 of ["在推", "丢单", "交付结清", "项目公海甲退", "项目公海乙退", "客户公海"]) for (const 组 of 态 === "在推" || 态 === "交付结清" ? [null, "甲", "市场"] : [null]) {
      i++;
      const 公 = 态.startsWith("项目公海");
      // 业务线轮着来，两条线都有
      const c = await raw.customer.create({ data: { name: `客${i}`, phone: `139${String(i).padStart(8, "0")}`, salesOwnerId: 人[客主]!, bizLine: i % 2 ? "外贸" : "内贸" } as never });
      const p = await raw.project.create({ data: { customerId: c.id, ownerId: 公 ? "" : 人[项主]!, creatorId: 人[i % 3 ? "市场" : "乙"]!, name: `项${i}`, node: "初步接洽",
        ...(态 === "丢单" || 态 === "交付结清" ? { result: 态 } : 态 === "客户公海" ? { result: "交付结清" } : {}), ...(公 ? { pooledAt: T0, poolPrevOwnerId: 人[态 === "项目公海甲退" ? "甲" : "乙"]! } : {}) } });
      if (态 === "客户公海") await raw.customerPool.create({ data: { customerId: c.id, reason: "手动" } });
      if (组) await raw.projectMember.create({ data: { projectId: p.id, userId: 人[组]!, inviteStatus: "JOINED" } });
      条.push({ id: `${客主}/${项主}/${态}/${组}`, customerId: c.id, tagProjectId: p.id });
    }
  const 差: string[] = [];
  const 出现 = new Set<boolean>();
  for (const [n, role] of 角) {
    const 我 = { id: 人[n]!, role };
    忘掉企业版范围();
    await 以谁的身份(我.id, async () => {
      const 字 = await 项目字们(我, 条);
      for (const x of 条) {
        const 逐 = (await 客户页可见项目ids(我, x.customerId)).has(x.tagProjectId), 批 = 字.get(x.id) !== "有项目";
        出现.add(批);
        if (逐 !== 批) 差.push(`${n} ${x.id} 逐=${逐} 批=${批}`);
      }
    });
  }
  忘掉企业版范围();
  vi.useRealTimers();
  expect(差).toEqual([]);
  expect(出现).toEqual(new Set([true, false]));
}, 60000);
