/**
 * 1213A-small4 第 4、5 条（共享确认）：
 *   4. 等确认期间建的人换了业务线（内贸 → 外贸）：同意时重判「不能在别人客户下建别线项目」，按作废处理、通知写明原因；钟上遇到同样直接作废；没换线的照旧成立。
 *   5. 市场判定「不合格 + 终止」在同意时抛错（被吞）：已成立通知的正文补一句「终止没成功，请到项目里再点一次」。
 * 时刻全用注入的固定毫秒数（基准 = 周六 10:00 北京），不依赖真实今天。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null }, 终止抛错: false }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/lib/enterprise/market-judge-entry", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/market-judge-entry")>();
  return { ...m, 市场判定终止: async (...a: Parameters<typeof m.市场判定终止>) => { if (mocks.终止抛错) throw new Error("库抖了"); return m.市场判定终止(...a); } };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 给客户建项目 } from "@/app/(app)/customers/[id]/project-actions";
import { 同意, 钟上共享确认 } from "@/lib/enterprise/share-confirm";
import { 看待确认 } from "@/lib/enterprise/soft-delete-core";
import { 共享确认通知种类 } from "@/lib/enterprise/share-confirm-core";
import { 设公司自定日 } from "@/lib/enterprise/cn-workday";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 判不合格, 市场判定步 } from "@/lib/enterprise/market-judge-core";
import { 北京日期 } from "./helpers/beijing-date";

const 分 = 60_000;
const 时 = 60 * 分;
const 天 = 24 * 时;
/** 周六 10:00 北京（毫秒 0 = 周四 08:00 北京；+2 天 + 2 小时） */
const 周六十点 = 2 * 天 + 2 * 时;
const 在 = (基: number, 加: number) => new Date(基 + 加);

const 人 = { D: "s4_dir", M: "s4_mgr", A: "s4_owner" };
let 序 = 0;
const 当 = (id: string) => { mocks.user = { ...mocks.user, id, name: id }; };
const 客 = async (owner: string) => (await prisma.customer.create({ data: { name: `客户${++序}`, phone: "", salesOwnerId: owner, contacts: { create: { name: `联系人${序}`, phone: `1370000${String(序).padStart(4, "0")}`, isPrimary: true } } } })).id;
const 建 = (我: string, customerId: string) => 以谁的身份(我, () => 给客户建项目({
  customerId,
  项目: { name: `新项目${++序}`, amount: 0, currency: "CNY", ownerId: 我, 业务线: "内贸" },
  跟进: { type: "PHONE", content: "聊了需求，对方想要报价", occurredAt: `${北京日期()} 00:00`, 节点: "潜客培育", 明确回复: false },
}));
const 重算 = () => { invalidateSettingsCache(); 忘掉企业版范围(); };
const 行 = (projectId: string) => 看待确认(() => prisma.entShareConfirm.findUniqueOrThrow({ where: { projectId } }));
const 通知们 = (userId: string) => prisma.entNotice.findMany({ where: { userId, kind: 共享确认通知种类 }, orderBy: { createdAt: "asc" } });
const 谁 = (id: string) => ({ id, name: id, role: id === 人.D ? "ADMIN" : "SALES" });
const 项目 = (id: string) => 看待确认(() => prisma.project.findUniqueOrThrow({ where: { id } }));

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  设公司自定日([]);
  mocks.终止抛错 = false;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  for (const id of Object.values(人)) await prisma.user.create({ data: { id, email: `${id}@x.com`, name: id, title: "", role: id === 人.D ? "ADMIN" : "SALES", password: "x" } });
  await prisma.entMember.createMany({
    data: [
      { userId: 人.D, bizRole: "director" },
      { userId: 人.M, bizRole: "sales_mgr", line: "内贸" },
      { userId: 人.A, bizRole: "sales", line: "内贸", managerId: 人.M },
    ],
  });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(规则.共享确认.key, true);
  重算();
});
afterEach(async () => { await 等通知推完(); vi.unstubAllEnvs(); 重算(); });

async function 申请() {
  当(人.M);
  const cid = await 客(人.A);
  const r = await 建(人.M, cid);
  if (!r.ok) throw new Error(`没建成：${r.error}`);
  return { cid, pid: r.projectId };
}
const 改线 = async (线: string) => { await prisma.entMember.update({ where: { userId: 人.M }, data: { line: 线 } }); 重算(); };

describe("第 4 条：等确认期间建的人换了业务线", () => {
  it("内贸 → 外贸后点同意：不成立、作废、没有活项目，通知建的人写明原因", async () => {
    const { pid } = await 申请();
    await 改线("外贸");
    const r = await 同意(谁(人.A), pid, 在(周六十点, 分));
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toContain("不能在别人的客户下建内贸项目");
    expect((await 行(pid)).state).toBe("已作废");
    expect((await 行(pid)).reason ?? "").toContain("外贸线");
    expect((await 项目(pid)).deletedAt).not.toBeNull();
    const 题 = (await 通知们(人.M)).map((n) => n.title).join("|");
    expect(题).toContain("已作废");
    expect(题).toContain("不能在别人的客户下建内贸项目");
  });

  it("钟上遇到：直接作废，不等 24 小时", async () => {
    const { pid } = await 申请();
    await 改线("外贸");
    expect(await 钟上共享确认(在(周六十点, 5 * 分))).toMatchObject({ 作废: 1 });
    expect((await 行(pid)).state).toBe("已作废");
  });

  it("审后修 4：等确认期间客户转到建的人名下（客户归我），客户线 = 项目线：建的人换了线也照旧成立（同新建时的例外）；客户线和项目线不同的照旧作废", async () => {
    const { cid, pid } = await 申请();
    const 另 = await 申请();
    await prisma.customer.update({ where: { id: cid }, data: { salesOwnerId: 人.M, bizLine: "内贸" } });
    await prisma.customer.update({ where: { id: 另.cid }, data: { salesOwnerId: 人.M, bizLine: "外贸" } });
    await 改线("外贸");
    expect(await 同意(谁(人.D), pid, 在(周六十点, 分))).toEqual({ ok: true });
    expect((await 项目(pid)).deletedAt).toBeNull();
    const r = await 同意(谁(人.D), 另.pid, 在(周六十点, 分));
    expect(r.ok).toBe(false);
    expect((await 行(另.pid)).state).toBe("已作废");
  });

  it("没换线（或换到同一条线）：照旧同意成立", async () => {
    const { pid } = await 申请();
    await 改线("内贸");
    expect(await 同意(谁(人.A), pid, 在(周六十点, 分))).toEqual({ ok: true });
    expect((await 项目(pid)).deletedAt).toBeNull();
  });

  it("建的人是系统管理员（没设业务线的总管理，不受线管）：照旧成立", async () => {
    当(人.D);
    const cid = await 客(人.A);
    const r = await 建(人.D, cid);
    if (!r.ok) throw new Error(`没建成：${r.error}`);
    expect(await 同意(谁(人.A), r.projectId, 在(周六十点, 分))).toEqual({ ok: true });
  });
});

describe("第 5 条：同意时市场判定「不合格 + 终止」抛错", () => {
  const 造终止 = async () => {
    const { pid } = await 申请();
    await prisma.entLeadVerifyLog.create({ data: { projectId: pid, step: 市场判定步, verdict: 判不合格, reason: "终止", userId: 人.M, at: 在(周六十点, 0) } });
    await 看待确认(() => prisma.entShareConfirm.update({ where: { projectId: pid }, data: { termNote: "对方没有需求" } as never }));
    return pid;
  };
  it("抛错：项目照常成立，已成立通知的正文写「终止没成功，请到项目里再点一次」", async () => {
    const pid = await 造终止();
    mocks.终止抛错 = true;
    expect(await 同意(谁(人.A), pid, 在(周六十点, 分))).toEqual({ ok: true });
    expect((await 项目(pid)).deletedAt).toBeNull();
    const 条 = (await 通知们(人.M)).find((n) => n.title.includes("正式成立"));
    expect(条?.body ?? "").toContain("终止没成功，请到项目里再点一次");
  });
  it("没抛错、终止成功：通知里不出现这句", async () => {
    const pid = await 造终止();
    expect(await 同意(谁(人.A), pid, 在(周六十点, 分))).toEqual({ ok: true });
    expect((await 项目(pid)).result).not.toBeNull();
    const 条 = (await 通知们(人.M)).find((n) => n.title.includes("正式成立"));
    expect(条?.body ?? "").not.toContain("终止没成功");
  });
});
