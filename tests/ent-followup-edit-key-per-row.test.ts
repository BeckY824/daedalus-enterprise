/**
 * T-1455：项目页沟通记录的「修改」「删除」按条给，和服务端同一套判断（那条沟通自己记在哪位客户、我看不看得到、是不是只读）。
 * 编造数据、固定时钟。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-t1455-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ 有: true, user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); },
}));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => (登录.有 ? 登录.user : null), requireUser: async () => { if (!登录.有) throw new Error("REDIRECT:/login"); return 登录.user; } }));
// 真的写拦认 cookie；这里没有请求，照登录人身上的 视图由 判（真票那条路在 ent-view-as.test.ts）
vi.mock("@/lib/enterprise/view-as", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/view-as")>();
  return { ...m, 视图写拦: async () => { if ((登录.user as { 视图由?: unknown }).视图由) throw new m.视图只读错误(); } };
});
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ log: [{ emit: "event", level: "query" }], datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});


import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 改项目沟通, 删项目沟通 } from "@/app/(app)/projects/actions";
import { 改删不了的沟通们 } from "@/lib/enterprise/follow-perm";
import { 权限组织 } from "@/lib/enterprise/org";
import { 字典of } from "@/lib/project-core/stage-dict";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";

const 此刻 = new Date(1_700_000_000_000); // 注入的固定时钟
const 老板 = "t1455_boss", 客主 = "t1455_in", 我 = "t1455_mgr", 销 = "t1455_sales";
const 以 = <T,>(id: string, f: () => Promise<T>) => {
  登录.user = { ...登录.user, id, name: id, email: `${id}@x.com`, role: id === 老板 ? "ADMIN" : "SALES" };
  return 以谁的身份(id, f);
};
const 节点 = 字典of(true).节点们.商机[0];
let 别人客 = "", 我的客 = "", 我的客2 = "", 我项 = "", 借项 = "", 客主项 = "", 销项 = "";
let 本客记 = "", 别客记 = "", 另客记 = "", 借项记 = "", 客主记 = "", 销记 = "";
const 原目录 = process.env.CRM_DATA_DIR;
let 查数 = 0;
// 查询事件是异步送到的，但按先后送：发一条记号查询、等它的事件到了，前面的就都数上了
const 记号 = "t1455_查数记号";
let 记号到了 = () => {};
const 数齐 = async () => {
  const 到 = new Promise<void>((r) => { 记号到了 = r; });
  await raw.$queryRawUnsafe(`SELECT '${记号}'`);
  await 到;
};

const 记 = async (customerId: string, ownerId: string, projectId: string) => {
  const f = await raw.followUp.create({ data: { customerId, ownerId, type: "PHONE", title: "", content: "原来的内容", occurredAt: 此刻, createdAt: 此刻, status: "已完成" } });
  await raw.followUpProject.create({ data: { followUpId: f.id, projectId, node: 节点 } });
  return f.id;
};
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 此刻 });
  (raw as unknown as { $on: (e: "query", f: (x: { query: string }) => void) => void }).$on("query", (x) => { if (x.query.includes(记号)) 记号到了(); else 查数++; });
  process.env.CRM_ENTERPRISE = "1";
  process.env.CRM_DATA_DIR = path.join(临时.dir, "data");
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "ProjectMember", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUpProject", "FollowUp", "Contact", "EntMember"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const id of [老板, 客主, 我, 销]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: id === 老板 ? "ADMIN" : "SALES" } });
  await raw.entMember.createMany({ data: [
    { userId: 老板, bizRole: "director" }, { userId: 客主, bizRole: "sales_mgr", line: "内贸" },
    { userId: 我, bizRole: "sales_mgr", line: "外贸" }, { userId: 销, bizRole: "sales", line: "外贸", managerId: 客主 },
  ] });
  const 建客 = async (name: string, salesOwnerId: string) => (await raw.customer.create({ data: { name, phone: "", salesOwnerId } })).id;
  别人客 = await 建客("编造公司-别人的", 客主); 我的客 = await 建客("编造公司-我的", 我); 我的客2 = await 建客("编造公司-我的另一家", 我);
  const 建项 = async (name: string, ownerId: string, customerId: string) => (await raw.project.create({ data: { name, customerId, ownerId, creatorId: ownerId, phase: "商机", node: 节点, bizLine: "外贸" } })).id;
  我项 = await 建项("编造项目-我的", 我, 我的客); 借项 = await 建项("编造项目-别人客户下", 我, 别人客);
  客主项 = await 建项("编造项目-别人负责", 销, 别人客); 销项 = await 建项("编造项目-销售的", 销, 别人客);
  await raw.projectMember.create({ data: { projectId: 客主项, userId: 客主, inviteStatus: "JOINED" } });
  本客记 = await 记(我的客, 销, 我项); 别客记 = await 记(别人客, 客主, 我项); 另客记 = await 记(我的客2, 销, 我项);
  借项记 = await 记(别人客, 客主, 借项); 客主记 = await 记(别人客, 销, 客主项); 销记 = await 记(别人客, 销, 销项);
  await setSetting("enterprise.pool_by_line.on", true);
  await setSetting("enterprise.rule.org_scope", true);
  invalidateSettingsCache(); 忘掉企业版范围();
});
beforeEach(() => { process.env.CRM_ENTERPRISE = "1"; 登录.有 = true; 忘掉企业版范围(); });
afterAll(async () => {
  vi.useRealTimers(); await raw.$disconnect();
  if (原目录 === undefined) delete process.env.CRM_DATA_DIR; else process.env.CRM_DATA_DIR = 原目录;
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

/** 页面上这条摆不摆「修改」「删除」（同 ProjectDetail：整页给了、这条没被挡） */
async function 摆(谁: string, 项目: string, f: string) {
  const r = await 以(谁, () => 读项目详情(登录.user as never, 项目));
  if (r.种 !== "有") throw new Error("该看得到");
  const p = r.props.p;
  const 条 = p!.followUps.find((x) => x.id === f)!;
  expect(条).toBeTruthy();
  return { 改: !!p!.可改沟通 && !条.改不了, 删: !!p!.可删沟通 && !条.删不了 };
}
const 改 = (谁: string, 项目: string, f: string) => 以(谁, () => 改项目沟通(项目, f, { type: "PHONE", content: "改后的内容，约了下次看样", occurredAt: 此刻.toISOString() }));
const 删 = (谁: string, 项目: string, f: string) => 以(谁, () => 删项目沟通(项目, f));

describe("项目页沟通的「修改」「删除」按条给，和服务端一致", () => {
  it("项目负责人是销售管理、沟通记在看得到的客户上（本项目客户、另一位自己的客户）：摆、存得上、删得掉", async () => {
    for (const f of [本客记, 另客记]) {
      expect(await 摆(我, 我项, f)).toEqual({ 改: true, 删: true });
      expect(await 改(我, 我项, f)).toMatchObject({ ok: true });
    }
    expect(await 删(我, 我项, 另客记)).toMatchObject({ ok: true });
  });
  it("沟通记在别人的、我看不到的客户上（别的客户带进本项目 / 本项目客户归别人）：不摆，服务端也拒", async () => {
    for (const [项目, f] of [[我项, 别客记], [借项, 借项记]]) {
      expect(await 摆(我, 项目, f)).toEqual({ 改: false, 删: false });
      expect(await 改(我, 项目, f)).toMatchObject({ ok: false });
      expect(await 删(我, 项目, f)).toMatchObject({ ok: false });
    }
  });
  it("客户负责人是管理、沟通挂别人的项目：摆，服务端也放", async () => {
    expect(await 摆(客主, 客主项, 客主记)).toEqual({ 改: true, 删: true });
    expect(await 改(客主, 客主项, 客主记)).toMatchObject({ ok: true });
  });
  it("普通销售本人 30 分钟内记的：照旧给「本人可改到」，存得上", async () => {
    const r = await 以(销, () => 读项目详情(登录.user as never, 销项));
  if (r.种 !== "有") throw new Error("该看得到");
  const p = r.props.p;
    expect(p!.可改沟通).toBeFalsy();
    const 条 = p!.followUps.find((x) => x.id === 销记)!;
    expect(条.本人可改到).toBeTruthy();
    expect(await 改(销, 销项, 销记)).toMatchObject({ ok: true });
  });
  it("查库次数不随条数涨（1 条和 20 条一样）", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 20; i++) ids.push(await 记([我的客, 我的客2, 别人客][i % 3], 销, 我项));
    const 数 = (们: string[]) => 以(我, async () => {
      const org = await 权限组织();
      await 改删不了的沟通们({ id: 我, role: "SALES" }, 们, 我, org); // 先热一下限定缓存
      await 数齐();
      查数 = 0;
      const 挡 = await 改删不了的沟通们({ id: 我, role: "SALES" }, 们, 我, org);
      await 数齐();
      return { 次: 查数, 挡 };
    });
    const 一 = await 数(ids.slice(0, 1)), 全 = await 数(ids);
    expect(一.次).toBeGreaterThan(0);
    expect(全.次).toBe(一.次);
    expect(全.挡.size).toBe(6);
  });
});

describe("看不到客户被拒时说清原因（T-1466）", () => {
  const 话 = "你看不到这位客户，改不了这条沟通";
  const 客户页改 = async (谁: string, f: string) => {
    const { saveFollowUp } = await import("@/app/(app)/customers/[id]/actions");
    return 以(谁, () => saveFollowUp({ id: f, customerId: 别人客, type: "PHONE", title: "", content: "改后的内容，约了下次看样", status: "已完成", occurredAt: 此刻.toISOString() } as never));
  };
  const 卡片改 = async (谁: string, id: string) => {
    const { 真能改内容 } = await import("@/packs/feishu/lib/feishu-card-perm");
    const f = await raw.followUp.findUniqueOrThrow({ where: { id } });
    return 以(谁, () => 真能改内容(登录.user as never, f, 此刻));
  };
  /** 我自己名下、但不走本人限时改的一条（提醒） */
  const 我的提醒 = async () => {
    const id = await 记(别人客, 我, 借项);
    await raw.followUp.update({ where: { id }, data: { type: "REMIND" } });
    return id;
  };
  it("项目页：别人记的、自己记的提醒都说看不到客户", async () => {
    for (const f of [借项记, await 我的提醒()]) expect(await 改(我, 借项, f)).toEqual({ ok: false, error: 话 });
  });
  it("客户页保存：同一句", async () => {
    for (const f of [借项记, await 我的提醒()]) expect(await 客户页改(我, f)).toEqual({ ok: false, error: 话 });
  });
  it("飞书卡按勾选更新：同一句", async () => {
    for (const f of [借项记, await 我的提醒()]) expect(await 卡片改(我, f)).toBe(话);
  });
  it("自己 30 分钟内记的照旧能改；本来就改不了的人原话不变", async () => {
    const 我记 = await 记(别人客, 我, 借项);
    expect(await 卡片改(我, 我记)).toBeNull();
    expect(await 改(我, 借项, 我记)).toMatchObject({ ok: true });
    expect(await 卡片改(销, 客主记)).not.toBe(话);
    expect(await 客户页改(销, 借项记)).toMatchObject({ ok: false, error: expect.not.stringContaining("看不到") });
  });
});
