/**
 * 起草唤醒话术（首页 / 盯盘）与起草转介绍邀请（渠道）：服务端按 customerId 直接调时，
 * 开关「公海按业务线」开着，别线公海客户不读记录、不喂模型、不扣 AI 次数（P-公海-21，T-0732）；
 * 看得到的公海客户（本线 / 判不出线）喂模型的沟通、原文、备注里的号码按公海码打；自己负责的客户照旧。
 * 真库（拷出来的一份），模型桩收下 prompt 供断言；时钟固定注入（Date 假时钟）。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-draftpool-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } }));
const 模型 = vi.hoisted(() => ({ 提示词们: [] as string[] }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => 登录.user, requireUser: async () => 登录.user }));
vi.mock("@/lib/llm", async (原) => ({
  ...(await 原<object>()),
  chatJSON: async (p: string) => { 模型.提示词们.push(p); return { message: "好的" }; },
}));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { draftWakeup } from "@/app/(app)/dashboard/ai";
import { draftInvite } from "@/app/(app)/channels/ai";
import { resetAiQuota, AI_LIMIT } from "@/lib/ai-quota";

// 固定注入时钟：毫秒数写成数字，不写日历日期（红线 3）
const 固定现在 = 4_070_908_800_000;
const 老板 = "dd_boss";
const 内销 = "dd_line_in";
const 登 = (id: string, role = "SALES") => { 登录.user = { ...登录.user, id, name: id, email: `${id}@x.com`, role }; };
const 跑 = <T,>(id: string, f: () => Promise<T>, role = "SALES") => { 登(id, role); return 以谁的身份(id, f); };
const 设开关 = async (on: boolean | null) => {
  const { setSetting, invalidateSettingsCache } = await import("@/lib/settings");
  if (on === null) await raw.setting.deleteMany({ where: { key: "enterprise.pool_by_line.on" } });
  else await setSetting("enterprise.pool_by_line.on", on);
  invalidateSettingsCache();
};
const 整号 = "13812345678";
const 座机 = "021-67890123";
const 微信号 = "wxid_13812345678";
const 太频繁 = (r: unknown) => /太频繁/.test(String((r as { error?: string }).error ?? ""));
const 不存在 = (r: unknown) => (r as { ok?: boolean; error?: string }).ok === false && /不存在/.test(String((r as { error?: string }).error ?? ""));
let 序号 = 0;
const 建 = async (名: string, 线: string | null, 公海: boolean, 负责人: string | null) => {
  const c = await raw.customer.create({ data: { name: 名, phone: `1310000${String(++序号).padStart(4, "0")}`, bizLine: 线, school: "某某学校", remark: `备注里留了 ${整号} 和 ${微信号}`, salesOwnerId: 负责人 ?? 老板 } });
  const f = await raw.followUp.create({ data: { customerId: c.id, ownerId: 老板, type: "call", title: "跟进", content: `${名}跟进正文XYZ，对方手机 ${整号}，座机 ${座机}`, occurredAt: new Date(固定现在 - 5 * 86_400_000) } });
  await raw.followUpSource.create({ data: { followUpId: f.id, text: `${名}聊天原文ABC，加我 ${微信号}，电话 ${整号}` } });
  if (公海) await raw.customerPool.create({ data: { customerId: c.id } });
  return c.id;
};
let 别线: string, 本线: string, 判不出: string, 自己的: string;

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "ProjectMember", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.user.create({ data: { id: 内销, email: `${内销}@x.com`, name: 内销, password: "x", role: "SALES" } });
  await raw.user.create({ data: { id: 老板, email: `${老板}@x.com`, name: 老板, password: "x", role: "ADMIN" } });
  await raw.entMember.createMany({ data: [{ userId: 内销, line: "内贸" }, { userId: 老板, bizRole: "director" }] });
  别线 = await 建("起测-别线公海", "外贸", true, null);
  本线 = await 建("起测-本线公海", "内贸", true, null);
  判不出 = await 建("起测-判不出线", null, true, null);
  自己的 = await 建("起测-自己的", "内贸", false, 内销);
  忘掉企业版范围();
});
beforeEach(() => {
  process.env.CRM_ENTERPRISE = "1";
  忘掉企业版范围();
  模型.提示词们.length = 0;
  resetAiQuota();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(固定现在);
});
afterEach(() => { vi.useRealTimers(); });
afterAll(async () => { await 设开关(null); await raw.$disconnect(); fs.rmSync(临时.dir, { recursive: true, force: true }); });

const 两个动作: [string, (id: string) => Promise<unknown>][] = [
  ["起草唤醒话术", (id) => draftWakeup({ customerId: id, reason: "很久没联系" })],
  ["起草邀请", (id) => draftInvite({ customerId: id })],
];

describe.each(两个动作)("%s：开关开时别线公海客户服务端拒绝", (_名, 调) => {
  it("开：内贸销售调外贸公海客户 -> 不存在、模型没被调用、记录原文不进任何提示词", async () => {
    await 设开关(true);
    const r = await 跑(内销, () => 调(别线));
    expect(不存在(r)).toBe(true);
    expect(模型.提示词们).toEqual([]);
    expect(JSON.stringify(r)).not.toMatch(/跟进正文XYZ|聊天原文ABC|备注里留了/);
  });
  it("开：被拒的不扣 AI 次数（连问 AI_LIMIT+2 次仍是不存在而不是太频繁；本线照常可问）", async () => {
    await 设开关(true);
    for (let i = 0; i < AI_LIMIT + 2; i++) {
      const r = await 跑(内销, () => 调(别线));
      expect(不存在(r)).toBe(true);
      expect(太频繁(r)).toBe(false);
    }
    expect(太频繁(await 跑(内销, () => 调(本线)))).toBe(false);
  });
  it("开：系统管理员照旧能起草别线公海客户", async () => {
    await 设开关(true);
    expect((await 跑(老板, () => 调(别线), "ADMIN") as { ok: boolean }).ok).toBe(true);
    expect(模型.提示词们.length).toBe(1);
  });
  it.each([["没设", null], ["显式关", false]] as const)("关（%s）：别线公海与改前一致，照旧起草（号码仍按公海码打）", async (_n, v) => {
    await 设开关(v);
    expect((await 跑(内销, () => 调(别线)) as { ok: boolean }).ok).toBe(true);
    expect(模型.提示词们.length).toBe(1);
    expect(模型.提示词们[0]).not.toContain(整号);
  });
});

describe.each(两个动作)("%s：看得到的公海客户，喂模型的文本号码已打码", (_名, 调) => {
  it.each([["本线公海", () => 本线], ["判不出线公海", () => 判不出]] as const)("开：%s -> 沟通正文、备注里的号码 / 微信号打码，其余内容照给", async (_n, 取) => {
    await 设开关(true);
    const r = (await 跑(内销, () => 调(取()))) as { ok: boolean };
    expect(r.ok).toBe(true);
    const p = 模型.提示词们[0];
    expect(p).toContain("跟进正文XYZ");
    expect(p).not.toContain(整号);
    expect(p).not.toContain("67890123");
    expect(p).not.toContain(微信号);
    expect(p).toMatch(/\*/);
  });
  it("关：同一位公海客户也照打码（公海码与开关无关）", async () => {
    await 设开关(false);
    await 跑(内销, () => 调(本线));
    expect(模型.提示词们[0]).not.toContain(整号);
  });
  it("自己负责的（不在公海）客户照旧，号码原样进提示词", async () => {
    await 设开关(true);
    const r = (await 跑(内销, () => 调(自己的))) as { ok: boolean };
    expect(r.ok).toBe(true);
    expect(模型.提示词们[0]).toContain(整号);
    expect(模型.提示词们[0]).toContain("跟进正文XYZ");
  });
});

describe("起草唤醒话术：原文摘录也打码", () => {
  it("开：看得到的公海客户，聊天原文里的号码 / 微信号打码，原文其余照给", async () => {
    await 设开关(true);
    await 跑(内销, () => draftWakeup({ customerId: 本线, reason: "很久没联系" }));
    expect(模型.提示词们[0]).toContain("聊天原文ABC");
    expect(模型.提示词们[0]).not.toContain(整号);
    expect(模型.提示词们[0]).not.toContain(微信号);
  });
});
