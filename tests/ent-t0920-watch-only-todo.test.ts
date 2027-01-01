/**
 * T-0920：设了「只看某人」的人只能看、不能写，自己是项目负责人的客户上也建不了待办（原来 负责人能改of 没认「只看某人」，漏过去了）。
 * 每个建待办的服务端入口各走一遍：待办卡、记沟通顺手建、排计划；没设的销售照旧能建；勾自己名下的照旧（本人勾完成挡）。
 * 真库、真组织架构；时间用注入的固定时钟加偏移，不写死日期。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const mocks = vi.hoisted(() => ({ user: null as unknown as { id: string; name: string; email: string; role: string; title: string; avatar: null } }));
const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-t0920-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, redirect: () => { throw new Error("REDIRECT"); } }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 只看某人键 } from "@/lib/project-core/org-core";
import { 只看某人话, 只看某人要改话 } from "@/lib/biz-core/permissions";
import { 能改沟通of } from "@/lib/enterprise/follow-perm";
import { 权限组织 } from "@/lib/biz-core/org";
import { AI写不了 } from "@/lib/agent/run";
import { saveTask, savePlan, saveFollowUp } from "@/app/(app)/customers/[id]/actions"; import { toggleTask } from "@/actions/task-actions";

const 固定此刻 = 1_700_013_600_000; // 注入的时钟，服务端代码读的也是它
const 只看 = "t0920_watch";
const 目标 = "t0920_target";
const 别人 = "t0920_other";
let 客: string, 自己客: string, 公海客: string;
const 后天 = () => new Date(固定此刻 + 2 * 864e5).toISOString();
const 以 = <T,>(id: string, fn: () => Promise<T>): Promise<T> => {
  mocks.user = { id, name: id, email: `${id}@x.com`, role: "SALES", title: "", avatar: null };
  忘掉企业版范围();
  return 以谁的身份(id, fn);
};
const 设只看 = async (开: boolean) => {
  await raw.setting.deleteMany({ where: { key: 只看某人键 } });
  if (开) await raw.setting.create({ data: { key: 只看某人键, value: JSON.stringify({ [只看]: 目标 }) } });
  (await import("@/lib/settings")).invalidateSettingsCache();
  忘掉企业版范围();
};
const 沟通 = (customerId: string) => ({ customerId, type: "PHONE", title: "", content: "和客户聊了报价和交期安排", status: "已完成", occurredAt: new Date(固定此刻).toISOString() }) as unknown as Parameters<typeof saveFollowUp>[0];

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 固定此刻 });
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const id of [只看, 目标, 别人]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES" } });
  await raw.entMember.createMany({ data: [只看, 目标, 别人].map((userId) => ({ userId, bizRole: "sales" })) });
  客 = (await raw.customer.create({ data: { name: "QA-T0920-目标的客户", phone: "13800009201", salesOwnerId: 目标 } })).id;
  自己客 = (await raw.customer.create({ data: { name: "QA-T0920-自己的客户", phone: "13800009202", salesOwnerId: 只看 } })).id;
  公海客 = (await raw.customer.create({ data: { name: "QA-T0920-公海客户", phone: "13800009203", salesOwnerId: 目标 } })).id;
  await raw.customerPool.create({ data: { customerId: 公海客 } as never });
  // 他是这两位客户下项目的负责人：原来就是从这一条漏过去的
  for (const c of [客, 自己客]) await raw.project.create({ data: { name: `QA-T0920-项目-${c}`, customerId: c, ownerId: 只看, creatorId: 只看 } });
});
beforeEach(async () => { process.env.CRM_ENTERPRISE = "1"; await 设只看(true); });
afterAll(async () => {
  vi.useRealTimers();
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});
const 待办数 = () => raw.task.count({ where: { ownerId: 只看 } });

describe("只看某人的人建不了待办", () => {
  it("待办卡「新建待办」、排计划：别人的客户、自己名下的客户都拒，同一句话，库里不多", async () => {
    const 前 = [await 待办数(), await raw.followPlan.count(), await raw.followUp.count()];
    for (const c of [客, 自己客]) {
      expect(await 以(只看, () => saveTask({ customerId: c, title: "寄样品", dueAt: 后天() })), "待办").toEqual({ ok: false, error: 只看某人要改话 });
      expect(await 以(只看, () => savePlan({ customerId: c, subject: "谈报价", plannedAt: 后天(), method: "PHONE" })), "计划").toMatchObject({ ok: false, error: 只看某人要改话 });
    }
    expect([await 待办数(), await raw.followPlan.count(), await raw.followUp.count()]).toEqual(前);
  });
  it("记沟通顺手建待办：整条拒，不留沟通也不留待办", async () => {
    const 前 = [await 待办数(), await raw.followUp.count()];
    const r = await 以(只看, () => saveFollowUp({ ...沟通(自己客), 附带: { tasks: [{ title: "寄样品", dueAt: 后天() }] } }));
    expect(r).toMatchObject({ ok: false });
    expect((r as { error: string }).error).toContain(只看某人话);
    expect([await 待办数(), await raw.followUp.count()]).toEqual(前);
  });
  it("公海客户：照旧拒，也不会顺手领走", async () => {
    const 前 = await 待办数();
    expect((await 以(只看, () => saveTask({ customerId: 公海客, title: "寄样品", dueAt: 后天() }))).ok).toBe(false);
    expect((await 以(只看, () => saveFollowUp({ ...沟通(公海客), 附带: { tasks: [{ title: "寄样品", dueAt: 后天() }] } }))).ok).toBe(false);
    expect(await 待办数()).toBe(前);
    expect(await raw.customerPool.count({ where: { customerId: 公海客 } })).toBe(1);
  });
  it("X³ 和飞书消息出卡前先拦，同一句话", async () => {
    expect(await 以(只看, () => AI写不了(只看))).toBe(只看某人话);
    expect(await 以(别人, () => AI写不了(别人))).toBeNull();
  });
  it("改沟通同一把尺：设了只看的销售管理也不给改", async () => {
    const org = (await 以(只看, () => 权限组织()))!;
    const 兼管 = { ...org, 成员: new Map(org.成员) } as typeof org;
    兼管.成员.set(只看, { ...org.成员.get(只看)!, 角色们: ["sales_mgr"] });
    expect(能改沟通of({ id: 只看, role: "SALES" }, [只看], 兼管)).toBe(false);
    expect(能改沟通of({ id: 只看, role: "SALES" }, [只看], { ...兼管, 只看某人: new Map() })).toBe(true);
  });
  it("没设的一概不受影响：取消以后能建；目标本人能建；勾自己名下的照旧能勾", async () => {
    expect(await 以(目标, () => saveTask({ customerId: 客, title: "目标自己的", dueAt: 后天() }))).toEqual({ ok: true });
    await 设只看(false);
    expect(await 以(只看, () => saveTask({ customerId: 客, title: "取消以后建的", dueAt: 后天() }))).toEqual({ ok: true });
    const t = await raw.task.findFirstOrThrow({ where: { ownerId: 只看, title: "取消以后建的" } });
    await 设只看(true);
    expect(await 以(只看, () => toggleTask(t.id, true))).toEqual({ ok: true });
  });
});
