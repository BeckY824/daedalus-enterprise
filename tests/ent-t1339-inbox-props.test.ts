/**
 * T-1339：收件页交给浏览器的行不能带不可枚举字段（记客户 挂的认人编号要在打完码后丢掉），打码照旧。
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from "vitest";
process.env.CRM_CROSS_REQ_CACHE = "0";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-t1339-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } }));
vi.mock("@/lib/capability", async (原) => {
  const m = await 原<typeof import("@/lib/capability")>();
  const 开 = (k: string) => k === m.能力表.飞书入站;
  return { ...m, 能力: (k: string) => 开(k) || m.能力(k as never), 新功能开着: (k: string) => 开(k) || m.新功能开着(k) };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 登录.user, getCurrentUser: async () => 登录.user }));
// 写入本身别处测过；这里只看写完带回的那一行
vi.mock("@/packs/feishu/lib/feishu-page-flow", async (原) => ({ ...(await 原<object>()), 页上挑客户写入: async () => ({ ok: true, message: "已记下" }) }));
vi.mock("@/packs/feishu/lib/feishu-contact-pick", async (原) => ({ ...(await 原<object>()), 页上记进程: async () => ({ ok: true, message: "已记下" }) }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { invalidateSettingsCache } from "@/lib/settings";
import { 字段权限key } from "@/lib/enterprise/field-perm";
import FeishuInboxPage from "@/app/(app)/feishu-inbox/page";
import { 处理飞书入站, 挑客户写入飞书入站, 飞书入站记进程 } from "@/packs/feishu/ui/feishu-inbox/actions";
import type { 入站行 } from "@/packs/feishu/lib/feishu-inbox";

const 人 = { 教练: "ib_coach", 甲: "ib_a", 空: "ib_none" } as const;
type 谁 = keyof typeof 人;
const 以 = <T,>(r: 谁, f: () => Promise<T>) => { 登录.user = { ...登录.user, id: 人[r], name: r, role: "SALES" }; return 以谁的身份(人[r], f); };
const 原名 = { 客: "探客甲13900001111", 项: "探项甲13900002222", 素: "素客丙" };
const 码名 = { 客: "探客甲139****1111", 项: "探项甲139****2222", 素: "素客丙" };
let 客: string, 项: string, 素: string;

const 读页 = async (r: 谁) => ((await 以(r, () => FeishuInboxPage())) as { props: { 行们: 入站行[] } }).props.行们;
/** 整份里每个普通对象的自有属性都可枚举 */
function 暗键(v: unknown, 路 = "行"): string[] {
  if (!v || typeof v !== "object") return [];
  const 出 = Array.isArray(v) ? [] : Object.getOwnPropertyNames(v).filter((k) => !Object.prototype.propertyIsEnumerable.call(v, k)).map((k) => `${路}.${k}`);
  return [...出, ...Object.entries(v).flatMap(([k, x]) => 暗键(x, `${路}.${k}`))];
}
const 名们 = (行: 入站行) => ({ 客: 行.客户?.name, 项: 行.项目?.name, 素: 行.候选.find((c) => c.id === 素)?.name });
const 查 = (行们: (入站行 | null | undefined)[], 应: typeof 原名) => {
  expect(行们.length).toBeGreaterThan(0);
  expect(暗键(行们)).toEqual([]);
  for (const 行 of 行们) {
    expect(名们(行!)).toEqual(应);
    expect(行!.候选.find((c) => c.id === 客)?.name).toBe(应.客);
  }
};

let 序 = 0;
const 造行 = (r: 谁) => raw.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `t1339-${++序}`, senderExternalId: `ou_${人[r]}`, status: "draft", customerId: 客, projectId: 项, draftJson: JSON.stringify({ 文: "聊了排期", 候选: [客, 素] }), rawContent: "{}" } });

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1"; delete process.env.DESKTOP_LOCAL;
  for (const t of ["InboundCommunicationIngest", "EntMember", "EntDept", "FollowUpProject", "Project", "Setting", "FollowUp", "Contact", "Lead", "CustomerPool", "CustomerClaim", "CustomerCreator"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`).catch(() => {});
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const [名, id] of Object.entries(人)) await raw.user.create({ data: { id, email: `${id}@x.com`, name: 名, password: "x", role: "SALES", feishuOpenId: `ou_${id}` } });
  await raw.entMember.createMany({ data: [{ userId: 人.教练, bizRole: "coach" }, { userId: 人.甲, bizRole: "sales" }, { userId: 人.空, bizRole: "sales" }] });
  客 = (await raw.customer.create({ data: { name: 原名.客, phone: "", salesOwnerId: 人.甲 } })).id;
  素 = (await raw.customer.create({ data: { name: 原名.素, phone: "", salesOwnerId: 人.甲 } })).id;
  项 = (await raw.project.create({ data: { name: 原名.项, customerId: 客, ownerId: 人.甲, creatorId: 人.甲, phase: "线索", node: "线索验证" } })).id;
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  invalidateSettingsCache(); 忘掉企业版范围();
}, 60_000);
beforeEach(async () => { await raw.inboundCommunicationIngest.deleteMany({}); });
afterAll(async () => { delete process.env.CRM_ENTERPRISE; 忘掉企业版范围(); await raw.$disconnect(); fs.rmSync(临时.dir, { recursive: true, force: true }); });

const 存 = async (key: string, value: string) => { await raw.setting.upsert({ where: { key }, update: { value }, create: { key, value } }); invalidateSettingsCache(); 忘掉企业版范围(); };

describe("收件页交给浏览器的行", () => {
  it("有打码过的行：没有不可枚举字段", async () => {
    await 造行("教练");
    expect(暗键(await 读页("教练"))).toEqual([]);
  });
  it("教练看：名字仍打码", async () => {
    await 造行("教练");
    查(await 读页("教练"), 码名);
  });
  it("本人看：原样", async () => {
    await 造行("甲");
    查(await 读页("甲"), 原名);
  });
  // 纯教练只读、点不了这两个钮：打码的那份用「电话设成藏」的销售
  it.each([["原样", false, 原名], ["打码", true, 码名]] as const)("点「记下」带回的那一行、点「不记」后刷新的那几行：%s", async (_, 藏, 应) => {
    const r = "甲" as const;
    await 存(规则.字段权限.key, String(藏));
    await 存(字段权限key, JSON.stringify(藏 ? { 电话: { sales: "藏" } } : {}));
    const [一, 二, 三] = [await 造行(r), await 造行(r), await 造行(r)];
    const 写 = await 以(r, () => 挑客户写入飞书入站(一.id, 客, 项, "某联系人", true));
    expect(写).toMatchObject({ ok: true });
    查([(写 as { 行?: 入站行 }).行], 应);
    const 进 = await 以(r, () => 飞书入站记进程(二.id, 客, 项, true));
    expect(进).toMatchObject({ ok: true });
    查([(进 as { 行?: 入站行 }).行], 应);
    expect(await 以(r, () => 处理飞书入站(三.id, "忽略"))).toEqual({ ok: true });
    const 剩 = await 读页(r);
    expect(剩.map((x) => x.id)).not.toContain(三.id);
    查(剩, 应);
  });
  it("一行都没有：空页照旧", async () => {
    expect(await 读页("空")).toEqual([]);
  });
});
