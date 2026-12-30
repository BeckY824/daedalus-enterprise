/**
 * T-0888：X³ 查教练主题（list_coach_topics），只给本来看得到的人。一格一条用例（单子情况表）。
 * 夹具同 ent-coach-topic.test.ts：拷一份库、单连接。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
process.env.CRM_CROSS_REQ_CACHE = "0";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-coach-topic-tool-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 登录.user, getCurrentUser: async () => 登录.user }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});
// 飞书推送不出网
vi.mock("@/packs/feishu/lib/feishu-push", () => ({ 推通知们: async () => {} }));

import { defaultClient as raw } from "@/lib/prisma";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { invalidateSettingsCache } from "@/lib/settings";
import { 发主题动作, 回复主题动作, 关闭主题动作 } from "@/packs/coach/ui/customers/id/coach-topic-actions";
import { 读项目主题 } from "@/packs/coach/lib/coach-topic-db";
import { 名字打过码 } from "@/lib/enterprise/name-mask";
import { 公海按线开关key } from "@/lib/enterprise/pool-by-line-switch";
import { 复盘列表每页 } from "@/packs/board/lib/review-tabs";
import { 读复盘材料 } from "@/packs/board/lib/review-card";
import { 这一家的工具 } from "@/lib/agent/run";
import { 只读SCHEMAS, SCHEMAS } from "@/lib/agent/schemas";
import type { ToolContext } from "@/lib/agent/tools";

const 人 = {
  老板: "ct_boss", // director：系统管理员
  线总: "ct_line", // director + 外贸：条线总管理
  内线总: "ct_nline", // director + 内贸：别线的条线总管理
  大组长: "ct_big", // sales_mgr，组长的上级（隔一级）
  组长: "ct_mgr", // sales_mgr，销售甲的直属上级
  虚管: "ct_dot", // sales_mgr，销售甲的虚线上级
  甲: "ct_a", // sales，外贸，项目负责人
  乙: "ct_b", // sales，内贸，同级
  市场: "ct_mkt", // marketing_mgr，乙的直属上级（11-17 评估：按关系认，对乙的项目能发）
  市场2: "ct_mkt2", // marketing_mgr，跟谁都没有上下级关系：不能发
  管理员: "ct_adm", // admin：只读，看得到主题、不发
  教练: "ct_coach", // coach，账号 ADMIN
  内教练: "ct_ncoach", // coach + 内贸：第一版不按线，照样看全部、能发
  组员: "ct_ops", // project_ops，进了甲的项目组
  没角色: "ct_none", // 账号 ADMIN，没业务角色
} as const;
type 谁 = keyof typeof 人;
const 我 = (r: 谁) => ({ id: 人[r], role: r === "教练" || r === "没角色" ? "ADMIN" : "SALES" });
const 叫 = (r: 谁) => ({ ...登录.user, id: 人[r], name: r, role: 我(r).role });
const 当 = (r: 谁) => { 登录.user = 叫(r); };

let 客户: string;
let 项目: string;
let 乙项目: string;
let 公海项目: string;

async function 建() {
  for (const t of ["EntCoachReply", "EntCoachTopic", "EntNotice", "AuditLog", "EntCustomerClock", "EntProjectCold", "ProjectNodeLog", "ProjectMember", "FollowUpProject", "Project", "Setting", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "Contact", "Lead", "CustomerPool", "CustomerClaim", "CustomerCreator", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`).catch(() => {});
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  await raw.$executeRawUnsafe('DELETE FROM "Customer"');
  await raw.$executeRawUnsafe('DELETE FROM "Channel"');
  await raw.$executeRawUnsafe('DELETE FROM "User"');
  for (const [名, id] of Object.entries(人)) await raw.user.create({ data: { id, email: `${id}@x.com`, name: 名, password: "x", role: 我(名 as 谁).role, active: true } });
  await raw.entMember.createMany({
    data: [
      { userId: 人.老板, bizRole: "director" },
      { userId: 人.线总, bizRole: "director", line: "外贸" },
      { userId: 人.内线总, bizRole: "director", line: "内贸" },
      { userId: 人.大组长, bizRole: "sales_mgr" },
      { userId: 人.组长, bizRole: "sales_mgr", managerId: 人.大组长 },
      { userId: 人.虚管, bizRole: "sales_mgr" },
      { userId: 人.甲, bizRole: "sales", line: "外贸", managerId: 人.组长, dottedManagerId: 人.虚管 },
      { userId: 人.乙, bizRole: "sales", line: "内贸", managerId: 人.市场 },
      { userId: 人.市场, bizRole: "marketing_mgr" },
      { userId: 人.市场2, bizRole: "marketing_mgr" },
      { userId: 人.管理员, bizRole: "admin" },
      { userId: 人.教练, bizRole: "coach" },
      { userId: 人.内教练, bizRole: "coach", line: "内贸" },
      { userId: 人.组员, bizRole: "project_ops" },
    ],
  });
  const 时 = new Date("2015-11-01T08:00:00Z");
  // 企业版客户没有电话（E-260）：号记在主要联系人上（放回公海查联系方式按联系人的号判）
  客户 = (await raw.customer.create({ data: { name: "甲的客户", phone: "", salesOwnerId: 人.甲, bizLine: "外贸", lastFollowAt: 时, contacts: { create: { name: "甲的联系人", phone: "13800001111", isPrimary: true } } } })).id;
  项目 = (await raw.project.create({ data: { name: "甲的项目", customerId: 客户, ownerId: 人.甲, creatorId: 人.甲, bizLine: "外贸", phase: "线索", node: "线索验证", nextStepAt: 时, nextStepText: "周三再打" } })).id;
  await raw.projectMember.create({ data: { projectId: 项目, userId: 人.组员, inviteStatus: "JOINED" } });
  const 乙客户 = (await raw.customer.create({ data: { name: "乙的客户", phone: "", salesOwnerId: 人.乙, bizLine: "内贸", contacts: { create: { name: "乙的联系人", phone: "13800002222", isPrimary: true } } } })).id;
  乙项目 = (await raw.project.create({ data: { name: "乙的项目", customerId: 乙客户, ownerId: 人.乙, creatorId: 人.乙, bizLine: "内贸", phase: "线索", node: "线索验证" } })).id;
  公海项目 = (await raw.project.create({ data: { name: "公海项目", customerId: 乙客户, ownerId: 人.乙, creatorId: 人.乙, bizLine: "内贸", phase: "线索", node: "线索验证", pooledAt: new Date() } })).id;
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  invalidateSettingsCache();
  忘掉企业版范围();
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2000-05-20T04:00:00Z"));
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
}, 60_000);
beforeEach(async () => { process.env.CRM_ENTERPRISE = "1"; await 建(); });
afterAll(async () => {
  vi.useRealTimers();
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

const 发 = async (r: 谁, projectId = 项目, x: Record<string, unknown> = {}) => { 当(r); return 发主题动作(projectId, { title: `${r}的主题`, body: "建议先问清预算", ...x }); };
const 一条 = () => raw.entCoachTopic.findFirstOrThrow({ orderBy: { createdAt: "desc" } });

const 工具 = (问 = true) => 这一家的工具({ projectMode: true }, true, false, 问).TOOL_MAP.get("list_coach_topics");
async function 问(r: 谁, args: Record<string, unknown> = { projectId: 项目 }) {
  当(r);
  const t = 工具();
  expect(t).toBeDefined();
  return JSON.stringify((await t!.run(args, { userId: 人[r] } as ToolContext)).data);
}
const 没有 = "没有可以给你看的教练主题";
/** 组长发一条、甲回一条：之后 甲、组长 看得到 */
async function 备一条() {
  expect((await 发("组长", 项目, { title: "主题标题甲", body: "主题正文甲" })).ok).toBe(true);
  当("甲");
  expect((await 回复主题动作((await 一条()).id, "回复内容甲")).ok).toBe(true);
}

describe("list_coach_topics（T-0888）", () => {
  it("负责人问本项目：有标题、正文、回复、状态", async () => {
    await 备一条();
    const d = await 问("甲");
    for (const x of ["主题标题甲", "主题正文甲", "回复内容甲", "已回复", "不要写进跟进"]) expect(d).toContain(x);
    expect(await 问("甲", { project: "甲的项目" })).toContain("主题正文甲");
  });

  it("组员问同一个项目：回没有，不带内容和条数", async () => {
    await 备一条();
    const d = await 问("组员");
    expect(JSON.parse(d)).toEqual({ note: 没有, topics: [] });
  });

  it("换了负责人：新的问得到，旧的问不到", async () => {
    await 备一条();
    await raw.project.update({ where: { id: 项目 }, data: { ownerId: 人.乙 } });
    忘掉企业版范围();
    expect(await 问("乙")).toContain("主题正文甲");
    expect(await 问("甲")).not.toContain("主题正文甲");
  });

  it("关了的主题看得到的人仍问得到，标已关闭", async () => {
    await 备一条();
    当("组长");
    expect((await 关闭主题动作((await 一条()).id)).ok).toBe(true);
    const d = await 问("甲");
    expect(d).toContain("主题正文甲");
    expect(d).toContain("已关闭");
  });

  it("主题删了、项目进回收站、别线公海项目：问不到", async () => {
    await 备一条();
    const id = (await 一条()).id;
    await raw.entCoachTopic.update({ where: { id }, data: { deletedAt: new Date() } });
    expect(await 问("甲")).not.toContain("主题正文甲");
    await raw.entCoachTopic.update({ where: { id }, data: { deletedAt: null } });
    await raw.project.update({ where: { id: 项目 }, data: { deletedAt: new Date() } });
    for (const a of [{ projectId: 项目 }, { project: "甲的项目" }, {}]) expect(await 问("甲", a)).not.toContain("主题标题甲");

    await raw.project.update({ where: { id: 项目 }, data: { deletedAt: null, pooledAt: new Date() } });
    await raw.customerPool.create({ data: { customerId: 客户 } });
    await raw.setting.create({ data: { key: 公海按线开关key, value: "true" } });
    invalidateSettingsCache();
    忘掉企业版范围();
    for (const a of [{ projectId: 项目 }, { project: "甲的项目" }, {}]) expect(await 问("内教练", a)).not.toMatch(/主题标题甲|主题正文甲/);
  });

  it("没说哪个项目：只列标题和状态，超过一页说总数", async () => {
    for (let i = 0; i <= 复盘列表每页; i++) await raw.entCoachTopic.create({ data: { projectId: 项目, node: "线索验证", title: `列表标题${i}`, body: "列表正文", authorId: 人.组长 } });
    const d = JSON.parse(await 问("甲", {}));
    expect(d.total).toBe(复盘列表每页 + 1);
    expect(d.topics).toHaveLength(复盘列表每页);
    expect(Object.keys(d.topics[0]).sort()).toEqual(["projectId", "projectName", "status", "title"]);
    expect(JSON.stringify(d)).not.toContain("列表正文");
    expect(JSON.parse(await 问("甲", { page: 2 })).topics).toHaveLength(1);
  });

  it("只有网页对话给这个工具：飞书（不放行）没有，外部 AI 接口（只读SCHEMAS）没有", () => {
    expect(工具()).toBeDefined();
    expect(工具(false)).toBeUndefined();
    expect(SCHEMAS).toHaveProperty("list_coach_topics");
    expect(只读SCHEMAS).not.toHaveProperty("list_coach_topics");
    const 源 = (f: string) => fs.readFileSync(path.resolve(__dirname, "../src", f), "utf8");
    expect(源("app/api/ai/stream/route.ts")).toContain("问教练主题: true");
    expect(源("packs/feishu/lib/feishu-direct.ts")).not.toContain("问教练主题");
  });

  it("复盘卡、速览、简报不含主题文字", async () => {
    await 备一条();
    expect(await 问("甲")).toContain("主题正文甲");
    当("甲");
    const p = await raw.project.findUniqueOrThrow({ where: { id: 项目 } });
    const 材料 = await 读复盘材料(项目, [], { ...p, amount: Number(p.amount ?? 0) } as never, { id: 人.甲 } as never);
    expect(JSON.stringify(材料)).not.toMatch(/主题标题甲|主题正文甲|回复内容甲/);
    for (const f of ["lib/agent/prebrief.ts", "app/(app)/customers/[id]/ai.ts", "app/(app)/customers/[id]/brief-load.ts", "packs/board/lib/review-card.ts"])
      expect(fs.readFileSync(path.resolve(__dirname, "../src", f), "utf8")).not.toMatch(/coach-topic|entCoachTopic|list_coach_topics/);
  });

  it("教练看主题里手写的号码：跟项目页一样（页面打的才打）", async () => {
    expect((await 发("教练", 项目, { body: "打 13900001234 问预算" })).ok).toBe(true);
    const 页 = async () => { 当("教练"); return (await 名字打过码(await 读项目主题({ id: 人.教练 }, 项目), 项目))!.们[0].body; };
    expect(await 问("教练")).toContain(await 页());
    await raw.customerPool.create({ data: { customerId: 客户 } });
    忘掉企业版范围();
    expect(await 页()).not.toContain("13900001234");
    const d = await 问("教练");
    expect(d).toContain(await 页());
    expect(d).not.toContain("13900001234");
  });

  it("项目名、标题就是一串手机号：看不到电话的人三支都不出整号，负责人看全", async () => {
    await raw.project.update({ where: { id: 项目 }, data: { name: "13900005678" } });
    await raw.project.create({ data: { name: "13900005678 二期", customerId: 客户, ownerId: 人.甲, creatorId: 人.甲, bizLine: "外贸", phase: "线索", node: "线索验证" } });
    expect((await 发("组长", 项目, { title: "13900005678 报价", body: "先问预算" })).ok).toBe(true);
    for (const a of [{}, { projectId: 项目 }, { project: "1390000" }]) {
      const d = await 问("教练", a);
      expect(d).toContain("****");
      expect(d).not.toContain("13900005678");
      expect(await 问("甲", a)).toContain("13900005678");
    }
  });

  it("主题多、字又满：只列装得下的整条，说总数和没列完，接着翻能看全", async () => {
    for (let i = 0; i < 9; i++) await raw.entCoachTopic.create({ data: { projectId: 项目, node: "线索验证", title: `长标题${i}`, body: "满".repeat(2000), authorId: 人.组长 } });
    const 见 = new Set<string>();
    let page = 1;
    for (let k = 0; k < 9 && page; k++) {
      const s = await 问("甲", { projectId: 项目, page });
      expect(s.length).toBeLessThanOrEqual(12000);
      const d = JSON.parse(s);
      expect(d.total).toBe(9);
      for (const t of d.topics) { expect(见.has(t.title), "两页不重").toBe(false); 见.add(t.title); }
      // 人说「下一页」模型就填加 1，和「没列完」里说的是同一个数
      if (d.没列完) expect(Number(/page 填 (\d+)/.exec(d.没列完)![1])).toBe(page + 1);
      page = d.没列完 ? page + 1 : 0;
    }
    expect(见.size).toBe(9);
    expect(JSON.parse(await 问("甲", { projectId: 项目, page: 99 })).topics).toEqual([]);
  });

  it("非企业版没有这个工具", async () => {
    await 备一条();
    const t = 工具()!;
    delete process.env.CRM_ENTERPRISE;
    忘掉企业版范围();
    expect(工具()).toBeUndefined();
    expect(JSON.stringify((await t.run({ projectId: 项目 }, { userId: 人.甲 } as ToolContext)).data)).not.toContain("主题正文甲");
  });
});
