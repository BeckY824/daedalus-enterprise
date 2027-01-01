import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath() {} }));
const 当前 = vi.hoisted(() => ({ 我: { id: "bq-boss", name: "总管理", role: "ADMIN" } as { id: string; name: string; role: string } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => 当前.我, getCurrentUser: async () => 当前.我 }));
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { resetDb } from "./reset";
import { assignSalesOwner } from "@/app/(app)/customers/actions";
import { 补内贸线 } from "./helpers/seed-line";
import { 将回收提醒头 } from "@/lib/project-core/timeout";

/*
  批量转让提速的对拍（1214A xfer）：同一批混合造数转给同一个人，转完整库的最终状态（逐表、去掉随机 id 和时刻）必须和改前存下的基线一字不差。
  基线 tests/fixtures/xfer-batch-baseline.json 由改前的代码生成（XFER_BASELINE_WRITE=1 重写，改动前后都不许为了过用例而重写）。
  T-1752 起别线项目要先选线才转，造数里那 3 个别线项目改成单独标了同线；基线随之重写一次，逐表比过：只差这 3 个项目和挂在它们上面的待办、计划跟着走，其余行一字不差。
  T-1755 成员表加 bothLines 列：基线只给 EntMember 每行补这一项（默认 0），别的一字没动。
  造数覆盖：没项目 / 自己的项目 / 多个项目 / 同事在推（不随转）/ 同事待分配（随转并清待分配）/ 自己待分配 / 线索公海项目 / 单独标了线的项目（同线，跟着走）
  / 待办计划（含将回收提醒、收回提醒、做完的、挂在别线项目上的）/ 卡点认领行（含接手人已有那行）/ 挂靠申请 / 进公海前负责人不同 / 原来就是接手人 / 两位不同原负责人
*/
beforeAll(() => { vi.stubEnv("CRM_ENTERPRISE", "1"); });
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });

const 号 = (i: number) => `bq-c${String(i).padStart(3, "0")}`;
const 份数 = 36;
const 基线路径 = "tests/fixtures/xfer-batch-baseline.json";

beforeEach(async () => {
  await resetDb();
  当前.我 = { id: "bq-boss", name: "总管理", role: "ADMIN" };
  await prisma.user.createMany({ data: [
    { id: "bq-boss", name: "总管理", email: "bq-boss@local", password: "x", role: "ADMIN" },
    { id: "bq-s1", name: "销售甲", email: "bq-s1@local", password: "x", role: "SALES" },
    { id: "bq-s2", name: "销售乙", email: "bq-s2@local", password: "x", role: "SALES" },
    { id: "bq-s3", name: "销售丙", email: "bq-s3@local", password: "x", role: "SALES" },
    { id: "bq-s4", name: "销售丁", email: "bq-s4@local", password: "x", role: "SALES" },
  ] });
  await prisma.entMember.createMany({ data: ["bq-boss"].map((userId) => ({ userId, bizRole: "director" })).concat(["bq-s1", "bq-s2", "bq-s3", "bq-s4"].map((userId) => ({ userId, bizRole: "sales" }))) });
  await 补内贸线();
}, 60_000);

const 固定时刻 = new Date(1_800_000_000_000); // 只当造数时间，不参与判断

async function 造数() {
  const 旧of = (i: number) => (i % 9 === 0 ? "bq-s3" : i === 13 ? "bq-s1" : i === 12 ? "bq-s2" : "bq-s1");
  await prisma.customer.createMany({ data: Array.from({ length: 份数 }, (_, i) => ({ id: 号(i), name: `对拍客户${i}`, phone: "", salesOwnerId: 旧of(i), createdAt: 固定时刻, updatedAt: 固定时刻 })) });
  const 项目: Prisma.ProjectCreateManyInput[] = [];
  const 待办: Prisma.TaskCreateManyInput[] = [];
  const 计划: Prisma.FollowPlanCreateManyInput[] = [];
  const 项 = (id: string, i: number, ownerId: string, extra: Record<string, unknown> = {}) => 项目.push({ id, name: `项目${id}`, customerId: 号(i), ownerId, creatorId: ownerId || "bq-s1", ...extra } as Prisma.ProjectCreateManyInput);
  for (let i = 0; i < 份数; i++) {
    const 主 = 旧of(i);
    const 种 = i % 12;
    if (种 === 1 || 种 === 2 || 种 === 3 || 种 === 4 || 种 === 7 || 种 === 8 || 种 === 10) 项(`bq-p${i}`, i, 主);
    if (种 === 2) 项(`bq-p${i}b`, i, 主, { node: "需求确认" });
    if (种 === 3) 项(`bq-p${i}w`, i, "bq-s4"); // 同事在推：不随转
    if (种 === 4) 项(`bq-p${i}a`, i, "bq-s4", { awaitAssignAt: 固定时刻 }); // 同事待分配
    if (种 === 5) 项(`bq-p${i}m`, i, 主, { awaitAssignAt: 固定时刻 }); // 自己待分配
    if (种 === 6) 项(`bq-p${i}h`, i, "", { pooledAt: 固定时刻 }); // 线索公海里的
    if (种 === 7) 项(`bq-p${i}x`, i, 主, { bizLine: "内贸" }); // 单独标了线（和客户同线）：跟着走；别线要先选线，用例在 ent-t1752-*
    if (i === 12) 项(`bq-p${i}self`, i, "bq-s2"); // 本来就是接手人的
    if (种 === 8) {
      const 名 = `项目bq-p${i}`;
      待办.push({ id: `bq-t${i}a`, title: "普通待办", customerId: 号(i), ownerId: 主 }, { id: `bq-t${i}b`, title: `${将回收提醒头(名, "潜客培育")}将回收了`, customerId: 号(i), ownerId: 主 },
        { id: `bq-t${i}c`, title: "已做完", customerId: 号(i), ownerId: 主, done: true }, { id: `bq-t${i}d`, title: "同事的待办", customerId: 号(i), ownerId: "bq-s4" });
      计划.push({ id: `bq-f${i}a`, subject: "回访", plannedAt: 固定时刻, customerId: 号(i), ownerId: 主 }, { id: `bq-f${i}b`, subject: "已做完", plannedAt: 固定时刻, customerId: 号(i), ownerId: 主, done: true });
    }
    if (种 === 7) {
      待办.push({ id: `bq-t${i}x`, title: `跟进「项目bq-p${i}x」`, customerId: 号(i), ownerId: 主 }, { id: `bq-t${i}y`, title: "普通待办", customerId: 号(i), ownerId: 主 });
      计划.push({ id: `bq-f${i}x`, subject: "别线的计划", plannedAt: 固定时刻, customerId: 号(i), ownerId: 主, projectId: `bq-p${i}x` }, { id: `bq-f${i}y`, subject: "普通计划", plannedAt: 固定时刻, customerId: 号(i), ownerId: 主 });
    }
    if (种 === 9) 待办.push({ id: `bq-t${i}a`, title: "普通待办", customerId: 号(i), ownerId: 主, carriedFrom: "销售丁" });
  }
  await prisma.project.createMany({ data: 项目 });
  await prisma.task.createMany({ data: 待办 });
  await prisma.followPlan.createMany({ data: 计划 });
  // 进公海前负责人是别人：客户 13 现在归 s1，曾由 s3 放进公海；s3 名下的待办、计划跟着走
  await prisma.customerOwnerLog.create({ data: { customerId: 号(13), userId: "bq-boss", fromOwnerId: "bq-s3", toOwnerId: "bq-s1", kind: "pool-release", at: 固定时刻 } });
  await prisma.task.create({ data: { id: "bq-t13s3", title: "丙的待办", customerId: 号(13), ownerId: "bq-s3" } });
  await prisma.project.create({ data: { id: "bq-p13s3", name: "丙的项目", customerId: 号(13), ownerId: "bq-s3", creatorId: "bq-s3" } });
  // 卡点认领行：项目 bq-p10 上 s1 有一行未完成，另一个卡点 s1 和 s2 都有（s2 已做完）
  const 卡 = (id: string, projectId: string, customerId: string) => ({ id, code: id, title: "卡点", projectId, customerId, phase: "线索", type: "资源", impact: "高", obstacle: "无", description: "d", dueDays: 3, dueAt: 固定时刻, creatorId: "bq-s1" });
  await prisma.entBlocker.createMany({ data: [卡("bq-k1", "bq-p10", 号(10)), 卡("bq-k2", "bq-p10", 号(10))] });
  await prisma.entBlockerClaim.createMany({ data: [{ blockerId: "bq-k1", userId: "bq-s1" }, { blockerId: "bq-k2", userId: "bq-s1" }, { blockerId: "bq-k2", userId: "bq-s2", done: true, doneAt: 固定时刻 }] });
  await prisma.entDupeHit.createMany({ data: [{ userId: "bq-s4", keyType: "phone", keyValue: "k1", customerId: 号(11), action: "申请挂靠", status: "待处理" }, { userId: "bq-s4", keyType: "phone", keyValue: "k2", customerId: 号(11), action: "申请挂靠", status: "待处理", escalatedAt: 固定时刻 }] });
}

const 随机 = /^(c[a-z0-9]{24}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
async function 取状态() {
  const 表们 = (await prisma.$queryRawUnsafe<{ name: string }[]>(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE '\\_%' ESCAPE '\\' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '%Search%' ORDER BY name`)).map((x) => x.name);
  const 出: Record<string, unknown[]> = {};
  for (const 表 of 表们) {
    const 列 = await prisma.$queryRawUnsafe<{ name: string; type: string }[]>(`PRAGMA table_info("${表}")`);
    const 时刻列 = new Set(列.filter((c) => /DATETIME|TIMESTAMP/i.test(c.type)).map((c) => c.name));
    const 行 = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(`SELECT ${列.map((c) => (/BLOB/i.test(c.type) ? `hex("${c.name}") AS "${c.name}"` : `CAST("${c.name}" AS TEXT) AS "${c.name}"`)).join(", ")} FROM "${表}"`);
    if (!行.length) continue;
    const 整理 = 行.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => {
      if (时刻列.has(k)) return [k, v == null ? null : "时刻"];
      if (typeof v === "bigint") return [k, Number(v)];
      if (typeof v === "string" && 随机.test(v)) return [k, "随机id"];
      if (k === "dedupeKey" && typeof v === "string") return [k, v.replace(/:\d{6,}$/, ":时间段")]; // 通知去重键末尾是当前时间段
      return [k, v];
    })));
    出[表] = 整理.map((r) => JSON.stringify(r)).sort().map((s) => JSON.parse(s));
  }
  // 登录 / 会话类噪声表不比
  for (const 噪 of ["Setting", "AuditLog", "AuditLogTarget"]) delete 出[噪];
  return 出;
}

function 排序深(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(排序深).map((x) => JSON.stringify(x)).sort().map((s) => JSON.parse(s));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, 排序深(x)]));
  return v;
}

it("混合造数转 36 位客户给同一人：整库最终状态和返回值与基线一字不差", async () => {
  await 造数();
  const ids = Array.from({ length: 份数 }, (_, i) => 号(i));
  const 结 = await assignSalesOwner(ids, "bq-s2", null, undefined, { 说明: "对拍原因" });
  expect(结.ok).toBe(true);
  const 状态 = 排序深(await 取状态());
  const 回 = 排序深(JSON.parse(JSON.stringify(结).replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g, "ISO时刻")));
  const 现 = { 回, 状态 };
  if (process.env.XFER_BASELINE_WRITE === "1") { writeFileSync(基线路径, JSON.stringify(现, null, 1)); return; }
  expect(existsSync(基线路径)).toBe(true);
  // 基线之后 ProjectNodeLog 加了 sysKind、待办和跟进计划加了 tagProjectId（T-1360）、项目加了 signOwnerId（T-1487）：只略掉空值，批量转让要是写出非空值照样红
  const 去空类 = JSON.parse(JSON.stringify(现, (k, v) => ((k === "sysKind" || k === "tagProjectId" || k === "signOwnerId") && v === null ? undefined : v)));
  expect(去空类).toEqual(JSON.parse(readFileSync(基线路径, "utf8")));
}, 120_000);
