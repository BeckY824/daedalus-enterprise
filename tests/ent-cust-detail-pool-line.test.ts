/**
 * 客户详情页及其取数出口（页面 / 沟通 / 历史 / 简报 / 附件）：开关「公海按业务线」开着时，别线公海客户只显示客户名（P-公海-21，E-881 一）；
 * 本线、判不出线、自己是项目组员的、系统管理员照旧；关着与开关出现前一致。真库（拷出来的一份），走真的组织架构范围。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-detpool-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => 登录.user, requireUser: async () => 登录.user }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { loadFollowHistory, loadCustomerFeed, readFollowHistoryRow, readCustomerFeedRow } from "@/app/(app)/customers/[id]/follow-history-actions";
import { 读客户历史, 读项目历史们 } from "@/app/(app)/customers/[id]/history-actions";
import { 沟通可选项目, 读同客户上一条 } from "@/app/(app)/customers/[id]/actions";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { generateBrief } from "@/app/(app)/customers/[id]/ai";
import { resetAiQuota, AI_LIMIT } from "@/lib/ai-quota";
import { 认父记录 } from "@/app/api/attachments/access";
import PoolLineReadonly from "@/app/(app)/customers/[id]/PoolLineReadonly";
import CustomerDetailPage from "@/app/(app)/customers/[id]/page";

const 老板 = "dp_boss";
const 内销 = "dp_line_in";
const 登 = (id: string, role = "SALES") => { 登录.user = { ...登录.user, id, name: id, email: `${id}@x.com`, role }; };
const 设开关 = async (on: boolean | null) => {
  const { setSetting, invalidateSettingsCache } = await import("@/lib/settings");
  if (on === null) await raw.setting.deleteMany({ where: { key: "enterprise.pool_by_line.on" } });
  else await setSetting("enterprise.pool_by_line.on", on);
  invalidateSettingsCache();
};
let 序号 = 0;
const 建 = async (名: string, 线: string | null, 公海: boolean, 负责人: string | null) => {
  const c = await raw.customer.create({ data: { name: 名, phone: `1310000${String(++序号).padStart(4, "0")}`, bizLine: 线, school: "某某学校", remark: "备注里的话", salesOwnerId: 负责人 ?? 老板 } });
  const 人 = await raw.contact.create({ data: { customerId: c.id, name: `${名}-人`, position: "采购总监", phone: `021-6789${String(序号).padStart(4, "0")}`, isPrimary: true } });
  await raw.contactCustomer.create({ data: { contactId: 人.id, customerId: c.id } });
  const f = await raw.followUp.create({ data: { customerId: c.id, ownerId: 老板, type: "call", title: "跟进", content: `${名}跟进正文XYZ`, occurredAt: new Date() } });
  if (公海) await raw.customerPool.create({ data: { customerId: c.id } });
  return { id: c.id, 联系人: 人.id, 跟进: f.id };
};
type 客 = Awaited<ReturnType<typeof 建>>;
let 项目甲: string;
let 号码名: 客;
let 别线: 客, 本线: 客, 判不出: 客, 组员: 客, 自己的: 客;

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "ProjectMember", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.user.create({ data: { id: 内销, email: `${内销}@x.com`, name: 内销, password: "x", role: "SALES" } });
  await raw.user.create({ data: { id: 老板, email: `${老板}@x.com`, name: 老板, password: "x", role: "ADMIN" } });
  await raw.entMember.createMany({ data: [{ userId: 内销, line: "内贸" }, { userId: 老板, bizRole: "director" }] });
  别线 = await 建("详测-别线公海", "外贸", true, null);
  号码名 = await 建("13912345678", "外贸", true, null);
  本线 = await 建("详测-本线公海", "内贸", true, null);
  判不出 = await 建("详测-判不出线", null, true, null);
  组员 = await 建("详测-别线组员", "外贸", true, null);
  自己的 = await 建("详测-别线自己的", "外贸", true, 内销);
  const 项目 = await raw.project.create({ data: { name: "详测-组员项目", customerId: 组员.id, ownerId: 老板, creatorId: 老板 } });
  await raw.projectMember.create({ data: { projectId: 项目.id, userId: 内销, inviteStatus: "JOINED" } });
  await raw.attachment.createMany({ data: [别线, 本线].map((c) => ({ contactId: c.联系人, name: "x.png", mime: "image/png", size: 1, path: "x", userId: 老板 } as never)) }).catch(() => {});
  项目甲 = (await raw.project.create({ data: { name: "详测-别线项目", customerId: 别线.id, ownerId: 内销, creatorId: 内销, contactId: 别线.联系人 } })).id;
  await raw.followUpProject.create({ data: { followUpId: 别线.跟进, projectId: 项目甲, node: "线索" } });
  忘掉企业版范围();
});
beforeEach(() => { process.env.CRM_ENTERPRISE = "1"; 忘掉企业版范围(); });
afterAll(async () => { await 设开关(null); await raw.$disconnect(); fs.rmSync(临时.dir, { recursive: true, force: true }); });

const 渲 = async (c: 客) => (await CustomerDetailPage({ params: Promise.resolve({ id: c.id }), searchParams: Promise.resolve({}) })) as { type: unknown; props: { 名?: string } };
const 跑 = <T,>(id: string, f: () => Promise<T>, role = "SALES") => { 登(id, role); return 以谁的身份(id, f); };
const 被挡 = (r: unknown) => (r as { ok?: boolean }).ok === false;

describe("客户详情页：开关开时别线公海客户整页只读", () => {
  it("开：别线公海 -> 只读页，只有客户名，不出联系人 / 跟进", async () => {
    await 设开关(true);
    const el = await 跑(内销, () => 渲(别线));
    expect(el.type).toBe(PoolLineReadonly);
    expect(el.props.名).toBe("详测-别线公海");
    expect(JSON.stringify(el.props)).not.toMatch(/采购总监|某某学校|备注里的话|跟进正文XYZ/);
  });
  it("开：别线公海客户名是号码时，只读页的名打码，不漏整号", async () => {
    await 设开关(true);
    const el = await 跑(内销, () => 渲(号码名));
    expect(el.type).toBe(PoolLineReadonly);
    expect(el.props.名).not.toContain("13912345678");
    expect(el.props.名).toMatch(/\*/);
  });
  it.each([["本线", () => 本线], ["判不出线", () => 判不出], ["别线但项目组员", () => 组员], ["别线但自己负责", () => 自己的]] as const)("开：%s 照旧完整页", async (_n, 取) => {
    await 设开关(true);
    const 结果 = await 跑(内销, () => 渲(取())).then((e) => e.type, () => "完整页渲染中抛错（走进了完整分支）");
    expect(结果).not.toBe(PoolLineReadonly);
  });
  it("[T-0893] 完整页带不带「领取会按线拦」：开着、别线但自己负责的带；本线、判不出线、开关关着不带", async () => {
    const 找客户 = (x: unknown): { pool?: { 别线?: boolean } | null } | null => {
      if (!x || typeof x !== "object") return null;
      if (Array.isArray(x)) { for (const y of x) { const r = 找客户(y); if (r) return r; } return null; }
      const props = (x as { props?: { customer?: { pool?: { 别线?: boolean } | null }; children?: unknown } }).props;
      return props?.customer ?? (props ? 找客户(props.children) : null);
    };
    const 带 = async (c: 客) => { const 客户 = 找客户(await 跑(内销, () => 渲(c))); expect(客户?.pool).toBeTruthy(); return 客户!.pool!.别线; };
    await 设开关(true);
    expect(await 带(自己的)).toBe(true);
    expect(await 带(本线)).toBeUndefined();
    expect(await 带(判不出)).toBeUndefined();
    await 设开关(false);
    expect(await 带(自己的)).toBeUndefined();
  });
  it("开：系统管理员照旧完整页", async () => {
    await 设开关(true);
    expect((await 跑(老板, () => 渲(别线), "ADMIN").then((e) => e.type, () => "完整")) ).not.toBe(PoolLineReadonly);
  });
  it.each([["没设", null], ["显式关", false]] as const)("关（%s）：别线公海与改前一致，不进只读页", async (_n, v) => {
    await 设开关(v);
    expect(await 跑(内销, () => 渲(别线)).then((e) => e.type, () => "完整")).not.toBe(PoolLineReadonly);
  });
});

describe("取数出口：别线公海客户不返回内容", () => {
  it("开：沟通 / 历史 / 简报 / 记沟通 / 附件全挡", async () => {
    await 设开关(true);
    const c = 别线;
    expect(被挡(await 跑(内销, () => loadFollowHistory(c.id)))).toBe(true);
    expect(被挡(await 跑(内销, () => loadCustomerFeed(c.id)))).toBe(true);
    expect(被挡(await 跑(内销, () => readFollowHistoryRow(c.id, c.跟进)))).toBe(true);
    expect(被挡(await 跑(内销, () => readCustomerFeedRow(c.id, c.跟进)))).toBe(true);
    expect(被挡(await 跑(内销, () => 读客户历史(c.id, "全部")))).toBe(true);
    expect(被挡(await 跑(内销, () => 读项目历史们(c.id)))).toBe(true);
    expect(被挡(await 跑(内销, () => 沟通可选项目(c.id)))).toBe(true);
    expect(被挡(await 跑(内销, () => 读同客户上一条(c.id, "x")))).toBe(true);
    expect(被挡(await 跑(内销, () => generateBrief({ customerId: c.id })))).toBe(true);
    expect("错" in (await 跑(内销, () => 认父记录({ contactId: c.联系人 }, false)))).toBe(true);
    expect("错" in (await 跑(内销, () => 认父记录({ followUpId: c.跟进 }, false)))).toBe(true);
  });
  it.each([["本线", () => 本线], ["判不出线", () => 判不出], ["项目组员", () => 组员], ["自己负责", () => 自己的]] as const)("开：%s 沟通 / 历史 / 附件照旧给", async (_n, 取) => {
    await 设开关(true);
    const c = 取();
    expect(被挡(await 跑(内销, () => loadFollowHistory(c.id)))).toBe(false);
    expect(被挡(await 跑(内销, () => 读客户历史(c.id, "全部")))).toBe(false);
    expect("错" in (await 跑(内销, () => 认父记录({ contactId: c.联系人 }, false)))).toBe(false);
  });
  it("开：系统管理员照旧给", async () => {
    await 设开关(true);
    expect(被挡(await 跑(老板, () => loadFollowHistory(别线.id), "ADMIN"))).toBe(false);
    expect(被挡(await 跑(老板, () => 读客户历史(别线.id, "全部"), "ADMIN"))).toBe(false);
  });
  it.each([["没设", null], ["显式关", false]] as const)("关（%s）：与改前一致，照旧给", async (_n, v) => {
    await 设开关(v);
    expect(被挡(await 跑(内销, () => loadFollowHistory(别线.id)))).toBe(false);
    expect(被挡(await 跑(内销, () => 读客户历史(别线.id, "全部")))).toBe(false);
  });
});

describe("简报：别线公海被拒不扣 AI 使用次数", () => {
  const 太频繁 = (r: unknown) => /太频繁/.test(String((r as { error?: string }).error ?? ""));
  it("开：别线问满 AI_LIMIT 次后再问仍是被挡，不是太频繁；本线照常可问", async () => {
    await 设开关(true);
    resetAiQuota();
    for (let i = 0; i < AI_LIMIT + 2; i++) {
      const r = await 跑(内销, () => generateBrief({ customerId: 别线.id }));
      expect(被挡(r)).toBe(true);
      expect(太频繁(r)).toBe(false);
    }
    expect(太频繁(await 跑(内销, () => generateBrief({ customerId: 本线.id })))).toBe(false);
  });
  it("关：别线照旧先扣次数，超限给太频繁（与改前一致）", async () => {
    await 设开关(false);
    resetAiQuota();
    let 末: unknown;
    for (let i = 0; i < AI_LIMIT + 1; i++) 末 = await 跑(内销, () => generateBrief({ customerId: 别线.id }));
    expect(太频繁(末)).toBe(true);
  });
});

describe("项目详情页带的客户卡：别线公海客户的项目，开关开时客户只给名", () => {
  const 读 = async () => {
    const r = await 跑(内销, () => 读项目详情({ id: 内销, role: "SALES" } as never, 项目甲));
    if (r.种 !== "有") throw new Error(`项目页没出：${r.种}`);
    return r.props.p as { customer: { name: string; school: string | null } | null; contact: unknown; 所在地: unknown };
  };
  it("开：客户只有名，不给学校、联系人、所在地；项目本身照旧", async () => {
    await 设开关(true);
    const p = await 读();
    expect(p.customer?.name).toBe("详测-别线公海");
    expect(p.customer?.school).toBeNull();
    expect(p.contact).toBeNull();
    expect(p.所在地).toBeNull();
  });
  it("开：挂在项目上的跟进正文也不给（followUps 为空）", async () => {
    await 设开关(true);
    const p = (await 读()) as unknown as { followUps: unknown[] };
    expect(p.followUps).toEqual([]);
  });
  it.each([["没设", null], ["显式关", false]] as const)("关（%s）：与改前一致，学校、联系人、跟进照旧", async (_n, v) => {
    await 设开关(v);
    const p = await 读();
    expect(p.customer?.school).toBe("某某学校");
    expect(p.contact).toBeTruthy();
    expect(((p as unknown) as { followUps: unknown[] }).followUps.length).toBe(1);
  });
});
