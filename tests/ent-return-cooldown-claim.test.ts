/**
 * 公海转回冷却 · 领取类入口（E-926 二 审后必改 A，Even E-928）：
 *   领取（客户）、领取公海项目 / 们、查重领取（自动挑人跳过）、分给（项目行带出客户整包、客户在公海）、自动分给（超时转出跳过客户冷却中的人）。
 * 口径：被收回 / 放回公海的，90 天内不论谁领、谁分、谁转都回不到原负责人；上级手动分配也挡（设置可关）；提示只写剩余天数。
 * 时间都以 Date.now() 为基准偏移，不写死日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 回填放回人列 } from "./helpers/pool-prev-owner-seed";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 领取, 分配公海, 查重领取 } from "@/app/(app)/customers/pool-actions";
import { 领取公海项目, 领取公海项目们 } from "@/lib/project/db";
import { 分配线索, 超时转出 } from "@/app/(app)/leads/assign-actions";
import { 超时转令牌 } from "@/lib/enterprise/scheduled-assign-token";
import { 系统 } from "@/lib/project/timeout";
import { 冷却设置键 } from "@/lib/enterprise/return-cooldown";
import { 带走公海项目 } from "@/lib/carry-over-db";
import { 不设配额key } from "@/lib/enterprise/lead-assign";
import { 超时转生效key } from "@/lib/enterprise/reply-overdue";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 老板: 人, 市场: 人, 甲: 人, 乙: 人, 丙: 人;
let 渠道: string;
let 序 = 0;

const 造人 = async (key: string, name: string, bizRole = "sales", role = "SALES"): Promise<人> => {
  const u = await raw.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole, line: bizRole === "director" ? null : "内贸" } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => {
  mocks.user = { ...u };
  忘掉企业版范围();
  return 以谁的身份(u.id, fn);
};
const 天 = 86400_000;
const 前 = (n: number) => new Date(Date.now() - n * 天);
/** 公海里的客户：最近一次放进公海的人 = 放的人（回避只认它）；名单另按留痕推 */
const 公海客户 = async (放的人: string, 创建人?: string) => {
  序++;
  const c = await raw.customer.create({ data: { name: `公海客户${序}`, phone: "", salesOwnerId: 放的人, contacts: { create: { name: `联系人${序}`, phone: `139${String(序).padStart(8, "0")}`, isPrimary: true } } } });
  await raw.customerPool.create({ data: { customerId: c.id, userId: 放的人, reason: "手动" } });
  if (创建人) await raw.customerCreator.create({ data: { customerId: c.id, userId: 创建人 } });
  return c.id;
};
const 收回客户 = (c: string, from: string, 天数: number, userId: string = 系统.id) => raw.customerOwnerLog.create({ data: { customerId: c, userId, fromOwnerId: from, toOwnerId: "占位", kind: "pool-release", at: 前(天数) } });
const 收回项目 = (p: string, from: string, 天数: number, userId: string = 系统.id) => raw.projectNodeLog.create({ data: { projectId: p, userId, kind: "pool-release", fromOwnerId: from, toOwnerId: null, at: 前(天数), toPhase: "线索", toNode: "新线索" } });
const 公海项目 = async (客户: string, 放的人: string) => (await raw.project.create({ data: { name: `公海项目${++序}`, customerId: 客户, ownerId: "", creatorId: 放的人, pooledAt: new Date(), bizLine: "内贸" } })).id;
const 负责人of = async (c: string) => (await raw.customer.findUniqueOrThrow({ where: { id: c } })).salesOwnerId;
const 项目of = (id: string) => raw.project.findUniqueOrThrow({ where: { id } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  老板 = await 造人("boss", "老板", "director", "ADMIN");
  甲 = await 造人("jia", "销售甲某");
  乙 = await 造人("yi", "销售乙某");
  丙 = await 造人("bing", "销售丙某");
  市场 = await 造人("mkt", "渠运某", "channel_ops");
  渠道 = (await raw.channel.create({ data: { name: "展会|首次", channelOwnerId: 老板.id } })).id;
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(规则.线索分配.key, true);
  await setSetting(不设配额key, true);
  await setSetting(超时转生效key, new Date(Date.now() - 365 * 86_400_000).toISOString());
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(async () => {
  await 等通知推完();
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

describe("领取客户（本人领，经上级 = false）", () => {
  it("A 被收回 → B 领 → B 放回：A 领被挡（提示剩余天数不带日期）；丙照领；满期放行", async () => {
    const c = await 公海客户(乙.id); // 最近一次放进公海的是 B，P-公海-04 回避只拦 B
    await 收回客户(c, 甲.id, 20);
    await 收回客户(c, 乙.id, 5, 乙.id);
    await 回填放回人列(raw);
    const r = await 以(甲, () => 领取([c]));
    expect(r.ok).toBe(false);
    if (!r.ok) { expect(r.error).toBe("这家客户是从你名下收回的，70 天内领不回来"); expect(/\d+月\d+日/.test(r.error)).toBe(false); }
    expect(await raw.customerPool.count({ where: { customerId: c } })).toBe(1);
    expect(await 负责人of(c)).toBe(乙.id);
    const 丙领 = await 以(丙, () => 领取([c]));
    expect(丙领.ok).toBe(true);
    expect(await 负责人of(c)).toBe(丙.id);
    // 满期
    const d = await 公海客户(乙.id);
    await 收回客户(d, 甲.id, 91);
    await 收回客户(d, 乙.id, 2, 乙.id);
    await 回填放回人列(raw);
    expect((await 以(甲, () => 领取([d]))).ok).toBe(true);
    expect(await 负责人of(d)).toBe(甲.id);
  });
  it("满天数那天：看得到就领得了（昨天下午收回、天数 1，过了北京 0 点）", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(Math.floor((Date.now() + 8 * 3600_000) / 天) * 天 - 8 * 3600_000 + 60_000);
      await setSetting(冷却设置键, { 冷却天数: 1 });
      invalidateSettingsCache();
      const c = await 公海客户(甲.id);
      await raw.customerPool.updateMany({ where: { customerId: c }, data: { at: 前(9 / 24) } });
      await raw.customer.update({ where: { id: c }, data: { salesOwnerId: 乙.id } }); // 进公海后挂占位负责人
      await 收回客户(c, 甲.id, 9 / 24, 甲.id);
      await 回填放回人列(raw);
      expect(await 以(甲, () => 领取([c]))).toMatchObject({ ok: true });
      expect(await 负责人of(c)).toBe(甲.id);
    } finally {
      vi.useRealTimers();
    }
  });
  it("上级也挡关了，本人领照挡（领取不算上级）；一批里挡一个、其余照领", async () => {
    await setSetting(冷却设置键, { 上级也挡: false });
    invalidateSettingsCache();
    const c1 = await 公海客户(乙.id), c2 = await 公海客户(乙.id);
    await 收回客户(c1, 甲.id, 3);
    await 回填放回人列(raw);
    const r = await 以(甲, () => 领取([c1, c2]));
    expect(r.ok).toBe(true);
    if (r.ok) { expect(r.updated).toBe(1); expect(r.没权限).toBe(1); }
    expect(await 负责人of(c1)).toBe(乙.id);
    expect(await 负责人of(c2)).toBe(甲.id);
  });
});

describe("领取公海项目 / 们", () => {
  it("单个领：冷却内挡；们：逐个写进「没领到」原因，不冷却的照领", async () => {
    const c = await 公海客户(乙.id);
    await raw.customerPool.deleteMany({ where: { customerId: c } }); // 客户不在客户公海，项目单独在线索公海
    const p1 = await 公海项目(c, 乙.id), p2 = await 公海项目(c, 乙.id);
    await 收回项目(p1, 甲.id, 10);
    await 收回项目(p1, 乙.id, 2, 乙.id);
    await 回填放回人列(raw);
    const 单 = await 以(甲, () => 领取公海项目(甲 as never, p1));
    expect(单).toEqual({ ok: false, error: "这个项目是从你名下收回的，80 天内领不回来" });
    const 们 = await 以(甲, () => 领取公海项目们(甲 as never, [p1, p2]));
    if (!们.ok) throw new Error(们.error);
    expect(们.领到).toEqual([p2]);
    expect(们.没领到).toEqual([{ id: p1, 原因: "这个项目是从你名下收回的，80 天内领不回来" }]);
    expect((await 项目of(p1)).pooledAt).not.toBeNull();
    expect((await 项目of(p2)).ownerId).toBe(甲.id);
  });
});

describe("查重领取（自动挑人跳过冷却中的人，创建人豁免在冷却期内不放行）", () => {
  it("创建人甲在冷却内：不挑他（本来按建号先挑甲），挑乙；没冷却时创建人豁免照挑甲", async () => {
    await raw.user.update({ where: { id: 乙.id }, data: { createdAt: new Date(Date.now() + 60_000) } });
    await raw.user.update({ where: { id: 丙.id }, data: { createdAt: new Date(Date.now() + 120_000) } });
    const 做 = async (冷: boolean) => {
      const c = await 公海客户(甲.id, 甲.id); // 原负责人 = 创建人 = 甲
      await raw.contact.updateMany({ where: { customerId: c }, data: { isPrimary: true } });
      if (冷) await 收回客户(c, 甲.id, 7);
      await 回填放回人列(raw);
      const 联 = await raw.contact.findFirstOrThrow({ where: { customerId: c } });
      const r = await 以(市场, () => 查重领取("手机号", 联.phone!, { type: "PHONE", content: "客户来电咨询报价", occurredAt: new Date().toISOString().slice(0, 16).replace("T", " ") }, c, { 渠道, 对接人: { 原id: 联.id } }));
      return { r, c };
    };
    const 热 = await 做(true);
    if (!热.r.ok) throw new Error(热.r.error);
    expect(热.r.接手人).toBe(乙.name);
    expect(await 负责人of(热.c)).toBe(乙.id);
    const 凉 = await 做(false);
    if (!凉.r.ok) throw new Error(凉.r.error);
    expect(凉.r.接手人).toBe(甲.name);
  });
});

describe("分给（分配线索）：项目行带出客户整包 / 客户在公海", () => {
  it("客户在公海、销售管理 / 总管理整包分给 A：客户冷却挡；分给丙放行；上级也挡关了放行", async () => {
    const c = await 公海客户(乙.id);
    const p = await 公海项目(c, 乙.id);
    await 收回客户(c, 甲.id, 12);
    await 回填放回人列(raw);
    const 挡 = await 以(老板, () => 分配线索({ projectId: p, toUserId: 甲.id, 原负责人: null }));
    expect(挡).toEqual({ ok: false, error: "这家客户 78 天内不能回到「销售甲某」手里" });
    expect(await raw.customerPool.count({ where: { customerId: c } })).toBe(1);
    expect((await 项目of(p)).pooledAt).not.toBeNull();
    await setSetting(冷却设置键, { 上级也挡: false });
    invalidateSettingsCache();
    const 放 = await 以(老板, () => 分配线索({ projectId: p, toUserId: 甲.id, 原负责人: null }));
    expect(放.ok, JSON.stringify(放)).toBe(true);
    expect(await 负责人of(c)).toBe(甲.id);
  });
  it("项目行：项目冷却里的 A 挡（项目名单）；分给别人放行", async () => {
    const c = await 公海客户(乙.id);
    await raw.customerPool.deleteMany({ where: { customerId: c } });
    const p = await 公海项目(c, 乙.id);
    await 收回项目(p, 甲.id, 30);
    await 收回项目(p, 乙.id, 2, 乙.id);
    await 回填放回人列(raw);
    const 挡 = await 以(老板, () => 分配线索({ projectId: p, toUserId: 甲.id, 原负责人: null }));
    expect(挡).toEqual({ ok: false, error: "这个项目 60 天内不能回到「销售甲某」手里" });
    expect((await 以(老板, () => 分配线索({ projectId: p, toUserId: 丙.id, 原负责人: null }))).ok).toBe(true);
  });
  it("分配公海客户行：冷却内挡、满期放行", async () => {
    const c = await 公海客户(乙.id);
    await 收回客户(c, 甲.id, 4);
    await 回填放回人列(raw);
    const 挡 = await 以(老板, () => 分配公海([c], 甲.id));
    expect(挡.ok).toBe(false);
    if (!挡.ok) expect(挡.error).toBe("这家客户 86 天内不能回到「销售甲某」手里");
    const d = await 公海客户(乙.id);
    await 收回客户(d, 甲.id, 100);
    await 回填放回人列(raw);
    expect((await 以(老板, () => 分配公海([d], 甲.id))).ok).toBe(true);
  });
});

describe("自动分给：超时转出跳过客户冷却中的人", () => {
  it("没冷却按建号先挑甲；客户名单里甲在冷却 → 跳过甲挑丙", async () => {
    const 做 = async (冷: boolean) => {
      const c = (await raw.customer.create({ data: { name: `在手客户${++序}`, phone: "", salesOwnerId: 乙.id } })).id;
      const p = (await raw.project.create({ data: { name: `在手项目${序}`, customerId: c, ownerId: 乙.id, creatorId: 乙.id, bizLine: "内贸", flowLine: "内贸" } })).id;
      if (冷) await 收回客户(c, 甲.id, 10);
      return 以(老板, () => 超时转出(超时转令牌, 系统 as never, p, 乙.id, [乙.id], "超时未跟进自动转", new Date()));
    };
    const 凉 = await 做(false);
    if (!凉.ok) throw new Error(凉.error);
    expect(凉.接手人Id).toBe(甲.id);
    const 热 = await 做(true);
    if (!热.ok) throw new Error(热.error);
    expect(热.接手人Id).toBe(丙.id);
  });
});

describe("带走公海项目：注入时钟", () => {
  it("名单内的项目默认（现在 = 当下）留公海；注入满期后的时刻就带走", async () => {
    const c = (await raw.customer.create({ data: { name: "带项目客户", phone: "13900009999", salesOwnerId: 甲.id } })).id;
    const p = await 公海项目(c, 乙.id);
    await 收回项目(p, 甲.id, 10);
    const 跑 = (现在?: Date) => raw.$transaction((tx) => 带走公海项目(tx, [c], 甲.id, 甲.id, undefined, null, undefined, 现在));
    expect(await 跑()).toEqual([]);
    expect((await 项目of(p)).pooledAt).not.toBeNull();
    expect(await 跑(new Date(Date.now() + 400 * 86_400_000))).toEqual([p]);
    expect((await 项目of(p)).pooledAt).toBeNull();
  });
});
