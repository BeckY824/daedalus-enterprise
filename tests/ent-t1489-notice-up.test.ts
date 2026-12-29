/**
 * T-1489 上级类：发给直属上级的通知，打不开就照发、不带链接（卡点、撞号预警两档、超时抄送）。
 * 共享确认提醒不在此列：被抄送的上级点开是待确认精简页，四种上级都打得开，链接照带。
 * 上级四种：同线（打得开）、别线（打不开）、设了只看某人（打不开）、别线兼教练（打得开）。收件人不变。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 只看某人键 } from "@/lib/enterprise/org-core";
import { 超时通知种类 } from "@/lib/enterprise/reply-overdue";
import { 扫未读抄送, 抄送通知种类, 抄送生效key } from "@/lib/enterprise/unread-cc";
import { 卡点发布通知 } from "@/lib/enterprise/notice-sources";
import { 撞上客户, 撞号预警 } from "@/lib/enterprise/dupe-ledger";
import { 钟上共享确认, 项目待确认页 } from "@/lib/enterprise/share-confirm";
import { 共享确认通知种类 } from "@/lib/enterprise/share-confirm-core";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 设公司自定日 } from "@/lib/enterprise/cn-workday";
import { businessDayjs } from "@/lib/business-clock";

// 远期某个周一的北京 10:00，不依赖真实今天
const 周一十点 = 4_076_064_000_000 + 10 * 3_600_000;
const 分 = 60_000;

const 上级们 = [
  { 名: "同线", bizRole: "sales_mgr", line: "内贸", 只看: false, 开: true },
  { 名: "别线", bizRole: "sales_mgr", line: "外贸", 只看: false, 开: false },
  { 名: "只看某人", bizRole: "sales_mgr", line: "内贸", 只看: true, 开: false },
  { 名: "别线兼教练", bizRole: "sales_mgr,coach", line: "外贸", 只看: false, 开: true },
];

const 人 = async (id: string, bizRole = "sales", line = "内贸", managerId?: string) => {
  await prisma.user.create({ data: { id, email: `${id}@x.test`, name: id, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: id, bizRole, line, managerId: managerId ?? null } });
};
const 造项目 = async (pooledAt: Date | null = null) => {
  const cid = (await prisma.customer.create({ data: { id: "c1", name: "编的客户甲", phone: "", salesOwnerId: "owner" } })).id;
  return (await prisma.project.create({ data: { id: "p1", name: "编的项目", customerId: cid, ownerId: "owner", creatorId: "owner", phase: "线索", node: "潜客培育", bizLine: "内贸", pooledAt } })).id;
};
const 布置 = async (s: (typeof 上级们)[number]) => {
  await 人("x_other");
  await 人("mgr", s.bizRole, s.line);
  await 人("owner", "sales", "内贸", "mgr");
  if (s.只看) await setSetting(只看某人键, JSON.stringify({ mgr: "x_other" }));
  invalidateSettingsCache();
  忘掉企业版范围();
};
const 收到 = async (userId: string, kind: string) => { await 等通知推完(); return prisma.entNotice.findMany({ where: { userId, kind } }); };
const 发卡点 = async () => {
  await prisma.entBlocker.create({ data: { code: "K-1", projectId: "p1", customerId: "c1", phase: "线索", type: "其他", impact: "中", obstacle: "无", description: "编的卡点", dueDays: 1, dueAt: new Date(周一十点), creatorId: "x_other" } });
  await 卡点发布通知({ id: "x_other", name: "x_other" } as Parameters<typeof 卡点发布通知>[0], "K-1");
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  设公司自定日([]);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("business", { projectMode: true } as never);
  await setSetting(规则.按组织看客户.key, true);
});
afterEach(async () => { await 等通知推完(); vi.unstubAllEnvs(); invalidateSettingsCache(); 忘掉企业版范围(); });

describe.each(上级们)("上级 $名", (s) => {
  it("卡点发布：上级打得开才带链接，打不开写找谁；负责人照带", async () => {
    await 布置(s);
    await 造项目();
    await 发卡点();
    const [发] = await 收到("mgr", "卡点");
    expect(发.link).toBe(s.开 ? "/projects/p1" : null);
    expect(发.body?.includes("请找负责人 owner")).toBe(!s.开);
    expect((await 收到("owner", "卡点"))[0].link).toBe("/projects/p1");
  });

  it("撞号预警两档：各按收件人能不能打开客户带链接", async () => {
    await 布置(s);
    await 造项目();
    const 查的 = ["q1", "q2", "q3"];
    for (const id of 查的) await 人(id);
    for (const id of [...查的, "q1", "q1"]) {
      await 撞上客户(id, null, "客户名", "编的客户甲", "c1");
      await prisma.entDupeHit.updateMany({ data: { createdAt: businessDayjs().subtract(撞号预警.合并分钟 + 1, "minute").toDate() } });
    }
    const [一档] = await 收到("owner", "撞号预警");
    expect(一档.link).toBe("/customers/c1");
    const [二档] = await 收到("mgr", "撞号预警");
    expect(二档.link).toBe(s.开 ? "/customers/c1" : null);
    expect(二档.body?.includes("请找负责人 owner")).toBe(!s.开);
  });

  it("超时提醒未读抄送：上级打得开才带链接", async () => {
    await 布置(s);
    await 造项目();
    const 发于 = new Date(周一十点);
    await setSetting(抄送生效key, new Date(周一十点 - 60 * 分).toISOString());
    await prisma.entNotice.create({ data: { userId: "owner", kind: 超时通知种类, title: "超时未跟进：x", body: "", dedupeKey: `reply-overdue:p1:owner:${发于.toISOString()}`, createdAt: 发于 } });
    await 扫未读抄送(new Date(周一十点 + 30 * 分));
    const [发] = await 收到("mgr", 抄送通知种类);
    expect(发.link).toBe(s.开 ? "/projects/p1" : null);
    expect(发.body?.includes("请找负责人 owner")).toBe(!s.开);
  });

  it("共享确认 90 分钟提醒：上级打得开待确认页，链接照带", async () => {
    await 布置(s);
    await 人("maker");
    await 造项目();
    await prisma.entShareConfirm.create({ data: { projectId: "p1", customerId: "c1", creatorId: "maker", createdAt: new Date(周一十点) } });
    expect(await 钟上共享确认(new Date(周一十点 + 90 * 分))).toMatchObject({ 提醒: 1 });
    expect((await 收到("mgr", 共享确认通知种类))[0].link).toBe("/projects/p1");
    expect(await 项目待确认页({ id: "mgr", name: "mgr" }, "p1", new Date(周一十点 + 91 * 分))).not.toBeNull();
  });
});

it("公海项目：别线上级打得开，带链接", async () => {
  await 布置(上级们[1]);
  await 造项目(new Date(周一十点));
  await 发卡点();
  const [发] = await 收到("mgr", "卡点");
  expect(发.link).toBe("/projects/p1");
  expect(发.body).not.toContain("请找负责人");
});

it.each([
  ["待分配", () => prisma.project.update({ where: { id: "p1" }, data: { awaitAssignAt: new Date(周一十点) } })],
  ["负责人停用了", () => prisma.user.update({ where: { id: "owner" }, data: { active: false } })],
] as const)("卡点发布，%s：打不开的上级写找系统管理员，不指去找占着的人", async (_名, 改) => {
  await 布置(上级们[2]);
  await 造项目();
  await 改();
  忘掉企业版范围();
  await 发卡点();
  const [发] = await 收到("mgr", "卡点");
  expect(发.link || "").toBe("");
  expect(发.body).toContain("请找系统管理员");
  expect(发.body).not.toContain("请找负责人");
});
