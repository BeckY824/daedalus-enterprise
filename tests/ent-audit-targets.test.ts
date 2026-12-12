/**
 * 批量操作记录按客户可查（1213A-B3，E-1236 五.2 / 六）：一次批量操作一条日志 + 对象清单（AuditLogTarget）逐个记下涉及的客户，
 * 客户详情「历史变更」和按客户查操作记录走清单。含一次几千位的耗时、23 处写入口都带了 targets 的源码守门。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { recordAudit } from "@/lib/audit";
import { 整理对象ids, 写批量对象, 按客户读操作记录, 对象每段 } from "@/lib/enterprise/audit-targets";
import { 客户历史页, 历史变更摘要 } from "@/app/(app)/customers/[id]/history-data";

const 老板 = { id: "", name: "老板", email: "boss@x", role: "ADMIN", title: "", avatar: null as string | null };
const 系统 = { id: "sys", name: "系统" };
let 序 = 0;
const 客户 = async () => (await raw.customer.create({ data: { name: `批量测试客户${++序}`, phone: "", salesOwnerId: 老板.id, contacts: { create: { name: `联系人${序}`, phone: `139${String(序).padStart(8, "0")}`, isPrimary: true } } } })).id;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  老板.id = (await raw.user.create({ data: { email: "boss@x", name: "老板", title: "", role: "ADMIN", password: "x" } })).id;
  await raw.entMember.create({ data: { userId: 老板.id, bizRole: "director" } });
  mocks.user = { ...老板 };
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

describe("对象清单：写入", () => {
  it("整理：去空、去重、跳过和日志自己 entityId 相同的那一位", () => {
    expect(整理对象ids(["a", "b", "a", "", null, undefined, "c"], "c")).toEqual(["a", "b"]);
  });

  it("recordAudit 带 targets：一条日志 + 每位一行清单，回日志 id；不带 targets 不写清单", async () => {
    const [a, b, c] = [await 客户(), await 客户(), await 客户()];
    const id = await recordAudit({ user: 系统, action: "pool", entity: "Customer", summary: "批量进公海", detail: { ids: [a, b, c] }, targets: { ids: [a, b, c, a] } });
    expect(id).toBeTruthy();
    const 行们 = await raw.auditLogTarget.findMany({ where: { auditLogId: id! }, orderBy: { entityId: "asc" } });
    expect(行们.map((r) => r.entityId).sort()).toEqual([a, b, c].sort());
    expect(行们.every((r) => r.entity === "Customer")).toBe(true);
    const 无 = await recordAudit({ user: 系统, action: "update", entity: "Customer", entityId: a, summary: "单条" });
    expect(await raw.auditLogTarget.count({ where: { auditLogId: 无! } })).toBe(0);
  });

  it("单条日志 entityId 就是这位：不重复记清单", async () => {
    const a = await 客户();
    const id = await recordAudit({ user: 系统, action: "pool", entity: "Customer", entityId: a, summary: "一位", targets: { ids: [a] } });
    expect(await raw.auditLogTarget.count({ where: { auditLogId: id! } })).toBe(0);
  });

  it("targets 可指定对象类型（项目）", async () => {
    const id = await recordAudit({ user: 系统, action: "pool", entity: "Project", summary: "项目批量", targets: { ids: ["p1", "p2"] } });
    expect((await raw.auditLogTarget.findMany({ where: { auditLogId: id! } })).map((r) => r.entity)).toEqual(["Project", "Project"]);
  });

  it("一次五千位：按段写完、条数对、耗时留在毫秒级（量的结果打在用例输出里）", async () => {
    const ids = Array.from({ length: 5000 }, (_, i) => `bulk-${String(i).padStart(5, "0")}`);
    const 日志 = await raw.auditLog.create({ data: { userId: "u", userName: "u", action: "pool", entity: "Customer", summary: "五千位" } });
    const t0 = performance.now();
    const n = await 写批量对象(raw, 日志.id, "Customer", ids);
    const 毫秒 = performance.now() - t0;
    console.info(`[量] 5000 位写对象清单 ${n} 行，分 ${Math.ceil(5000 / 对象每段)} 段，用时 ${毫秒.toFixed(0)} ms`);
    expect(n).toBe(5000);
    expect(await raw.auditLogTarget.count({ where: { auditLogId: 日志.id } })).toBe(5000);
    expect(毫秒).toBeLessThan(5000); // 宽松上限：真实在几百毫秒内，只为防退化成逐行写
    const t1 = performance.now();
    const 找 = await raw.auditLogTarget.findMany({ where: { entity: "Customer", entityId: "bulk-04999" } });
    console.info(`[量] 按客户在 5000 行里查对象清单 ${(performance.now() - t1).toFixed(1)} ms`);
    expect(找).toHaveLength(1);
  });
});

describe("按客户查", () => {
  it("按客户读操作记录：对象栏直接写的 + 批量清单里记的，按时间倒序、去重", async () => {
    const a = await 客户();
    const b = await 客户();
    const 单 = await recordAudit({ user: 系统, action: "update", entity: "Customer", entityId: a, summary: "单条改" });
    const 批 = await recordAudit({ user: 系统, action: "pool", entity: "Customer", summary: "批量进公海", targets: { ids: [a, b] } });
    const 批b = await recordAudit({ user: 系统, action: "claim", entity: "Customer", summary: "只涉及 b", targets: { ids: [b, "别的"] } });
    const 看a = await 按客户读操作记录(raw, a);
    expect(看a.map((r) => r.id).sort()).toEqual([单!, 批!].sort());
    expect((await 按客户读操作记录(raw, b)).map((r) => r.id).sort()).toEqual([批!, 批b!].sort());
    expect(await 按客户读操作记录(raw, "没这位")).toEqual([]);
  });

  it("客户详情「历史变更」：标无效这类批量日志按清单出现在这位客户的历史里，不涉及的客户看不到；入口小方框的数也加上", async () => {
    const a = await 客户();
    const b = await 客户();
    const c = await 客户();
    await recordAudit({ user: 系统, action: "pool-invalid", entity: "Customer", summary: "把公海里 2 名客户标成无效客户", targets: { ids: [a, b] } });
    const 行of = (id: string) => raw.customer.findUniqueOrThrow({ where: { id }, select: { id: true, createdAt: true, salesOwnerId: true, bizLine: true, touchpoint: true, channel: { select: { name: true } } } });
    const 公海行数 = async (id: string) => {
      const 页 = await 以谁的身份(老板.id, async () => 客户历史页({ ...老板 } as never, await 行of(id), "负责人", [], (p) => p));
      return 页.行们.filter((r) => r.种 === "事件" && r.事件.标 === "公海").length;
    };
    expect(await 公海行数(a)).toBe(1);
    expect(await 公海行数(b)).toBe(1);
    expect(await 公海行数(c)).toBe(0);
    expect((await 历史变更摘要(a, [])).客户).toBe(1);
    expect((await 历史变更摘要(c, [])).客户).toBe(0);
  });
});

describe("批量写入口都带了对象清单（源码守门）", () => {
  const 读 = (f: string) => fs.readFileSync(path.resolve(__dirname, "..", f), "utf8");
  const 数 = (f: string) => (读(f).match(/targets: \{/g) ?? []).length;
  const 表: [string, number][] = [
    ["src/app/(app)/customers/actions.ts", 6], // 删除 ×2、改负责人、发起交接、撤销批量分配、批量改跟进状态
    ["src/app/(app)/customers/handover-actions.ts", 2], // 确认接手、撤回 / 拒收
    ["src/lib/pool-db.ts", 1], // 按天自动进公海
    ["src/app/(app)/customers/pool-actions.ts", 7], // 放进公海、领取、分配、撤销放进、撤销领取 / 分配（客户）+ 领取项目、分配项目
    ["src/app/(app)/pool/actions.ts", 4], // 标无效、恢复有效、分配公海项目、撤销公海项目
    ["src/lib/enterprise/tri-state-db.ts", 1], // 回收期满自动进公海
    ["src/lib/enterprise/release-cap.ts", 1], // 管理员放回公海
    ["src/lib/project/db.ts", 1], // 项目超时自动回公海
    ["src/app/(app)/customers/export-action.ts", 1], // 导出（一次导出）
  ];
  for (const [f, n] of 表) it(`${f} 至少 ${n} 处带 targets`, () => expect(数(f)).toBeGreaterThanOrEqual(n));
  it("合计 24 处（客户 16 + 项目 8 的批量日志；完整导出分批那处另议，见交回）", () => expect(表.reduce((s, [, n]) => s + n, 0)).toBe(24));
});
