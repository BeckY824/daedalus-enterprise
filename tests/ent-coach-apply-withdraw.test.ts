/**
 * 入组申请补充用例（P-教练-28）：结局项目、申请人撤回、批与撤回同时发生、7 天起算点。时钟注入，不写死日期。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-coach-withdraw-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 视图 = vi.hoisted(() => ({ 切换中: false }));
vi.mock("@/lib/biz-core/view-as", async (原) => ({ ...(await 原<object>()), 正在切换视图: async () => 视图.切换中 }));
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 登录.user, getCurrentUser: async () => 登录.user }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 规则 } from "@/lib/biz-core/rules";
import { invalidateSettingsCache } from "@/lib/settings";
import { 申请入组, 待我批的申请, 批入组申请, 撤回入组申请, 加组员 } from "@/lib/project/db";
import { 入组申请有效天 } from "@/lib/project-core/db";
import { notify } from "@/lib/enterprise/notify";

const 叠 = "ap_stack"; // project_ops + coach
const 纯教 = "ap_coach"; // coach
const 老板 = "ap_boss"; // director
const 他 = "ap_other"; // sales：别人的项目负责人
const 别销售 = "ap_peer"; // sales，不是负责人
const 销教 = "ap_salescoach"; // sales + coach，非负责人、非组员（3703 实操：撤回被限定挡成 0 行）

const 作为 = <T,>(id: string, f: () => Promise<T>) => 以谁的身份(id, f);
const 我 = (id: string) => ({ id, role: "SALES" });
const 存设置 = async (key: string, v: unknown) => {
  await raw.setting.upsert({ where: { key }, update: { value: JSON.stringify(v) }, create: { key, value: JSON.stringify(v) } });
  invalidateSettingsCache();
  忘掉企业版范围();
};
const 天 = 86_400_000;
/** 固定注入的时钟：起点取跑的时刻，其余都按它加减算，不写死日历日期 */
const 起点 = Date.now();
const 拨到 = (毫秒: number) => vi.setSystemTime(new Date(起点 + 毫秒));
let 序 = 0;
const 电话 = () => `139${String(++序).padStart(8, "0")}`;
const 项 = async (name: string, ownerId: string) => {
  const c = await raw.customer.create({ data: { name: `项目客-${name}`, phone: 电话(), salesOwnerId: ownerId } });
  return raw.project.create({ data: { name, customerId: c.id, ownerId, creatorId: ownerId, phase: "商机", node: "明确需求" } });
};
const 行 = (pid: string, uid: string) => raw.projectMember.findUnique({ where: { projectId_userId: { projectId: pid, userId: uid } } });


beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  vi.useFakeTimers({ toFake: ["Date"] });
  拨到(0);
  for (const t of ["EntNotice", "EntBlocker", "ProjectNodeLog", "ProjectMember", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "Task", "FollowPlan", "FollowUp", "ContractOwner", "Contract", "OpportunityClose", "OpportunityMoney", "QuoteLine", "Quote", "Opportunity", "CustomerPool", "CustomerClaim", "CustomerCreator", "CustomerExtra", "CustomerOwnerLog", "EntCustomerClock", "EntCustomerLink", "EntCustomerResearch", "EntCustomerStateLog", "Contact", "UnassignedContact", "Lead"]) {
    try { await raw.$executeRawUnsafe(`DELETE FROM "${t}"`); } catch { /* 表名不在就算了 */ }
  }
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  await raw.$executeRawUnsafe('DELETE FROM "Customer"');
  await raw.$executeRawUnsafe('DELETE FROM "Channel"'); // 共用 test.db 里别的用例留下的 Channel 外键指向 User
  await raw.$executeRawUnsafe('DELETE FROM "User"');
  for (const id of [叠, 纯教, 老板, 他, 别销售, 销教]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES", active: true } });
  await raw.entMember.createMany({
    data: [
      { userId: 叠, bizRole: "project_ops,coach" },
      { userId: 纯教, bizRole: "coach" },
      { userId: 老板, bizRole: "director" },
      { userId: 他, bizRole: "sales" },
      { userId: 别销售, bizRole: "sales" },
      { userId: 销教, bizRole: "sales,coach" },
    ],
  });
  await 存设置(规则.按组织看客户.key, true);
}, 60_000);

beforeEach(() => { 拨到(0); 忘掉企业版范围(); });
afterAll(async () => {
  vi.useRealTimers();
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});


const 申请 = (id: string, pid: string) => 作为(id, () => 申请入组(我(id), pid));

describe("入组申请：结局项目、撤回与同时处理（P-教练-28 12-10 补）", () => {
  it("待批列表不含已结束项目；批同意时项目已结束 = 作废（清行、说原因），拒绝照常", async () => {
    const p1 = await 项("将结束甲", 他);
    const p2 = await 项("将结束乙", 他);
    await 申请(纯教, p1.id); await 申请(纯教, p2.id);
    const 甲行 = (await 行(p1.id, 纯教))!;
    const 乙行 = (await 行(p2.id, 纯教))!;
    for (const [p, r] of [[p1, "丢单"], [p2, "重复线索"]] as const) await raw.project.update({ where: { id: p.id }, data: { result: r } });
    expect((await 作为(他, () => 待我批的申请(我(他)))).some((x) => [p1.id, p2.id].includes(x.projectId))).toBe(false);
    expect(await 作为(他, () => 批入组申请(我(他), 甲行.id, true))).toMatchObject({ ok: false, 已清掉: true, error: expect.stringContaining("已经结束") }); // 已清掉 = 前端据此收掉收件箱卡片
    expect(await 行(p1.id, 纯教)).toBeNull(); // 没进组、行已作废
    expect(await 作为(他, () => 批入组申请(我(他), 乙行.id, false, "信息不实"))).toMatchObject({ ok: true }); // 拒绝照常
    expect(await 行(p2.id, 纯教)).toBeNull();
  });

  it("结局项目上负责人直接加待批申请人：申请作废、未入组、不带批准标记（不发通过通知）", async () => {
    const p = await 项("直接拉", 他);
    await 申请(纯教, p.id);
    await raw.project.update({ where: { id: p.id }, data: { result: "丢单" } });
    const r = await 作为(他, () => 加组员(我(他), p.id, 纯教, undefined, notify));
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("已经结束") });
    expect((r as { 批申请于?: number }).批申请于).toBeUndefined();
    expect(await 行(p.id, 纯教)).toBeNull();
  });

  it("被并入的项目：申请 / 批同意 / 负责人直接拉都提示「已并入」而不是「已结束」", async () => {
    const 留 = await 项("留下的", 他);
    const p1 = await 项("被并甲", 他);
    const p2 = await 项("被并乙", 他);
    const p3 = await 项("被并丙", 他);
    await 申请(纯教, p1.id); await 申请(纯教, p2.id); await 申请(纯教, p3.id);
    const 甲行 = (await 行(p1.id, 纯教))!;
    for (const p of [p1, p2, p3]) {
      await raw.project.update({ where: { id: p.id }, data: { result: "重复线索" } });
      await raw.entCustomerMerge.create({ data: { kind: "项目", fromId: p.id, intoId: 留.id, status: "已合并", byUserId: 老板, fromName: p.name, detail: JSON.stringify({ 留下名: "留下的" }), at: new Date() } });
    }
    expect(await 作为(他, () => 批入组申请(我(他), 甲行.id, true))).toMatchObject({ ok: false, 已清掉: true, error: expect.stringContaining("已并入「留下的」") });
    expect(await 作为(他, () => 加组员(我(他), p3.id, 纯教, undefined, notify))).toMatchObject({ ok: false, error: expect.stringContaining("已并入「留下的」") });
    const 新 = await 项("被并丁", 他);
    await raw.project.update({ where: { id: 新.id }, data: { result: "重复线索" } });
    await raw.entCustomerMerge.create({ data: { kind: "项目", fromId: 新.id, intoId: 留.id, status: "已合并", byUserId: 老板, fromName: 新.name, detail: JSON.stringify({ 留下名: "留下的" }), at: new Date() } });
    const r = await 申请(纯教, 新.id);
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("已并入「留下的」") });
    expect((r as { error: string }).error).not.toContain("已结束");
  });

  // 撤掉 project-merge-guard.ts 项目合并单们 查询里的 `at: { gte: 期限起(现在) }` 会红
  it("被并超过 30 天：提示回落「已结束」，不再说「已并入」", async () => {
    const 定钟 = 1_800_000_000_000, 天 = 86_400_000;
    const 留 = await 项("早年留下的", 他);
    const 并 = async (名: string, 几天前: number) => {
      const p = await 项(名, 他);
      await raw.project.update({ where: { id: p.id }, data: { result: "重复线索" } });
      await raw.entCustomerMerge.create({ data: { kind: "项目", fromId: p.id, intoId: 留.id, status: "已合并", byUserId: 老板, fromName: p.name, detail: JSON.stringify({ 留下名: "早年留下的" }), at: new Date(定钟 - 几天前 * 天) } });
      return p;
    };
    const 期内 = await 并("编造并入期内", 29);
    const 过期 = await 并("编造并入过期", 31);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(定钟);
    try {
      expect(await 申请(纯教, 期内.id)).toMatchObject({ ok: false, error: expect.stringContaining("已并入「早年留下的」") });
      expect(await 申请(纯教, 过期.id)).toEqual({ ok: false, error: "这个项目已结束，不能申请入组" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("结局项目不可发起申请", async () => {
    const p = await 项("已丢单", 他);
    await raw.project.update({ where: { id: p.id }, data: { result: "丢单" } });
    expect(await 申请(纯教, p.id)).toMatchObject({ ok: false, error: expect.stringContaining("已结束") });
    expect(await 行(p.id, 纯教)).toBeNull();
  });

  it("申请人撤回：只能撤自己的待批申请；撤后负责人批不了、可再申请；别人 / 已进组的撤不了", async () => {
    const p = await 项("撤回用", 他);
    await 申请(纯教, p.id); await 申请(叠, p.id);
    const 纯行 = (await 行(p.id, 纯教))!;
    expect(await 作为(别销售, () => 撤回入组申请(我(别销售), p.id))).toMatchObject({ ok: false });
    expect(await 作为(纯教, () => 撤回入组申请(我(纯教), p.id))).toMatchObject({ ok: true });
    expect(await 行(p.id, 纯教)).toBeNull();
    expect((await 行(p.id, 叠))?.inviteStatus).toBe("APPLYING"); // 别人的申请不动
    expect(await 作为(他, () => 批入组申请(我(他), 纯行.id, true))).toMatchObject({ ok: false, error: expect.stringContaining("已经处理过") });
    expect(await 申请(纯教, p.id)).toMatchObject({ ok: true });
    // 已批准进组后撤回：拿不到待批行，不会把组员删掉
    const 叠行 = (await 行(p.id, 叠))!;
    await 作为(他, () => 批入组申请(我(他), 叠行.id, true));
    expect(await 作为(叠, () => 撤回入组申请(我(叠), p.id))).toMatchObject({ ok: false });
    expect((await 行(p.id, 叠))?.inviteStatus).toBe("JOINED");
  });

  it("销售 + 教练（非负责人、非组员）申请后能撤回：走真实限定层，行被删掉、别人的行不动、不能删别人的", async () => {
    const p = await 项("销教撤回", 他);
    expect(await 申请(销教, p.id)).toMatchObject({ ok: true });
    await 申请(纯教, p.id);
    expect((await 行(p.id, 销教))?.inviteStatus).toBe("APPLYING");
    expect(await 作为(销教, () => 撤回入组申请(我(销教), p.id))).toMatchObject({ ok: true });
    expect(await 行(p.id, 销教)).toBeNull();
    expect((await 行(p.id, 纯教))?.inviteStatus).toBe("APPLYING");
    expect(await 作为(销教, () => 撤回入组申请(我(销教), p.id))).toMatchObject({ ok: false });
  });

  it("销售 + 教练（非负责人、非组员）的申请过期后再申请：走真实限定层，原行重置为新的待批、不报「改不了」；已被拒（DECLINED）的行同样能重申", async () => {
    const p = await 项("销教重申", 他);
    expect(await 申请(销教, p.id)).toMatchObject({ ok: true });
    const 旧 = (await 行(p.id, 销教))!;
    拨到(入组申请有效天 * 天 + 1000);
    expect(await 申请(销教, p.id)).toMatchObject({ ok: true });
    const 新 = (await 行(p.id, 销教))!;
    expect(新.id).toBe(旧.id);
    expect(新.inviteStatus).toBe("APPLYING");
    expect(新.createdAt.getTime()).toBeGreaterThan(旧.createdAt.getTime());
    await raw.projectMember.update({ where: { id: 新.id }, data: { inviteStatus: "DECLINED" } });
    expect(await 申请(销教, p.id)).toMatchObject({ ok: true });
    expect((await 行(p.id, 销教))?.inviteStatus).toBe("APPLYING");
  });

  it("批与撤回同时发生：状态条件更新，先落库的算，另一方拿「已处理过」；批准后不被撤回删掉、撤回后不被批准复活", async () => {
    const p = await 项("同时处理", 他);
    await 申请(纯教, p.id);
    const 行1 = (await 行(p.id, 纯教))!;
    const [批, 撤] = await Promise.all([
      作为(他, () => 批入组申请(我(他), 行1.id, true)),
      作为(纯教, () => 撤回入组申请(我(纯教), p.id)),
    ]);
    expect([批.ok, 撤.ok].filter(Boolean)).toHaveLength(1); // 恰一方成功
    const 终 = await 行(p.id, 纯教);
    if (批.ok) expect(终?.inviteStatus).toBe("JOINED");
    else expect(终).toBeNull();
  });

  it(`在途申请 7 天从申请写入时刻（createdAt）起算，边界按注入时钟：满 ${入组申请有效天} 天仍有效、再多 1 毫秒作废；撤回不影响重新计时`, async () => {
    const p = await 项("七天", 他);
    拨到(5000);
    await 申请(纯教, p.id);
    const t0 = (await 行(p.id, 纯教))!.createdAt.getTime();
    expect(t0).toBe(起点 + 5000);
    拨到(5000 + 入组申请有效天 * 天);
    expect((await 作为(他, () => 待我批的申请(我(他)))).some((x) => x.projectId === p.id)).toBe(true);
    拨到(5000 + 入组申请有效天 * 天 + 1);
    expect((await 作为(他, () => 待我批的申请(我(他)))).some((x) => x.projectId === p.id)).toBe(false);
    expect(await 作为(纯教, () => 撤回入组申请(我(纯教), p.id))).toMatchObject({ ok: true }); // 作废的行撤回也不报错地清掉
  });

  it("切换视图（只读）中撤回被拒，行不动", async () => {
    const p = await 项("视图撤回", 他);
    await 申请(纯教, p.id);
    视图.切换中 = true;
    try {
      expect(await 作为(纯教, () => 撤回入组申请(我(纯教), p.id))).toMatchObject({ ok: false });
    } finally { 视图.切换中 = false; }
    expect((await 行(p.id, 纯教))?.inviteStatus).toBe("APPLYING");
  });
});

describe("收件箱卡片：作废返回后收掉（静态守门）", () => {
  it("InviteInbox 批申请遇到「已清掉」就收起该卡并刷新，不留同意 / 拒绝", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../src/app/(app)/projects/InviteInbox.tsx"), "utf8");
    expect(src).toMatch(/已清掉[\s\S]{0,200}set收起的[\s\S]{0,80}router\.refresh\(\)/);
  });
});
