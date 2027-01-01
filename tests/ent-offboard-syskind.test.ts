/**
 * 离职交接认系统留痕（T-1041 单 5，设计 3.6）：系统交接的旧上级看不到、人手写「离职交接」的照旧看得到、切换前的老行照旧。
 * 四处读法各测一遍。时刻全部由用例注入
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@/generated/prisma";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));

import { prisma } from "@/lib/prisma";
import { 读组织 } from "@/lib/enterprise/org";
import { 读离职交接自, 读离职交接批 } from "@/lib/enterprise/offboard-trace";
import { 停用建项目条件, 交接痕起键 } from "@/lib/enterprise/offboard-creator";
import { 离职交接不放行条件 } from "@/lib/enterprise/offboard-hidden";
import { 转项目 } from "@/lib/enterprise/carry-over-db";
import { 离职交接痕 } from "@/lib/project-core/transfer-log-text";
import { 记交接痕起点, 写能力开关 } from "@/lib/capability-store";
import { 能力表 } from "@/lib/capability";
import { invalidateSettingsCache, getSetting } from "@/lib/settings";

const raw = new PrismaClient();
const 市管 = "syk_sg", 停用 = "syk_ty", 接手 = "syk_js";
/** 固定注入的时钟 */
const 基 = 1_800_000_000_000;
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(基);
const 切换 = new Date(基 - 30 * 86_400_000), 早 = new Date(切换.getTime() - 3600_000), 晚 = new Date(切换.getTime() + 3600_000);
let 客: string;

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["ProjectNodeLog", "Project", "Setting", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.user.deleteMany({ where: { id: { startsWith: "syk_" } } });
  for (const id of [市管, 停用, 接手]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES", active: id !== 停用 } });
  const 部 = (await raw.entDept.create({ data: { name: "市场部" } })).id;
  await raw.entMember.createMany({ data: [
    { userId: 市管, bizRole: "marketing_mgr", deptId: 部 },
    { userId: 停用, bizRole: "channel_ops", deptId: 部, managerId: 市管 },
    { userId: 接手, bizRole: "sales", deptId: 部 },
  ] });
  客 = (await raw.customer.create({ data: { name: "编造客户甲", phone: "13900000000", salesOwnerId: 接手 } })).id;
});

beforeEach(async () => {
  await raw.projectNodeLog.deleteMany({});
  await raw.project.deleteMany({});
  await raw.setting.deleteMany({ where: { key: 交接痕起键 } });
  invalidateSettingsCache();
});

const 建项目 = (name: string) => raw.project.create({ data: { name, customerId: 客, creatorId: 停用, ownerId: 接手, phase: "线索", node: "线索验证" } });
const 写痕 = (projectId: string, at: Date, reason: string) => raw.projectNodeLog.create({
  data: { projectId, userId: 接手, at, kind: "transfer", fromOwnerId: 停用, toOwnerId: 接手, reason, toPhase: "线索", toNode: "线索验证" },
});
const 读设置 = async () => { invalidateSettingsCache(); await getSetting(交接痕起键); };

/** 四处读法各问一遍「这个项目算不算离职交接走了」，回四个是否 */
async function 四处(id: string) {
  await 读设置();
  const org = await 读组织();
  const 单 = (await 读离职交接自(org, 市管, { id, creatorId: 停用 })).includes(停用);
  const 批 = !!(await 读离职交接批(org, 市管, [{ id, creatorId: 停用 }])).get(id)?.includes(停用);
  const 建 = !(await raw.project.count({ where: { id, OR: 停用建项目条件([停用]) as never } }));
  const 挡条件 = await 离职交接不放行条件({ id: 市管 });
  const 挡 = !!挡条件 && !(await prisma.project.count({ where: { AND: [{ id }, 挡条件] } }));
  return [单, 批, 建, 挡];
}
const 都是 = (v: boolean) => [v, v, v, v];

describe("离职交接认系统留痕", () => {
  it("系统离职交接（转项目传离职交接痕）写 sysKind，切换之后照样算交接走", async () => {
    await 记交接痕起点(切换);
    const p = await 建项目("P系统");
    await raw.project.update({ where: { id: p.id }, data: { ownerId: 停用 } });
    await prisma.$transaction((tx) => 转项目(tx, { id: p.id }, 接手, 接手, false, 离职交接痕));
    expect((await raw.projectNodeLog.findFirstOrThrow({ where: { projectId: p.id } })).sysKind).toBe("离职交接");
    expect(await 四处(p.id)).toEqual(都是(true));
  });

  it("人工转让不写 sysKind", async () => {
    const p = await 建项目("P人工");
    await raw.project.update({ where: { id: p.id }, data: { ownerId: 停用 } });
    await prisma.$transaction((tx) => 转项目(tx, { id: p.id }, 接手, 接手, false, "手动转让"));
    expect((await raw.projectNodeLog.findFirstOrThrow({ where: { projectId: p.id } })).sysKind).toBeNull();
  });

  it("切换之后人手写「离职交接，……」不算：查看范围不变", async () => {
    await 记交接痕起点(切换);
    const p = await 建项目("P手写");
    await 写痕(p.id, 晚, "离职交接，客户要求换一位对接人继续跟");
    expect(await 四处(p.id)).toEqual(都是(false));
  });

  it("切换之前的老行照旧算", async () => {
    await 记交接痕起点(切换);
    const p = await 建项目("P老行");
    await 写痕(p.id, 早, "离职交接");
    expect(await 四处(p.id)).toEqual(都是(true));
  });

  it("还没切换过（开关没开过）：老行照旧全认", async () => {
    const p = await 建项目("P没切换");
    await 写痕(p.id, 晚, "离职交接");
    expect(await 四处(p.id)).toEqual(都是(true));
  });

  it("打开原因填写开关时记下切换时刻，只记头一次", async () => {
    await 写能力开关(能力表.原因填写, true);
    const 一 = await raw.setting.findUniqueOrThrow({ where: { key: 交接痕起键 } });
    await 写能力开关(能力表.原因填写, false);
    await 记交接痕起点(晚);
    await 写能力开关(能力表.原因填写, true);
    expect((await raw.setting.findUniqueOrThrow({ where: { key: 交接痕起键 } })).value).toBe(一.value);
    await 写能力开关(能力表.原因填写, undefined);
  });
});
