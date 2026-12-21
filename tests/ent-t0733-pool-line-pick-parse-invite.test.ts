/**
 * T-0733：开关「公海按业务线」开着时，别线公海客户经挑人 / 近况 / 联系人搜索 / 最近客户 / 简报 / 背调 / 合并单这些入口只给客户名（P-公海-21，E-881），
 * 公海里号码型推荐人名打码（E-628，不看开关）；本线公海、自己的、总管理、开关关着照旧。真库（拷出来的一份），走真的组织架构范围。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-t0733-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } }));
const 计 = vi.hoisted(() => ({ 配额: 0, 模型: 0, 提示词: [] as string[] }));
vi.mock("@/lib/ai-quota", () => ({ consumeUserAiQuota: () => { 计.配额++; return null; } }));
vi.mock("@/lib/llm", async (原) => ({ ...(await 原<object>()), chatJSON: async (p: string) => { 计.模型++; 计.提示词.push(p); return { message: "好", contactId: null, summary: "x", content: "x", type: "call", title: "t" }; } }));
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
import { 搜客户, 取客户选项, 取客户近况 } from "@/app/(app)/customers/[id]/pick";
import { 搜项目联系人 } from "@/app/(app)/projects/relate-actions";
import { 最近客户 } from "@/app/(app)/global-search";
import { 最近背调, 企业客户背调 } from "@/lib/research/actions";
import { 并进来的合并单 } from "@/app/(app)/customers/merge-actions";
import { 背调标题前缀 } from "@/lib/research/report";
import { 初始状态 } from "@/lib/research/state";
import { parseFollowUpDraft, generateBrief } from "@/app/(app)/customers/[id]/ai";
import { draftInvite } from "@/app/(app)/channels/ai";

const 老板 = "p3_boss";
const 内销 = "p3_in";
const 外销 = "p3_out";
const 登 = (id: string, role = "SALES") => { 登录.user = { ...登录.user, id, name: id, email: `${id}@x.com`, role }; };
const 设开关 = async (on: boolean | null) => {
  const { setSetting, invalidateSettingsCache } = await import("@/lib/settings");
  if (on === null) await raw.setting.deleteMany({ where: { key: "enterprise.pool_by_line.on" } });
  else await setSetting("enterprise.pool_by_line.on", on);
  invalidateSettingsCache();
};
let 序 = 0;
const 建 = async (名: string, 线: string | null, 公海: boolean, 负责人: string, 号 = `139000${String(++序).padStart(5, "0")}`) => {
  const c = await raw.customer.create({ data: { name: 名, phone: 号, bizLine: 线, school: "某某学校", salesOwnerId: 负责人 } });
  const 人 = await raw.contact.create({ data: { customerId: c.id, name: `${名}-人`, position: "采购总监", phone: 号, isPrimary: true } });
  await raw.contactCustomer.create({ data: { contactId: 人.id, customerId: c.id } });
  if (公海) await raw.customerPool.create({ data: { customerId: c.id } });
  号们.set(c.id, 号);
  return c.id;
};
let 别线: string, 本线: string, 自己的: string, 推荐人公海: string, 被推荐: string, 项目: string;
const 号们 = new Map<string, string>();

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "ProjectMember", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const id of [内销, 外销, 老板]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: id === 老板 ? "ADMIN" : "SALES" } });
  await raw.entMember.createMany({ data: [{ userId: 内销, line: "内贸" }, { userId: 外销, line: "外贸" }, { userId: 老板, bizRole: "director" }] });
  别线 = await 建("搜测-外贸公海", "外贸", true, 老板);
  本线 = await 建("搜测-内贸公海", "内贸", true, 老板);
  自己的 = await 建("搜测-自己的", "内贸", false, 内销);
  推荐人公海 = await 建("13812345678", "外贸", true, 老板, "13812345678");
  被推荐 = await 建("搜测-被推荐", "内贸", false, 内销);
  await raw.customer.update({ where: { id: 被推荐 }, data: { referrerCustomerId: 推荐人公海 } });
  for (const id of [别线, 本线, 自己的, 被推荐]) {
    await raw.followUp.create({ data: { customerId: id, ownerId: 老板, type: "OTHER", title: `${背调标题前缀}底稿`, content: "聊过报价", occurredAt: new Date(0) } });
    await raw.followPlan.create({ data: { customerId: id, ownerId: id === 自己的 ? 内销 : 老板, subject: "回访", method: "电话", plannedAt: new Date(0) } });
    await raw.opportunity.create({ data: { customerId: id, ownerId: 老板, name: "商机" } });
    const 状态 = 初始状态({ name: "背调目标" } as Parameters<typeof 初始状态>[0]);
    await raw.entCustomerResearch.create({ data: { customerId: id, state: JSON.stringify(状态), report: "报告", createdById: 老板, createdByName: 老板 } });
    const 人 = await raw.contact.findFirstOrThrow({ where: { customerId: id } });
    await raw.entCustomerMerge.create({ data: { kind: "联系人", fromId: "x", intoId: 人.id, byUserId: 老板, fromName: "并掉的人", detail: "{}" } });
  }
  项目 = (await raw.project.create({ data: { name: "搜测项目", customerId: 自己的, ownerId: 内销, creatorId: 内销 } })).id;
  忘掉企业版范围();
});
beforeEach(async () => { process.env.CRM_ENTERPRISE = "1"; 计.配额 = 0; 计.模型 = 0; 计.提示词 = []; 登(内销); await 设开关(true); 忘掉企业版范围(); });
afterAll(async () => { await 设开关(null); await raw.$disconnect(); fs.rmSync(临时.dir, { recursive: true, force: true }); });

describe("T-0733 搜客户 / 取客户选项", () => {
  it("开：内贸销售搜到外贸公海客户只有名无附注，本线公海与自己的客户照常", async () => {
    const r = await 以谁的身份(内销, () => 搜客户("搜测"));
    const 别 = r.find((x) => x.id === 别线)!;
    expect(别.name).toBe("搜测-外贸公海");
    expect(别.附注).toBeNull();
    const 本 = r.find((x) => x.id === 本线)!.附注!;
    expect(本).toMatch(/某某学校 · \d/);
    expect(本).not.toContain(号们.get(本线)!);
    expect(r.find((x) => x.id === 自己的)!.附注).toMatch(/某某学校/);
  });
  it("开：取客户选项对别线公海同样只给名；自己的照常", async () => {
    expect((await 以谁的身份(内销, () => 取客户选项(别线)))!.附注).toBeNull();
    expect((await 以谁的身份(内销, () => 取客户选项(自己的)))!.附注).toMatch(/某某学校/);
  });
  it("关：别线公海附注照旧", async () => {
    await 设开关(false);
    const r = await 以谁的身份(内销, () => 搜客户("搜测-外贸"));
    expect(r.find((x) => x.id === 别线)!.附注).toMatch(/某某学校/);
  });
});

describe("T-0733 解析速记", () => {
  it("开：别线公海客户被拒，不调模型、不扣频率次数", async () => {
    const r = await 以谁的身份(内销, () => parseFollowUpDraft({ customerId: 别线, text: "今天电话聊了报价" }));
    expect(r.ok).toBe(false);
    expect(计.模型).toBe(0);
    expect(计.配额).toBe(0);
  });
  it("开：自己的客户照常进模型", async () => {
    await 以谁的身份(内销, () => parseFollowUpDraft({ customerId: 自己的, text: "今天电话聊了报价" }));
    expect(计.配额).toBe(1);
    expect(计.模型).toBe(1);
  });
});

describe("T-0733 起草邀请的推荐人名", () => {
  it("推荐人在公海且名字是号码：提示词不含完整号码", async () => {
    await 以谁的身份(内销, () => draftInvite({ customerId: 被推荐 }));
    expect(计.提示词.length).toBe(1);
    expect(计.提示词[0]).not.toContain("13812345678");
    expect(计.提示词[0]).toContain("介绍来的");
  });
});

const 空近况 = { 上次跟进: null, 未完成计划: null, 未完成计划数: 0, contacts: [], opportunities: [], 有WhatsApp: false };
const 照常的 = () => [本线, 自己的];

describe("T-0733 取客户近况", () => {
  it("开：别线公海只回 id 与名字", async () => {
    expect(await 以谁的身份(内销, () => 取客户近况(别线))).toEqual({ id: 别线, name: "搜测-外贸公海", ...空近况 });
  });
  it("对照：本线公海、自己的、总管理、开关关照常", async () => {
    for (const id of 照常的()) expect((await 以谁的身份(内销, () => 取客户近况(id)))!.contacts.length).toBe(1);
    登(老板, "ADMIN");
    expect((await 以谁的身份(老板, () => 取客户近况(别线)))!.上次跟进).not.toBeNull();
    登(内销);
    await 设开关(false);
    expect((await 以谁的身份(内销, () => 取客户近况(别线)))!.contacts.length).toBe(1);
  });
});

describe("T-0733 搜项目联系人", () => {
  const 搜 = async (who = 内销) => (await 以谁的身份(who, () => 搜项目联系人(项目, "搜测"))).map((x) => x.名);
  it("开：别线公海客户的联系人不出，本线公海与自己的照常", async () => {
    const r = (await 搜()).join("|");
    expect(r).not.toContain("搜测-外贸公海");
    expect(r).toContain("搜测-内贸公海");
    expect(r).toContain("搜测-自己的");
  });
  it("对照：总管理、开关关照常", async () => {
    登(老板, "ADMIN");
    expect((await 搜(老板)).join("|")).toContain("搜测-外贸公海");
    登(内销);
    await 设开关(false);
    expect((await 搜()).join("|")).toContain("搜测-外贸公海");
  });
});

describe("T-0733 最近客户", () => {
  const 附注 = async (id: string, who = 内销) => (await 以谁的身份(who, () => 最近客户([id])))[0]!.附注;
  it("开：别线公海附注为空，本线公海与自己的照常", async () => {
    expect(await 附注(别线)).toBeNull();
    for (const id of 照常的()) expect(await 附注(id)).toBe("某某学校");
  });
  it("对照：总管理、开关关照常", async () => {
    登(老板, "ADMIN");
    expect(await 附注(别线, 老板)).toBe("某某学校");
    登(内销);
    await 设开关(false);
    expect(await 附注(别线)).toBe("某某学校");
  });
});

describe("T-0733 简报的推荐来源", () => {
  it("推荐人在公海且名字是号码：提示词不含完整号码（开关关着也一样）", async () => {
    for (const on of [true, false]) {
      await 设开关(on);
      计.提示词 = [];
      await 以谁的身份(内销, () => generateBrief({ customerId: 被推荐 }));
      expect(计.提示词[0]).toContain("推荐来源：");
      expect(计.提示词[0]).not.toContain("13812345678");
    }
  });
});

describe("T-0733 背调与合并单（只能直调的读取）", () => {
  const 读 = (id: string, who = 内销) => 以谁的身份(who, async () => ({ 最近: await 最近背调(id), 卡: await 企业客户背调(id), 单: await 并进来的合并单(id) }));
  it("开：别线公海一律回空", async () => {
    expect(await 读(别线)).toEqual({ 最近: null, 卡: { 上次: null, 在跑: null, 能发起: false }, 单: [] });
  });
  it("对照：本线公海、自己的、总管理、开关关照常", async () => {
    const 有 = (r: Awaited<ReturnType<typeof 读>>) => {
      expect(r.最近).not.toBeNull();
      expect(r.卡.上次).not.toBeNull();
      expect(r.单.length).toBe(1);
    };
    for (const id of 照常的()) 有(await 读(id));
    登(老板, "ADMIN");
    有(await 读(别线, 老板));
    登(内销);
    await 设开关(false);
    有(await 读(别线));
  });
});
