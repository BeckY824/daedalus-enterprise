/**
 * 客户列表「更多筛选」按字段类型筛（E-1095 第 3 条，1214A-filt）：
 * - 对拍：每个新筛选筛出的名单 = 逐条按显示值算的名单（含空值：没档案行、空串、null 都算「无」）
 * - 看不到就筛不了：电话字段权限「藏」的角色，地址栏手写 xf=hasphone:1 当没写（不按号码有无试探）
 * - 地址栏手写的坏值、没登记的键、倒过来的日期都不报错
 * - 带 xf 时关键词快路径让位给老路（同一份条件）
 * 名字、号码全是编造的；日期只做输入，不跟真实今天走
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => ({ id: "", name: "", email: "", role: "ADMIN", title: "", avatar: null }), getCurrentUser: async () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 规则 } from "@/lib/biz-core/rules";
import { 字段权限key } from "@/lib/biz-core/field-perm";
import { beijingDay } from "@/lib/business-clock";
import { 客户筛选条件, 关键词分页, type 客户条件 } from "@/lib/enterprise/customer-list-query";
import { 客户额外条目们 } from "@/lib/enterprise/customer-extra-filters";
import { 改额外筛选, 解析额外筛选, 写额外筛选 } from "@/lib/extra-filters";

type 种 = { 名: string; 邮箱?: string | null; 档案?: boolean; 方式?: string; 线?: string; 地址?: string | null; 介绍?: boolean; 电话?: string; 跟进?: string; 预计?: string };
const 种们: 种[] = [
  { 名: "示例甲", 邮箱: "a@example.test", 档案: true, 方式: "指定分配", 线: "外贸", 地址: "示例路 1 号", 介绍: true, 电话: "13900002001", 跟进: "2000-03-10T04:00:00.000Z", 预计: "2000-05-01T04:00:00.000Z" },
  { 名: "示例乙", 邮箱: "", 档案: true, 方式: "自动分配", 线: "内贸", 地址: "", 电话: "", 跟进: "2000-03-20T04:00:00.000Z" },
  { 名: "示例丙", 邮箱: null, 档案: true, 方式: "公海捞取", 地址: null, 电话: "13900002003", 预计: "2000-06-01T04:00:00.000Z" },
  { 名: "示例丁", 档案: false, 方式: "指定分配", 线: "通用", 电话: "13900002004", 跟进: "2000-04-01T04:00:00.000Z" },
];
let 销售: string, 藏号的: string;

const 名们 = async (谁: string, sp: 客户条件) =>
  以谁的身份(谁, async () => (await prisma.customer.findMany({ where: await 客户筛选条件(sp, 谁), select: { name: true }, orderBy: { name: "asc" } })).map((r) => r.name));
const 期望 = (谓: (x: 种) => boolean) => 种们.filter(谓).map((x) => x.名).sort();
const 在段 = (iso: string | undefined, 起: string, 止: string) => !!iso && beijingDay(new Date(iso)) >= 起 && beijingDay(new Date(iso)) <= 止;

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  const 建人 = async (email: string, role: string, bizRole: string) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole } });
    return id;
  };
  销售 = await 建人("s1", "ADMIN", "director");
  藏号的 = await 建人("cs", "SALES", "coach");
  await setSetting(规则.字段权限.key, true);
  await setSetting(字段权限key, { 电话: { coach: "藏" } });
  invalidateSettingsCache();
  忘掉企业版范围();
  const 介绍人 = await prisma.customer.create({ data: { name: "示例介绍人", phone: "", salesOwnerId: 销售 } });
  for (const x of 种们) {
    await prisma.customer.create({
      data: {
        // 企业版客户本身没有电话，号码在主联系人上（primary-contact-phone.ts）
        name: x.名, phone: "", ...(x.电话 ? { contacts: { create: { name: "联系人", phone: x.电话, isPrimary: true } } } : {}), salesOwnerId: 销售, assignWay: x.方式, bizLine: x.线, addrCity: x.地址, // 地址按列上拼的 国家 / 省 / 市 / 区 判（1216A-82）
        lastFollowAt: x.跟进 ? new Date(x.跟进) : null, expectedSignAt: x.预计 ? new Date(x.预计) : null,
        ...(x.介绍 ? { referrerCustomerId: 介绍人.id } : {}),
        ...(x.档案 ? { extra: { create: { email: x.邮箱, wechat: x.邮箱 ? "wx" : null, whatsapp: x.邮箱 === "" ? "" : null } } } : {}),
      },
    });
  }
});
afterEach(() => vi.unstubAllEnvs());

// 介绍人也是一位客户，对拍时把它去掉
const 筛 = async (xf: string, 谁 = 销售) => (await 名们(谁, { xf })).filter((n) => n !== "示例介绍人");

describe("对拍：筛出的集合 = 逐条按显示值算的集合（含空值）", () => {
  it("邮箱 有 / 无：没档案行、空串、null 都算无", async () => {
    expect(await 筛("hasemail:1")).toEqual(期望((x) => !!x.邮箱));
    expect(await 筛("hasemail:0")).toEqual(期望((x) => !x.邮箱));
  });
  it("微信 有 / 无；WhatsApp 不再是筛选项（手写也不认）", async () => {
    expect(await 筛("haswechat:1")).toEqual(期望((x) => !!x.邮箱));
    expect(await 筛("haswhatsapp:1")).toEqual(await 筛("")); // 1216A-82：手写当没写，不缩名单
  });
  it("地址、介绍人 有 / 无", async () => {
    expect(await 筛("hasaddress:1")).toEqual(期望((x) => !!x.地址));
    expect(await 筛("hasaddress:0")).toEqual(期望((x) => !x.地址));
    expect(await 筛("hasreferrer:1")).toEqual(期望((x) => !!x.介绍));
  });
  it("联系电话 有 / 无（只给有无，不比号码）", async () => {
    expect(await 筛("hasphone:1")).toEqual(期望((x) => !!x.电话));
    expect(await 筛("hasphone:0")).toEqual(期望((x) => !x.电话));
  });
  it("分配方式、业务线 多选：空值不在任何选项里", async () => {
    expect(await 筛("assignway:" + encodeURIComponent("指定分配"))).toEqual(期望((x) => x.方式 === "指定分配"));
    expect(await 筛(`assignway:${encodeURIComponent("指定分配")},${encodeURIComponent("自动分配")}`)).toEqual(期望((x) => x.方式 === "指定分配" || x.方式 === "自动分配"));
    expect(await 筛(`bizline:${encodeURIComponent("外贸")},${encodeURIComponent("通用")}`)).toEqual(期望((x) => x.线 === "外贸" || x.线 === "通用"));
  });
  it("最近跟进、预计签约 日期段：北京日两头都算、可只填一头、倒过来对调；没填的不入", async () => {
    expect(await 筛("lastfollow:2000-03-10~2000-03-20")).toEqual(期望((x) => 在段(x.跟进, "2000-03-10", "2000-03-20")));
    expect(await 筛("lastfollow:2000-03-20~2000-03-10")).toEqual(期望((x) => 在段(x.跟进, "2000-03-10", "2000-03-20")));
    expect(await 筛("lastfollow:2000-03-20~")).toEqual(期望((x) => !!x.跟进 && beijingDay(new Date(x.跟进)) >= "2000-03-20"));
    expect(await 筛("expectedsign:~2000-05-01")).toEqual(期望((x) => !!x.预计 && beijingDay(new Date(x.预计)) <= "2000-05-01"));
  });
  it("几项叠加是「且」", async () => {
    expect(await 筛("hasemail:1;assignway:" + encodeURIComponent("指定分配"))).toEqual(期望((x) => !!x.邮箱 && x.方式 === "指定分配"));
  });
});

describe("看不到就筛不了", () => {
  it("电话藏着的角色：条目名单里没有联系电话，地址栏手写当没写（不按有无试探）", async () => {
    expect(客户额外条目们({ 企业版: true, 看得到电话: false }).map((x) => x.键)).not.toContain("hasphone");
    const 全 = (await 名们(藏号的, {})).filter((n) => n !== "示例介绍人");
    expect(await 筛("hasphone:1", 藏号的)).toEqual(全);
    expect(await 筛("hasphone:0", 藏号的)).toEqual(全);
    // 同一个人再叠别的项，别的项照常生效
    expect(await 筛("hasphone:1;assignway:" + encodeURIComponent("指定分配"), 藏号的)).toEqual(全.filter((n) => 期望((x) => x.方式 === "指定分配").includes(n)));
  });
  it("电话看得到的角色有联系电话这一项", () => {
    expect(客户额外条目们({ 企业版: true, 看得到电话: true }).map((x) => x.键)).toContain("hasphone");
  });
  it("团队版界面不变：一项都不多（最近跟进、预计签约、联系电话都不给）", () => {
    expect(客户额外条目们({ 企业版: false, 看得到电话: true }).map((x) => x.键)).toEqual([]);
  });
});

describe("地址栏手写的坏值当没写", () => {
  it.each(["hasemail:2", "nokey:1", "assignway:不存在的", "lastfollow:abc~def", "lastfollow:2000-03-10~2000-03-20~2000-03-30", ":1", "hasemail", ";;;", "a".repeat(2100)])("%s", async (xf) => {
    expect(await 筛(xf)).toEqual(await 筛(""));
  });
});

describe("读写往返、快路径", () => {
  it("写出来再读回来一样；改一项、清一项", () => {
    const 条 = 客户额外条目们({ 企业版: true, 看得到电话: true });
    const raw = 改额外筛选(改额外筛选("", 条, "hasemail", { 类型: "has", 有: true }), 条, "assignway", { 类型: "multi", 值: ["指定分配", "自动分配"] });
    expect(写额外筛选(解析额外筛选(raw, 条))).toBe(raw);
    expect(改额外筛选(raw, 条, "hasemail", null)).toBe(`assignway:${encodeURIComponent("指定分配")},${encodeURIComponent("自动分配")}`);
  });
  it("带 xf 时关键词快路径不走（老路认同一份条件）；不带照旧", async () => {
    expect(await 关键词分页({ keyword: "示例", xf: "hasemail:1" }, 1, 20)).toBeNull();
    expect((await 关键词分页({ keyword: "示例" }, 1, 20))?.total).toBeGreaterThan(0);
  });
});
