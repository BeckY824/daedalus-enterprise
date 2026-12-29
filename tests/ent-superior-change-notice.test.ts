/**
 * T-1503 第 2 件：换了直属上级，TA 发起、还没批的历史留存划转给现任上级补一条通知（字、链接同申请时那条，同一条申请同一人只一次）。
 * 三个入口：设成员、岗位接任改挂、通讯录同步。退回申请不补（审批人提交时就定了）。时钟由测试注入。
 */
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "老板", email: "a@x", role: "ADMIN", title: "", avatar: null }, 通知坏: false }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/enterprise/notify", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/notify")>();
  return { ...m, notify: async (...a: Parameters<typeof m.notify>) => { if (mocks.通知坏) throw new Error("通知坏了"); return m.notify(...a); } };
});

import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 权限组织 } from "@/lib/enterprise/org";
import { 字典of } from "@/lib/project/nodes";
import { 发起划转, 撤回划转, 通知审核人, 能审 } from "@/lib/enterprise/legacy-transfer";
import { 设成员 } from "@/app/(app)/settings/org-actions";
import { 岗位接任 } from "@/app/(app)/settings/post-handover-actions";
import { 同步通讯录 } from "@/lib/enterprise/org-sync";
import { 换联网, 连接键 } from "@/lib/enterprise-import/adapter";
import { 假网, type 录制 } from "./helpers/ent-fake-net";
import feishuContacts from "./fixtures/ent-feishu-contacts.json";
import { 北京时刻 } from "./helpers/beijing-date";

const 字典 = 字典of(true);
const 订单首 = { phase: "订单", node: 字典.节点们.订单[0] };
const T0 = 北京时刻("2001-06-15 10:00"); // 编造的年份，同 ent-legacy-transfer.test.ts
type 人 = { id: string; name: string; role: string };
let 老板: 人, 旧上: 人, 新上: 人, 销售: 人, 序 = 0;

async function 造人(email: string, name: string, role: string, bizRole: string, managerId: string | null = null): Promise<人> {
  const u = await raw.user.create({ data: { email, name, title: "", role, password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole, managerId } });
  return { id: u.id, name, role };
}
/** 销售发起一条划转，并照入口动作通知当时的审核人；回申请编号 */
async function 发起(谁 = 销售): Promise<string> {
  const c = await raw.customer.create({ data: { name: `留存客户${++序}`, phone: "", salesOwnerId: 谁.id } });
  const p = await raw.project.create({ data: { name: `留存项目${序}`, customerId: c.id, ownerId: 谁.id, creatorId: 谁.id, legacyAt: T0 } });
  const r = await 以谁的身份(谁.id, async () => 发起划转(谁, await 权限组织(), p.id, 订单首, "搬迁时已在这一步", 字典, T0));
  if (!r.ok) throw new Error(r.error);
  await 通知审核人(谁.name, r.项目名, r.通知, r.id);
  return r.id;
}
const 收到 = (u: 人) => raw.entNotice.findMany({ where: { userId: u.id, kind: "划转审核" }, select: { title: true, body: true, link: true, dedupeKey: true }, orderBy: { dedupeKey: "asc" } });
const 上级是 = async (u = 销售) => (await raw.entMember.findUniqueOrThrow({ where: { userId: u.id } })).managerId;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  mocks.通知坏 = false;
  老板 = await 造人("boss@x", "老板", "ADMIN", "director");
  旧上 = await 造人("m1@x", "旧上级", "MANAGER", "sales_mgr", 老板.id);
  新上 = await 造人("m2@x", "新上级", "MANAGER", "sales_mgr", 老板.id);
  销售 = await 造人("s1@x", "销售甲", "SALES", "sales", 旧上.id);
  mocks.user = { ...mocks.user, id: 老板.id, name: 老板.name, role: "ADMIN" };
});
afterEach(() => { 换联网(null); vi.unstubAllEnvs(); 忘掉企业版范围(); });

describe("设成员换上级", () => {
  it("有待批：新上级收到和旧上级一模一样的一条，且批得了", async () => {
    const id = await 发起();
    expect(await 收到(新上)).toEqual([]);
    expect(await 设成员(销售.id, { managerId: 新上.id })).toMatchObject({ ok: true });
    const 新的 = await 收到(新上);
    expect(新的).toHaveLength(1);
    expect(新的).toEqual(await 收到(旧上));
    expect(新的[0].dedupeKey).toBe(`legacy-transfer:${id}`);
    expect(能审((await 权限组织())!, 新上, 销售.id)).toBe(true);
  });
  it("原来没有上级、现在有：补一条", async () => {
    await raw.entMember.update({ where: { userId: 销售.id }, data: { managerId: null } });
    await 发起();
    await 设成员(销售.id, { managerId: 新上.id });
    expect(await 收到(新上)).toHaveLength(1);
  });
  it("同时改角色和上级：照补", async () => {
    await 发起();
    expect(await 设成员(销售.id, { bizRole: "sales,marketing_mgr", managerId: 新上.id }, true)).toMatchObject({ ok: true });
    expect(await 收到(新上)).toHaveLength(1);
  });
  it("没有待批、已撤回、别人的申请：不发", async () => {
    const id = await 发起();
    await 以谁的身份(销售.id, () => 撤回划转(销售, id, T0));
    const 别人 = await 造人("s2@x", "销售乙", "SALES", "sales", 旧上.id);
    await 发起(别人);
    await 设成员(销售.id, { managerId: 新上.id });
    expect(await 收到(新上)).toEqual([]);
  });
  it("申请已经失效（项目换了负责人）：不发", async () => {
    await 发起();
    await raw.project.updateMany({ data: { ownerId: 旧上.id } });
    await 设成员(销售.id, { managerId: 新上.id });
    expect(await 收到(新上)).toEqual([]);
  });
  it("存两次、换走又换回来：每人每条申请只有一条；两条申请各一条", async () => {
    await 发起();
    await 发起();
    for (const 上 of [新上, 新上, 旧上, 新上]) expect(await 设成员(销售.id, { managerId: 上.id })).toMatchObject({ ok: true });
    expect(await 收到(新上)).toHaveLength(2);
    expect(await 收到(旧上)).toHaveLength(2);
  });
  it("两人同时改：最后存成的那位上级一定收到", async () => {
    const 三 = await 造人("m3@x", "上级丙", "MANAGER", "sales_mgr", 老板.id);
    await 发起();
    await Promise.all([设成员(销售.id, { managerId: 新上.id }), 设成员(销售.id, { managerId: 三.id })]);
    const 现 = await 上级是();
    expect(await 收到(现 === 三.id ? 三 : 新上)).toHaveLength(1);
  });
  it("通知发不出去：上级照样存成；再存一次能补上", async () => {
    await 发起();
    mocks.通知坏 = true;
    expect(await 设成员(销售.id, { managerId: 新上.id })).toMatchObject({ ok: true });
    expect(await 上级是()).toBe(新上.id);
    mocks.通知坏 = false;
    await 设成员(销售.id, { managerId: 新上.id });
    expect(await 收到(新上)).toHaveLength(1);
  });
  it("没存成的不发：新上级已停用、只读管理员来改", async () => {
    await 发起();
    await raw.user.update({ where: { id: 新上.id }, data: { active: false } });
    expect((await 设成员(销售.id, { managerId: 新上.id })).ok).toBe(false);
    await raw.user.update({ where: { id: 新上.id }, data: { active: true } });
    const 只读 = await 造人("ro@x", "只读", "ADMIN", "admin");
    mocks.user = { ...mocks.user, id: 只读.id };
    expect((await 设成员(销售.id, { managerId: 新上.id })).ok).toBe(false);
    expect(await 上级是()).toBe(旧上.id);
    expect(await 收到(新上)).toEqual([]);
  });
});

describe("另外两个入口", () => {
  it("岗位接任改挂下属：接任者收到；不改挂的不发", async () => {
    await 发起();
    expect(await 岗位接任(旧上.id, 新上.id, false)).toMatchObject({ ok: true });
    expect(await 收到(新上)).toEqual([]);
    expect(await 岗位接任(旧上.id, 新上.id, true)).toMatchObject({ ok: true });
    expect(await 上级是()).toBe(新上.id);
    expect(await 收到(新上)).toHaveLength(1);
  });
  it("通讯录同步换了上级：新上级收到；再同步一次不重复", async () => {
    // 录好的飞书通讯录里，张三的直属上级是李组长（lead@example.com）
    const 组长 = await 造人("lead@example.com", "李组长", "MANAGER", "sales_mgr", 老板.id);
    const 张三 = await 造人("zs@example.com", "张三", "SALES", "sales", 旧上.id);
    await 发起(张三);
    await setSetting(连接键("feishu"), { appId: "cli_fake", appSecret: "fake-secret" });
    换联网(假网(feishuContacts as unknown as 录制).网);
    expect((await 同步通讯录("feishu")).结果).toBe("成功");
    expect(await 上级是(张三)).toBe(组长.id);
    expect(await 收到(组长)).toHaveLength(1);
    await 同步通讯录("feishu");
    expect(await 收到(组长)).toHaveLength(1);
  });
});
