/** 通知链接只给打得开的收件人（通知-链接二）：线索验证、创建人代判、让同事结束项目 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日期, 北京时刻 } from "./helpers/beijing-date";
import { 销售初判 } from "@/lib/project/lead-verify";
import { 创建人代判 } from "@/lib/project/lead-verify-creator";
import { 验证时限扫一遍, 补发生效key } from "@/lib/flows/lead-verify-timeout";
import { 验证时限生效key, 初判计时生效key, 九十拍生效key } from "@/lib/project-core/lead-verify-timeout";
import { 超时转生效key } from "@/lib/enterprise/reply-overdue";
import { 验证待办通知 } from "@/lib/enterprise/notice-sources";
import { 让同事结束项目动作 } from "@/lib/enterprise/tri-state-hold";
import { 三态夜扫 } from "@/lib/enterprise/tri-state-db";
import { 默认组织规则, 默认三态规则 } from "@/lib/project-core/org-rules";
import { 加天 } from "@/lib/biz-core/tri-state";
import { 打得开链接的 } from "@/lib/enterprise/notice-open";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";

const 起 = 北京时刻("2000-03-06 10:00");
const 后 = (n: number) => new Date(起.getTime() + n * 60_000);
const 三态起 = 北京日期(0);
const 第 = (n: number) => new Date(`${加天(三态起, n)}T10:00:00+08:00`);

async function 建人(key: string, bizRole: string, 补: { managerId?: string; line?: string; role?: string; active?: boolean } = {}) {
  const role = 补.role ?? "SALES";
  const u = await prisma.user.create({ data: { email: key, name: key, title: "", role, password: "x", active: 补.active ?? true } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId: 补.managerId ?? null, line: 补.line ?? null } });
  return { id: u.id, name: u.name, role };
}
const 建客户 = async (salesOwnerId: string) => (await prisma.customer.create({ data: { name: "客户甲", phone: "13800000001", salesOwnerId, createdAt: 第(-31) } })).id;

/** 打得开的带链接；打不开的不带链接、写找谁，不对本人写「找自己」 */
async function 核(userId: string, 标题含: string, link: string, 负责人: { id: string; name: string }) {
  await 等通知推完();
  const 们 = (await prisma.entNotice.findMany({ where: { userId } })).filter((n) => n.title.includes(标题含));
  expect(们).toHaveLength(1);
  忘掉企业版范围();
  const 开 = (await 打得开链接的([userId], link)).has(userId);
  忘掉企业版范围();
  if (开) {
    expect(们[0].link).toBe(link);
    expect(们[0].body).not.toContain("你打不开");
  } else {
    expect(们[0].link || "").toBe("");
    expect(们[0].body).toContain(userId === 负责人.id ? "请找系统管理员" : `请找负责人 ${负责人.name}`);
  }
  return 开;
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
});
afterEach(async () => {
  await 等通知推完();
  vi.unstubAllEnvs();
  invalidateSettingsCache();
  忘掉企业版范围();
});

async function 验证造数() {
  for (const k of [超时转生效key, 验证时限生效key, 初判计时生效key, 九十拍生效key]) await setSetting(k, "2000-01-01T00:00:00.000Z");
  await setSetting(补发生效key, new Date(0).toISOString());
  const 老板 = await 建人("boss", "director", { role: "ADMIN" });
  const 总管 = await 建人("director", "director");
  const 市管 = await 建人("mkt-mgr", "marketing_mgr");
  const 市员 = await 建人("mkt", "channel_ops", { managerId: 市管.id });
  const 销管 = await 建人("sales-mgr", "sales_mgr", { role: "MANAGER" });
  const 乙 = await 建人("yi", "sales", { managerId: 销管.id });
  const 客户 = await 建客户(乙.id);
  const id = (await prisma.project.create({ data: { name: "重复咨询项", customerId: 客户, ownerId: 乙.id, creatorId: 市员.id, node: "线索验证", source: "repeat-inquiry", createdAt: 起, demandStatus: "有需求" } })).id;
  return { 老板, 总管, 市管, 市员, 销管, 乙, id };
}

describe("创建人代判的通知", () => {
  it("市场复核被代判：打不开销售项目的复核人不带链接、写负责人", async () => {
    const { 总管, 市管, 市员, 乙, id } = await 验证造数();
    expect((await 销售初判(乙, id, "无效", { invalidReason: "联系方式无效", verifyNote: "打了三次" }, 起)).ok).toBe(true);
    for (const n of [30, 60, 90]) {
      // 通知的 createdAt 是真实时钟：改成模拟的那一刻（同 ent-e1006-creator-judge-db.test.ts）
      const 旧 = new Set((await prisma.entNotice.findMany({ select: { id: true } })).map((x) => x.id));
      await 验证时限扫一遍(后(n));
      const 新 = (await prisma.entNotice.findMany({ select: { id: true } })).map((x) => x.id).filter((i) => !旧.has(i));
      await prisma.entNotice.updateMany({ where: { id: { in: 新 } }, data: { createdAt: 后(n) } });
    }
    expect(await 创建人代判(总管, id, "市场复核", { 有效: true, 说明: "核过了" }, 后(90))).toMatchObject({ ok: true });
    const link = `/projects/${id}?card=lead-verify#lead-verify`;
    const 开 = [await 核(市员.id, "线索验证已由", link, 乙), await 核(市管.id, "线索验证已由", link, 乙)];
    expect(开).toContain(false);
  });
});

describe("线索验证销售那一步的通知", () => {
  it("负责人自己打得开就带链接；项目在公海、本人是上一任打不开：不带链接、不叫本人找自己", async () => {
    const { 市员, 乙, id } = await 验证造数();
    await prisma.entLeadVerify.upsert({ where: { projectId: id }, create: { projectId: id, pending: "销售终验" }, update: { pending: "销售终验" } });
    await 验证待办通知(市员, id);
    expect(await 核(乙.id, "", `/projects/${id}?card=lead-verify#lead-verify`, 乙)).toBe(true);
    await prisma.entNotice.deleteMany({});
    await prisma.project.update({ where: { id }, data: { pooledAt: 起 } });
    await 验证待办通知(市员, id);
    expect(await 核(乙.id, "", `/projects/${id}?card=lead-verify#lead-verify`, 乙)).toBe(false);
  });
});

describe("让同事结束项目的通知", () => {
  it("同事名下有项目、打得开这位客户：链接照带、不加找谁", async () => {
    await setSetting("business", { projectMode: true });
    await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 三态起 }, 三态: { ...默认三态规则, 开: true } });
    const 乙 = await 建人("乙", "sales", { line: "内贸" });
    const 丙 = await 建人("丙", "sales", { line: "内贸" });
    const 总 = await 建人("总内", "director", { line: "内贸" });
    const 客户 = await 建客户(乙.id);
    await prisma.project.create({ data: { name: "同事的项目", customerId: 客户, ownerId: 丙.id, creatorId: 丙.id, createdAt: 第(-12) } });
    await 三态夜扫(第(180));
    await prisma.entCustomerClock.update({ where: { customerId: 客户 }, data: { noticeCount: 3, lastNoticeDay: 加天(三态起, 200) } });
    await 三态夜扫(第(210));
    await prisma.entNotice.deleteMany({});
    expect(await 让同事结束项目动作(总, 客户, 第(210))).toEqual({ ok: true, 通知了: 1 });
    expect(await 核(丙.id, "暂缓待收", `/customers/${客户}`, 乙)).toBe(true);
  });
});
