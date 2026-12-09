/**
 * 试验田关掉 dedup-trace（去重留痕）：撞号照常弹确认卡、只是不记台账（12-06 用户定）。
 * 卡上的撞号id = 服务端签的无台账凭据；选「是」走重复咨询分支（和开着时一样）、选「否」放行可保存；两路都不写台账。开着（c2 恒开）行为不变。数据全是编造的。
 */
import { createHash } from "node:crypto";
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
import { 撞的都点过否, 查重键行 } from "@/lib/enterprise/repeat-inquiry-v1";
import { 签无台账凭据, 注入否记忆存取, 验无台账凭据 } from "@/lib/enterprise/dedup-off-pass";
import { 名撞放行 } from "@/lib/enterprise/dupe-ledger";
import { 查号码, 查客户名, 确认重复咨询 } from "@/app/(app)/customers/number-actions";
import { 同号再次录入 } from "@/lib/enterprise/same-number-collab";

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
const 试验田: 授权状态 = { 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: [], 签发时间: new Date().toISOString(), 试验田: true } };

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
    const 原 = 卡.撞号id as string; const 中 = 20; const 坏 = `${原.slice(0, 中)}${原[中] === "A" ? "B" : "A"}${原.slice(中 + 1)}`;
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

describe("选「否」后走没有确认卡的入口保存（向导 / 首页 AI / 新建线索 / 手工建档共用 同号再次录入）", () => {
  const 好号 = () => { const r = 验号码("手机号", 号); if (!r.ok) throw new Error("号样例没过格式"); return r; };
  const 录 = async (我: 人) => {
    忘掉企业版范围();
    const r = await 以谁的身份(我.id, () => 同号再次录入(我, 好号(), { 入口: "新建线索", 来源: "展会", 内容: "又来问" }));
    忘掉企业版范围();
    await 等通知推完();
    return r;
  };
  const 加项目 = async (x: Awaited<ReturnType<typeof 现场>>) => {
    await prisma.project.create({ data: { name: "编的项目甲", customerId: x.客户.id, ownerId: x.负责人.id, creatorId: x.负责人.id, phase: "线索", node: "潜客培育", bizLine: "内贸" } });
  };
  it("关着：确认卡选「否」后同号再次录入 → 走: false（已填理由新建）、不建重复咨询、不通知负责人；没点过的仍走重复咨询", async () => {
    const x = await 现场();
    await 加项目(x);
    还原 = 关着();
    // 丙没点过：照旧走重复咨询分支（守卫，说明场景确实会走进分支）
    const 丙 = await 录(x.丙);
    expect(丙.走).toBe(true);
    await 等通知推完();
    const 通知前 = await prisma.entNotice.count({ where: { userId: x.负责人.id, kind: "重复咨询" } });
    const 卡 = await 查到卡(x.乙);
    expect(await 作为(x.乙, () => 确认重复咨询(卡.撞号id!, false, "不是同一家"))).toMatchObject({ ok: true, 可新建: true });
    const r = await 录(x.乙);
    expect(r).toMatchObject({ 走: false, 原因: "已填理由新建" });
    expect(await prisma.entRepeatEntry.count({ where: { userId: x.乙.id } })).toBe(0);
    expect(await prisma.entNotice.count({ where: { userId: x.负责人.id, kind: "重复咨询" } })).toBe(通知前);
    expect(await prisma.entDupeHit.count()).toBe(0);
  });
  it("开着：选「否」后同样放行（台账行路径，守卫）", async () => {
    const x = await 现场();
    await 加项目(x);
    const 卡 = await 查到卡(x.乙);
    expect(await 作为(x.乙, () => 确认重复咨询(卡.撞号id!, false, "不是同一家"))).toMatchObject({ ok: true });
    expect(await 录(x.乙)).toMatchObject({ 走: false, 原因: "已填理由新建" });
    expect(await prisma.entRepeatEntry.count({ where: { userId: x.乙.id } })).toBe(0);
  });
});

describe("关着 dedup-trace：cookie 大小、凭据加密、确认防重", () => {
  it("长中文客户名记很多条：cookie 值不超过约 3500 字节，最新一条还在，读得回", async () => {
    const x = await 现场();
    还原 = 关着();
    const 长 = "长".repeat(200);
    for (let i = 0; i < 20; i++) await 作为(x.乙, async () => { const { 记否 } = await import("@/lib/enterprise/dedup-off-pass"); await 记否(x.乙.id, `cust${i}`, `${长}${i}`); });
    expect(Buffer.byteLength(罐 ?? "")).toBeLessThanOrEqual(3500);
    const { 读否记忆 } = await import("@/lib/enterprise/dedup-off-pass");
    const 们 = await 读否记忆(x.乙.id);
    expect(们.length).toBeGreaterThan(0);
    expect(们.length).toBeLessThan(20);
    expect(们[们.length - 1].c).toBe("cust19");
  });
  it("凭据正文是密文：看不到客户 id / 号码；每次签出来不同；解得回", async () => {
    const x = await 现场();
    const t = 签无台账凭据({ userId: x.乙.id, customerId: x.客户.id, keyType: "手机号", keyValue: 号 });
    const 明 = Buffer.from(t.slice(4), "base64url").toString("utf8");
    expect(t).not.toContain(x.客户.id);
    expect(明).not.toContain(x.客户.id);
    expect(明).not.toContain(号);
    expect(验无台账凭据(t, x.乙.id)).toMatchObject({ c: x.客户.id, kv: 号 });
    expect(签无台账凭据({ userId: x.乙.id, customerId: x.客户.id, keyType: "手机号", keyValue: 号 })).not.toBe(t);
  });
  it("同一张凭据选「是」点两次：只推一次、只通知负责人一次", async () => {
    const x = await 现场();
    还原 = 关着();
    const 卡 = await 查到卡(x.乙);
    expect(await 作为(x.乙, () => 确认重复咨询(卡.撞号id!, true, undefined, { 渠道: "电话", 原文: "又来问" }))).toMatchObject({ ok: true });
    expect(await 作为(x.乙, () => 确认重复咨询(卡.撞号id!, true, undefined, { 渠道: "电话", 原文: "又来问" }))).toMatchObject({ ok: true });
    await 等通知推完();
    expect(await prisma.entRepeatEntry.count({ where: { userId: x.乙.id, customerId: x.客户.id } })).toBe(1);
    expect(await prisma.entNotice.count({ where: { userId: x.负责人.id, kind: "重复咨询" } })).toBe(1);
  });
  it("同一客户换个号码再确认：不被 10 分钟防重吞（同号才算重复）；时钟注入，期望按注入时刻算", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const 基 = Date.now();
      vi.setSystemTime(基);
      const x = await 现场();
      await prisma.contact.create({ data: { name: "编的联系人二", phone: "13900139000", customerId: x.客户.id } });
      还原 = 关着();
      const 卡1 = await 查到卡(x.乙);
      const 查2 = await 作为(x.乙, () => 查号码("手机号", "13900139000"));
      if (!查2.ok || 查2.状态 !== "重复" || !查2.挂靠) throw new Error(`没出卡：${JSON.stringify(查2)}`);
      const 卡2 = 查2.挂靠;
      const 材料 = { 渠道: "电话", 原文: "又来问" };
      expect(await 作为(x.乙, () => 确认重复咨询(卡1.撞号id!, true, undefined, 材料))).toMatchObject({ ok: true });
      // 3 分钟后换号码：不是重复，照推
      vi.setSystemTime(基 + 3 * 60_000);
      const 通知前 = await prisma.entRepeatEntry.count({ where: { userId: x.乙.id, customerId: x.客户.id } });
      expect(通知前).toBe(1);
      const r2 = await 作为(x.乙, () => 确认重复咨询(卡2.撞号id!, true, undefined, 材料));
      expect(r2).toMatchObject({ ok: true });
      expect((r2 as { 提示: string }).提示).not.toContain("不用重复点");
      await 等通知推完();
      expect(await prisma.entRepeatEntry.count({ where: { userId: x.乙.id, customerId: x.客户.id } })).toBe(2);
      // 同号再点：仍被挡
      const r3 = await 作为(x.乙, () => 确认重复咨询(卡2.撞号id!, true, undefined, 材料));
      expect((r3 as { 提示: string }).提示).toContain("不用重复点");
      expect(await prisma.entRepeatEntry.count({ where: { userId: x.乙.id, customerId: x.客户.id } })).toBe(2);
    } finally { vi.useRealTimers(); }
  });
  it("沟通正文只写「查重键：<哈希>」不出原值；第一次原文里粘了号码 B，B 的卡照样能推", async () => {
    const x = await 现场();
    await prisma.contact.create({ data: { name: "编的联系人二", phone: "13900139000", customerId: x.客户.id } });
    还原 = 关着();
    const 卡1 = await 查到卡(x.乙);
    const 查2 = await 作为(x.乙, () => 查号码("手机号", "13900139000"));
    if (!查2.ok || 查2.状态 !== "重复" || !查2.挂靠) throw new Error(`没出卡：${JSON.stringify(查2)}`);
    const 卡2 = 查2.挂靠;
    expect(await 作为(x.乙, () => 确认重复咨询(卡1.撞号id!, true, undefined, { 渠道: "电话", 原文: "对方还说另一个号 13900139000 也是他的" }))).toMatchObject({ ok: true });
    const 第一条 = await prisma.followUp.findFirstOrThrow({ where: { customerId: x.客户.id, title: { contains: "重复咨询" } } });
    expect(第一条.content).toMatch(/\n查重键：[0-9a-f]{12}\n/);
    expect(第一条.content).not.toContain(号);
    expect(第一条.content).not.toContain("号码：");
    expect(await 作为(x.乙, () => 确认重复咨询(卡2.撞号id!, true, undefined, { 渠道: "电话", 原文: "又来问" }))).toMatchObject({ ok: true });
    await 等通知推完();
    expect(await prisma.entRepeatEntry.count({ where: { userId: x.乙.id, customerId: x.客户.id } })).toBe(2);
    const 全 = await prisma.followUp.findMany({ where: { customerId: x.客户.id, title: { contains: "重复咨询" } }, select: { content: true } });
    const 第二条 = 全.find((f) => f.content.includes("又来问"));
    expect(第二条).toBeTruthy();
    expect(第二条!.content).not.toContain("13900139000");
    const 键行 = (c: string) => c.match(/\n查重键：[0-9a-f]{12}\n/)?.[0];
    expect(键行(第二条!.content)).toBeTruthy();
    expect(键行(第二条!.content)).not.toBe(键行(第一条.content));
  });
  it("查重键行：同号两次同一键、不同号不同键、不等于裸 sha256 前 12 位", () => {
    expect(查重键行("13900139000")).toBe(查重键行("13900139000"));
    expect(查重键行("13900139000")).not.toBe(查重键行("13900139001"));
    const 裸 = createHash("sha256").update("13900139000").digest("hex").slice(0, 12);
    expect(查重键行("13900139000")).not.toContain(裸);
    expect(查重键行("13900139000")).toMatch(/^查重键：[0-9a-f]{12}$/);
  });
  it("开着 dedup-trace（守卫）：沟通正文没有「查重键：」行，同一客户 10 分钟内确认两次仍只写 1 行 EntRepeatEntry", async () => {
    const x = await 现场();
    const 卡 = await 查到卡(x.乙);
    expect(await 作为(x.乙, () => 确认重复咨询(卡.撞号id!, true, undefined, { 渠道: "电话", 原文: "又来问" }))).toMatchObject({ ok: true });
    // 开着时一张卡只能确认一次；10 分钟内再走一次分支（点完再建档、AI 同提案执行两次）由 EntRepeatEntry 挡，不带号码
    const { 走重复咨询分支 } = await import("@/lib/enterprise/repeat-inquiry-v1-run");
    await 作为(x.乙, () => 走重复咨询分支({ id: x.乙.id, name: x.乙.name }, x.客户.id, "再点一次", new Date(), { 渠道: "电话", 原文: "又来问" }));
    await 等通知推完();
    expect(await prisma.entRepeatEntry.count({ where: { userId: x.乙.id, customerId: x.客户.id } })).toBe(1);
    const 全 = await prisma.followUp.findMany({ where: { customerId: x.客户.id, title: { contains: "重复咨询" } }, select: { content: true } });
    expect(全.length).toBe(1);
    expect(全[0].content).not.toContain("查重键：");
  });
  it("旧 HMAC 格式 cookie（base64url体.签）读回为 []，再记否能正常覆盖写入", async () => {
    const x = await 现场();
    const { 记否, 读否记忆 } = await import("@/lib/enterprise/dedup-off-pass");
    const 体 = Buffer.from(JSON.stringify([{ c: x.客户.id, kv: 号, x: Math.floor(Date.now() / 1000) + 3600 }])).toString("base64url");
    罐 = `${体}.${Buffer.from("旧签名").toString("base64url")}`;
    expect(await 读否记忆(x.乙.id)).toEqual([]);
    expect(await 记否(x.乙.id, x.客户.id, 号)).toBe(true);
    expect(罐).not.toContain(".");
    expect(await 读否记忆(x.乙.id)).toMatchObject([{ c: x.客户.id, kv: 号 }]);
  });
  it("「否」记忆 cookie 是密文：看不到客户 id / 号码；读得回；别人 / 改过 / 乱码一律当空", async () => {
    const x = await 现场();
    const { 记否, 读否记忆 } = await import("@/lib/enterprise/dedup-off-pass");
    expect(await 记否(x.乙.id, x.客户.id, 号)).toBe(true);
    const 值 = 罐 as string;
    expect(值).toBeTruthy();
    for (const 看 of [值, Buffer.from(值, "base64url").toString("utf8"), Buffer.from(值.split(".")[0] ?? "", "base64url").toString("utf8")]) {
      expect(看).not.toContain(x.客户.id);
      expect(看).not.toContain(号);
    }
    expect(await 读否记忆(x.乙.id)).toMatchObject([{ c: x.客户.id, kv: 号 }]);
    expect(await 读否记忆(x.丙.id)).toEqual([]);
    const 坏 = `${值.slice(0, 30)}${值[30] === "A" ? "B" : "A"}${值.slice(31)}`;
    罐 = 坏;
    expect(await 读否记忆(x.乙.id)).toEqual([]);
    罐 = "乱码.乱码";
    expect(await 读否记忆(x.乙.id)).toEqual([]);
  });
  it("二次新建挡与「已批准二次新建」同一开关：关 dedup-trace 不进审批；开着照旧拦", async () => {
    const x = await 现场();
    await prisma.project.create({ data: { name: "编的项目", customerId: x.客户.id, ownerId: x.负责人.id, creatorId: x.负责人.id, phase: "线索", node: "线索验证" } });
    const T = new Date();
    const { 判二次新建, 二次新建挡号码 } = await import("@/lib/enterprise/repeat-inquiry-v1");
    expect((await 判二次新建(号, x.乙.id, T)).拦).toBe(true); // 开着：照旧拦
    // 真对照：本人 30 天内对这个号点过「填理由新建」（关开关前就有这行）+ 有审批人；改动前关着也会进审批的场景
    const 主管 = await prisma.entMember.findFirstOrThrow({ where: { bizRole: "sales_mgr" }, select: { userId: true } });
    await prisma.entMember.update({ where: { userId: x.乙.id }, data: { managerId: 主管.userId } });
    await prisma.entDupeHit.create({ data: { userId: x.乙.id, keyType: "手机号", keyValue: 号, customerId: x.客户.id, ownerId: x.负责人.id, repeatChoice: "填理由新建", createdAt: T } });
    还原 = 关着();
    expect((await 判二次新建(号, x.乙.id, T)).拦).toBe(false); // 关着：不拦、不进审批
    expect(await 二次新建挡号码(x.乙, [号], {})).toBeNull();
    expect(await prisma.entRepeatCreateGate.count()).toBe(0);
    还原(); 还原 = null;
    const 开着返回 = await 二次新建挡号码(x.乙, [号], {}); // 开着：同一现场返回文字、进审批
    expect(typeof 开着返回).toBe("string");
    expect(await prisma.entRepeatCreateGate.count()).toBe(1);
  });
});
