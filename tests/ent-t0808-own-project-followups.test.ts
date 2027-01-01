/**
 * T-0808：客户归别人、不在公海，我只负责它下面的一个项目（看不到客户）。三处和网页「记沟通」对齐，同一份判定（核沟通项目）：
 * X³ 记沟通卡确认得了；自己 30 分钟内记的改得了；项目页不下发自己点不开的附件名。客户资料、别人的沟通照旧不给。
 */
import { 北京日 } from "./helpers/beijing-date";
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-t0808-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ 有: true, user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } }));
const 重算 = vi.hoisted(() => ({ 客户: [] as unknown[] }));
const 补记 = vi.hoisted(() => ({ 读到: [] as boolean[] }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); },
}));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/lib/enterprise/tri-state-db", async (原) => ({ ...(await 原<object>()), 存沟通后重算三态: async (c: unknown) => { 重算.客户.push(c); },
  补记首次有效: async (db: { followUp: { findUnique: (x: unknown) => Promise<unknown> } }, id: string) => { 补记.读到.push(!!(await db.followUp.findUnique({ where: { id } }))); return false; } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => (登录.有 ? 登录.user : null), requireUser: async () => { if (!登录.有) throw new Error("REDIRECT:/login"); return 登录.user; } }));
// 真的写拦认 cookie；这里没有请求，照登录人身上的 视图由 判（真票那条路在 ent-view-as.test.ts）
vi.mock("@/lib/biz-core/view-as", async (原) => {
  const m = await 原<typeof import("@/lib/biz-core/view-as")>();
  return { ...m, 视图写拦: async () => { if ((登录.user as { 视图由?: unknown }).视图由) throw new m.视图只读错误(); } };
});
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw, prisma } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { applyProposal, undoProposal } from "@/app/(app)/dashboard/apply";
import { 改项目沟通, 删项目沟通 } from "@/app/(app)/projects/actions";
import { 记项目沟通Action } from "@/actions/project-followup-actions";
import { saveFollowUp } from "@/app/(app)/customers/[id]/actions";
import { 沟通可选项目 } from "@/actions/follow-pick-actions";
import { POST as 传 } from "@/app/api/attachments/route";
import { GET as 取 } from "@/app/api/attachments/[id]/route";
import { TOOLS } from "@/lib/agent/tools";
import { 挂后收尾 } from "@/packs/feishu/lib/feishu-attach";
import { 本人改沟通过时话 } from "@/lib/enterprise/follow-edit-text";
import { 视图只读话 } from "@/lib/biz-core/view-as-words";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import type { Proposal } from "@/lib/agent/proposals";
import { 附件文件 } from "@/lib/biz-core/attachments";
import { 字典of } from "@/lib/project-core/stage-dict";
import { 读选项表 } from "@/lib/project/profile-suggest";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";

const 此刻 = new Date(1_700_000_000_000); // 注入的固定时钟
const 老板 = "t0808_boss", 客主 = "t0808_in", 我 = "t0808_out", 组员 = "t0808_mem", 旁人 = "t0808_x";
const 以 = <T,>(id: string, f: () => Promise<T>) => {
  登录.user = { ...登录.user, id, name: id, email: `${id}@x.com`, role: id === 老板 ? "ADMIN" : "SALES" };
  return 以谁的身份(id, f);
};
const 节点 = 字典of(true).节点们.商机[0];
let 客 = "", 项 = "", 别项 = "", 我记 = "", 客主记 = "", 组员记 = "", 别项记 = "", 旁图 = "", 客主图 = "";
const 原目录 = process.env.CRM_DATA_DIR;

const 记 = async (ownerId: string, content: string, projectId: string, x: object = {}) => {
  const f = await raw.followUp.create({ data: { customerId: 客, ownerId, type: "PHONE", title: "", content, occurredAt: 此刻, createdAt: 此刻, status: "已完成", ...x } });
  await raw.followUpProject.create({ data: { followUpId: f.id, projectId, node: 节点 } });
  return f.id;
};
let 主联系人: string;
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
  客 = (await raw.customer.create({ data: { name: "探-同事的客户", bizLine: "内贸", phone: "13000000101", salesOwnerId: 客主, contacts: { create: { name: "测试联系人", isPrimary: true } } } })).id;
  // 只负责项目、看不到客户的人记沟通带项目主联系人（T-0727）
  主联系人 = (await raw.contact.findFirstOrThrow({ where: { customerId: 客 } })).id;
  const 建项 = async (name: string, ownerId: string, bizLine: string) => (await raw.project.create({ data: { name, customerId: 客, ownerId, creatorId: ownerId, phase: "商机", node: 节点, bizLine, contactId: 主联系人 } })).id;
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


let 序 = 0;
const 卡 = (x: Record<string, unknown> = {}) => ({
  id: `f${++序}`, kind: "add_followup", customerId: 客, customerName: "随便", projectId: 项, reason: "测试",
  type: "PHONE", title: "", content: `电话里确认了样品数量和交期 ${序}`, occurredAt: new Date(此刻.getTime() - 60_000).toISOString(), ...x,
}) as unknown as Proposal;
const 条数 = () => raw.followUp.count();
const 改 = (id: string, projectId: string, f: string, x: object = {}) => 以(id, () => 改项目沟通(projectId, f, { type: "PHONE", content: `改后的内容，约了下次看样 ${++序}`, occurredAt: 此刻.toISOString(), ...x }));
const 正文 = async (f: string) => (await raw.followUp.findUnique({ where: { id: f } }))!.content;
/** 临时改一格，做完还原 */
const 改着 = async (改: () => Promise<unknown>, 做: () => Promise<void>, 还: () => Promise<unknown>) => {
  await 改(); 忘掉企业版范围();
  try { await 做(); } finally { await 还(); 忘掉企业版范围(); }
};
const 动项 = (data: object, 做: () => Promise<void>, 还: object) => 改着(() => raw.project.update({ where: { id: 项 }, data }), 做, () => raw.project.update({ where: { id: 项 }, data: 还 }));
const 视图 = async (做: () => Promise<void>) => {
  Object.assign(登录.user, { 视图由: { id: 老板, name: 老板 } });
  try { await 做(); } finally { delete (登录.user as { 视图由?: unknown }).视图由; }
};
/** 记、改都拒，库里没变 */
const 都拒 = async (谁 = 我) => {
  const 前 = await 条数(), 原 = await 正文(我记);
  expect(await 以(谁, () => applyProposal(卡()))).toMatchObject({ ok: false });
  expect(await 以(谁, () => applyProposal(卡({ projectId: undefined })))).toMatchObject({ ok: false });
  expect(await 改(谁, 项, 我记)).toMatchObject({ ok: false });
  expect(await 条数()).toBe(前);
  expect(await 正文(我记)).toBe(原);
};

describe("X³ 记沟通", () => {
  it("前提：客户看不到", async () => { expect(await 以(我, () => prisma.customer.findFirst({ where: { id: 客 } }))).toBeNull(); });
  it("出卡：写项目名，不带客户名和号码", async () => {
    const proposals: Proposal[] = [];
    const r = await 以(我, () => TOOLS.find((t) => t.name === "propose_followup")!.run({ id: 客, type: "电话沟通", content: "聊了交期", reason: "刚通过话" }, { userId: 我, userName: 我, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals } as never));
    expect(proposals, JSON.stringify(r)).toHaveLength(1);
    const 全 = JSON.stringify([r, proposals]);
    expect(全).toContain("探-我的项目");
    expect(全).not.toContain("探-同事的客户");
    expect(全).not.toContain("13000000101");
  });
  it("旁人出不了卡，还是那句「没有这位」", async () => {
    const proposals: Proposal[] = [];
    const r = await 以(旁人, () => TOOLS.find((t) => t.name === "propose_followup")!.run({ id: 客, type: "电话沟通", content: "聊了交期", reason: "x" }, { userId: 旁人, userName: 旁人, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals } as never));
    expect(r.summary).toBe("没有这位");
    expect(proposals).toHaveLength(0);
  });
  it("确认后写进自己的项目，回话不带客户名；接着能传图、看图，10 分钟内撤得掉", async () => {
    for (const x of [{}, { projectId: undefined }]) {
      const 前 = await 条数();
      const r = await 以(我, () => applyProposal(卡(x)));
      expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
      expect(await 条数()).toBe(前 + 1);
      expect(JSON.stringify(r)).not.toContain("探-同事的客户");
      expect(JSON.stringify(r)).toContain("探-我的项目");
      const u = (r as { 撤销: { kind: "add_followup"; customerId: string; id: string } }).撤销;
      expect(await raw.followUp.findUnique({ where: { id: u.id }, select: { ownerId: true, customerId: true, projectNode: { select: { projectId: true } } } })).toEqual({ ownerId: 我, customerId: 客, projectNode: { projectId: 项 } });
      const 图 = await 以(我, () => 传(new Request(`http://x/api/attachments?followUpId=${u.id}&name=a.png`, { method: "POST", body: "0123456789", headers: { "content-type": "image/png" } })));
      const j = await 图.json() as { 附件?: { id: string } };
      expect(图.status, JSON.stringify(j)).toBe(200);
      expect((await 以(我, () => 取(new Request("http://x"), { params: Promise.resolve({ id: j.附件!.id }) }))).status).toBe(200);
      expect(await 以(旁人, () => undoProposal(u))).toMatchObject({ ok: false });
      expect(await 以(我, () => undoProposal(u))).toMatchObject({ ok: true });
      expect((await raw.followUp.findUnique({ where: { id: u.id } }))?.deletedAt).toBeTruthy();
    }
    expect((await raw.customer.findUnique({ where: { id: 客 } }))!.salesOwnerId).toBe(客主);
  });
  it("撤销凭据换成别人记的、自己手记的：撤不了", async () => {
    for (const id of [客主记, 组员记, 别项记, 我记]) expect(await 以(我, () => undoProposal({ kind: "add_followup", customerId: 客, id }))).toMatchObject({ ok: false });
  });
  it("换项目编号、换客户编号：不行；别的卡（改档案、改状态、排计划）照旧不行", async () => {
    const 前 = await 条数();
    for (const x of [{ projectId: 别项 }, { projectId: "cnotexist0001" }, { customerId: "cnotexist0002" }]) expect(await 以(我, () => applyProposal(卡(x)))).toMatchObject({ ok: false });
    expect(await 以(我, () => applyProposal(卡({ kind: "set_status", field: "followStatus", to: "跟进中", from: "" })))).toMatchObject({ ok: false });
    expect(await 以(我, () => applyProposal(卡({ kind: "add_plan", subject: "回访", plannedAt: new Date(此刻.getTime() + 86_400_000).toISOString(), method: "电话沟通" })))).toMatchObject({ ok: false });
    expect(await 条数()).toBe(前);
  });
  it("直接调记沟通：待办类型、顺手排计划、不给项目、挂别人的项目都不行", async () => {
    const 底 = { customerId: 客, type: "PHONE", content: "直接调的一条沟通内容", status: "已完成", occurredAt: 此刻.toISOString() };
    const 前 = await 条数();
    for (const x of [{ projectId: 项, type: "TASK" }, { projectId: 项, 附带: { tasks: [{ title: "x" }] } }, {}, { projectId: 别项 }]) expect(await 以(我, () => saveFollowUp({ ...底, ...x } as never))).toMatchObject({ ok: false });
    expect(await 条数()).toBe(前);
  });
});

describe("卡认出卡时的项目", () => {
  const 出 = async (谁: string) => {
    const proposals: Proposal[] = [];
    await 以(谁, () => TOOLS.find((t) => t.name === "propose_followup")!.run({ id: 客, type: "电话沟通", content: `聊了样品和交期 ${++序}`, reason: "刚通过话" }, { userId: 谁, userName: 谁, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals } as never));
    expect(proposals).toHaveLength(1);
    return proposals[0] as Proposal & { projectId?: string; 出卡项目?: string };
  };
  const 确认 = (谁: string, c: object) => 以(谁, () => applyProposal(c as Proposal));
  /** 出卡时只有「项」；之后「项」照 data 变，名下多出同客户的另一个项目，做完还原 */
  const 变后 = async (谁: string, data: object, 做: (另: string) => Promise<void>) => {
    const 另 = (await raw.project.create({ data: { name: "探-另一个项目", customerId: 客, ownerId: 谁, creatorId: 谁, phase: "商机", node: 节点, contactId: 主联系人, bizLine: "外贸" } })).id;
    try { await 动项(data, () => 做(另), { ownerId: 我, pooledAt: null, deletedAt: null }); }
    finally { await raw.project.update({ where: { id: 另 }, data: { deletedAt: 此刻 } }); 忘掉企业版范围(); }
  };
  const 没记 = async (r: unknown, 前: number) => {
    expect(r).toMatchObject({ ok: false });
    expect(await 条数()).toBe(前);
    for (const x of ["探-", 旁人, "13000000101", "已被删除"]) expect(JSON.stringify(r)).not.toContain(x);
  };
  it("没变：确认记到那个项目", async () => {
    const r = await 确认(我, await 出(我));
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
    const id = (r as { 撤销: { id: string } }).撤销.id;
    expect((await raw.followUpProject.findFirst({ where: { followUpId: id } }))!.projectId).toBe(项);
  });
  it("转走、进公海、删了：不写，不改记到另一个项目，说实话", async () => {
    for (const [data, 话] of [[{ ownerId: 旁人 }, "不归你负责"], [{ pooledAt: 此刻 }, "不归你负责"], [{ deletedAt: 此刻 }, "不在了"]] as const) {
      const c = await 出(我), 前 = await 条数();
      await 变后(我, data, async () => {
        const r = await 确认(我, c);
        await 没记(r, 前);
        expect((r as { error: string }).error).toContain(话);
      });
    }
  });
  it("编号被客户端改了（换成自己的另一个项目、改签名、借别人的签）：拒", async () => {
    const c = await 出(我), 前 = await 条数();
    await 变后(我, {}, async (另) => {
      for (const x of [{ projectId: 另 }, { 出卡项目: c.出卡项目!.replace(项, 另) }, { 出卡项目: `${另}.x` }, { 出卡项目: { id: 另 } }, { 出卡项目: "" }]) await 没记(await 确认(我, { ...c, ...x }), 前);
    });
    await 没记(await 确认(旁人, c), 前);
  });
  it("旧卡没带编号：唯一的才写，几个要选，一个没有请他重新说", async () => {
    const 旧 = (x: object = {}) => 卡({ projectId: undefined, ...x });
    await 变后(我, {}, async () => { const 前 = await 条数(); await 没记(await 确认(我, 旧()), 前); });
    await 变后(我, { ownerId: 旁人 }, async (另) => {
      const r = await 确认(我, 旧());
      expect(r).toMatchObject({ ok: true });
      expect((await raw.followUpProject.findFirst({ where: { followUpId: (r as { 撤销: { id: string } }).撤销.id } }))!.projectId).toBe(另);
    });
    await 动项({ ownerId: 旁人 }, async () => {
      const 前 = await 条数(), r = await 确认(我, 旧());
      await 没记(r, 前);
      expect((r as { error: string }).error).toContain("重新说一遍");
    }, { ownerId: 我 });
  });
  it("看得到客户的负责人：出卡时唯一的项目转走了，也不改记到另一个；人在卡上选的照旧认", async () => {
    const c = await 出(客主);
    const 另 = (await raw.project.create({ data: { name: "探-客主另一个项目", customerId: 客, ownerId: 客主, creatorId: 客主, phase: "商机", node: 节点, contactId: 主联系人, bizLine: "内贸" } })).id;
    const 挂到 = async (r: unknown) => { expect(r, JSON.stringify(r)).toMatchObject({ ok: true }); return (await raw.followUpProject.findFirst({ where: { followUpId: (r as { 撤销: { id: string } }).撤销.id } }))!.projectId; };
    try {
      await 改着(() => raw.project.update({ where: { id: 别项 }, data: { ownerId: 旁人 } }), async () => {
        const 前 = await 条数();
        await 没记(await 确认(客主, c), 前);
        // 没签编号的旧卡照原来的唯一匹配走：正是上面要挡的改记
        expect(await 挂到(await 确认(客主, { ...c, id: "旧卡", 出卡项目: undefined }))).toBe(另);
        expect(await 挂到(await 确认(客主, { ...c, id: "选了", projectId: 另 }))).toBe(另);
      }, () => raw.project.update({ where: { id: 别项 }, data: { ownerId: 客主 } }));
    } finally { await raw.project.update({ where: { id: 另 }, data: { deletedAt: 此刻 } }); 忘掉企业版范围(); }
  });
  it("记完项目转走再撤销：说不归你负责，不说已删除，那条还在", async () => {
    const u = (await 确认(我, await 出(我)) as { 撤销: { kind: "add_followup"; customerId: string; id: string } }).撤销;
    await 动项({ ownerId: 旁人 }, async () => {
      const 前 = await 条数(), r = await 以(我, () => undoProposal(u));
      await 没记(r, 前);
      expect((r as { error: string }).error).toContain("不归你负责");
      expect((await raw.followUp.findUnique({ where: { id: u.id } }))!.deletedAt).toBeNull();
      expect(JSON.stringify(await 以(旁人, () => undoProposal(u)))).not.toContain("不归你负责");
    }, { ownerId: 我 });
  });
});

describe("改自己 30 分钟内记的沟通", () => {
  it("改得了；正好 30 分钟还行，过了不行", async () => {
    const r = await 改(我, 项, 我记);
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
    expect(await 正文(我记)).toContain("改后的内容");
    const 联 = 主联系人; // 不另建第二位：后面的用例要客户只有一位联系人才默认带得上
    const 带人 = await 记(我, "带联系人的一条", 项, { contactId: 联 });
    expect(await 改(我, 项, 带人)).toMatchObject({ ok: true });
    expect((await raw.followUp.findUnique({ where: { id: 带人 } }))!.contactId).toBe(联);
    vi.setSystemTime(此刻.getTime() + 30 * 60_000);
    try {
      expect(await 改(我, 项, 我记)).toMatchObject({ ok: true });
      vi.setSystemTime(此刻.getTime() + 31 * 60_000);
      const 原 = await 正文(我记);
      expect(await 改(我, 项, 我记)).toMatchObject({ ok: false });
      expect(await 正文(我记)).toBe(原);
    } finally { vi.setSystemTime(此刻); }
  });
  it("负责人是销售管理、看不到客户：同样只有 30 分钟", async () => {
    await 改着(() => raw.entMember.update({ where: { userId: 我 }, data: { bizRole: "sales_mgr" } }), async () => {
      if (await 以(我, () => prisma.customer.findFirst({ where: { id: 客 } }))) throw new Error("前提不成立：看得到客户");
      expect(await 改(我, 项, 我记)).toMatchObject({ ok: true });
      vi.setSystemTime(此刻.getTime() + 31 * 60_000);
      try { expect(await 改(我, 项, 我记)).toMatchObject({ ok: false }); } finally { vi.setSystemTime(此刻); }
    }, () => raw.entMember.update({ where: { userId: 我 }, data: { bizRole: "sales" } }));
  });
  it("别人记的、换沟通编号、换项目编号：改不了", async () => {
    for (const [p, f] of [[项, 客主记], [项, 组员记], [别项, 别项记], [项, 别项记], [别项, 我记], [项, "cnotexist0003"]]) expect(await 改(我, p, f)).toMatchObject({ ok: false });
    expect([await 正文(客主记), await 正文(组员记), await 正文(别项记)]).toEqual(["客主写的", "组员写的", "我写在别人项目上的"]);
  });
});

describe("记和改都拒", () => {
  it("旁人", () => 都拒(旁人));
  it("项目转走", () => 动项({ ownerId: 旁人 }, 都拒, { ownerId: 我 }));
  it("项目进公海（本线、别线）", async () => { for (const bizLine of ["外贸", "内贸"]) await 动项({ pooledAt: 此刻, bizLine }, 都拒, { pooledAt: null, bizLine: "外贸" }); });
  it("项目已结束", async () => { for (const result of ["异常终止", "交付结清"]) await 动项({ result }, 都拒, { result: null }); });
  it("项目已删", () => 动项({ deletedAt: 此刻 }, 都拒, { deletedAt: null }));
  it("没了业务角色", () => 改着(() => raw.entMember.delete({ where: { userId: 我 } }), 都拒, () => raw.entMember.create({ data: { userId: 我, bizRole: "sales", line: "外贸" } })));
  it("停用账号（取不到当前用户）", async () => {
    const 前 = await 条数(), 原 = await 正文(我记);
    登录.有 = false;
    await expect(以(我, () => applyProposal(卡()))).rejects.toThrow("REDIRECT");
    await 改(我, 项, 我记).catch(() => null);
    expect([await 条数(), await 正文(我记)]).toEqual([前, 原]);
  });
  it("切换视图", () => 以(我, () => 视图(async () => {
    const 前 = await 条数(), 原 = await 正文(我记);
    expect(await applyProposal(卡())).toMatchObject({ ok: false });
    expect(await 改项目沟通(项, 我记, { type: "PHONE", content: "视图里改的内容", occurredAt: 此刻.toISOString() })).toMatchObject({ ok: false });
    expect([await 条数(), await 正文(我记)]).toEqual([前, 原]);
  })));
});

describe("拒绝时说准原因（T-0821）", () => {
  const 不在话 = "这条沟通已经不在了（可能在别处删了），刷新看看";
  const 直改 = (谁: string, f: string) => 以(谁, () => saveFollowUp({ id: f, customerId: 客, type: "PHONE", content: `客户页改的内容 ${++序}`, status: "已完成", occurredAt: 此刻.toISOString() }));
  it("过了 30 分钟：说 30 分钟内才能改；看不到的人、项目转走后的本人、真删了的仍是原来那句", async () => {
    const 删的 = await 记(我, "要删的一条", 项, { deletedAt: 此刻 });
    const 旁人改 = await 改(旁人, 项, 我记);
    vi.setSystemTime(此刻.getTime() + 31 * 60_000);
    try {
      const 原 = await 正文(我记);
      expect(await 改(我, 项, 我记)).toEqual({ ok: false, error: 本人改沟通过时话 });
      expect(await 直改(我, 我记)).toEqual({ ok: false, error: 本人改沟通过时话 });
      expect(await 改(组员, 项, 组员记)).toEqual({ ok: false, error: 本人改沟通过时话 });
      expect(await 改(旁人, 项, 我记)).toEqual(旁人改);
      expect(JSON.stringify(旁人改)).not.toMatch(/分钟|视图/);
      expect(await 改(我, 项, 客主记)).toEqual({ ok: false, error: 不在话 });
      expect((await 改(我, 项, 删的) as { error: string }).error).toContain("不在");
      expect((await 直改(我, 删的) as { error: string }).error).toContain("不在了");
      await 动项({ ownerId: 旁人 }, async () => { expect(JSON.stringify(await 改(我, 项, 我记))).not.toContain("分钟"); }, { ownerId: 我 });
      expect(await 正文(我记)).toBe(原);
    } finally { vi.setSystemTime(此刻); }
  });
  it("切换视图里改、删：都说只读视图不能改；有没有这条说的一样", async () => {
    const 前 = await 条数(), 原 = await 正文(我记);
    await 以(我, () => 视图(async () => {
      for (const f of [我记, 客主记, "cnotexist0004"]) {
        expect(await 改项目沟通(项, f, { type: "PHONE", content: "视图里改的内容", occurredAt: 此刻.toISOString() })).toEqual({ ok: false, error: 视图只读话 });
        expect(await 删项目沟通(项, f)).toEqual({ ok: false, error: 视图只读话 });
        expect(await saveFollowUp({ id: f, customerId: 客, type: "PHONE", content: "视图里改的内容", status: "已完成", occurredAt: 此刻.toISOString() })).toEqual({ ok: false, error: 视图只读话 });
      }
    }));
    expect([await 条数(), await 正文(我记)]).toEqual([前, 原]);
  });

  const 出项目卡 = async (谁: string) => {
    const proposals: Proposal[] = [];
    const r = await 以(谁, () => TOOLS.find((t) => t.name === "propose_project_followup")!.run({ id: 项, project: "探-我的项目", type: "电话沟通", content: `聊了样品和交期 ${++序}`, reason: "刚通过话", 下一步: "三天后回访" }, { userId: 谁, userName: 谁, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals } as never));
    expect(proposals, JSON.stringify(r)).toHaveLength(1);
    return proposals[0] as Proposal & { 出卡负责?: string[]; 要卡点?: boolean };
  };
  const 确认 = (谁: string, c: object) => 以(谁, () => applyProposal(c as Proposal));
  const 看不到话 = "这个项目已经不在了，或者你看不到它";
  it("项目卡出卡后转给别人：说已转给别人、没有写入，不带新负责人；转走后又进公海、还看得到的照原来说在公海；删了照旧", async () => {
    const c = await 出项目卡(我), 前 = await 条数();
    for (const [data, 话] of [[{ ownerId: 旁人 }, "这个项目已经转给别人了，没有写入"], [{ ownerId: 旁人, pooledAt: 此刻 }, "这个项目在公海，请选一个在推的项目或新建项目"], [{ deletedAt: 此刻 }, 看不到话]] as const) {
      await 动项(data, async () => { expect(await 确认(我, c)).toEqual({ ok: false, error: 话 }); }, { ownerId: 我, pooledAt: null, deletedAt: null });
    }
    expect(await 条数()).toBe(前);
  });
  it("项目进了公海、原负责人看不到：说不归你负责了，没有写入", async () => {
    const c = await 出项目卡(我), 前 = await 条数();
    await 动项({ pooledAt: 此刻, poolPrevOwnerId: 我 }, async () => {
      expect(await 以(我, () => prisma.project.count({ where: { id: 项 } }))).toBe(0);
      expect(await 确认(我, c)).toEqual({ ok: false, error: "这个项目现在不归你负责了，没有写入" });
    }, { pooledAt: null, poolPrevOwnerId: null });
    expect(await 条数()).toBe(前);
  });
  it("没签的、签名改过的、借别人的、出卡时就不是负责人的：照旧那句，试不出项目在不在", async () => {
    const c = await 出项目卡(我), 前 = await 条数();
    expect(c.出卡负责).toHaveLength(1);
    expect((await 出项目卡(组员)).出卡负责).toBeUndefined();
    await 动项({ ownerId: 旁人 }, async () => {
      for (const 出卡负责 of [undefined, [], "x", [null], [`${项}.x`], [c.出卡负责![0].replace(项, 别项)]]) expect(await 确认(我, { ...c, 出卡负责 })).toEqual({ ok: false, error: 看不到话 });
      expect(JSON.stringify(await 确认(客主, c))).not.toContain("转给别人");
    }, { ownerId: 我 });
    expect(await 条数()).toBe(前);
  });
});

describe("客户类卡出卡后客户转走（T-0822）", () => {
  const 转走话 = "这位客户已经转给别人了，没有写入", 公海话 = "这位客户已经进公海了，没有写入";
  const 删了话 = "这条客户已被删除", 不在话 = "这位客户已经不在了，或者你看不到", 人不在话 = "这位联系人已经不在了，或者你看不到";
  type 出的卡 = Proposal & { 出卡负责?: string[] };
  let 甲 = "", 乙 = "", 甲项 = "";
  beforeAll(async () => {
    const 建 = async (name: string) => (await raw.customer.create({ data: { name, bizLine: "外贸", phone: "", salesOwnerId: 我 } })).id;
    甲 = await 建("探-甲客户"); 乙 = await 建("探-乙客户");
    await raw.contact.create({ data: { name: "探-甲联系人", customerId: 甲 } });
    甲项 = (await raw.project.create({ data: { name: "探-甲的项目", customerId: 甲, ownerId: 我, creatorId: 我, contactId: (await raw.contact.findFirstOrThrow({ where: { customerId: 甲 } })).id, phase: "商机", node: 节点, bizLine: "外贸" } })).id;
    忘掉企业版范围();
  });
  afterAll(async () => {
    await raw.project.deleteMany({ where: { id: 甲项 } });
    await raw.contact.deleteMany({ where: { customerId: 甲 } });
    await raw.customer.deleteMany({ where: { id: { in: [甲, 乙] } } });
    忘掉企业版范围();
  });
  /** 工具名、参数、认不上时原来那句 */
  const 各类 = (): [string, object, string][] => [
    ["propose_status_change", { id: 甲, field: "followStatus", to: "跟进中" }, 删了话],
    ["propose_customer_update", { id: 甲, changes: [{ field: "remark", value: "AI 改的备注" }] }, 删了话],
    ["propose_plan", { id: 甲, subject: "谈交期", plannedAt: new Date(此刻.getTime() + 3 * 86_400_000).toISOString(), method: "电话" }, 删了话],
    ["propose_followup", { id: 甲, type: "电话沟通", content: "聊了样品和交期" }, "这个项目现在不归你负责了，没有记上"],
    ["propose_contact_update", { contact: "探-甲联系人", 改: [{ field: "备注", value: "AI 改的联系人备注" }] }, 人不在话],
    ["propose_customer_delete", { id: 甲 }, 不在话],
  ];
  const 出 = async (谁: string, 名: string, 参: object) => {
    const proposals: Proposal[] = [];
    const r = await 以(谁, () => TOOLS.find((t) => t.name === 名)!.run({ reason: "测试", ...参 }, { userId: 谁, userName: 谁, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals } as never));
    expect(proposals, `${名} ${JSON.stringify(r)}`).toHaveLength(1);
    return proposals[0] as 出的卡;
  };
  const 确认 = (谁: string, c: object) => 以(谁, () => applyProposal(c as Proposal));
  const 库里 = async () => JSON.stringify([
    await raw.customer.findUnique({ where: { id: 甲 } }), await raw.project.findUnique({ where: { id: 甲项 } }),
    await raw.contact.findMany({ where: { customerId: 甲 } }), await raw.followUp.count(), await raw.followPlan.count(), await raw.auditLog.count({ where: { action: "ai_apply" } }),
  ]);
  const 动甲 = (改: () => Promise<unknown>, 做: () => Promise<void>) => 改着(改, 做, async () => {
    await raw.customerPool.deleteMany({ where: { customerId: 甲 } });
    await raw.customer.update({ where: { id: 甲 }, data: { salesOwnerId: 我, poolPrevOwnerId: null, deletedAt: null } });
    await raw.project.update({ where: { id: 甲项 }, data: { ownerId: 我, pooledAt: null, poolPrevOwnerId: null, deletedAt: null } });
  });
  const 转走 = async () => {
    await raw.customer.update({ where: { id: 甲 }, data: { salesOwnerId: 旁人 } });
    await raw.project.update({ where: { id: 甲项 }, data: { ownerId: 旁人 } });
  };
  const 进公海 = async () => {
    await raw.customer.update({ where: { id: 甲 }, data: { poolPrevOwnerId: 我 } });
    await raw.customerPool.create({ data: { customerId: 甲, at: 此刻 } as never });
    await raw.project.update({ where: { id: 甲项 }, data: { pooledAt: 此刻, poolPrevOwnerId: 我 } });
  };
  const 删掉 = async () => {
    await raw.project.update({ where: { id: 甲项 }, data: { deletedAt: 此刻 } });
    await raw.customer.update({ where: { id: 甲 }, data: { deletedAt: 此刻 } });
  };

  it("每一类：转走说已转给别人、进公海说已进公海，不带新负责人；都没写库", async () => {
    const 卡们: 出的卡[] = [];
    for (const [名, 参] of 各类()) 卡们.push(await 出(我, 名, 参));
    for (const [改, 话] of [[转走, 转走话], [进公海, 公海话]] as const) {
      await 动甲(改, async () => {
        expect(await 以(我, () => prisma.customer.count({ where: { id: 甲 } }))).toBe(0);
        const 前 = await 库里();
        for (const c of 卡们) expect(await 确认(我, c), c.kind).toEqual({ ok: false, error: 话 });
        expect(await 库里()).toBe(前);
      });
    }
  });
  it("没签的旧卡、签名不对的、别人拿去点的：照旧原来那句，试不出客户在不在；真删了的照旧", async () => {
    for (const [名, 参, 原话] of 各类()) {
      const c = await 出(我, 名, 参);
      expect(c.出卡负责, 名).toHaveLength(1);
      await 动甲(转走, async () => {
        const 前 = await 库里();
        for (const 出卡负责 of [undefined, [], "x", [null], [`${甲}.x`], [c.出卡负责![0].replace(甲, 乙)]]) expect(await 确认(我, { ...c, 出卡负责 }), 名).toEqual({ ok: false, error: 原话 });
        expect(JSON.stringify(await 确认(组员, c)), 名).not.toMatch(/转给别人|公海/);
        expect(await 库里()).toBe(前);
      });
      await 动甲(删掉, async () => { expect(JSON.stringify(await 确认(我, c)), 名).not.toMatch(/转给别人|公海/); });
    }
  });
  it("出卡时不是负责人的不签；客户转走、项目还归我的，沟通照样记得上；还在我名下的旧卡照样写得进", async () => {
    expect((await 出(老板, "propose_customer_update", { id: 甲, changes: [{ field: "remark", value: "x" }] })).出卡负责).toBeUndefined();
    const c = await 出(我, "propose_followup", { id: 甲, type: "电话沟通", content: "聊了付款方式" });
    await 动甲(() => raw.customer.update({ where: { id: 甲 }, data: { salesOwnerId: 旁人 } }), async () => {
      const 前 = await 条数();
      expect(await 确认(我, c)).toMatchObject({ ok: true });
      expect(await 条数()).toBe(前 + 1);
    });
    const 旧 = await 出(我, "propose_customer_update", { id: 甲, changes: [{ field: "remark", value: "旧卡写的备注" }] });
    expect(await 确认(我, { ...旧, 出卡负责: undefined })).toMatchObject({ ok: true });
    expect((await raw.customer.findUnique({ where: { id: 甲 } }))!.remark).toBe("旧卡写的备注");
  });

  /** 能撤的几种卡写完再撤（T-0824）：认不上时原来那句、转走说的、进公海说的 */
  const 客转 = "这位客户已经转给别人了，没有撤销", 客海 = "这位客户已经进公海了，没有撤销", 项转 = "这个项目已经转给别人了，没有撤销", 项海 = "这个项目现在不归你负责了，没有撤销";
  const 撤原话 = "这条记录已被删除，没法撤销";
  const 撤 = (谁: string, u: object) => 以(谁, () => undoProposal(u as Parameters<typeof undoProposal>[0]));
  const 写好 = async (c: object) => {
    const r = await 确认(我, c);
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true, 撤销: {} });
    return (r as unknown as { 撤销: { id?: string; 出卡负责?: string[] } }).撤销;
  };
  const 状态卡 = () => 出(我, "propose_status_change", { id: 甲, field: "followStatus", to: "跟进中" });
  const 回款卡 = () => 出(我, "propose_payment_add", { projectId: 甲项, project: "探-甲的项目", paidAt: 北京日(此刻), amount: 5000 + ++序, currency: "CNY" });
  const 画像卡 = async () => {
    await raw.project.update({ where: { id: 甲项 }, data: { budgetLevel: null } });
    const 值 = (await 读选项表()).budgetLevel[0];
    return { id: `p${++序}`, kind: "project_profile", customerId: 甲, customerName: "x", reason: "测试", targetId: 甲项, targetName: "x", projectId: 甲项, followUpId: 我记, 条们: [{ 键: "budgetLevel", 值: [值], 勾: true, 覆盖: false, 依据: "", 现值: [] }] };
  };
  const 撤时库里 = async () => JSON.stringify([await 库里(), await raw.entProjectPayment.count(), await raw.auditLog.count({ where: { action: "ai_undo" } })]);

  it("改状态、回款、补画像写完再撤：转走说已转给别人、进公海照实说，不写接手人；库里没变；回到名下照样撤得掉", async () => {
    for (const [出这张, 转话, 海话] of [[状态卡, 客转, 客海], [回款卡, 项转, 项海], [画像卡, 项转, 项海]] as const) {
      const u = await 写好(await 出这张());
      for (const [改, 话] of [[转走, 转话], [进公海, 海话]] as const) {
        await 动甲(改, async () => {
          const 前 = await 撤时库里();
          expect(await 撤(我, u), 话).toEqual({ ok: false, error: 话 });
          expect(await 撤时库里()).toBe(前);
        });
      }
      expect(await 撤(我, u)).toMatchObject({ ok: true });
    }
  });
  it("记沟通写完再撤，沟通没挂着项目：客户转走说客户转走了", async () => {
    const u = await 写好(await 出(我, "propose_followup", { id: 甲, type: "电话沟通", content: `聊了包装 ${++序}` }));
    await raw.followUpProject.deleteMany({ where: { followUpId: u.id } });
    await 动甲(转走, async () => {
      expect(await 撤(我, u)).toEqual({ ok: false, error: 客转 });
      expect((await raw.followUp.findUnique({ where: { id: u.id } }))!.deletedAt).toBeNull();
    });
  });
  it("记沟通写完再撤（T-0849）：客户和项目一起进公海、只有项目进公海客户也看不到，都说进公海；只转走的照旧说不归你负责；库里没变", async () => {
    const u = await 写好(await 出(我, "propose_followup", { id: 甲, type: "电话沟通", content: `聊了验货 ${++序}` }));
    expect((await raw.followUpProject.findFirst({ where: { followUpId: u.id } }))!.projectId).toBe(甲项);
    const 项目进客户转 = async () => {
      await raw.customer.update({ where: { id: 甲 }, data: { salesOwnerId: 旁人 } });
      await raw.project.update({ where: { id: 甲项 }, data: { pooledAt: 此刻, poolPrevOwnerId: 我 } });
    };
    for (const [改, 话] of [[进公海, "这个项目已经进公海了，没有撤销"], [项目进客户转, "这个项目已经进公海了，没有撤销"], [转走, 项海]] as const) {
      await 动甲(改, async () => {
        const 前 = await 撤时库里();
        expect(await 撤(我, u), 话).toEqual({ ok: false, error: 话 });
        // 飞书撤销的凭据不带签名：同一句
        expect(await 撤(我, { ...u, 出卡负责: undefined }), 话).toEqual({ ok: false, error: 话 });
        expect(JSON.stringify(await 撤(组员, u))).not.toContain("公海");
        expect(await 撤时库里()).toBe(前);
      });
    }
  });
  it("只有项目在公海、客户还归我（T-0849）：照旧撤得掉；撤完卡上问可选项目，我是原负责人领不回，只说新建一个；满 90 天领得回了才说先领取", async () => {
    const u = await 写好(await 出(我, "propose_followup", { id: 甲, type: "电话沟通", content: `聊了唛头 ${++序}` }));
    await 动甲(() => raw.project.update({ where: { id: 甲项 }, data: { pooledAt: 此刻, poolPrevOwnerId: 我 } }), async () => {
      expect(await 撤(我, u)).toMatchObject({ ok: true });
      const 话 = async () => { const r = await 以(我, () => 沟通可选项目(甲)); return r.ok ? r.没项目话 : r.error; };
      expect(await 话()).toBe("这位客户的项目在公海，新建一个项目再记沟通");
      vi.setSystemTime(此刻.getTime() + 90 * 86400_000);
      try { expect(await 话()).toBe("这位客户的项目在公海，先领取项目或新建一个，再记沟通"); } finally { vi.setSystemTime(此刻); }
      // 另有一个别人放回的：那个领得了，照旧说先领取
      const 另 = await raw.project.create({ data: { name: "探-甲的另一个", customerId: 甲, ownerId: "", creatorId: 旁人, phase: "商机", node: 节点, pooledAt: 此刻, poolPrevOwnerId: 旁人 } });
      try { expect(await 话()).toBe("这位客户的项目在公海，先领取项目或新建一个，再记沟通"); } finally { await raw.project.delete({ where: { id: 另.id } }); }
    });
  });
  it("看不到客户的人直接问可选项目（T-0849 审后）：在推、全公海、全结束、编号不存在，四种回话完全一样；看得到的人照旧说得出", async () => {
    const 问 = (谁: string, id: string) => 以(谁, () => 沟通可选项目(id));
    const 看不到 = async () => expect(await 以(旁人, () => prisma.customer.count({ where: { id: 甲 } }))).toBe(0);
    const 不存在 = await 问(旁人, "t0808_none");
    expect(不存在).toMatchObject({ ok: true, 项目们: [] });
    await 看不到();
    expect(await 问(旁人, 甲)).toEqual(不存在);
    const 原 = await raw.project.findMany({ where: { customerId: 甲 }, select: { id: true, pooledAt: true, result: true } });
    const 还 = async () => { for (const { id, ...data } of 原) await raw.project.update({ where: { id }, data }); };
    for (const [data, 话] of [[{ pooledAt: 此刻 }, "在公海"], [{ result: "丢单" }, "没有在推的项目"]] as const) {
      await 改着(() => raw.project.updateMany({ where: { customerId: 甲 }, data }), async () => {
        await 看不到();
        expect(await 问(旁人, 甲), 话).toEqual(不存在);
        expect(JSON.stringify(await 问(我, 甲))).toContain(话);
      }, 还);
    }
  });
  it("撤销凭据没签、改过、别人拿去点、视图里、客户真删了：照旧原来那句，试不出来", async () => {
    const u = await 写好(await 状态卡());
    expect(u.出卡负责).toHaveLength(1);
    await 动甲(转走, async () => {
      const 前 = await 撤时库里();
      for (const 出卡负责 of [undefined, [], "x", [null], [`${甲}.x`], [u.出卡负责![0].replace(甲, 乙)]]) expect(await 撤(我, { ...u, 出卡负责 })).toEqual({ ok: false, error: 撤原话 });
      expect(await 撤(组员, u)).toEqual({ ok: false, error: 撤原话 });
      await 视图(async () => { expect(await 撤(我, u)).toEqual({ ok: false, error: 撤原话 }); });
      expect(await 撤时库里()).toBe(前);
    });
    await 动甲(删掉, async () => { expect(await 撤(我, u)).toEqual({ ok: false, error: 撤原话 }); });
    expect(await 撤(我, u)).toMatchObject({ ok: true });
    const 没签 = await 写好({ ...(await 状态卡()), 出卡负责: undefined });
    expect(没签.出卡负责).toBeUndefined();
    expect(await 撤(我, 没签)).toMatchObject({ ok: true });
  });
  it("撤完同一张卡能再确认；凭据里没带签名（飞书撤销）也一样放得开", async () => {
    const c = await 状态卡();
    const { 出卡负责: _签, ...没签 } = await 写好(c);
    expect(await 撤(我, 没签)).toMatchObject({ ok: true });
    await 写好(c);
  });
});

describe("项目页的沟通附件", () => {
  const 看 = async (id: string) => {
    const r = await 以(id, () => 读项目详情(登录.user as never, 项));
    if (r.种 !== "有") throw new Error("该看得到");
    return { 全: JSON.stringify(r.props), 沟: r.props.p.followUps };
  };
  it("我：别人传的名字不下发，自己传的照看；别人记的那条不带附件这一格", async () => {
    const 我图 = (await raw.attachment.create({ data: { userId: 我, name: "我传的AAA.png", mime: "image/png", size: 10, sha256: "ab13", followUpId: 我记 } as never })).id;
    fs.writeFileSync(附件文件(我图), "0123456789");
    const r = await 看(我);
    expect(r.全).not.toContain("CCC.png");
    expect(r.沟.find((f) => f.id === 我记)!.附件!.map((a) => a.name)).toEqual(["我传的AAA.png"]);
    expect(r.沟.find((f) => f.id === 客主记)).not.toHaveProperty("附件");
  });
  it("看得到客户的组员、管理员照旧全看", async () => {
    for (const id of [组员, 老板]) {
      const r = await 看(id);
      expect(r.沟.find((f) => f.id === 我记)!.附件!.map((a) => a.name)).toContain("别人的图CCC.png");
      expect(r.沟.find((f) => f.id === 客主记)!.附件!.map((a) => a.name)).toEqual(["客主的图CCC.png"]);
    }
  });
});

describe("原有行为", () => {
  it("飞书挂完附件，补记首次有效读得到这条", async () => {
    补记.读到 = [];
    await 以(我, () => 挂后收尾(我记));
    expect(补记.读到).toEqual([true]);
  });
  it("组员：X³ 记得上、自己的改得了，别人的改不了", async () => {
    expect(await 以(组员, () => applyProposal(卡()))).toMatchObject({ ok: true });
    expect(await 改(组员, 项, 组员记)).toMatchObject({ ok: true });
    expect(await 改(组员, 项, 我记)).toMatchObject({ ok: false });
  });
});

describe("记沟通框开着时项目被转走（T-1562）", () => {
  const 存 = (id: string, projectId = 项) => 以(id, () => 记项目沟通Action(projectId, { type: "PHONE", content: "电话里确认了样品数量和交期，下周给报价", occurredAt: 此刻.toISOString(), 下一步: "发报价单", 下一步时间: null } as never));
  const 不在话 = "这个项目已经不在了，刷新看看";
  it("原来是我负责的：说清转给别人了 / 进公海了，没记上；从没负责过的、删掉的照旧说不在了", async () => {
    const 痕 = await raw.projectNodeLog.create({ data: { projectId: 项, userId: 老板, kind: "transfer", fromOwnerId: 我, toOwnerId: 客主, toPhase: "商机", toNode: 节点 } });
    const 前 = await 条数();
    await 动项({ ownerId: 客主 }, async () => {
      expect(await 存(我)).toMatchObject({ ok: false, error: expect.stringContaining("已经转给别人了") });
      expect(await 存(旁人)).toMatchObject({ ok: false, error: 不在话 });
    }, { ownerId: 我 });
    await raw.projectNodeLog.update({ where: { id: 痕.id }, data: { kind: "pool-release" } });
    await 动项({ ownerId: 客主, pooledAt: 此刻 }, async () => { expect(await 存(我)).toMatchObject({ ok: false }); expect(await 条数()).toBe(前); }, { ownerId: 我, pooledAt: null });
    await 动项({ ownerId: 客主, deletedAt: 此刻 }, async () => { expect(await 存(我)).toMatchObject({ ok: false, error: 不在话 }); }, { ownerId: 我, deletedAt: null });
    expect(await 存(我, "没有这个项目")).toMatchObject({ ok: false, error: 不在话 });
    expect(await 条数()).toBe(前);
    await raw.projectNodeLog.delete({ where: { id: 痕.id } });
  });
});
