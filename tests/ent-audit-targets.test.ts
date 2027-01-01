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
import { 规则 } from "@/lib/biz-core/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { recordAudit } from "@/lib/audit";
import { 整理对象ids, 写批量对象, 按客户读操作记录, 对象每段 } from "@/lib/audit-targets";
import { 客户历史页, 历史变更摘要 } from "@/app/(app)/customers/[id]/history-data";
import { 申请们的客户ids } from "@/lib/release-cap-targets";
import { 按客户编号读操作日志 } from "@/app/(app)/settings/audit-customer-actions";
import { 没这位客户话, 没有你能看到的记录话, 批次号of } from "@/lib/enterprise/audit-customer-view";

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

  it("清单写坏：整个小事务回滚后补写一条不带清单的日志（内容照旧），不抛错、console 留一句，业务不受影响", async () => {
    const a = await 客户();
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const id = await recordAudit({ user: 系统, action: "pool", entity: "Customer", summary: "清单写坏", detail: { x: 1 }, targets: { entity: 123 as unknown as string, ids: [a] } });
    expect(err).toHaveBeenCalled();
    err.mockRestore();
    expect(id).not.toBeNull();
    const 行们 = await raw.auditLog.findMany({ where: { summary: "清单写坏" } });
    expect(行们).toHaveLength(1);
    expect(行们[0]).toMatchObject({ id, action: "pool", entity: "Customer", userName: "系统", detail: JSON.stringify({ x: 1 }) });
    expect(await raw.auditLogTarget.count({ where: { auditLogId: id! } })).toBe(0);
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
    // 项目日志（摘要带项目名）顺带记了所属客户的：客户历史里不出，看得到客户的人未必看得到那个项目
    const 项目 = (await raw.project.create({ data: { name: "看不到的项目", customerId: c, ownerId: 老板.id, creatorId: 老板.id } })).id;
    await recordAudit({ user: 系统, action: "pool-invalid", entity: "Project", summary: "领取线索「看不到的项目」", targets: { ids: [项目], 含所属客户: true } });
    expect(await 公海行数(c)).toBe(0);
    expect((await 历史变更摘要(c, [])).客户).toBe(0);
  });
});

describe("1213A-B3 审后修：线索公海同时记所属客户、放回审批换成客户 id、操作日志按客户编号查", () => {
  it("对象是项目、含所属客户：清单里项目 id 和所属客户 id 都有，按客户查得到；同一事务一条日志", async () => {
    const [a, b] = [await 客户(), await 客户()];
    const p1 = (await raw.project.create({ data: { name: "公海项目1", customerId: a, ownerId: 老板.id, creatorId: 老板.id } })).id;
    const p2 = (await raw.project.create({ data: { name: "公海项目2", customerId: b, ownerId: 老板.id, creatorId: 老板.id } })).id;
    const id = await recordAudit({ user: 系统, action: "pool", entity: "Project", summary: "线索公海批量", targets: { ids: [p1, p2], 含所属客户: true } });
    const 行们 = await raw.auditLogTarget.findMany({ where: { auditLogId: id! } });
    expect(行们.map((r) => `${r.entity}:${r.entityId}`).sort()).toEqual([`Customer:${a}`, `Customer:${b}`, `Project:${p1}`, `Project:${p2}`].sort());
    expect((await 按客户读操作记录(raw, a)).map((r) => r.id)).toEqual([id]);
  });

  it("放回审批：申请号换成客户 id（申请的是客户取 targetId，是项目取所属客户）", async () => {
    const [a, b] = [await 客户(), await 客户()];
    const p = (await raw.project.create({ data: { name: "放回项目", customerId: b, ownerId: 老板.id, creatorId: 老板.id } })).id;
    expect((await 申请们的客户ids(raw, [{ kind: "customer", targetId: a }, { kind: "project", targetId: p }, { kind: "project", targetId: p }])).sort()).toEqual([a, b].sort());
    expect(await 申请们的客户ids(raw, [])).toEqual([]);
  });

  it("按客户读操作记录可限定操作人（销售管理只看自己 + 下属）", async () => {
    const a = await 客户();
    await recordAudit({ user: { id: "u1", name: "甲" }, action: "pool", entity: "Customer", summary: "甲批量", targets: { ids: [a] } });
    await recordAudit({ user: { id: "u2", name: "乙" }, action: "pool", entity: "Customer", summary: "乙批量", targets: { ids: [a] } });
    expect((await 按客户读操作记录(raw, a)).map((r) => r.userName).sort()).toEqual(["乙", "甲"]);
    expect((await 按客户读操作记录(raw, a, 200, ["u1"])).map((r) => r.userName)).toEqual(["甲"]);
  });

  it("设置 → 操作日志「客户编号」筛选：输编号查到批量操作（批次号、操作人、时刻、动作）；没这位客户给空态话；非法输入有提示", async () => {
    const a = (await raw.customer.create({ data: { name: "编号客户", phone: "", salesOwnerId: 老板.id, customerNo: 123, contacts: { create: { name: "联", phone: "13900000001", isPrimary: true } } } })).id;
    const id = await recordAudit({ user: 系统, action: "pool", entity: "Customer", summary: "批量进公海", targets: { ids: [a] } });
    const r = await 按客户编号读操作日志("NO.00123");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.编号).toBe("NO.00123");
      expect(r.行们).toHaveLength(1);
      expect(r.行们[0]).toMatchObject({ id, userName: "系统", action: "pool", 批次号: id!.slice(-8) });
      expect(r.行们[0].at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    }
    expect(await 按客户编号读操作日志("123")).toMatchObject({ ok: true });
    expect(await 按客户编号读操作日志("999")).toEqual({ ok: false, error: 没这位客户话 });
    expect(await 按客户编号读操作日志("不是编号")).toMatchObject({ ok: false });
  });

  it("销售管理（非全看）：没有这位客户 / 有客户但没有你能看的记录，同一句；系统管理员照旧分开说", async () => {
    const a = (await raw.customer.create({ data: { name: "编号客户", phone: "", salesOwnerId: 老板.id, customerNo: 123, contacts: { create: { name: "联", phone: "13900000001", isPrimary: true } } } })).id;
    await recordAudit({ user: 系统, action: "pool", entity: "Customer", summary: "别人做的批量", targets: { ids: [a] } });
    const 管 = await raw.user.create({ data: { email: "m@x", name: "销管", title: "", role: "SALES", password: "x" } });
    await raw.entMember.create({ data: { userId: 管.id, bizRole: "sales_mgr" } });
    mocks.user = { id: 管.id, name: "销管", email: "m@x", role: "SALES", title: "", avatar: null };
    忘掉企业版范围();
    expect(await 按客户编号读操作日志("123")).toEqual({ ok: false, error: 没有你能看到的记录话 }); // 有客户、记录不是自己 / 下属做的
    expect(await 按客户编号读操作日志("999")).toEqual({ ok: false, error: 没有你能看到的记录话 }); // 没这位客户
    expect(没有你能看到的记录话).toBe("没有你能看到的记录，请核对客户编号");
    await recordAudit({ user: { id: 管.id, name: "销管" }, action: "pool", entity: "Customer", summary: "自己做的批量", targets: { ids: [a] } });
    const r = await 按客户编号读操作日志("123");
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.行们.map((x) => x.summary)).toEqual(["自己做的批量"]);
    mocks.user = { ...老板 };
    忘掉企业版范围();
    expect(await 按客户编号读操作日志("999")).toEqual({ ok: false, error: 没这位客户话 });
  });

  it("没有权限的人（普通销售）查不了", async () => {
    const 销售 = await raw.user.create({ data: { email: "s@x", name: "销售", title: "", role: "SALES", password: "x" } });
    await raw.entMember.create({ data: { userId: 销售.id, bizRole: "sales" } });
    mocks.user = { id: 销售.id, name: "销售", email: "s@x", role: "SALES", title: "", avatar: null };
    忘掉企业版范围();
    expect(await 按客户编号读操作日志("1")).toEqual({ ok: false, error: "没有权限查看操作日志" });
  });

  it("批次号：脚本留痕取「[批次 …」后面那段，页面批量操作取日志编号末 8 位", () => {
    expect(批次号of({ id: "cxxxxxxxxxxxxxxxx12345678", summary: "[批次 20261213-assign-lock · 执行：x] y" })).toBe("20261213-assign-lock");
    expect(批次号of({ id: "cxxxxxxxxxxxxxxxx12345678", summary: "批量进公海" })).toBe("12345678");
  });
});

describe("批量写入口都带了对象清单（源码守门）", () => {
  const 读 = (f: string) => fs.readFileSync(path.resolve(__dirname, "..", f), "utf8");
  const 数 = (f: string) => (读(f).match(/targets: \{|targets: 移交审计\(|\.\.\.移交审计\(|: 移交审计\(h\)\)/g) ?? []).length;
  const 表: [string, number][] = [
    ["src/app/(app)/customers/actions.ts", 6], // 删除 ×2、改负责人、发起交接、撤销批量分配、批量改跟进状态
    ["src/actions/handover-actions.ts", 2], // 撤回 / 拒收（对象清单由 移交审计 给，T-1777）、改接手人（审后修补）
    ["src/actions/handover-accept.ts", 1], // 确认接手
    ["src/lib/enterprise/handover-void.ts", 1], // 上级直转时作废申请（审后修补）
    ["src/lib/enterprise/handover-expire.ts", 1], // 超时作废移交申请（审后修补）
    ["src/lib/enterprise/pool-db.ts", 1], // 按天自动进公海
    ["src/actions/pool-claim-actions.ts", 2], // 领取客户、一起领的项目行（T-1798 从 pool-actions 搬来）
    ["src/app/(app)/customers/pool-actions.ts", 7], // 放进公海、分配、撤销放进、撤销领取 / 分配（客户）+ 领取项目、分配项目 + 批准 / 驳回放回（审后修补，换成客户 id）
    ["src/app/(app)/pool/actions.ts", 2], // 分配公海项目、撤销公海项目
    ["src/actions/pool-mark-actions.ts", 2], // 标无效、恢复有效（T-1798 从 pool/actions 搬来）
    ["src/lib/enterprise/tri-state-db.ts", 1], // 回收期满自动进公海
    ["src/lib/enterprise/release-cap.ts", 1], // 管理员放回公海
    ["src/lib/flows/timeout-reclaim.ts", 1], // 项目超时自动回公海（T-1798 从 project/db 搬来）
    ["src/app/(app)/customers/export-action.ts", 1], // 导出（一次导出）
    ["src/app/(app)/customers/handover-review-actions.ts", 2], // 审核通过、驳回（T-1777）
    ["src/lib/enterprise/handover-review-line.ts", 1], // 审核人改业务线（T-1777）
    ["src/lib/flows/project-handover.ts", 1], // 单独转项目送审（T-1777）
    ["src/lib/flows/handover-accept.ts", 1], // 单独转项目接手（T-1777）
  ];
  for (const [f, n] of 表) it(`${f} 至少 ${n} 处带 targets`, () => expect(数(f)).toBeGreaterThanOrEqual(n));
  it("合计 34 处（24 + 审后补的 5 处 + 单独转项目 5 处；完整导出分批那处另议，见交回）", () => expect(表.reduce((s, [, n]) => s + n, 0)).toBe(34));
  it("线索公海那几处（对象是项目）都带 含所属客户", () => {
    expect((读("src/app/(app)/pool/actions.ts").match(/含所属客户: true/g) ?? []).length).toBe(2);
    expect((读("src/app/(app)/customers/pool-actions.ts").match(/含所属客户: true/g) ?? []).length).toBe(1);
    expect((读("src/actions/pool-claim-actions.ts").match(/含所属客户: true/g) ?? []).length).toBe(1);
    expect((读("src/lib/flows/timeout-reclaim.ts").match(/含所属客户: true/g) ?? []).length).toBe(1);
  });
});
