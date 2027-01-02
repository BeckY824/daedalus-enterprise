/**
 * T-0806：客户归别人、不在公海，我只负责它下面的一个项目（只负责项目的人，看不到客户）。
 * 在项目页记得上沟通，给自己记的这条传、看、删自己的附件也要行，和记沟通用同一份判定（核沟通项目）；别人写的沟通、附件和客户资料照旧不给。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-t0806-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ 有: true, user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } }));
const 重算 = vi.hoisted(() => ({ 客户: [] as unknown[] }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); },
}));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/lib/enterprise/tri-state-db", async (原) => ({ ...(await 原<object>()), 存沟通后重算三态: async (c: unknown) => { 重算.客户.push(c); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => (登录.有 ? 登录.user : null), requireUser: async () => 登录.user }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw, prisma } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 核沟通项目 } from "@/lib/biz-core/follow-needs-project";
import { GET as 列, POST as 传 } from "@/app/api/attachments/route";
import { GET as 取, DELETE as 删 } from "@/app/api/attachments/[id]/route";
import { 附件文件 } from "@/lib/biz-core/attachments";
import { 字典of } from "@/lib/project-core/stage-dict";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";

const 此刻 = new Date(1_700_000_000_000); // 注入的固定时钟
const 老板 = "t0806_boss", 客主 = "t0806_in", 我 = "t0806_out", 组员 = "t0806_mem", 旁人 = "t0806_x";
const 以 = <T,>(id: string, f: () => Promise<T>) => {
  登录.user = { ...登录.user, id, name: id, email: `${id}@x.com`, role: id === 老板 ? "ADMIN" : "SALES" };
  return 以谁的身份(id, f);
};
const 节点 = 字典of(true).节点们.商机[0];
let 客 = "", 项 = "", 别项 = "", 我记 = "", 客主记 = "", 组员记 = "", 别项记 = "", 旁图 = "", 客主图 = "";
const 原目录 = process.env.CRM_DATA_DIR;

const 记 = async (ownerId: string, content: string, projectId: string, x: object = {}) => {
  const f = await raw.followUp.create({ data: { customerId: 客, ownerId, type: "PHONE", title: "跟进", content, occurredAt: 此刻, ...x } });
  await raw.followUpProject.create({ data: { followUpId: f.id, projectId, node: 节点 } });
  return f.id;
};
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 此刻 });
  process.env.CRM_ENTERPRISE = "1";
  process.env.CRM_DATA_DIR = path.join(临时.dir, "data");
  delete process.env.DESKTOP_LOCAL;
  fs.mkdirSync(path.dirname(附件文件("cabc12345678")), { recursive: true });
  for (const t of ["ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "ProjectMember", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const id of [老板, 客主, 我, 组员, 旁人]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: id === 老板 ? "ADMIN" : "SALES" } });
  await raw.entMember.createMany({ data: [
    { userId: 老板, bizRole: "director" }, { userId: 客主, bizRole: "sales", line: "内贸" },
    { userId: 我, bizRole: "sales", line: "外贸" }, { userId: 组员, bizRole: "sales", line: "外贸" }, { userId: 旁人, bizRole: "sales", line: "外贸" },
  ] });
  客 = (await raw.customer.create({ data: { name: "探-同事的客户", bizLine: "内贸", phone: "13000000101", salesOwnerId: 客主 } })).id;
  const 建项 = async (name: string, ownerId: string, bizLine: string) => (await raw.project.create({ data: { name, customerId: 客, ownerId, creatorId: ownerId, phase: "商机", node: 节点, bizLine } })).id;
  项 = await 建项("探-我的项目", 我, "外贸"); 别项 = await 建项("探-客户负责人的项目", 客主, "内贸");
  await raw.projectMember.create({ data: { projectId: 项, userId: 组员, inviteStatus: "JOINED" } });
  我记 = await 记(我, "我写的", 项); 客主记 = await 记(客主, "客主写的", 项); 组员记 = await 记(组员, "组员写的", 项); 别项记 = await 记(我, "我写在别人项目上的", 别项);
  const 存 = async (followUpId: string, name: string) => { const a = await raw.attachment.create({ data: { userId: 客主, name, mime: "image/png", size: 10, sha256: "ab12", followUpId } as never }); fs.writeFileSync(附件文件(a.id), "0123456789"); return a.id; };
  旁图 = await 存(我记, "别人的图CCC.png"); 客主图 = await 存(客主记, "客主的图CCC.png");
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

const 发 = async (id: string, q: string, 类型 = "image/png", 名 = "我的图.png") => {
  const r = await 以(id, () => 传(new Request(`http://x/api/attachments?${q}&name=${encodeURIComponent(名)}`, { method: "POST", body: "0123456789", headers: { "content-type": 类型 } })));
  const j = (await r.json()) as { error?: string; 附件?: { id: string } };
  // 库默认时刻是真钟，对到注入的钟上
  if (j.附件) await raw.attachment.update({ where: { id: j.附件.id }, data: { createdAt: 此刻 } });
  return { status: r.status, j };
};
const 参 = (图: string) => ({ params: Promise.resolve({ id: 图 }) });
const 开 = async (id: string, 图: string) => (await 以(id, () => 取(new Request(`http://x/api/attachments/${图}`), 参(图)))).status;
const 删掉 = async (id: string, 图: string) => (await 以(id, () => 删(new Request("http://x", { method: "DELETE" }), 参(图)))).status;
const 列名 = async (id: string, f: string) => { const r = await 以(id, () => 列(new Request(`http://x/api/attachments?followUpId=${f}`))); return { status: r.status, 名: ((await r.json()) as { 附件?: { name: string }[] }).附件?.map((a) => a.name) }; };
/** 临时改一格，做完还原 */
const 改着 = async (改: () => Promise<unknown>, 做: () => Promise<void>, 还: () => Promise<unknown>) => {
  await 改(); 忘掉企业版范围();
  try { await 做(); } finally { await 还(); 忘掉企业版范围(); }
};

describe("项目负责人，看不到客户", () => {
  let 图 = "";
  it("前提：客户看不到，项目页打得开、记得上沟通、附件框在", async () => {
    expect(await 以(我, () => prisma.customer.findFirst({ where: { id: 客 } }))).toBeNull();
    expect(await 以(我, () => 核沟通项目(登录.user as never, 客, 项))).toBeNull();
    const r = await 以(我, () => 读项目详情(登录.user as never, 项));
    if (r.种 !== "有") throw new Error("该看得到");
    expect(r.props.p.followUps.find((f) => f.id === 我记)).toHaveProperty("附件");
  });
  it("给自己记的沟通传图、录音：传得上、打得开，只列自己传的，三态照样重算", async () => {
    重算.客户 = [];
    const a = await 发(我, `followUpId=${我记}`), b = await 发(我, `followUpId=${我记}`, "audio/mpeg", "录音.mp3");
    expect([a.status, b.status], JSON.stringify([a.j, b.j])).toEqual([200, 200]);
    expect(重算.客户).toEqual([客, 客]);
    图 = a.j.附件!.id;
    expect(await 开(我, 图)).toBe(200);
    const 列的 = await 列名(我, 我记);
    expect(列的.status).toBe(200);
    expect([...列的.名!].sort()).toEqual(["录音.mp3", "我的图.png"].sort());
  });
  it("自己刚传的删得掉，过了 30 分钟不行", async () => {
    const 新 = (await 发(我, `followUpId=${我记}`)).j.附件!.id;
    vi.setSystemTime(此刻.getTime() + 31 * 60_000);
    try { expect(await 删掉(我, 新)).toBe(403); } finally { vi.setSystemTime(此刻); }
    重算.客户 = [];
    expect(await 删掉(我, 新)).toBe(200);
    expect(重算.客户).toEqual([客]);
  });
  it("自己项目的方案照旧传得上", async () => {
    expect((await 发(我, `projectId=${项}&tag=方案`, "application/pdf", "方案.pdf")).status).toBe(200);
  });
  it("别人写的沟通：传不上、列不出、打不开、删不掉；自己沟通上别人传的也打不开、删不掉", async () => {
    expect((await 发(我, `followUpId=${客主记}`)).status).toBe(404);
    expect((await 列名(我, 客主记)).status).toBe(404);
    for (const x of [旁图, 客主图]) { expect(await 开(我, x)).toBe(404); expect(await 删掉(我, x)).toBe(404); }
  });
  it("换沟通编号、换项目编号：我记在别人项目上的、没有的编号、别人的项目都不行", async () => {
    expect((await 发(我, `followUpId=${别项记}`)).status).toBe(404);
    expect((await 列名(我, 别项记)).status).toBe(404);
    expect((await 发(我, "followUpId=cnotexist0001")).status).toBe(404);
    expect((await 发(我, `projectId=${别项}&tag=方案`)).status).not.toBe(200);
    expect((await 发(旁人, `followUpId=${我记}`)).status).toBe(404);
    expect(await 开(旁人, 图)).toBe(404);
  });
  const 都不行 = async () => {
    expect((await 发(我, `followUpId=${我记}`)).status).not.toBe(200);
    expect(await 开(我, 图)).not.toBe(200);
    expect(await 删掉(我, 图)).not.toBe(200);
  };
  it("项目已进公海（本线、别线都算）：传、看、删都不行", async () => {
    for (const bizLine of ["外贸", "内贸"]) await 改着(() => raw.project.update({ where: { id: 项 }, data: { pooledAt: 此刻, bizLine } }), 都不行, () => raw.project.update({ where: { id: 项 }, data: { pooledAt: null, bizLine: "外贸" } }));
  });
  it("项目已转走：原负责人传、看、删都不行", async () => {
    await 改着(() => raw.project.update({ where: { id: 项 }, data: { ownerId: 旁人 } }), async () => {
      await 都不行();
      expect((await 发(旁人, `followUpId=${我记}`)).status).toBe(404); // 接手的人也不能往别人写的那条上传
    }, () => raw.project.update({ where: { id: 项 }, data: { ownerId: 我 } }));
  });
  it("项目已删、沟通已删：不行", async () => {
    await 改着(() => raw.project.update({ where: { id: 项 }, data: { deletedAt: 此刻 } }), 都不行, () => raw.project.update({ where: { id: 项 }, data: { deletedAt: null } }));
    await 改着(() => raw.followUp.update({ where: { id: 我记 }, data: { deletedAt: 此刻 } }), 都不行, () => raw.followUp.update({ where: { id: 我记 }, data: { deletedAt: null } }));
  });
  it("项目已结束：记不了沟通，也传不上；以前传的还看得到", async () => {
    await 改着(() => raw.project.update({ where: { id: 项 }, data: { result: "异常终止" } }), async () => {
      expect(await 以(我, () => 核沟通项目(登录.user as never, 客, 项))).not.toBeNull();
      expect((await 发(我, `followUpId=${我记}`)).status).toBe(403);
      expect(await 开(我, 图)).toBe(200);
    }, () => raw.project.update({ where: { id: 项 }, data: { result: null } }));
  });
  it("交付结清的项目：普通沟通传不上，自己记的售后回访传得上（同记沟通）", async () => {
    const 售后 = await 记(我, "售后回访", 项, { afterSale: true });
    await 改着(() => raw.project.update({ where: { id: 项 }, data: { result: "交付结清" } }), async () => {
      expect((await 发(我, `followUpId=${我记}`)).status).toBe(403);
      const r = await 发(我, `followUpId=${售后}`);
      expect(r.status, JSON.stringify(r.j)).toBe(200);
      expect(await 开(我, r.j.附件!.id)).toBe(200);
    }, () => raw.project.update({ where: { id: 项 }, data: { result: null } }));
  });
  it("停用账号（取不到当前用户）、没了业务角色：不行", async () => {
    登录.有 = false;
    expect((await 发(我, `followUpId=${我记}`)).status).toBe(401);
    expect(await 开(我, 图)).toBe(401);
    expect(await 删掉(我, 图)).toBe(401);
    登录.有 = true;
    await 改着(() => raw.entMember.delete({ where: { userId: 我 } }), async () => {
      expect((await 发(我, `followUpId=${我记}`)).status).not.toBe(200);
    }, () => raw.entMember.create({ data: { userId: 我, bizRole: "sales", line: "外贸" } }));
  });
});

describe("项目组员", () => {
  it("已进组：自己记的传、看、删都行；别人记的传不上", async () => {
    const r = await 发(组员, `followUpId=${组员记}`);
    expect(r.status, JSON.stringify(r.j)).toBe(200);
    expect(await 开(组员, r.j.附件!.id)).toBe(200);
    expect(await 删掉(组员, r.j.附件!.id)).toBe(200);
    expect((await 发(组员, `followUpId=${我记}`)).status).toBe(403);
  });
  it("退了组：传不上", async () => {
    await 改着(() => raw.projectMember.deleteMany({ where: { projectId: 项 } }), async () => {
      expect((await 发(组员, `followUpId=${组员记}`)).status).toBe(404);
    }, () => raw.projectMember.create({ data: { projectId: 项, userId: 组员, inviteStatus: "JOINED" } }));
  });
});
