/** 公海分配的原负责人回避（T-1063）：自己放回公海的项目 / 客户，销售管理不能经公海分配分出去；系统管理员豁免，接手人是原负责人由 90 天冷却拦（E-928）。放回留痕按真实放回造，冷却才会触发 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null }, 写库前: null as null | (() => Promise<void>) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
/** 钉住老签约 在各道事务前检查之后、写库事务之前跑：借它造「两个人同时操作」 */
vi.mock("@/lib/contract-owner", async (原) => ({ ...(await 原<object>()), 钉住老签约: async () => { await mocks.写库前?.(); } }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 不设配额key } from "@/lib/enterprise/lead-assign";
import { 无负责人占位Id } from "@/lib/no-owner-db";
import { 分配公海, 撤销公海 } from "@/app/(app)/customers/pool-actions";
import { 分配公海项目, 撤销公海项目 } from "@/app/(app)/pool/actions";
import { 原负责人挡着 } from "@/lib/project/pool-owner";
import { 领不回几句 } from "@/lib/enterprise/pool-rules";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 系统管理员: 人, 销管: 人, 销售: 人;
const 造人 = async (key: string, role: string, bizRole: string, line: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `名-${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, name: u.name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };

let 序号 = 0;
/** 固定时钟（毫秒），回避按北京自然日、冷却按满 90×24 小时，都从它往前推 */
const 现在 = 1_800_000_000_000;
const 一天 = 86_400_000;
const 公海项目 = async (放的人: 人, 几天前 = 1) => {
  序号 += 1;
  const c = await prisma.customer.create({ data: { name: `客户${序号}`, phone: `138${String(序号).padStart(8, "0")}`, salesOwnerId: 销售.id } });
  const at = new Date(Date.now() - 几天前 * 一天);
  const p = await prisma.project.create({ data: { name: `公海项目${序号}`, customerId: c.id, ownerId: "", creatorId: 销售.id, pooledAt: at, poolPrevOwnerId: 放的人.id } });
  await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 放的人.id, at, kind: "pool-release", fromOwnerId: 放的人.id, toPhase: p.phase, toNode: p.node } });
  return p;
};
const 公海客户 = async (放的人: 人, 几天前 = 1) => {
  序号 += 1;
  const c = await prisma.customer.create({ data: { name: `公海客户${序号}`, phone: `139${String(序号).padStart(8, "0")}`, salesOwnerId: await 无负责人占位Id(prisma), poolPrevOwnerId: 放的人.id } });
  const at = new Date(Date.now() - 几天前 * 一天);
  await prisma.customerPool.create({ data: { customerId: c.id, reason: "手动", userId: 放的人.id, at } });
  await prisma.customerOwnerLog.create({ data: { customerId: c.id, userId: 放的人.id, at, kind: "pool-release", fromOwnerId: 放的人.id, toOwnerId: c.salesOwnerId } });
  return c;
};
const 项目归 = async (id: string) => (await prisma.project.findUniqueOrThrow({ where: { id } })).ownerId;
const 在公海 = async (id: string) => !!(await prisma.customerPool.findUnique({ where: { customerId: id } }));

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  序号 = 0;
  系统管理员 = await 造人("dir", "ADMIN", "director", null);
  销管 = await 造人("mgr", "SALES", "sales_mgr,sales", "内贸");
  销售 = await 造人("ns", "SALES", "sales", "内贸");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(不设配额key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { mocks.写库前 = null; vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); });

describe("公海分配项目：原负责人回避", () => {
  it("自己放回的那个不分、写原因，其余照分", async () => {
    const 我的 = await 公海项目(销管), 别的 = await 公海项目(销售);
    const r = await 以(销管, () => 分配公海项目([我的.id, 别的.id], 销管.id));
    expect(r).toMatchObject({ ok: true, 分到: [别的.id], 没分到: [{ id: 我的.id, 原因: expect.stringContaining("回避") }] });
    expect(await 项目归(我的.id)).toBe("");
  });
  it("系统管理员不拦", async () => {
    const 甲 = await 公海项目(系统管理员);
    expect(await 以(系统管理员, () => 分配公海项目([甲.id], 销售.id))).toMatchObject({ ok: true, 分到: [甲.id] });
  });
  it("分回原负责人：回避不管，90 天冷却拦", async () => {
    const 乙 = await 公海项目(销售), 丙 = await 公海项目(系统管理员);
    expect(await 以(销管, () => 分配公海项目([乙.id, 丙.id], 销售.id))).toMatchObject({ ok: true, 分到: [丙.id], 没分到: [{ id: 乙.id, 原因: expect.stringContaining("天内不能回到") }] });
  });
  it("要回避的那个跨线也只挡它自己，不连累整批", async () => {
    const 总销管 = await 造人("mgr2", "SALES", "sales_mgr,sales", null); // 不限线的销售管理：按线拦不挡他，才走得到跨线那道
    忘掉企业版范围();
    const 我的 = await 公海项目(总销管), 别的 = await 公海项目(系统管理员);
    await prisma.project.update({ where: { id: 我的.id }, data: { bizLine: "外贸" } });
    const r = await 以(总销管, () => 分配公海项目([我的.id, 别的.id], 销售.id));
    expect(r).toMatchObject({ ok: true, 分到: [别的.id], 没分到: [{ id: 我的.id, 原因: expect.stringContaining("回避") }] });
  });
  it("满 90 天当天能分，第 89 天还拦", async () => {
    const 满 = await 公海项目(销管, 90), 差 = await 公海项目(销管, 89);
    expect(await 以(销管, () => 分配公海项目([满.id, 差.id], 销售.id))).toMatchObject({ ok: true, 分到: [满.id], 没分到: [{ id: 差.id }] });
  });
});

describe("分配公海（客户行、带项目行）：原负责人回避", () => {
  it("自己放回的客户不分、写原因且不带客户名，其余照分", async () => {
    const 我的 = await 公海客户(销管), 别的 = await 公海客户(销售);
    const r = await 以(销管, () => 分配公海([我的.id, 别的.id], 销管.id));
    expect(r).toMatchObject({ ok: true, updated: 1, unchanged: 0, 回避: [我的.id], 无效说明: expect.stringContaining("回避") });
    expect((r as { 无效说明: string }).无效说明).not.toContain("公海客户1");
    expect(await 在公海(我的.id)).toBe(true);
    expect(await 在公海(别的.id)).toBe(false);
  });
  it("自己放回＋别人放回一起分给自己：冷却只核剩下的", async () => {
    const 我的 = await 公海客户(销管), 别的 = await 公海客户(销售);
    const r = await 以(销管, () => 分配公海([我的.id, 别的.id], 销管.id));
    expect(r).toMatchObject({ ok: true, updated: 1, 回避: [我的.id] });
    expect(await 在公海(别的.id)).toBe(false);
  });
  it("一起勾的项目行：要回避的那个跨线不连累整批", async () => {
    const 总销管 = await 造人("mgr2", "SALES", "sales_mgr,sales", null);
    忘掉企业版范围();
    const 客 = await 公海客户(系统管理员), 我的 = await 公海项目(总销管);
    await prisma.project.update({ where: { id: 我的.id }, data: { bizLine: "外贸" } });
    const r = await 以(总销管, () => 分配公海([客.id], 销售.id, undefined, [我的.id]));
    expect(r).toMatchObject({ ok: true, updated: 1, 项目: { 领到: [], 没领到: [{ id: 我的.id, 原因: expect.stringContaining("回避") }] } });
  });
  it("又标无效又该回避的客户只算一次", async () => {
    const 我的 = await 公海客户(销管), 别的 = await 公海客户(销售);
    await prisma.customer.update({ where: { id: 我的.id }, data: { poolInvalidAt: new Date() } });
    const r = await 以(销管, () => 分配公海([我的.id, 别的.id], 销管.id));
    expect(r).toMatchObject({ ok: true, updated: 1, unchanged: 0, 没权限: 1, 无效: 1 });
  });
  it("满 90 天当天能分", async () => {
    const 满 = await 公海客户(销管, 90);
    expect(await 以(销管, () => 分配公海([满.id], 销管.id))).toMatchObject({ ok: true, updated: 1 });
  });
  it("撤销分配照旧：只撤分到的那位", async () => {
    vi.useRealTimers(); // 撤销时限拿库里默认的留痕时刻比，这一条不能钉时钟
    const 我的 = await 公海客户(销管), 别的 = await 公海客户(系统管理员);
    const r = await 以(销管, () => 分配公海([我的.id, 别的.id], 销管.id));
    if (!r.ok) throw new Error(r.error);
    expect(r.原负责人!.map((x) => x.id)).toEqual([别的.id]);
    const 撤 = await 以(销管, () => 撤销公海("分配", r.原负责人!, r.带过来, 销管.id, r.公海项目));
    expect(撤).toEqual(expect.objectContaining({ ok: true, updated: 1 }));
    expect(await 在公海(别的.id)).toBe(true);
    expect(await 在公海(我的.id)).toBe(true);
  });
  it("整批只有自己放回的客户：一个不分，回原因", async () => {
    const 我的 = await 公海客户(销管);
    expect(await 以(销管, () => 分配公海([我的.id], 销售.id))).toMatchObject({ ok: false, error: expect.stringContaining("回避") });
  });
  it("一起勾的项目行同样判", async () => {
    const 客 = await 公海客户(系统管理员), 我的 = await 公海项目(销管);
    const r = await 以(销管, () => 分配公海([客.id], 销售.id, undefined, [我的.id]));
    expect(r).toMatchObject({ ok: true, updated: 1, 项目: { 领到: [], 没领到: [{ id: 我的.id, 原因: expect.stringContaining("回避") }] } });
    expect(await 项目归(我的.id)).toBe("");
  });
  it("系统管理员不拦", async () => {
    const 客 = await 公海客户(系统管理员);
    expect(await 以(系统管理员, () => 分配公海([客.id], 销售.id))).toMatchObject({ ok: true, updated: 1 });
  });
});

/** 挂在一位公海客户名下的公海项目 */
const 名下项目 = async (customerId: string, 放的人: 人) => {
  序号 += 1;
  const at = new Date(Date.now() - 一天);
  const p = await prisma.project.create({ data: { name: `名下项目${序号}`, customerId, ownerId: "", creatorId: 销售.id, pooledAt: at, poolPrevOwnerId: 放的人.id } });
  await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 放的人.id, at, kind: "pool-release", fromOwnerId: 放的人.id, toPhase: p.phase, toNode: p.node } });
  return p;
};
type 成 = Extract<Awaited<ReturnType<typeof 分配公海>>, { ok: true }>;
/** 照公海页的撤销条：客户那一半走 撤销公海，项目那一半走 撤销公海项目 */
const 撤客户页 = async (r: 成) => {
  if (r.updated) expect(await 以(销管, () => 撤销公海("分配", r.原负责人!, r.带过来, r.给谁!.id, r.公海项目))).toMatchObject({ ok: true, updated: r.updated });
  if (r.项目?.领到.length) {
    const 撤 = await 以(销管, () => 撤销公海项目("分配", r.项目!.领到, r.给谁!.id, r.项目!.整包));
    expect(撤).toMatchObject({ ok: true, updated: r.项目.领到.length });
    expect((撤 as { 提示?: string }).提示 ?? "").toBe("");
    expect(撤).not.toHaveProperty("有没撤成");
  }
};

describe("回避的跟着分出去了：回执按实际带走的算", () => {
  beforeEach(async () => {
    vi.useRealTimers(); // 撤销时限拿库里默认的留痕时刻比，不能钉时钟
    // 接手人直属操作人：分给管理范围外的人，撤销本来就不让
    await prisma.entMember.update({ where: { userId: 销售.id }, data: { managerId: 销管.id } });
    忘掉企业版范围();
  });

  it.each([0, 1])("客户该回避、勾了名下别人放回的项目（另有 %i 位正常客户）", async (另) => {
    const 我的 = await 公海客户(销管), 项 = await 名下项目(我的.id, 系统管理员);
    const 别人们 = 另 ? [await 公海客户(系统管理员)] : [];
    const r = await 以(销管, () => 分配公海([我的.id, ...别人们.map((c) => c.id)], 销售.id, undefined, [项.id])) as 成;
    expect(r).toMatchObject({ ok: true, updated: 另, unchanged: 0, 没权限: 0, 项目: { 领到: [项.id], 没领到: [] }, 随带: { 客户: [我的.id], 项目: [] } });
    expect(r.回避).toBeUndefined();
    expect(r.无效说明).toContain("1 位客户随项目一起分出去了");
    expect(r.无效说明).not.toContain("回避");
    expect((r.原负责人 ?? []).map((x) => x.id)).not.toContain(我的.id);
    expect(r.updated + r.unchanged + r.没权限 + r.随带!.客户.length + r.项目!.领到.length).toBe(另 + 2);
    expect(await 在公海(我的.id)).toBe(false);
    expect(await 项目归(项.id)).toBe(销售.id);
    await 撤客户页(r);
    for (const c of [我的, ...别人们]) expect(await 在公海(c.id)).toBe(true);
    expect(await 项目归(项.id)).toBe("");
  });

  it("客户正常、勾了名下我放回的项目", async () => {
    const 客 = await 公海客户(系统管理员), 我的 = await 名下项目(客.id, 销管);
    const r = await 以(销管, () => 分配公海([客.id], 销售.id, undefined, [我的.id])) as 成;
    expect(r).toMatchObject({ ok: true, updated: 1, unchanged: 0, 没权限: 0, 项目: { 领到: [], 没领到: [] }, 随带: { 客户: [], 项目: [我的.id] } });
    expect(r.公海项目).toContain(我的.id);
    expect(r.无效说明).toContain("1 个项目随客户一起分出去了");
    expect(await 项目归(我的.id)).toBe(销售.id);
    await 撤客户页(r);
    expect(await 在公海(客.id)).toBe(true);
    expect(await 项目归(我的.id)).toBe("");
  });

  it.each([false, true])("同一客户两个项目只勾项目、一个是我放回的（倒序 %s）", async (倒) => {
    const 客 = await 公海客户(系统管理员), 我的 = await 名下项目(客.id, 销管), 别的 = await 名下项目(客.id, 系统管理员);
    const 勾 = 倒 ? [别的.id, 我的.id] : [我的.id, 别的.id];
    const r = await 以(销管, () => 分配公海项目(勾, 销售.id));
    if (!r.ok) throw new Error(r.error);
    expect(r).toMatchObject({ 分到: [别的.id], 没分到: [], 随带: { 客户: [], 项目: [我的.id], 话: "1 个项目随客户一起分出去了" } });
    expect(r.整包!.公海项目).toContain(我的.id);
    expect(await 项目归(我的.id)).toBe(销售.id);
    expect(await 以(销管, () => 撤销公海项目("分配", r.分到, r.给谁.id, r.整包))).toMatchObject({ ok: true, updated: 1 });
    expect(await 在公海(客.id)).toBe(true);
    for (const id of 勾) expect(await 项目归(id)).toBe("");
  });
});

describe("回避的客户不连累整批", () => {
  it("要回避的客户跨线，其余照分", async () => {
    const 总销管 = await 造人("mgr2", "SALES", "sales_mgr,sales", null);
    忘掉企业版范围();
    const 我的 = await 公海客户(总销管), 别的 = await 公海客户(系统管理员);
    await prisma.customer.update({ where: { id: 我的.id }, data: { bizLine: "外贸" } });
    expect(await 以(总销管, () => 分配公海([我的.id, 别的.id], 销售.id))).toMatchObject({ ok: true, updated: 1, 回避: [我的.id] });
  });
  it("要回避的客户正在移交，其余照分", async () => {
    const 我的 = await 公海客户(销管), 别的 = await 公海客户(系统管理员);
    await prisma.entHandover.create({ data: { kind: "转让", status: "待确认", fromUserId: 销管.id, toUserId: 销售.id, byUserId: 销管.id, customerIds: JSON.stringify([我的.id]) } });
    expect(await 以(销管, () => 分配公海([我的.id, 别的.id], 销售.id))).toMatchObject({ ok: true, updated: 1, 回避: [我的.id] });
  });
  it("限线销售管理混勾自己放回的别线客户和本线别人的：整批不分", async () => {
    const 我的 = await 公海客户(销管), 别的 = await 公海客户(系统管理员);
    await prisma.customer.update({ where: { id: 我的.id }, data: { bizLine: "外贸" } });
    expect(await 以(销管, () => 分配公海([我的.id, 别的.id], 销售.id))).toMatchObject({ ok: false, error: expect.stringContaining("整批没有分配") });
    expect(await 在公海(别的.id)).toBe(true);
  });
});

describe("放掉过这位客户的人：客户归了别人，名下别人放回的公海项目也回避，批量和单个一个判法", () => {
  /** 客户现在归销售，项目是系统管理员放回的（分给销售才不撞 E-928「放回的人 90 天内不能接回」）；销管 几天前 放掉过这位客户 */
  const 造 = async (几天前: number) => {
    const p = await 公海项目(系统管理员);
    await prisma.customerOwnerLog.create({ data: { customerId: p.customerId, userId: 销管.id, at: new Date(现在 - 几天前 * 一天), kind: "pool-release", fromOwnerId: 销管.id, toOwnerId: 销售.id } });
    忘掉企业版范围();
    return p;
  };
  const 单个挡 = async (谁: 人, id: string) => {
    const 行 = await prisma.project.findUniqueOrThrow({ where: { id } });
    return 以(谁, () => 原负责人挡着(prisma, 谁 as never, 行));
  };
  it("放掉过客户的销售管理：批量分给下属被拦、有原因，别的照分", async () => {
    const p = await 造(5), 别的 = await 公海项目(系统管理员);
    expect(await 单个挡(销管, p.id)).toBe(true);
    expect(await 以(销管, () => 分配公海项目([p.id, 别的.id], 销售.id))).toMatchObject({ ok: true, 分到: [别的.id], 没分到: [{ id: p.id, 原因: expect.stringContaining("按规矩回避") }] });
    expect(await 项目归(p.id)).toBe("");
  });
  it("别的销售管理分得出去", async () => {
    const 别的销管 = await 造人("mgr2", "SALES", "sales_mgr,sales", "内贸");
    const p = await 造(5);
    expect(await 单个挡(别的销管, p.id)).toBe(false);
    expect(await 以(别的销管, () => 分配公海项目([p.id], 销售.id))).toMatchObject({ ok: true, 分到: [p.id] });
  });
  it("系统管理员分得出去", async () => {
    const p = await 造(5);
    expect(await 单个挡(系统管理员, p.id)).toBe(false);
    expect(await 以(系统管理员, () => 分配公海项目([p.id], 销售.id))).toMatchObject({ ok: true, 分到: [p.id] });
  });
  it("放掉客户满 90 天分得出去", async () => {
    const p = await 造(90);
    expect(await 单个挡(销管, p.id)).toBe(false);
    expect(await 以(销管, () => 分配公海项目([p.id], 销售.id))).toMatchObject({ ok: true, 分到: [p.id] });
  });
});

describe("分配公海：接手人自己放回过的客户只跳过那几位（T-1104）", () => {
  it("跳过的写明是哪位和原因、号码名打码；别的照分，撤销只认分到的", async () => {
    const 冷 = await 公海客户(销售), 别的 = await 公海客户(系统管理员);
    await prisma.customer.update({ where: { id: 冷.id }, data: { name: "13912345678", shortName: null } });
    const r = await 以(销管, () => 分配公海([冷.id, 别的.id], 销售.id));
    expect(r).toMatchObject({ ok: true, updated: 1, unchanged: 0, 没权限: 1, 无效: 1, 回避: [冷.id], 回避话: { [冷.id]: expect.stringContaining("天内不能回到") } });
    const 成功 = r as 成;
    expect(成功.无效说明).toContain("天内不能回到");
    expect(成功.无效说明).toContain("139");
    expect(成功.无效说明).not.toContain("13912345678");
    expect(成功.原负责人!.map((x) => x.id)).toEqual([别的.id]);
    expect(await 在公海(冷.id)).toBe(true);
    expect(await 在公海(别的.id)).toBe(false);
  });
  it("整批都要跳过：整句拒绝", async () => {
    const 甲 = await 公海客户(销售), 乙 = await 公海客户(销售);
    expect(await 以(销管, () => 分配公海([甲.id, 乙.id], 销售.id))).toMatchObject({ ok: false, error: expect.stringContaining("天内不能回到") });
    expect(await 在公海(甲.id)).toBe(true);
  });
  it("一位操作人回避、一位接手人冷却：两句都说，一位不分", async () => {
    const 我的 = await 公海客户(销管), 冷 = await 公海客户(销售);
    const r = await 以(销管, () => 分配公海([我的.id, 冷.id], 销售.id));
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("按规矩回避") });
    expect((r as { error: string }).error).toContain("天内不能回到");
  });
  it("客户行全跳过、项目行照分", async () => {
    const 冷 = await 公海客户(销售), 项 = await 公海项目(系统管理员);
    const r = await 以(销管, () => 分配公海([冷.id], 销售.id, undefined, [项.id]));
    expect(r).toMatchObject({ ok: true, updated: 0, unchanged: 0, 回避: [冷.id], 项目: { 领到: [项.id] } });
  });
  it("系统管理员分配照旧：整批拒", async () => {
    const 冷 = await 公海客户(销售), 别的 = await 公海客户(系统管理员);
    expect(await 以(系统管理员, () => 分配公海([冷.id, 别的.id], 销售.id))).toMatchObject({ ok: false, error: expect.stringMatching(/^没分：.+天内不能回到/), 挡住: [冷.id] });
    expect(await 在公海(别的.id)).toBe(true);
  });
  it("检查之后、写库之前别人把客户记到接手人头上：写库时再查，只跳过那位", async () => {
    const 甲 = await 公海客户(系统管理员), 别的 = await 公海客户(系统管理员);
    mocks.写库前 = async () => { await prisma.customerOwnerLog.create({ data: { customerId: 甲.id, userId: 销售.id, at: new Date(现在 - 一天), kind: "pool-release", fromOwnerId: 销售.id, toOwnerId: 甲.salesOwnerId } }); };
    const r = await 以(销管, () => 分配公海([甲.id, 别的.id], 销售.id));
    expect(r).toMatchObject({ ok: true, updated: 1, unchanged: 0, 没权限: 1, 回避: [甲.id] });
    expect((r as 成).无效说明).toContain("天内不能回到");
    expect(await 在公海(甲.id)).toBe(true);
    expect(await 在公海(别的.id)).toBe(false);
  });
});

describe("客户列表页批量领取：领不回的不说成「你放不了」（T-1104）", () => {
  it("同一句归并、带几位", () => {
    const 放 = "这家客户是你放回公海的，90 天内领不回来", 收 = "这家客户是从你名下收回的，3 天内领不回来";
    expect(领不回几句({ a: 放, b: 收, c: 放 })).toEqual(["2 位是你放回公海的，90 天内领不回来", "1 位是从你名下收回的，3 天内领不回来"]);
    expect(领不回几句(undefined)).toEqual([]);
  });
});
