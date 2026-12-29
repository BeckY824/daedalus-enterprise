/**
 * T-1717 客户退回告诉生产和发运：情况表一格一条。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const 坏 = vi.hoisted(() => ({ on: false }));
const 登录 = vi.hoisted(() => ({ u: null as null | { id: string; role: string } }));
vi.mock("@/lib/project/finance-board/owner-notify", async (orig) => {
  const m = await orig<typeof import("@/lib/project/finance-board/owner-notify")>();
  return { ...m, 发项目通知: (async (...a: Parameters<typeof m.发项目通知>) => { if (坏.on) throw new Error("编造的发送故障"); return m.发项目通知(...a); }) as typeof m.发项目通知 };
});
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireUser: async () => null, getCurrentUser: async () => null, 岗位登录人: async () => 登录.u }));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, signIn: () => {}, signOut: () => {}, auth: async () => null }) }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`redirect:${u}`); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));

import { prisma } from "@/lib/prisma";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 指定人键 } from "@/lib/enterprise/finance-people-core";
import { 看全部 } from "@/lib/team-scope";
import { 读组织 } from "@/lib/enterprise/org";
import { 能看发货待办 } from "@/lib/enterprise/finance-people";
import { 客户退回 } from "@/lib/project/finance-board/shipment-return";
import { 我的停下通知 } from "@/lib/project/finance-board/stop-notice";
import { 知道停下了动作 } from "@/app/(app)/shipping/stop-actions";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 别的销售: 人, 生产: 人, 发运: 人, 项目id: string;
const T0 = new Date(1_900_000_000_000);
const 后 = (n: number) => new Date(T0.getTime() + n * 60_000);

const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 刷 = () => { invalidateSettingsCache(); 清能力缓存(); };
const 开 = async (板块: boolean) => { for (const k of ["finance-mgmt", "invoice-by-amount", "finance-proof", "multi-contract"] as const) await 写能力开关(k, true); await 写能力开关("finance-board", 板块); 刷(); await 载入能力开关(); };
const 名单 = async (生: 人[], 运: 人[]) => { await setSetting(指定人键, { 生产: 生.map((u) => u.id), 发运: 运.map((u) => u.id) }); 刷(); 忘掉企业版范围(); await 载入能力开关(); };
const 建单 = async (seq: number, status = "已发货") => (await 看全部(() => prisma.entShipment.create({ data: { projectId: 项目id, seq, status, expectedAt: T0, method: "叫车", address: "编造地址", receiverName: "收货甲", receiverPhone: "13800000009", content: "设备一套", createdById: 销售.id, createdAt: T0 } }))).id;
const 退 = (id: string, 因: string | null = "客户拒收", u: 人 = 销售, 时 = T0) => 以谁的身份(u.id, () => 客户退回(u, id, 因, 时));
const 成 = async (r: Promise<{ ok: boolean; error?: string }>) => { const x = await r; expect(x.error).toBeUndefined(); };
const 条 = () => prisma.entNotice.findMany({ where: { OR: [{ dedupeKey: { startsWith: "ship-returned:" } }, { dedupeKey: { startsWith: "ship-return-undone:" } }] }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
const 收的 = async () => (await 条()).map((n) => n.userId).sort();
const ids = (...us: 人[]) => us.map((u) => u.id).sort();
const 顶上 = (u: 人) => 以谁的身份(u.id, () => 我的停下通知(u));
const 知道了 = async (u: 人, id: string) => { 登录.u = u; expect(await 以谁的身份(u.id, () => 知道停下了动作(id))).toEqual({ ok: true }); };
const 造岗位 = async (): Promise<人> => {
  const u = await prisma.user.create({ data: { email: "g1@x", name: "测试仓库甲", title: "", role: "SALES", password: "x" } });
  return { id: u.id, name: "测试仓库甲", email: "g1@x", role: "SALES", title: "", avatar: null };
};

beforeEach(async () => {
  await resetDb(); 刷(); 坏.on = false;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  别的销售 = await 造人("s2", "测试销售乙", "SALES", "sales");
  生产 = await 造人("p1", "测试生产甲", "SALES", "admin");
  发运 = await 造人("y1", "测试发运甲", "SALES", "admin");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await 名单([生产], [发运]);
  const 客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造项目甲", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货" } })).id;
  刷(); 忘掉企业版范围();
  await 开(true);
});
afterEach(async () => { await 等通知推完(); vi.unstubAllEnvs(); });
afterAll(() => prisma.$disconnect());

describe("记客户退回发给生产、发运", () => {
  it("两份名单各一条：写批次和原因、不写金额、落到发货页", async () => {
    await 成(退(await 建单(1)));
    const 们 = await 条();
    expect(们.map((n) => n.userId).sort()).toEqual(ids(生产, 发运));
    for (const n of 们) expect(n).toMatchObject({ title: "客户「编造客户一」把货退回来了", body: "第 1 批，原因：客户拒收。", link: "/shipping", kind: "发货待办" });
  });
  it("一人兼生产和发运：只一条", async () => {
    await 名单([生产], [生产]);
    await 成(退(await 建单(1)));
    expect(await 收的()).toEqual(ids(生产));
  });
  it("记的人自己在名单里：不发给 TA", async () => {
    await 名单([生产, 销售], [发运]);
    await 成(退(await 建单(1)));
    expect(await 收的()).toEqual(ids(生产, 发运));
  });
  it("名单没设：系统管理员代收，写明为什么、去哪设", async () => {
    await 名单([], []);
    await 成(退(await 建单(1)));
    const 们 = await 条();
    expect(们.map((n) => n.userId)).toEqual([管.id]);
    expect(们[0].body).toContain("「生产管理名单」和「发运名单」还没有设人，所以先发给系统管理员");
    expect(们[0].body).toContain("特殊职责");
  });
  it("名单里打不开这个项目的人：照发", async () => {
    await 名单([生产, 别的销售], [发运]);
    await 成(退(await 建单(1)));
    expect(await 收的()).toEqual(ids(生产, 别的销售, 发运));
  });
  it.each(["已发货", "已签收"])("岗位账号（没有业务角色）%s后退回：发货页顶上看得到第几批和原因，点知道了消失", async (status) => {
    const 岗 = await 造岗位();
    await 名单([岗], [发运]);
    await 成(退(await 建单(1, status)));
    expect(能看发货待办(岗, await 读组织())).toBe(true);
    const 行 = await 顶上(岗);
    expect(行).toMatchObject([{ title: "客户「编造客户一」把货退回来了：第 1 批，原因：客户拒收。", 接着: false }]);
    await 知道了(岗, 行[0].id);
    expect(await 顶上(岗)).toEqual([]);
    expect((await 条()).find((n) => n.userId === 岗.id)!.readAt).not.toBeNull();
  });
  it("岗位账号点过知道了再去掉退回：顶上看得到更正、点得掉", async () => {
    const 岗 = await 造岗位();
    await 名单([岗], [岗]);
    const id = await 建单(1);
    await 成(退(id));
    await 知道了(岗, (await 顶上(岗))[0].id);
    await 成(退(id, null, 销售, 后(2)));
    const 行 = await 顶上(岗);
    expect(行).toMatchObject([{ title: "刚才那条客户退回记错了，不用收货：客户「编造客户一」第 1 批。" }]);
    await 知道了(岗, 行[0].id);
    expect(await 顶上(岗)).toEqual([]);
  });
  it("原因以标点结尾：正文只一个句号", async () => {
    await 名单([生产], [生产]);
    await 成(退(await 建单(1), "客户拒收。"));
    await 成(退(await 建单(2), "型号不对！ ", 销售, 后(1)));
    expect((await 条()).map((n) => n.body).sort()).toEqual(["第 1 批，原因：客户拒收。", "第 2 批，原因：型号不对。"]);
  });
  it("第二批退回：另一条，写第 2 批，第一批那条还在", async () => {
    await 名单([生产], [生产]);
    await 成(退(await 建单(1, "已签收")));
    await 成(退(await 建单(2), "型号不对", 销售, 后(1)));
    expect((await 条()).map((n) => n.body).sort()).toEqual(["第 1 批，原因：客户拒收。", "第 2 批，原因：型号不对。"]);
  });
  it("单子记不了退回、存库没成：不发", async () => {
    expect((await 退(await 建单(1, "待备货"))).ok).toBe(false);
    const id = await 建单(2);
    expect((await 退(id, "  ")).ok).toBe(false);
    // 让库自己拒绝写入：不替换 prisma.$transaction（prisma 是代理，替换再还原会改到底层客户端上）
    await prisma.$executeRawUnsafe(`CREATE TRIGGER t1717_fail BEFORE UPDATE ON "EntShipment" BEGIN SELECT RAISE(ABORT, 'fail'); END`);
    try { await expect(退(id)).rejects.toThrow(); }
    finally { await prisma.$executeRawUnsafe("DROP TRIGGER t1717_fail"); }
    expect(await 条()).toHaveLength(0);
  });
  it("发通知出错：退回照样记成", async () => {
    const id = await 建单(1);
    坏.on = true;
    await 成(退(id));
    expect((await 看全部(() => prisma.entShipment.findUniqueOrThrow({ where: { id } }))).returnReason).toBe("客户拒收");
  });
  it("财务板块关着：记不了，也不发", async () => {
    const id = await 建单(1);
    await 开(false);
    expect((await 退(id)).ok).toBe(false);
    expect(await 条()).toHaveLength(0);
  });
});

describe("去掉客户退回", () => {
  it.each(["已推", "推送中"])("飞书%s、没读：留着原条、发更正，页顶只剩更正", async (feishuStatus) => {
    await 名单([生产], [生产]);
    const id = await 建单(1);
    await 成(退(id));
    await 等通知推完();
    await prisma.entNotice.updateMany({ data: { feishuStatus } });
    await 成(退(id, null, 销售, 后(2)));
    expect((await 条()).map((n) => n.title)).toEqual(["客户「编造客户一」把货退回来了", "刚才那条客户退回记错了，不用收货"]);
    expect((await 顶上(生产)).map((x) => x.title)).toEqual(["刚才那条客户退回记错了，不用收货：客户「编造客户一」第 1 批。"]);
  });
  it("没读、也没推到飞书：只删不发", async () => {
    const id = await 建单(1);
    await 成(退(id));
    await 等通知推完();
    await prisma.entNotice.updateMany({ data: { feishuStatus: "没推" } });
    await 成(退(id, null, 销售, 后(2)));
    expect(await 条()).toHaveLength(0);
  });
  it("没读的删掉；读过的再告诉一声", async () => {
    const id = await 建单(1);
    await 成(退(id));
    await prisma.entNotice.updateMany({ where: { userId: 生产.id }, data: { readAt: 后(1) } });
    await 成(退(id, null, 销售, 后(2)));
    const 们 = await 条();
    expect(们.map((n) => n.userId)).toEqual([生产.id, 生产.id]);
    expect(们.map((n) => n.title).sort()).toEqual(["刚才那条客户退回记错了，不用收货", "客户「编造客户一」把货退回来了"].sort());
  });
  it("去掉后又重记，更正还没点：页顶只剩新的退回，不再说不用收货", async () => {
    const 岗 = await 造岗位();
    await 名单([岗], [岗]);
    const id = await 建单(1);
    await 成(退(id));
    await 知道了(岗, (await 顶上(岗))[0].id);
    await 成(退(id, null, 销售, 后(2)));
    await 成(退(id, "又拒收了", 销售, 后(3)));
    const 行 = await 顶上(岗);
    expect(行).toHaveLength(1);
    expect(行[0].title).toContain("又拒收了");
  });
  it("去掉后又重新记：照常再发", async () => {
    await 名单([生产], [生产]);
    const id = await 建单(1);
    await 成(退(id));
    await prisma.entNotice.updateMany({ data: { readAt: 后(1) } });
    await 成(退(id, null, 销售, 后(2)));
    await 成(退(id, "又拒收了", 销售, 后(3)));
    const 们 = await 条();
    expect(们).toHaveLength(3);
    expect(们.filter((n) => n.readAt === null).map((n) => n.body)).toContain("第 1 批，原因：又拒收了。");
  });
});
