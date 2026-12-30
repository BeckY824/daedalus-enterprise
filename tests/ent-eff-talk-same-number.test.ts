/** 有效沟通数：数据页、问数、个人回顾、问跟进记录有几条是同一个数（T-1500）。固定时钟，数据都是编的 */
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { getBusiness } from "@/lib/business";
import { TOOLS } from "@/lib/agent/tools";
import { 有效沟通of } from "@/packs/board/lib/eff-talk-db";
import { 读组织 } from "@/lib/enterprise/org";
import { 北京时刻 } from "./helpers/beijing-date";

const 今 = 北京时刻("2000-05-20 10:00");
let 甲 = "", 客 = "";
const 沟 = (时: string, d: Record<string, unknown> = {}) => prisma.followUp.create({ data: { type: "PHONE", title: "", content: "和客户聊了报价和交期", customerId: 客, ownerId: 甲, occurredAt: 北京时刻(时), createdAt: 北京时刻(时), ...d } as never });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const 调 = (名: string, args: object): Promise<any> => 以谁的身份(甲, async () =>
  TOOLS.find((x) => x.name === 名)!.run(args as never, { userId: 甲, userName: "甲某", b: await getBusiness(), recordOffset: 0, proposals: [] } as never));

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(今);
  甲 = (await prisma.user.create({ data: { email: "jia@x", name: "甲某", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: 甲, bizRole: "sales" } });
  客 = (await prisma.customer.create({ data: { name: "编造公司", phone: "", salesOwnerId: 甲 } })).id;
  await setSetting("enterprise.rule.org_scope", true);
  忘掉企业版范围();
});
afterAll(async () => { vi.useRealTimers(); vi.unstubAllEnvs(); await prisma.$disconnect(); });

it("同号再次录入的留痕、任务、无效的、删掉的都不算，几处同一个数", async () => {
  await 沟("2000-05-17 10:00"); await 沟("2000-05-18 03:00");
  const 无效 = await 沟("2000-05-17 15:00"); await prisma.entFollowUpInvalid.create({ data: { followUpId: 无效.id, reason: "太短" } });
  await 沟("2000-05-17 16:00", { deletedAt: 今 });
  await 沟("2000-05-17 18:00", { type: "OTHER", title: "同号再次录入（重复咨询）" });
  await 沟("2000-05-17 19:00", { type: "TASK", title: "编的任务" });
  const 页 = await 以谁的身份(甲, async () => 有效沟通of([甲], { 周数: 1, org: await 读组织() }));
  expect(JSON.stringify(页)).toMatch(/"有效":2\b/);
  const 段 = { from: "2000-05-15", to: "2000-05-21" };
  const 问 = (await 调("query_metric", { metric: "followups_count", groupBy: null, ...段 })).data.rows as { value: number }[];
  expect(问.reduce((s, r) => s + r.value, 0)).toBe(2);
  const 回顾 = await 调("my_recap", { period: "this_week" });
  expect(`${回顾.summary}${JSON.stringify(回顾.data)}`).toMatch(/跟进 ?2 ?[次条笔]|"跟进[^"]*":2\b/);
});
