/**
 * 财务板块三份名单和岗位账号（T-1056）：在生产 / 发运名单里、又没有业务角色的人，公共认人那一处就不给（页面跳发货待办、接口当没登录）；
 * 财务名单和「可标已开票」合成一份。认人走真的会话票，不 mock lib/auth。人和数据都是编的。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const 罐 = vi.hoisted(() => ({ 票: undefined as string | undefined }));
const 假头 = vi.hoisted(() => () => ({
  cookies: async () => ({ get: (n: string) => (n === "crm_session" && 罐.票 ? { value: 罐.票 } : undefined), getAll: () => [], has: () => false, set: () => {}, delete: () => {} }),
  headers: async () => new Headers(),
}));
vi.mock("next/headers", 假头);
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { SignJWT } from "jose";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { readSecret } from "@/lib/secret";
import { getCurrentUser, requireUser } from "@/lib/auth";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/biz-core/visibility";
import { 读组织 } from "@/lib/biz-core/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 能标已开票, 能填结算, 在财务名单, 开票列表财务 } from "@/lib/biz-core/permissions";
import { 指定人键 } from "@/lib/biz-core/finance-people-core";
import { 存指定人, 能办, 指定人们 } from "@/lib/enterprise/finance-people";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 读成员 } from "@/packs/feishu/lib/feishu-identity";
import { 能被看 } from "@/lib/biz-core/view-as";
import { 按成员id读 } from "@/packs/feishu/lib/feishu-identity";
import { 生成钥匙, 认钥匙, 设总开关, 设可接 } from "@/lib/mcp/ent-keys";
import { changeMyPassword } from "@/actions/member-admin-actions";
import { 哈希密码, 核对密码串 } from "@/lib/password";
import { 飞书推送开关键, 清飞书推送令牌, 推通知们, 推汇总, 换推送队列, 等推送队列空 } from "@/packs/feishu/lib/feishu-push";
import { 发货待办通知种类 } from "@/lib/enterprise/notice-kinds";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 进生产备货建发货单 } from "@/packs/finance/lib/board/shipment-enter";
import { 需要发货 } from "@/packs/finance/lib/board/shipment-db";
import { 看得到的客户数, 看得到的非公海数, 看得到的公海数, 看得到的跟进数, 最近跟进的客户, 不限定时最近跟进的客户, 看得到的下拉值 } from "@/lib/biz-core/scope-sql";
import { 客户页签数 } from "@/lib/enterprise/pool-db";
import { 读公海页 } from "@/lib/enterprise/unified-pool-db";
import { 关键词分页, 客户筛选条件, 转入排序ids } from "@/lib/enterprise/customer-list-query";

type 人 = { id: string; name: string; role: string };
let 管: 人, 岗: 人, 兼: 人, 无角色: 人, 财: 人;
const 造 = async (key: string, bizRole: string, title = ""): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title, role: "SALES", password: "x", feishuOpenId: `ou_${key}` } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, role: "SALES" };
};
/** 签发时刻写死：只和改密时刻比，账号没改过密码 */
const 签发时刻 = 1_900_000_000_000;
const 登录 = async (u: 人) => { 罐.票 = await new SignJWT({ sub: u.id, ims: 签发时刻 }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("1h").sign(new TextEncoder().encode(readSecret())); };
const 清 = () => { invalidateSettingsCache(); 忘掉企业版范围(); };
const 开 = async (v: boolean) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", v); 清(); };
const 名单 = async (v: object) => { await setSetting(指定人键, v); 清(); };
const 跳去 = async (): Promise<string> => { try { await requireUser(); return "放行"; } catch (e) { return String((e as { digest?: string }).digest).split(";")[2]; } };

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造("dir", "director"); 岗 = await 造("mfg", ""); 兼 = await 造("s1", "sales"); 无角色 = await 造("none", ""); 财 = await 造("fin", "admin", "财务");
  await 名单({ 生产: [岗.id], 发运: [兼.id] });
  await 开(true);
});
afterEach(() => { 罐.票 = undefined; vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("岗位账号", () => {
  it("名单里没有业务角色的人：接口当没登录，页面和动作跳发货待办", async () => {
    await 登录(岗);
    expect(await getCurrentUser()).toBeNull();
    expect(await 跳去()).toBe("/shipping");
  });
  it("财务包没装：仍当岗位账号，不当普通账号放进来；页面送去退出，不送去 404（T-1704）", async () => {
    vi.stubEnv("CRM_PACKS_OFF", "财务");
    await 登录(岗);
    expect(await getCurrentUser()).toBeNull();
    expect(await 跳去()).toBe("/api/auth/logout");
    await 登录(兼);
    expect((await getCurrentUser())?.id).toBe(兼.id);
    const org = (await 读组织())!;
    expect([能被看(org, 岗.id), 能被看(org, 兼.id)]).toEqual([false, true]); // 切视图也一样，不然管理员会被送去退出
  });
  it("接口真打一遍：附件、通知都是 401", async () => {
    await 登录(岗);
    const { NextRequest } = await import("next/server");
    const { GET } = await import("@/app/api/attachments/route");
    const r = await (GET as (q: unknown, c: unknown) => Promise<Response>)(new NextRequest("http://localhost/api/attachments?projectId=x"), { params: Promise.resolve({}) });
    expect(r.status).toBe(401);
  });
  it("已有业务角色的人进名单、不在名单里的无角色账号：都和原来一样", async () => {
    for (const u of [兼, 无角色, 管]) { await 登录(u); expect((await getCurrentUser())?.id).toBe(u.id); expect(await 跳去()).toBe("放行"); }
  });
  it("总开关关着：名单不认，和现在一样", async () => {
    await 开(false); await 登录(岗);
    expect((await getCurrentUser())?.id).toBe(岗.id);
  });
  it("开关缓存还没跟上（别的进程刚开、本进程刚起）：照样认得出岗位账号，组织表也不会把「没有」缓存下去", async () => {
    await 开(false); await 读组织();
    // 绕过 写能力开关，只改库：等于别的进程打开的，本进程的开关缓存还是关
    await prisma.setting.update({ where: { key: "enterprise.cap.finance-board" }, data: { value: "true" } }); 清();
    expect(财务板块开着()).toBe(false);
    expect((await 读组织()).岗位账号?.has(岗.id)).toBe(true);
    await 登录(岗);
    expect(await getCurrentUser()).toBeNull();
    expect(await 跳去()).toBe("/shipping");
    清能力缓存(); await 载入能力开关();
    expect(能办("生产", { id: 岗.id, role: "SALES" }, await 读组织())).toBe(true);
  });
  it("第二道拦：就算有入口漏了公共拦截，数据范围层也一条不给，公海也不给；写不进；关着照旧看公海", async () => {
    const 公 = await prisma.customer.create({ data: { name: "编的公海客户", phone: "13800000001", salesOwnerId: 管.id } });
    await prisma.project.create({ data: { name: "编的项目", customerId: 公.id, ownerId: 管.id, creatorId: 管.id } });
    await prisma.customerPool.create({ data: { customerId: 公.id, userId: 管.id } }); // 在公海里：没业务角色的普通账号看得到，岗位账号看不到
    const 数 = (id: string) => 以谁的身份(id, async () => [await prisma.customer.count(), await prisma.project.count(), (await prisma.customer.findUnique({ where: { id: 公.id } })) ? 1 : 0]);
    expect(await 数(岗.id)).toEqual([0, 0, 0]);
    expect(await 数(管.id)).toEqual([1, 1, 1]);
    expect((await 数(无角色.id))[0]).toBe(1);
    await expect(以谁的身份(岗.id, () => prisma.customer.create({ data: { name: "写不进", phone: "13800000002", salesOwnerId: 管.id } }))).rejects.toThrow("只能办发货待办");
    await 开(false);
    expect((await 数(岗.id))[0]).toBe(1);
  });
  it("从名单里拿掉：照样进不了别的页，不会变回能看公海的普通账号；给了业务角色才放开", async () => {
    expect(await 存指定人(管, await 读组织(), "生产", [])).toEqual({ ok: true }); 清();
    await 登录(岗);
    expect(await getCurrentUser()).toBeNull();
    罐.票 = undefined;
    await prisma.entMember.update({ where: { userId: 岗.id }, data: { bizRole: "sales" } }); 清();
    await 登录(岗);
    expect((await getCurrentUser())?.id).toBe(岗.id);
  });
  it("飞书里也不认；系统管理员不能以他的视图查看", async () => {
    expect(await 读成员("ou_mfg")).toBeNull();
    expect((await 读成员("ou_s1"))?.id).toBe(兼.id);
    expect(能被看(await 读组织(), 岗.id)).toBe(false);
  });
  it("飞书卡片按成员 id 认人：岗位账号认不出；有业务角色的照旧", async () => {
    expect(await 按成员id读(岗.id, "ou_mfg")).toBeNull();
    expect((await 按成员id读(兼.id, "ou_s1"))?.id).toBe(兼.id);
  });
  it("MCP 令牌：岗位账号名下的不认；有业务角色的照认", async () => {
    await 设总开关(true); await 设可接(岗.id, true); await 设可接(兼.id, true);
    expect((await 认钥匙(await 生成钥匙(岗.id))).ok).toBe(false);
    expect(await 认钥匙(await 生成钥匙(兼.id))).toMatchObject({ ok: true, who: { id: 兼.id } });
  });
  it("整站外壳：岗位账号只套岗位壳，左栏、中栏都不出", async () => {
    await 登录(岗);
    const { default: AppLayout } = await import("@/app/(app)/layout");
    const { PostShell } = await import("@/packs/shell-cards");
    const 壳 = await AppLayout({ children: "正文", pane: "中栏", modal: null });
    expect(壳.type).toBe(PostShell);
    expect(壳.props).toEqual({ 名: 岗.name, children: "正文" });
  });
});

describe("没有业务角色的人不进财务名单", () => {
  const 缺角色话 = "TA 还没有业务角色，先在成员里设好角色再加";
  const 撤角色 = async (u: 人) => { await prisma.entMember.update({ where: { userId: u.id }, data: { bizRole: "" } }); 清(); };
  const 公海客户数 = (id: string) => 以谁的身份(id, () => prisma.customer.count());
  beforeEach(async () => {
    const c = await prisma.customer.create({ data: { name: "编的公海客户", phone: "13800000001", salesOwnerId: 管.id } });
    await prisma.customerPool.create({ data: { customerId: c.id, userId: 管.id } });
  });
  it("保存时拦，整次不存；生产、发运照旧能加", async () => {
    const 新 = await 造("fin2", "", "财务");
    expect(await 存指定人(管, await 读组织(), "财务", [财.id, 新.id])).toEqual({ ok: false, error: 缺角色话 });
    清();
    expect((await 读组织()).指定人?.财务).toBeUndefined();
    expect(await 存指定人(管, await 读组织(), "生产", [岗.id, 新.id])).toEqual({ ok: true });
  });
  it("在名单里的人被撤了业务角色：财务权限当场不算数，按岗位账号处理；总开关关着照旧", async () => {
    await 名单({ 财务: [财.id] });
    await 撤角色(财);
    const org = await 读组织();
    expect([在财务名单(财.id, org), 能填结算(财, org), 能标已开票(财, org), 指定人们("财务", org)]).toEqual([false, false, false, []]);
    await 登录(财);
    expect(await getCurrentUser()).toBeNull();
    expect(await 跳去()).toBe("/shipping");
    expect(await 公海客户数(财.id)).toBe(0);
    罐.票 = undefined; await 开(false); await 登录(财);
    expect((await getCurrentUser())?.id).toBe(财.id);
    expect(await 公海客户数(财.id)).toBe(1);
  });
  it("撤了角色再从财务名单里拿掉：照样看不到公海和客户", async () => {
    await 名单({ 财务: [财.id, 兼.id] });
    await 撤角色(财);
    开票列表财务.add(兼.id);
    try { expect(await 存指定人(管, await 读组织(), "财务", [兼.id])).toEqual({ ok: true }); } finally { 开票列表财务.delete(兼.id); }
    清();
    await 登录(财);
    expect(await getCurrentUser()).toBeNull();
    expect(await 公海客户数(财.id)).toBe(0);
  });
});

describe("岗位账号改自己的密码", () => {
  const 原密 = "old-pass-123", 新密 = "new-pass-456";
  const 设密 = async (u: 人) => prisma.user.update({ where: { id: u.id }, data: { password: await 哈希密码(原密) } });
  it("能改：改完新密码对得上，日志里没有口令", async () => {
    await 设密(岗); await 登录(岗);
    expect(await changeMyPassword(原密, 新密)).toEqual({ ok: true });
    expect(await 核对密码串(新密, (await prisma.user.findUniqueOrThrow({ where: { id: 岗.id } })).password)).toBe(true);
    // 按系统管理员身份查：岗位账号自己读日志是空的
    const 志 = JSON.stringify(await 以谁的身份(管.id, async () => await prisma.auditLog.findMany({ where: { action: "password" } })));
    expect(志).toContain(岗.id);
    expect([志.includes(原密), 志.includes(新密)]).toEqual([false, false]);
  });
  it("原密码错照旧拒；总开关关着：照旧当普通账号改", async () => {
    await 设密(岗); await 登录(岗);
    expect((await changeMyPassword("wrong-pass", 新密)).ok).toBe(false);
    罐.票 = undefined; await 开(false); await 登录(岗);
    expect(await changeMyPassword(原密, 新密)).toEqual({ ok: true });
  });
  it("壳上有改密码的入口", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { createElement } = await import("react");
    const { default: PostShell } = await import("@/packs/finance/ui/shipping/PostShell");
    expect(renderToStaticMarkup(createElement(PostShell, { 名: "测试", children: null }))).toContain("改密码");
  });
});

describe("财务名单合成一份", () => {
  it("开着：进了财务名单就能标已开票、填结算，不用再进「可标已开票」；关着：照旧看「可标已开票」", async () => {
    await 名单({ 财务: [财.id] });
    const org = await 读组织();
    expect([能标已开票(财, org), 能填结算(财, org)]).toEqual([true, true]);
    await 开(false);
    expect(能标已开票(财, await 读组织())).toBe(false);
  });
  it("名单里的人后来转成销售（不是财务身份了）：不能再标已开票、填结算；写死的两位照旧", async () => {
    await 名单({ 财务: [兼.id, 财.id] });
    const org = await 读组织();
    expect([能标已开票(兼, org), 能填结算(兼, org), 在财务名单(兼.id, org), 能标已开票(财, org)]).toEqual([false, false, false, true]);
    开票列表财务.add(兼.id);
    try { expect(在财务名单(兼.id, org)).toBe(true); } finally { 开票列表财务.delete(兼.id); }
  });
  it("名单设过以后只认名单：人都走了也不回到写死的两位，系统管理员代办；从没设过才用写死的两位", async () => {
    开票列表财务.add(兼.id);
    try {
      expect(在财务名单(兼.id, await 读组织())).toBe(true);
      await 名单({ 财务: ["已经走了的人"] });
      const org = await 读组织();
      expect([在财务名单(兼.id, org), 指定人们("财务", org), 能办("财务", 管, org)]).toEqual([false, [], true]);
      await 开(false);
      expect(在财务名单(兼.id, await 读组织())).toBe(true);
    } finally { 开票列表财务.delete(兼.id); }
  });
  it("财务名单只能加财务身份的人", async () => {
    expect((await 存指定人(管, await 读组织(), "财务", [财.id, 兼.id])).ok).toBe(false);
    expect(await 存指定人(管, await 读组织(), "财务", [财.id])).toEqual({ ok: true });
  });
});

describe("飞书推送不推给岗位账号", () => {
  let 发出: string[];
  beforeEach(async () => {
    发出 = [];
    vi.stubEnv("ENT_FEISHU_APP_ID", "cli_test"); vi.stubEnv("ENT_FEISHU_APP_SECRET", "s3cr3t");
    await setSetting(飞书推送开关键, true); 清飞书推送令牌(); 换推送队列({ 每秒: 1000, 同人间隔毫秒: 0 });
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: { body?: string }) => {
      if (String(url).includes("/im/v1/messages")) 发出.push(JSON.parse(init!.body!).receive_id);
      return new Response(JSON.stringify({ code: 0, tenant_access_token: "t", expire: 7200, data: {} }));
    }));
  });
  afterEach(() => { vi.unstubAllGlobals(); });
  const 记一条 = async (u: 人, kind: string, key: string) =>
    (await prisma.entNotice.create({ data: { userId: u.id, kind, title: "项目「编的客户」有新情况", dedupeKey: key } })).id;
  const 状态 = async (id: string) => { const r = await prisma.entNotice.findUniqueOrThrow({ where: { id } }); return [r.feishuStatus, r.feishuError]; };
  /** 原来当过销售、撤了业务角色又进名单 */
  const 撤角色进名单 = async () => {
    const u = await 造("old", "sales");
    await prisma.entMember.update({ where: { userId: u.id }, data: { bizRole: "" } });
    await 名单({ 生产: [岗.id], 发运: [兼.id, u.id] });
    return u;
  };

  it("逐条推：岗位账号的别的通知不推，发货待办的照推；有业务角色的照旧", async () => {
    const 旧 = await 撤角色进名单();
    const 旧的 = await 记一条(旧, "跟进到期", "a"), 财务的 = await 记一条(岗, "财务待办", "b");
    const 发货 = await 记一条(岗, 发货待办通知种类, "c"), 别人 = await 记一条(兼, "跟进到期", "d");
    await 推通知们([旧的, 财务的, 发货, 别人]); await 等推送队列空();
    expect(发出.sort()).toEqual(["ou_mfg", "ou_s1"]);
    expect([await 状态(旧的), await 状态(财务的)]).toEqual([["没推", "岗位账号不推"], ["没推", "岗位账号不推"]]);
    expect([(await 状态(发货))[0], (await 状态(别人))[0]]).toEqual(["已推", "已推"]);
  });
  it("汇总推：岗位账号不推；发货待办种类照推", async () => {
    const 旧 = await 撤角色进名单();
    const 甲 = await 记一条(旧, "超时未跟进", "a");
    await 推汇总(旧.id, [甲], { 标题: "汇总", 正文: "编的客户", 链接: null }); await 等推送队列空();
    expect([发出, await 状态(甲)]).toEqual([[], ["没推", "岗位账号不推"]]);
    const 乙 = await 记一条(旧, 发货待办通知种类, "b");
    await 推汇总(旧.id, [乙], { 标题: "发货", 正文: "", 链接: null }, 发货待办通知种类); await 等推送队列空();
    expect(发出).toEqual(["ou_old"]);
  });
  /** 兼 名下一个停在生产备货的项目 */
  const 造项目 = async () => {
    const c = await prisma.customer.create({ data: { name: "编的发货客户", phone: "13800000005", salesOwnerId: 兼.id } });
    return (await prisma.project.create({ data: { name: "编的发货项目", customerId: c.id, ownerId: 兼.id, creatorId: 兼.id, phase: "订单", node: "生产备货" } })).id;
  };
  const 岗位收到 = async () => (await prisma.entNotice.findMany({ where: { userId: 岗.id } })).map((n) => [n.kind, n.feishuStatus]);

  it("发货通知给岗位账号推得出去", async () => {
    const id = await 造项目();
    const r = await 需要发货({ ...兼, name: 兼.name }, id, { method: "自提", content: "设备一套", receiverName: "收货甲", receiverPhone: "13800000009" });
    expect(r).toMatchObject({ ok: true });
    await 等通知推完(); await 等推送队列空();
    expect([发出, await 岗位收到()]).toEqual([["ou_mfg"], [[发货待办通知种类, "已推"]]]);
  });
  const 走进备货 = (id: string, 然后?: () => never) => prisma.$transaction(async (tx) => {
    await 进生产备货建发货单(tx, id, { phase: "商机", node: "首款到账" }, { phase: "订单", node: "生产备货", result: null });
    然后?.();
  });
  it("走进生产备货：提交后推给岗位账号；整笔回滚的不推", async () => {
    const id = await 造项目();
    await expect(走进备货(id, () => { throw new Error("编的回滚"); })).rejects.toThrow("编的回滚");
    await 等通知推完(); await 等推送队列空();
    expect([发出, await 岗位收到()]).toEqual([[], []]);
    await 走进备货(id);
    await 等通知推完(); await 等推送队列空();
    expect([发出, await 岗位收到()]).toEqual([["ou_mfg"], [[发货待办通知种类, "已推"]]]);
  });
  it("走进生产备货：推送开关关着一条不发，记没推", async () => {
    await setSetting(飞书推送开关键, false);
    await 走进备货(await 造项目());
    await 等通知推完(); await 等推送队列空();
    expect([发出, await 岗位收到()]).toEqual([[], [[发货待办通知种类, "没推"]]]);
  });
  it("总开关关着：名单不认，登录落点照旧，通知照推", async () => {
    const 旧 = await 撤角色进名单();
    await 开(false);
    for (const u of [岗, 旧]) { await 登录(u); expect(await 跳去()).toBe("放行"); }
    罐.票 = undefined;
    const 甲 = await 记一条(旧, "跟进到期", "a");
    await 推通知们([甲]); await 等推送队列空();
    expect(发出).toEqual(["ou_old"]);
  });
});

describe("第二道拦：裸 SQL 的计数和快路", () => {
  const 造数 = async () => {
    const 公 = await prisma.customer.create({ data: { name: "编的公海客户", phone: "13800000001", salesOwnerId: 管.id, grade: "A", contacts: { create: { name: "编的联系人", phone: "13800000001", isPrimary: true } } } });
    await prisma.customerPool.create({ data: { customerId: 公.id, userId: 管.id } });
    const 私 = await prisma.customer.create({ data: { name: "编的在手客户", phone: "13800000003", salesOwnerId: 管.id, grade: "B" } });
    for (const c of [公, 私]) await prisma.followUp.create({ data: { customerId: c.id, ownerId: 管.id, type: "电话", title: "编的记录", content: "编的记录", occurredAt: new Date(签发时刻) } });
  };
  const 全部数 = (id: string) => 以谁的身份(id, async () => ({
    客户数: await 看得到的客户数(),
    非公海: await 看得到的非公海数(),
    公海: await 看得到的公海数(),
    跟进: await 看得到的跟进数({}),
    页签: await 客户页签数(),
    最近: (await 最近跟进的客户(5)) ?? [],
    最近不限定: (await 不限定时最近跟进的客户(5)) ?? [],
    公海搜: (await 关键词分页({ keyword: "编的", pool: "1" }, 1, 20))?.total ?? 0,
    在手搜: (await 关键词分页({ keyword: "编的" }, 1, 20))?.total ?? 0,
    按词: await prisma.customer.count({ where: await 客户筛选条件({ keyword: "编的", pool: "1" }, id) }),
    按号: await prisma.customer.count({ where: await 客户筛选条件({ phone: "13800000001", pool: "1" }, id) }),
    转入序: (await 转入排序ids({}, "in-desc")).length,
    下拉: await 看得到的下拉值("grade"),
  }));
  it("岗位账号一律空或 0", async () => {
    await 造数();
    expect(await 全部数(岗.id)).toEqual({ 客户数: 0, 非公海: 0, 公海: 0, 跟进: 0, 页签: { 公海: 0, 非公海: 0 }, 最近: [], 最近不限定: [], 公海搜: 0, 在手搜: 0, 按词: 0, 按号: 0, 转入序: 0, 下拉: [] });
  });
  const 公海页 = (u: 人, keyword = "") => 以谁的身份(u.id, async () => {
    const r = await 读公海页(u, { keyword }, 1, 20);
    return [r.总数, r.行.length, (r.快捷数 as Record<string, number>).全部 ?? 0, r.属性数.全部, r.库里有];
  });
  it("公海列表页：岗位账号总数、行、各组数都是 0；别人照旧，总开关关着也照旧", async () => {
    await 造数();
    expect(await 公海页(岗)).toEqual([0, 0, 0, 0, false]);
    expect(await 公海页(岗, "编的")).toEqual([0, 0, 0, 0, false]);
    expect((await 公海页(无角色))[0]).toBe(1);
    await 开(false);
    expect((await 公海页(岗))[0]).toBe(1);
  });
  it("对照：没业务角色的普通账号照旧数得到公海；总开关关着，名单里的人也照旧", async () => {
    await 造数();
    const 有公海 = { 公海: 1, 跟进: 1, 公海搜: 1, 按号: 1 };
    expect(await 全部数(无角色.id)).toMatchObject(有公海);
    await 开(false);
    expect(await 全部数(岗.id)).toMatchObject(有公海);
  });
});
