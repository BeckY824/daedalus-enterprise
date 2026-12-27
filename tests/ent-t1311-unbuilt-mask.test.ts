/** T-1311：「重复咨询待补建」一栏的渠道打码；只有主渠道的来源在待补建里存上渠道编号 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
process.env.CRM_CROSS_REQ_CACHE = "0";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-t1311-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } }));
const 开能力 = vi.hoisted(() => new Set<string>());
const 业务 = vi.hoisted(() => ({ projectMode: true }));
vi.mock("@/lib/capability", async (原) => {
  const m = await 原<typeof import("@/lib/capability")>();
  return { ...m, 能力: (k: string) => 开能力.has(k) || m.能力(k as never), 新功能开着: (k: string) => 开能力.has(k) || m.新功能开着(k) };
});
vi.mock("@/lib/llm", async (原) => ({ ...(await 原<object>()), llmEnabled: async () => true, listModelOptions: async () => [] }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); } }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), ...业务 }) };
});
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 登录.user, 岗位登录人: async () => null, getCurrentUser: async () => 登录.user }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { invalidateSettingsCache } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { applyProposal } from "@/app/(app)/dashboard/apply";
import { 读待补建栏, 补建待补建记录 } from "@/lib/enterprise/repeat-unbuilt";
import { 忘掉兼教练号码缓存 } from "@/lib/enterprise/coach-union-phone";

const 人 = { 总管: "cm_boss", 市管: "cm_mkt", 主管: "cm_lead", 停用销售: "cm_s", 接手: "cm_s2" } as const;
type 谁 = keyof typeof 人;
const 以 = <T,>(r: 谁, f: () => Promise<T>) => { 登录.user = { ...登录.user, id: 人[r], name: r, role: "SALES" }; 忘掉兼教练号码缓存(); return 以谁的身份(人[r], f); };

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1"; delete process.env.DESKTOP_LOCAL;
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Project", "Setting", "Customer", "Channel", "EntChannelMain", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const [名, id] of Object.entries(人)) await raw.user.create({ data: { id, email: `${id}@x.com`, name: 名, password: "x", role: "SALES", active: id !== 人.停用销售 } });
  await raw.entMember.createMany({ data: [
    { userId: 人.总管, bizRole: "director" }, { userId: 人.市管, bizRole: "marketing_mgr" }, { userId: 人.主管, bizRole: "coach,sales,sales_mgr" },
    { userId: 人.停用销售, bizRole: "sales", managerId: 人.主管 }, { userId: 人.接手, bizRole: "sales" },
  ] });
  await raw.setting.create({ data: { key: 规则.按组织看客户.key, value: "true" } });
  invalidateSettingsCache(); 忘掉企业版范围();
}, 60_000);
afterAll(async () => { delete process.env.CRM_ENTERPRISE; 忘掉企业版范围(); await raw.$disconnect(); fs.rmSync(临时.dir, { recursive: true, force: true }); });

const 卡 = (name: string, phone: string, source: string) => ({ kind: "add_lead", name, contact: "张编造", phone, source, remark: "编造原文", reason: "编造的理由", status: "待跟进", customerId: "", customerName: "", id: name, 分配方式: 4, 业务线: "内贸", 节点: "潜客培育" }) as never;
/** 停用销售名下一位带号客户 + 在推项目 */
const 撞同事 = async (号: string) => {
  const id = `c_${号}`;
  await raw.customer.create({ data: { id, name: `编造客户${号}`, phone: 号, salesOwnerId: 人.停用销售 } });
  await raw.project.create({ data: { id: `p_${号}`, customerId: id, name: `编造项目${号}`, ownerId: 人.停用销售, creatorId: 人.停用销售 } });
  await raw.contact.create({ data: { customerId: id, name: "编造联系人", phone: 号 } });
  return id;
};
const 主渠道 = (name: string) => raw.entChannelMain.create({ data: { name, ownerId: 人.接手, attr: "线下" } });
const 记录 = async (id: string) => {
  const 行 = await raw.entDupeHit.findFirstOrThrow({ where: { customerId: id, unbuilt: { not: null } }, select: { id: true, unbuilt: true } });
  return { 行id: 行.id, r: JSON.parse(行.unbuilt!) as { 渠道: { id: string | null; 名: string } } };
};
const 栏里 = async (r: 谁, 号: string) => {
  const c = await raw.customer.findUniqueOrThrow({ where: { id: `c_${号}` }, select: { id: true } });
  const { 行id } = await 记录(c.id);
  return (await 以(r, () => 读待补建栏({ id: 人[r], role: "SALES" }))).管?.find((x) => x.键 === `${行id}:0`)?.渠道;
};
const 补建 = async (id: string) => {
  const { 行id } = await 记录(id);
  const r = await 以("总管", () => 补建待补建记录({ id: 人.总管, name: "总管", role: "SALES" } as never, `${行id}:0`, 人.接手));
  expect((r as { error?: string }).error).toBeUndefined();
  expect((r as { ok: boolean }).ok).toBe(true);
  return raw.project.findFirstOrThrow({ where: { customerId: id, ownerId: 人.接手 }, select: { channelId: true } });
};

describe("待补建一栏的渠道（T-1311）", () => {
  it("兼教练的销售管理看直属停用销售的：打码；总管理看全号", async () => {
    const m = await 主渠道("13955551111");
    await raw.channel.create({ data: { name: "13955551111|官网", platform: "13955551111", mainId: m.id, attr: "线下", channelOwnerId: 人.接手 } });
    const id = await 撞同事("13900000061");
    await 以("市管", () => applyProposal(卡("编造新甲", "13900000061", "13955551111|官网")));
    expect((await 记录(id)).r.渠道.名).toBe("13955551111|官网");
    expect(await 栏里("主管", "13900000061")).toBe("139****1111|官网");
    expect(await 栏里("总管", "13900000061")).toBe("13955551111|官网");
  });
  it("只有主渠道、直属销售停用：记下渠道编号，补建后线索带着渠道", async () => {
    await 主渠道("13977772222");
    const id = await 撞同事("13900000062");
    await 以("市管", () => applyProposal(卡("编造新乙", "13900000062", "13977772222")));
    const ch = await raw.channel.findUnique({ where: { name: "13977772222" } });
    expect((await 记录(id)).r.渠道).toEqual({ id: ch?.id ?? "没建出渠道", 名: "13977772222" });
    expect(await 栏里("主管", "13900000062")).toBe("139****2222");
    expect((await 补建(id)).channelId).toBe(ch!.id);
  });
  it("旧记录没有渠道编号：照旧能补建", async () => {
    await 主渠道("编造老渠道");
    const id = await 撞同事("13900000063");
    await 以("市管", () => applyProposal(卡("编造新丙", "13900000063", "编造老渠道")));
    const { 行id, r } = await 记录(id);
    await raw.entDupeHit.update({ where: { id: 行id }, data: { unbuilt: JSON.stringify({ ...r, 渠道: { id: null, 名: "编造老渠道" } }) } });
    expect((await 补建(id)).channelId).toBeNull();
  });
});
