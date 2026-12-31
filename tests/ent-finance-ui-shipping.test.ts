/**
 * T-1056 发货待办页和开通前批量页：页面拿到的数据里没有金额、欠款、放行原因、合同；动作照拦；只存货物再补电话。人和数据都是编的
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`redirect:${u}`); }, notFound: () => { throw new Error("notFound"); }, useRouter: () => ({}) }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireUser: async () => mocks.user, 岗位登录人: async () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日 } from "./helpers/beijing-date";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 指定人键 } from "@/lib/enterprise/finance-people-core";
import { 看全部 } from "@/lib/team-scope";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import { 读发货卡 } from "@/packs/finance/lib/board/shipment-card";
import { 内容版本 } from "@/packs/finance/lib/board/content-version";
import { 进生产备货建发货单 } from "@/packs/finance/lib/board/shipment-enter";
import * as 动 from "@/packs/finance/ui/projects/id/finance/shipment-actions";
import ShippingPage from "@/app/(app)/shipping/page";
import PreShippedPage from "@/app/(app)/projects/pre-shipped/page";
import type { SessionUser } from "@/lib/auth";

type 人 = { id: string; name: string; email: string; role: string };
const T0 = new Date(1_900_000_000_000);
let 管: 人, 销售: 人, 别的销售: 人, 财务: 人, 生产: 人, 发运: 人, 客户id: string, 项目id: string;

const 造人 = async (key: string, bizRole: string, role = "SALES"): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = u; return 以谁的身份(u.id, fn); };
const 刷 = () => { invalidateSettingsCache(); 清能力缓存(); 忘掉企业版范围(); };
const 开 = async (板块: boolean) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", 板块); 刷(); await 载入能力开关(); };
const 造项目 = (name: string, ownerId: string) => prisma.project.create({ data: { name, customerId: 客户id, ownerId, creatorId: ownerId, phase: "订单", node: "生产备货", amount: 654321, currency: "CNY", contractAmount: 654321, contractCurrency: "CNY" } }).then((p) => p.id);
const 单 = () => 看全部(() => prisma.entShipment.findFirstOrThrow({ where: { projectId: 项目id }, orderBy: { seq: "desc" } }));
/** 页面交给客户端组件的全部内容 */
const 页面 = async (u: 人, 页: () => Promise<unknown>) => JSON.stringify(await 以(u, 页));
const 卡能 = async () => Object.entries((await 以(销售, () => 读发货卡(销售 as unknown as SessionUser, 项目id)))!.能).filter(([, v]) => v).map(([k]) => k);

beforeEach(async () => {
  await resetDb(); 刷(); mocks.user = null;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "director", "ADMIN");
  销售 = await 造人("s1", "sales"); 别的销售 = await 造人("s2", "sales");
  财务 = await 造人("fin", "admin"); 生产 = await 造人("p1", "admin"); 发运 = await 造人("y1", "admin");
  await setSetting("business", { projectMode: true });
  await setSetting(指定人键, { 生产: [生产.id], 发运: [发运.id], 财务: [财务.id] });
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  项目id = await 造项目("编造项目甲", 销售.id);
});
afterEach(() => { vi.unstubAllEnvs(); 刷(); });
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

describe("发货待办页", () => {
  const 造单 = () => prisma.entShipment.create({ data: {
    projectId: 项目id, status: "不同意", method: "叫车", content: "设备一套", address: "编造地址", requestedById: 销售.id, requestedAt: T0,
    verdict: "不同意", verdictReason: "编造放行原因", owedAmount: 7777, owedCurrency: "CNY", promisedPayAt: T0, chasedById: 销售.id,
  } });
  it("页面数据没有项目名、金额、欠款、原因；不同意显示成待放行；财务进不来；关着总开关没有这页", async () => {
    await 开(true);
    await 造单();
    const 字 = await 页面(生产, ShippingPage);
    expect(字).toContain("编造客户一");
    expect(字).toContain("待放行");
    for (const 不许 of ["编造项目甲", "654321", "7777", "编造放行原因", "不同意", "amount", "owed", "verdict", "promised", "contract"]) expect(字, 不许).not.toContain(不许);
    await expect(以(财务, ShippingPage)).rejects.toThrow("notFound");
    await 开(false);
    await expect(以(生产, ShippingPage)).rejects.toThrow("notFound");
  });
  it("负责人名字按岗位身份读得到：两单同一位各写各的，查不到人的写空", async () => {
    await 开(true);
    const 无主 = await 造项目("编造项目乙", 销售.id);
    const 同一位 = await 造项目("编造项目丙", 销售.id);
    // 负责人必填且有外键：关一下外键造出「编号对不上人」的一单
    await prisma.$executeRawUnsafe("PRAGMA foreign_keys = OFF");
    await prisma.$executeRawUnsafe(`UPDATE "Project" SET "ownerId" = 'nobody' WHERE "id" = '${无主}'`);
    await prisma.$executeRawUnsafe("PRAGMA foreign_keys = ON");
    for (const projectId of [项目id, 同一位, 无主]) await prisma.entShipment.create({ data: { projectId, status: "待备货", method: "叫车", content: "设备一套", requestedById: 销售.id, requestedAt: T0 } });
    const 字 = await 页面(生产, ShippingPage);
    expect(字.split('"负责人":"测试s1"')).toHaveLength(3);
    expect(字.split('"负责人":null')).toHaveLength(2);
  });
  it("旧版本点备好被拒；别人安排过的不带 overwrite 被拒；财务办不了", async () => {
    await 开(true);
    const { id } = await prisma.entShipment.create({ data: { projectId: 项目id, status: "待备货", method: "叫车", content: "设备一套", requestedById: 销售.id, requestedAt: T0 } });
    const 旧版 = 内容版本(await 单());
    await 看全部(() => prisma.entShipment.update({ where: { id }, data: { content: "设备两套" } }));
    expect(await 以(生产, () => 动.货已备好动作(id, 旧版))).toMatchObject({ ok: false, error: "内容刚改过，刷新再看" });
    const 新版 = 内容版本(await 单());
    expect(await 以(财务, () => 动.货已备好动作(id, 新版))).toMatchObject({ ok: false });
    await 看全部(() => prisma.entShipment.update({ where: { id }, data: { status: "已安排", arrangedById: 管.id, arrangedAt: T0, pickupAt: T0 } }));
    const x = { pickupAt: `${北京日(T0)}T09:00` };
    expect(await 以(发运, () => 动.安排发车动作(id, x))).toMatchObject({ ok: false, error: expect.stringContaining("别人已经安排过了") });
    expect(await 以(发运, () => 动.安排发车动作(id, { ...x, overwrite: true, 看过安排: T0.toISOString() }))).toMatchObject({ ok: true });
  });
});

describe("先存货物（E-1606）", () => {
  const 全 = () => ({ expectedDay: "", method: "叫车", content: "设备一套", address: "编造地址", receiverName: "收货甲", receiverPhone: "13800000009" });
  const 存 = () => 以(销售, () => 动.只存货动作(项目id, { content: "设备一套", address: "编造地址" }));
  it("只存货物：生产待办看得到货和地址，还没送财务", async () => {
    await 开(true);
    expect(await 卡能()).toContain("存货");
    expect(await 存()).toEqual({ ok: true });
    expect(await 单()).toMatchObject({ status: "待备货", content: "设备一套", address: "编造地址", requestedAt: null, receiverPhone: null });
    const 字 = await 页面(生产, ShippingPage);
    expect(字).toContain("设备一套");
    expect(字).toContain("编造地址");
    expect(await 以(别的销售, () => 动.只存货动作(项目id, { content: "x" }))).toMatchObject({ ok: false });
  });
  it("备好后再补电话，直接到待放行；提了申请后不能再走只存货", async () => {
    await 开(true);
    await 存();
    const x = await 单();
    expect(await 以(生产, () => 动.货已备好动作(x.id, 内容版本(x)))).toMatchObject({ ok: true });
    expect((await 单()).status).toBe("已备好");
    expect(await 以(销售, () => 动.需要发货动作(项目id, 全()))).toMatchObject({ ok: true, id: x.id });
    expect(await 单()).toMatchObject({ status: "待放行", receiverPhone: "13800000009" });
    expect(await 存()).toMatchObject({ ok: false });
  });
  it("一次填全直接点需要发货照旧；总开关关着不写", async () => {
    await 开(true);
    expect(await 以(销售, () => 动.需要发货动作(项目id, 全()))).toMatchObject({ ok: true });
    expect((await 单()).status).toBe("待备货");
    await 开(false);
    expect(await 存()).toMatchObject({ ok: false });
  });
});

describe("返修（T-1056 审查）", () => {
  const 全 = (content: string) => ({ expectedDay: "", method: "叫车", content, address: "编造地址", receiverName: "收货甲", receiverPhone: "13800000009" });
  const 存 = (content: string) => 以(销售, () => 动.只存货动作(项目id, { content, address: "编造地址" }));
  const 生产收到 = async () => (await prisma.entNotice.findMany({ where: { userId: 生产.id } })).map((n) => n.title);
  const 系统建单 = () => prisma.$transaction((tx) => 进生产备货建发货单(tx, 项目id, { phase: "商机", node: "首款到账" }, { phase: "订单", node: "生产备货", result: null }));

  it("系统建的单存过货，点需要发货时换了货：生产收到改货通知", async () => {
    await 开(true);
    await 系统建单();
    await 存("设备一套");
    const 前 = (await 生产收到()).length;
    expect(await 以(销售, () => 动.需要发货动作(项目id, 全("设备三套")))).toMatchObject({ ok: true });
    const 后 = await 生产收到();
    expect(后).toHaveLength(前 + 1);
    expect(后.filter((t) => t.includes("货改了"))).toHaveLength(1);
  });
  it("系统建的单，货没变：需要发货不再发第二条", async () => {
    await 开(true);
    await 系统建单();
    await 存("设备一套");
    const 前 = (await 生产收到()).length;
    await 以(销售, () => 动.需要发货动作(项目id, 全("设备一套")));
    await 以(销售, () => 动.需要发货动作(项目id, 全("设备一套")));
    expect(await 生产收到()).toHaveLength(前);
  });
  it("开通前的老单先存了货物：取消这张以后能标开通前", async () => {
    await 开(true);
    await 记启用时间(T0);
    await 存("设备一套");
    const 卡 = () => 以(销售, () => 读发货卡(销售 as unknown as SessionUser, 项目id));
    expect(await 卡能()).toContain("取消");
    expect(await 卡能()).not.toContain("标开通前");
    expect((await 卡())!.先取消才能标).toBe(true);
    const { id } = await 单();
    expect(await 以(销售, () => 动.取消发货动作(项目id, id, "编造原因"))).toMatchObject({ ok: true });
    expect(await 卡能()).toContain("标开通前");
    expect((await 卡())!.先取消才能标).toBe(false);
    expect(await 以(销售, () => 动.开通前已发货动作(项目id))).toMatchObject({ ok: true });
  });
  it("系统建的空单没有取消", async () => {
    await 开(true);
    await 系统建单();
    expect(await 卡能()).not.toContain("取消");
  });
  it("点已发货的单号和别人安排的不同：先提示原单号，确认后才盖；自己安排的、没改单号的不提示", async () => {
    await 开(true);
    const 安排好 = (arrangedById: string) => prisma.entShipment.create({ data: { projectId: 项目id, seq: 1, status: "已安排", method: "叫车", content: "设备一套", requestedById: 销售.id, requestedAt: T0, arrangedById, arrangedAt: T0, pickupAt: T0, trackingNo: "编造-1" } });
    const { id } = await 安排好(管.id);
    expect(await 以(发运, () => 动.点已发货动作(id, { trackingNo: "编造-2" }))).toMatchObject({ ok: false, error: expect.stringContaining("编造-1") });
    expect(await 单()).toMatchObject({ status: "已安排", trackingNo: "编造-1" });
    expect(await 以(发运, () => 动.点已发货动作(id, { trackingNo: "编造-2", overwrite: true, 看过单号: "编造-1" }))).toMatchObject({ ok: true });
    expect(await 单()).toMatchObject({ status: "已发货", trackingNo: "编造-2" });
    // 别人已经发走、旧页面上再点：说已被处理过，不再叫 TA「再点一次」（行上已经没有钮）
    const 晚点 = await 以(发运, () => 动.点已发货动作(id, { trackingNo: "编造-3" }));
    expect(晚点).toMatchObject({ ok: false, error: expect.stringContaining("处理过") });
    expect(晚点).not.toHaveProperty("原单号");
    expect(await 单()).toMatchObject({ status: "已发货", trackingNo: "编造-2" });
    for (const [谁, 号] of [[发运.id, "编造-2"], [管.id, undefined], [管.id, "编造-1"]] as const) {
      await 看全部(() => prisma.entShipment.deleteMany({ where: { projectId: 项目id } }));
      const x = await 安排好(谁);
      expect(await 以(发运, () => 动.点已发货动作(x.id, { trackingNo: 号 }))).toMatchObject({ ok: true });
    }
  });
  it("看过旧单号后安排人又改了号：确认不盖，提示新号；看过新号再确认才盖", async () => {
    await 开(true);
    const { id } = await prisma.entShipment.create({ data: { projectId: 项目id, seq: 1, status: "已安排", method: "叫车", content: "设备一套", requestedById: 销售.id, requestedAt: T0, arrangedById: 管.id, arrangedAt: T0, pickupAt: T0, trackingNo: "编造-1" } });
    expect(await 以(发运, () => 动.点已发货动作(id, { trackingNo: "编造-9" }))).toMatchObject({ ok: false, 原单号: "编造-1" });
    await 看全部(() => prisma.entShipment.update({ where: { id }, data: { trackingNo: "编造-2" } }));
    expect(await 以(发运, () => 动.点已发货动作(id, { trackingNo: "编造-9", overwrite: true, 看过单号: "编造-1" }))).toMatchObject({ ok: false, 原单号: "编造-2", error: expect.stringContaining("编造-2") });
    expect(await 单()).toMatchObject({ status: "已安排", trackingNo: "编造-2" });
    expect(await 以(发运, () => 动.点已发货动作(id, { trackingNo: "编造-9", overwrite: true, 看过单号: "编造-2" }))).toMatchObject({ ok: true });
    expect(await 单()).toMatchObject({ status: "已发货", trackingNo: "编造-9" });
  });
});

describe("开通前已发货批量页", () => {
  it("中间一单抛错：这单回没办成，后面的照办", async () => {
    await 开(true);
    await 记启用时间(T0);
    const 第二 = await 造项目("编造项目丙", 销售.id);
    // 让库只对第一单的写入抛错。别用 vi.spyOn(prisma, "$transaction")：prisma 是代理，取回的"原函数"又指向替身自己，无限递归到内存溢出
    await prisma.$executeRawUnsafe(`CREATE TRIGGER t1165_boom BEFORE INSERT ON EntProjectFinance WHEN NEW.projectId = '${项目id}' BEGIN SELECT RAISE(ABORT, 'boom'); END`);
    try {
      const r = await 以(销售, () => 动.批量开通前已发货动作([项目id, 第二]));
      expect(r).toMatchObject([{ id: 项目id, ok: false, error: "没办成，稍后再点" }, { id: 第二, ok: true }]);
    } finally {
      await prisma.$executeRawUnsafe("DROP TRIGGER t1165_boom");
    }
  });
  it("只列自己的老单，不带金额和合同；别的销售的不列、直接点也拒；点完从列表消失", async () => {
    const 别人的 = await 造项目("编造项目乙", 别的销售.id);
    await 开(true);
    await 记启用时间(T0);
    const 字 = await 页面(销售, PreShippedPage);
    expect(字).toContain("编造项目甲");
    for (const 不许 of ["编造项目乙", "654321", "amount", "owed", "verdict", "contract", "Amount"]) expect(字, 不许).not.toContain(不许);
    expect(await 页面(管, PreShippedPage)).not.toContain("编造项目");
    expect(await 以(销售, () => 动.批量开通前已发货动作([项目id, 别人的]))).toMatchObject([{ ok: true }, { ok: false }]);
    expect(await 页面(销售, PreShippedPage)).not.toContain("编造项目甲");
    // 负责人停用的由系统管理员代点
    await prisma.user.update({ where: { id: 别的销售.id }, data: { active: false } });
    expect(await 页面(管, PreShippedPage)).toContain("编造项目乙");
  });
});
