/**
 * 试验田关掉 dedup-trace（去重留痕）：撞号照常弹确认卡、只是不记台账（12-06 用户定）。
 * 卡上的撞号id = 服务端签的无台账凭据；选「是」走重复咨询分支（和开着时一样）、选「否」放行可保存；两路都不写台账。开着（c2 恒开）行为不变。数据全是编造的。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; role: string; email: string } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, currentUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));

import { resetDb } from "./reset";
import { 注入授权读取, 注入开关读取, type 授权状态 } from "@/lib/capability";
import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 全公司查号 } from "@/lib/enterprise/contact-dedupe";
import { 验号码 } from "@/lib/enterprise/contact-format";
import { 撞的都点过否 } from "@/lib/enterprise/repeat-inquiry-v1";
import { 签无台账凭据, 注入否记忆存取, 验无台账凭据 } from "@/lib/enterprise/dedup-off-pass";
import { 名撞放行 } from "@/lib/enterprise/dupe-ledger";
import { 查号码, 查客户名, 确认重复咨询 } from "@/app/(app)/customers/number-actions";

type 人 = { id: string; name: string; role: string; email: string };
async function 人(id: string, name: string, bizRole: string, managerId?: string): Promise<人> {
  const u = await prisma.user.create({ data: { id, email: `${id}@x.test`, name, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId: managerId ?? null } });
  return { id: u.id, name: u.name, email: u.email, role: "SALES" };
}
function 作为<R>(u: 人, f: () => Promise<R>): Promise<R> {
  mocks.user = u;
  忘掉企业版范围();
  return 以谁的身份(u.id, f);
}
async function 现场() {
  const 主管 = await 人("mgr1", "小戊", "sales_mgr");
  const 负责人 = await 人("owner1", "小甲", "sales", 主管.id);
  const 乙 = await 人("sales2", "小乙", "sales");
  const 丙 = await 人("sales3", "小丙", "sales");
  const 客户 = await prisma.customer.create({ data: { name: "编的客户 甲", phone: "", salesOwnerId: 负责人.id, contacts: { create: { name: "编的联系人", phone: "13800138000", isPrimary: true } } } });
  return { 负责人, 乙, 丙, 客户 };
}
const 号 = "13800138000";
const 试验田: 授权状态 = { 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: [], 签发时间: "2099-01-01T00:00:00Z", 试验田: true } };

/** 内存里的「浏览器 cookie」：每个人一份 */
let 罐: string | undefined;
const 关着 = () => {
  const 还1 = 注入授权读取(() => 试验田);
  const 还2 = 注入开关读取((k) => (k === "dedup-trace" ? false : undefined));
  return () => { 还2(); 还1(); };
};
let 还原: (() => void) | null = null;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("business", { projectMode: true } as never);
  await setSetting(规则.按组织看客户.key, true);
  mocks.user = null;
  罐 = undefined;
  注入否记忆存取({ 读: async () => 罐, 写: async (v) => { 罐 = v; } });
});
afterEach(() => { 还原?.(); 还原 = null; 注入否记忆存取(null); });

async function 查到卡(乙: 人) {
  const r = await 作为(乙, () => 查号码("手机号", 号));
  if (!r.ok || r.状态 !== "重复" || !r.挂靠) throw new Error(`没出卡：${JSON.stringify(r)}`);
  return r.挂靠;
}

describe("关着 dedup-trace：照常出卡、不写台账", () => {
  it("查号码 / 查客户名都出确认卡（撞号id 是无台账凭据），台账 0 行", async () => {
    const x = await 现场();
    还原 = 关着();
    const 卡 = await 查到卡(x.乙);
    expect(卡.撞号id).toMatch(/^off\./);
    expect(卡).toMatchObject({ 键类型: "手机号", 客户状态: "活跃", 负责人: { 姓名: "小甲" } });
    const 名 = await 作为(x.乙, () => 查客户名("编的客户甲"));
    expect(名.ok && 名.撞 && "撞" in 名.撞 && 名.撞.撞.撞号id).toMatch(/^off\./);
    expect(await prisma.entDupeHit.count()).toBe(0);
  });

  it("选「是」：走重复咨询分支，和开着时一样（沟通记到客户上 + 通知负责人），不写台账", async () => {
    const x = await 现场();
    还原 = 关着();
    const 卡 = await 查到卡(x.乙);
    const r = await 作为(x.乙, () => 确认重复咨询(卡.撞号id!, true, undefined, { 渠道: "电话", 原文: "又来问" }));
    expect(r).toMatchObject({ ok: true });
    await 等通知推完();
    expect(await prisma.entRepeatEntry.count({ where: { userId: x.乙.id, customerId: x.客户.id, ownerId: x.负责人.id } })).toBe(1);
    expect(await prisma.entNotice.count({ where: { userId: x.负责人.id, kind: "重复咨询" } })).toBe(1);
    expect(await prisma.entDupeHit.count()).toBe(0);
  });

  it("选「否」：理由必填；记下后服务端放行（同号同客户）、换号 / 别人不放行；不写台账", async () => {
    const x = await 现场();
    还原 = 关着();
    const 卡 = await 查到卡(x.乙);
    const 要 = async (我: 人, 值 = 号) => 作为(我, async () => { const 号v = 验号码("手机号", 值); if (!号v.ok) throw new Error("号"); return 撞的都点过否(prisma, 我.id, await 全公司查号(prisma, 号v.类型, 号v.值, 号v.键), 值); });
    expect(await 要(x.乙)).toBe(false);
    expect(await 作为(x.乙, () => 确认重复咨询(卡.撞号id!, false, "  "))).toMatchObject({ ok: false });
    expect(await 要(x.乙)).toBe(false);
    expect(await 作为(x.乙, () => 确认重复咨询(卡.撞号id!, false, "不是同一家，只是同号"))).toMatchObject({ ok: true, 可新建: true });
    expect(await 要(x.乙)).toBe(true);
    expect(await 要(x.乙, " 138-0013-8000".replace(/-/g, ""))).toBe(true);
    // 换了人的浏览器（cookie 不是他的）不放行
    expect(await 要(x.丙)).toBe(false);
    expect(await prisma.entDupeHit.count()).toBe(0);
  });

  it("客户名撞：选「否」后 名撞放行 认", async () => {
    const x = await 现场();
    还原 = 关着();
    const 名 = await 作为(x.乙, () => 查客户名("编的客户甲"));
    if (!名.ok || !名.撞 || !("撞" in 名.撞)) throw new Error("没出卡");
    const 名卡id = 名.撞.撞.撞号id!;
    expect(await 作为(x.乙, () => 名撞放行(x.乙.id, "编的客户甲"))).toBe(false);
    expect(await 作为(x.乙, () => 确认重复咨询(名卡id, false, "同名不同家"))).toMatchObject({ ok: true });
    expect(await 作为(x.乙, () => 名撞放行(x.乙.id, "编的 客户甲"))).toBe(true);
    expect(await 作为(x.乙, () => 名撞放行(x.乙.id, "别的客户乙"))).toBe(false);
  });

  it("凭据不信前端：改过、别人的、过期的、客户已进公海 都拒", async () => {
    const x = await 现场();
    还原 = 关着();
    const 卡 = await 查到卡(x.乙);
    const 坏 = (卡.撞号id as string).replace(/.$/, (c) => (c === "A" ? "B" : "A"));
    expect(await 作为(x.乙, () => 确认重复咨询(坏, true))).toMatchObject({ ok: false });
    expect(await 作为(x.丙, () => 确认重复咨询(卡.撞号id!, true))).toMatchObject({ ok: false });
    expect(验无台账凭据(卡.撞号id, x.乙.id, new Date(Date.now() + 25 * 3600_000))).toBeNull();
    expect(验无台账凭据(卡.撞号id, x.乙.id)).toMatchObject({ c: x.客户.id });
    // 凭据指的客户后来成了本人名下（公海同理）：服务端重判
    await prisma.customer.update({ where: { id: x.客户.id }, data: { salesOwnerId: x.乙.id } });
    expect(await 作为(x.乙, () => 确认重复咨询(卡.撞号id!, true))).toMatchObject({ ok: false });
    expect(await prisma.entRepeatEntry.count()).toBe(0);
  });

  it("没写业务角色 / 无凭据的空字符串：和原来一样拒", async () => {
    const x = await 现场();
    还原 = 关着();
    expect(await 作为(x.乙, () => 确认重复咨询("", true))).toMatchObject({ ok: false });
    expect(await 作为(x.乙, () => 确认重复咨询("off.x.y", false, "理由"))).toMatchObject({ ok: false });
  });
});

describe("开着 dedup-trace（c2 恒开）：行为不变（守卫）", () => {
  it("出卡带台账行 id（不是凭据）、写 1 行台账；选「是」走分支、选「否」记在台账上放行；不碰 cookie", async () => {
    const x = await 现场();
    const 卡 = await 查到卡(x.乙);
    expect(卡.撞号id).not.toMatch(/^off\./);
    expect(await prisma.entDupeHit.count()).toBe(1);
    expect(await 作为(x.乙, () => 确认重复咨询(卡.撞号id!, false, "不是同一家"))).toMatchObject({ ok: true, 可新建: true });
    expect((await prisma.entDupeHit.findFirst({ where: { id: 卡.撞号id! } }))?.repeatChoice).toBe("填理由新建");
    expect(罐).toBeUndefined();
    const 卡2 = await 查到卡(x.丙);
    expect(await 作为(x.丙, () => 确认重复咨询(卡2.撞号id!, true))).toMatchObject({ ok: true });
    await 等通知推完();
    expect(await prisma.entRepeatEntry.count({ where: { userId: x.丙.id } })).toBe(1);
  });

  it("开着时拿无台账凭据来：不认（防关→开后遗留的凭据绕过）", async () => {
    const x = await 现场();
    const 假 = 签无台账凭据({ userId: x.乙.id, customerId: x.客户.id, keyType: "手机号", keyValue: 号 });
    expect(await 作为(x.乙, () => 确认重复咨询(假, true))).toMatchObject({ ok: false });
    expect(await 作为(x.乙, () => 确认重复咨询(假, false, "理由"))).toMatchObject({ ok: false });
    expect(罐).toBeUndefined();
  });
});
