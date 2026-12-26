/**
 * T-1099：X³ 找人 / 搜客户里名字上的号按看的人打（搜空时附带的别处记录和 summary、分组名、回显）。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
process.env.CRM_CROSS_REQ_CACHE = "0";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-t1099f-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } }));
const 开能力 = vi.hoisted(() => new Set<string>());
const 业务 = vi.hoisted(() => ({ projectMode: true }));
vi.mock("@/lib/capability", async (原) => {
  const m = await 原<typeof import("@/lib/capability")>();
  return { ...m, 能力: (k: string) => 开能力.has(k) || m.能力(k as never), 新功能开着: (k: string) => 开能力.has(k) || m.新功能开着(k) };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); } }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), ...业务 }) };
});
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 登录.user, 岗位登录人: async () => null, getCurrentUser: async () => 登录.user }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw, prisma } from "@/lib/prisma";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { invalidateSettingsCache } from "@/lib/settings";
import { getBusiness } from "@/lib/business";
import { TOOL_MAP } from "@/lib/agent/tools";
import { 名字在别处, 别处说法 } from "@/lib/agent/find-name";
import type { ToolContext } from "@/lib/agent/tool-context";

const 人 = { 老板: "xf_boss", 教练: "xf_coach", 兼管: "xf_cm", 甲: "xf_a", 乙: "xf_b", 市管: "xf_mm", 市直: "xf_s1", 市隔: "xf_s2" } as const;
type 谁 = keyof typeof 人;
const 以 = <T,>(r: 谁, f: () => Promise<T>) => { 登录.user = { ...登录.user, id: 人[r], name: r, role: "SALES" }; return 以谁的身份(人[r], f); };
const 别处 = (r: 谁, 词: string) => 以(r, async () => { const h = await 名字在别处(词, (p) => p, { 我: 人[r] }); return JSON.stringify(h) + 别处说法(词, h); });
const 调 = (r: 谁, 名: string, args: Record<string, unknown>) => 以(r, async () => TOOL_MAP.get(名)!.run(args, { userId: 人[r], userName: r, b: await getBusiness(), recordOffset: 0, proposals: [] } as unknown as ToolContext));
const 全文 = (x: unknown) => JSON.stringify(x);
let 甲渠: string, 乙渠: string;

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1"; delete process.env.DESKTOP_LOCAL;
  for (const t of ["EntCoachReply", "EntCoachTopic", "EntNotice", "AuditLog", "EntBlocker", "ProjectNodeLog", "ProjectMember", "FollowUpProject", "Project", "Setting", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "CustomerCreator", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`).catch(() => {});
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  const 名: Partial<Record<谁, string>> = { 乙: "寻同事13944440002" };
  for (const [k, id] of Object.entries(人)) await raw.user.create({ data: { id, email: `${id}@x.com`, name: 名[k as 谁] ?? k, password: "x", role: "SALES" } });
  await raw.entMember.createMany({ data: [
    { userId: 人.老板, bizRole: "director" },
    { userId: 人.教练, bizRole: "coach" },
    { userId: 人.兼管, bizRole: "coach,sales_mgr" },
    { userId: 人.甲, bizRole: "sales", managerId: 人.兼管 },
    { userId: 人.乙, bizRole: "sales" },
    { userId: 人.市管, bizRole: "marketing_mgr" },
    { userId: 人.市直, bizRole: "channel_ops", managerId: 人.市管 },
    { userId: 人.市隔, bizRole: "channel_ops", managerId: 人.市直 },
  ] });
  甲渠 = (await raw.channel.create({ data: { name: "寻渠兼13933330001", channelOwnerId: 人.兼管 } })).id;
  乙渠 = (await raw.channel.create({ data: { name: "寻渠乙13933330002", channelOwnerId: 人.乙 } })).id;
  const 建 = async (name: string, owner: 谁, channelId: string | null, 联: string, creator: 谁 = owner) => {
    const c = await raw.customer.create({ data: { name, phone: "", salesOwnerId: 人[owner], channelId } });
    await raw.project.create({ data: { name: `项${name.slice(0, 2)}`, customerId: c.id, ownerId: 人[owner], creatorId: 人[creator], phase: "线索", node: "线索验证" } });
    await raw.contact.create({ data: { customerId: c.id, name: 联, phone: "" } });
    return c.id;
  };
  const 甲客 = await 建("甲户13800000001", "甲", 甲渠, "寻联甲13911110001");
  const 乙客 = await 建("乙户13800000002", "乙", 乙渠, "寻联乙13911110002");
  await 建("直户13800000003", "乙", null, "寻联直13911110003", "市直");
  const 隔客 = await 建("隔户13800000004", "乙", null, "寻联隔13911110004", "市隔");
  await raw.unassignedContact.create({ data: { id: "xf_u1", name: "寻散乙13911110005", phone: "", fromCustomerId: 乙客, fromCustomerName: "乙户13800000002", ownerId: 人.兼管 } });
  await raw.lead.create({ data: { name: "寻线自13922220001", contact: "自联13922220011", phone: "", ownerId: 人.兼管 } });
  await raw.lead.create({ data: { name: "寻线乙13922220002", contact: "乙联13922220012", phone: "", ownerId: 人.甲 } });
  // 自己的线索挂了客户：按那位客户认
  for (const [name, owner, customerId] of [["挂线甲13922220003", "兼管", 甲客], ["挂线乙13922220004", "兼管", 乙客], ["挂线隔13922220005", "市管", 隔客]] as const)
    await raw.lead.create({ data: { name, contact: `联${name}`, phone: "", ownerId: 人[owner], customerId } });
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  invalidateSettingsCache(); 忘掉企业版范围();
}, 60_000);
afterAll(async () => { delete process.env.CRM_ENTERPRISE; 忘掉企业版范围(); await raw.$disconnect(); fs.rmSync(临时.dir, { recursive: true, force: true }); });

describe("X³ 找人 / 搜客户：名字打码（T-1099）", () => {
  it("纯教练全打，自己输入的搜索词原样回显，同事姓名不打", async () => {
    const 渠 = await 调("教练", "search_customers", { query: "寻渠乙13933330002", scope: "team" });
    expect(渠.summary).toContain("「寻渠乙13933330002」");
    expect(全文(渠.data)).toContain("寻渠乙139****");
    expect(渠.summary.replaceAll("「寻渠乙13933330002」", "")).not.toContain("13933330002");
    const 联 = await 别处("教练", "寻联");
    expect(联).toContain("寻联");
    expect(联).not.toMatch(/139111100\d\d|138000000\d\d/);
    expect(await 别处("教练", "寻同事")).toContain("寻同事13944440002");
    expect(全文(await 调("教练", "list_users", { keyword: "寻同事" }))).toContain("寻同事13944440002");
  });

  it("兼教练：自己和下属名下给全、别人的打；自己的线索和渠道给全", async () => {
    const 联 = await 别处("兼管", "寻联");
    expect(联).toContain("寻联甲13911110001");
    expect(联).toContain("甲户13800000001");
    expect(联).not.toMatch(/13911110002|13800000002/);
    const 散 = await 别处("兼管", "寻散");
    expect(散).toContain("原来在乙户138****");
    expect(散).not.toMatch(/13911110005|13800000002/);
    const 线 = await 调("兼管", "search_customers", { query: "寻线", scope: "team" });
    expect(线.summary + 全文(线.data)).toContain("寻线自13922220001");
    expect(线.summary + 全文(线.data)).toContain("自联13922220011");
    expect(线.summary + 全文(线.data)).not.toMatch(/13922220002|13922220012/);
    const 渠 = await 调("兼管", "search_customers", { query: "寻渠", scope: "team" });
    expect(渠.summary).toContain("寻渠兼13933330001");
    expect(渠.summary).toContain("寻渠乙139****");
    expect(渠.summary).not.toContain("13933330002");
    const 名单 = 全文((await 调("兼管", "search_customers", { scope: "team" })).data);
    expect(名单).toContain("寻渠兼13933330001");
  });

  it("自己的线索挂着别人的客户：线索名、联系人按那位客户打", async () => {
    for (const [r, 打的] of [["兼管", "13922220004"], ["市管", "13922220005"]] as const) {
      const 搜 = await 调(r, "search_customers", { query: "挂线", scope: "team" });
      const 字 = 搜.summary + 全文(搜.data) + (await 别处(r, "挂线"));
      expect(字).toContain(`139****${打的.slice(-4)}`);
      expect(字).not.toContain(打的);
      if (r === "兼管") expect(字).toContain("联挂线甲13922220003"); // 下属的客户给全
    }
  });

  it("兼教练：按渠道 / 销售分组的名字，回显的搜索词", async () => {
    const 渠组 = 全文((await 调("兼管", "query_metric", { metric: "customers_count", groupBy: "channel" })).data);
    expect(渠组).toContain("寻渠兼13933330001");
    expect(渠组).not.toContain("13933330002");
    const 人组 = 全文((await 调("兼管", "query_metric", { metric: "customers_count", groupBy: "sales" })).data);
    expect(人组).not.toContain("****");
    const 搜 = await 调("兼管", "search_followups", { keyword: "13800000009" });
    expect(搜.summary).toContain("「13800000009」");
    expect(全文(搜.data)).toContain("13800000009");
  });

  it("市场管理：直属下级建过项目的给全、只有隔级建过的打；同事姓名不打", async () => {
    const 联 = await 别处("市管", "寻联");
    expect(联).toContain("寻联直13911110003");
    expect(联).toContain("直户13800000003");
    expect(联).toContain("寻联隔139****");
    expect(联).not.toMatch(/13911110004|13800000004/);
    expect(await 别处("市管", "寻同事")).toContain("寻同事13944440002");
    const 搜 = await 调("市管", "search_followups", { keyword: "13800000009" });
    expect(搜.summary).toContain("「13800000009」");
  });
});
