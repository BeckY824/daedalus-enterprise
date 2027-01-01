/**
 * E-490 B（P-删-11）：沟通附件上传后 30 分钟内上传人本人可删，超时只有系统管理员能删（负责人也不能）；删留痕。
 *   - 本人 30 分钟内 200、附件没了；31 分钟 403 说「超过 30 分钟」、附件还在；
 *   - 别人（同事、身为负责人的销售管理）30 分钟内也 403；
 *   - 系统管理员任何时候 200；
 *   - 删了留一行操作日志（Attachment delete），明细写明上传人、传后分钟、凭什么删；
 *   - 页面给的 可删：本人限时给 删截止，系统管理员给「总」，负责人 / 别人不给；
 *   - 纯函数边界：正好 30 分钟能删、30 分 1 秒不行；没有上传人的老附件只剩系统管理员
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "QA", email: "qa-e490b", role: "SALES", title: "", avatar: null } as { id: string; name: string; email: string; role: string; title: string; avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => mocks.user, requireUser: async () => mocks.user }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 记项目沟通Action } from "@/actions/project-followup-actions";
import { POST as 传 } from "@/app/api/attachments/route";
import { DELETE as 删 } from "@/app/api/attachments/[id]/route";
import { 沟通附件删权of, 沟通附件超时话, 附件带删权 } from "@/lib/enterprise/follow-attach-del";
import { 建组织 } from "@/lib/project-core/org-core";
import { setSetting } from "@/lib/settings";
import { 首条起键 } from "@/lib/biz-core/tri-state-quota";
import { 记无效标记 } from "@/lib/enterprise/meaningless-dup";

const 附件夹 = fs.mkdtempSync(path.join(os.tmpdir(), "crm-e490b-"));
const 原数据夹 = process.env.CRM_DATA_DIR;
process.env.CRM_DATA_DIR = 附件夹;
afterAll(async () => {
  if (原数据夹 === undefined) delete process.env.CRM_DATA_DIR;
  else process.env.CRM_DATA_DIR = 原数据夹;
  fs.rmSync(附件夹, { recursive: true, force: true });
  await prisma.$disconnect();
});

let 老板: string, 销管: string, 销售: string, 同事: string, 客户: string, 项目: string, 沟通id: string;
const 当 = (id: string, role = "SALES") => { mocks.user = { ...mocks.user, id, role, name: id }; };
const 传一个 = (followUpId: string, 名字 = "截图.png") => {
  const 体 = new TextEncoder().encode(`\x89PNG ${名字}`) as Uint8Array<ArrayBuffer>;
  return 传(new Request(`http://x/api/attachments?followUpId=${followUpId}&name=${encodeURIComponent(名字)}`, { method: "POST", body: 体, headers: { "Content-Length": String(体.byteLength), "Content-Type": "image/png" } }));
};
const 附件id = async (r: Response) => ((await r.json()) as { 附件: { id: string } }).附件.id;
const 删一个 = (id: string) => 删(new Request(`http://x/api/attachments/${id}`, { method: "DELETE" }), { params: Promise.resolve({ id }) });
const 还在 = async (id: string) => !!(await prisma.attachment.findUnique({ where: { id } }));
/** 把附件的入库时刻拨到 分钟 之前 */
const 传于 = (id: string, 分钟: number) => raw.attachment.update({ where: { id }, data: { createdAt: new Date(Date.now() - 分钟 * 60_000) } });

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  const 人 = async (email: string, role: string, bizRole: string) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole } });
    return id;
  };
  老板 = await 人("e490b-boss", "ADMIN", "director");
  销管 = await 人("e490b-smgr", "SALES", "sales_mgr");
  销售 = await 人("e490b-s1", "SALES", "sales");
  同事 = await 人("e490b-s2", "SALES", "sales");
  客户 = (await prisma.customer.create({ data: { contacts: { create: { name: "王经理", isPrimary: true } }, name: "QA-沟通客户", phone: "13800001190", salesOwnerId: 销售 } })).id;
  项目 = (await prisma.project.create({ data: { customerId: 客户, ownerId: 销售, creatorId: 销售, name: "QA-沟通项目", phase: "线索", node: "潜客培育" } })).id;
  当(销售);
  const r = await 记项目沟通Action(项目, { type: "PHONE", content: "电话聊了报价", occurredAt: "2026-10-20 10:00", 阶段: "线索", 明确回复: true, 下一步: "周五前发报价单" } as never);
  if (!r.ok) throw new Error(r.error);
  沟通id = r.followUpId!;
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("E-843 删沟通附件重判并覆盖固化记录", () => {
  it("聊天记录文件让太短的沟通变有效；删掉这个文件后重判回「暂不算」，EntFollowJudgeNote 同步覆盖", async () => {
    await setSetting(首条起键, new Date("2020-01-01T00:00:00Z").toISOString());
    invalidateSettingsCache();
    await raw.followUp.update({ where: { id: 沟通id }, data: { content: "太短了" } });
    const 附 = await prisma.attachment.create({ data: { followUpId: 沟通id, name: "聊天.txt", mime: "text/plain", tag: "聊天记录", size: 1, sha256: "c", userId: 销售 } });
    await 记无效标记(prisma, 沟通id);
    expect(await prisma.entFollowJudgeNote.findUniqueOrThrow({ where: { followUpId: 沟通id } })).toMatchObject({ ok: true, text: "已带转发聊天记录 ✓" });
    当(老板, "ADMIN");
    expect((await 删一个(附.id)).status).toBe(200);
    expect(await 还在(附.id)).toBe(false);
    expect(await prisma.entFollowJudgeNote.findUniqueOrThrow({ where: { followUpId: 沟通id } })).toMatchObject({ ok: false, text: "还差 7 个字，暂不算" });
  });
});

describe("E-843 删沟通附件后首条不再有效：停了的计时链恢复", () => {
  it("DELETE 路由删掉让沟通变有效的聊天记录文件 → 链的 stoppedAt 清掉、起点重置到删的那刻（另有有效沟通不恢复见 ent-e843-first-valid）", async () => {
    await setSetting(首条起键, new Date("2020-01-01T00:00:00Z").toISOString());
    invalidateSettingsCache();
    const 沟通 = await prisma.followUp.findUniqueOrThrow({ where: { id: 沟通id }, select: { createdAt: true } });
    await raw.followUp.update({ where: { id: 沟通id }, data: { content: "太短了" } });
    const 附 = await prisma.attachment.create({ data: { followUpId: 沟通id, name: "聊天.txt", mime: "text/plain", tag: "聊天记录", size: 1, sha256: "c", userId: 销售 } });
    const 起 = new Date(沟通.createdAt.getTime() - 3600_000);
    await prisma.entReplyOverdue.create({ data: { projectId: 项目, anchorAt: 起, holderId: 销售, since: 起, overdueAt: new Date(起.getTime() + 1800_000), stoppedAt: new Date(沟通.createdAt.getTime() + 1000) } });
    当(老板, "ADMIN");
    const 前 = Date.now();
    expect((await 删一个(附.id)).status).toBe(200);
    const 行 = await prisma.entReplyOverdue.findUniqueOrThrow({ where: { projectId: 项目 } });
    expect(行.stoppedAt).toBeNull();
    expect(行.overdueAt).toBeNull();
    expect(行.since.getTime()).toBeGreaterThanOrEqual(前);
  });
});

describe("沟通附件删：本人 30 分钟内、系统管理员", () => {
  it("本人 29 分钟 → 200 附件没了；留一行日志写明上传人、传后分钟、依据", async () => {
    const id = await 附件id(await 传一个(沟通id));
    await 传于(id, 29);
    const r = await 删一个(id);
    expect(r.status).toBe(200);
    expect(await 还在(id)).toBe(false);
    const 日志 = await prisma.auditLog.findFirstOrThrow({ where: { entity: "Attachment", action: "delete", entityId: id } });
    expect(日志.userId).toBe(销售);
    expect(日志.summary).toContain("上传人本人删");
    expect(JSON.parse(日志.detail!)).toMatchObject({ 上传人: 销售, 依据: "上传人本人", 传后分钟: 29 });
  });

  it("本人 31 分钟 → 403「超过 30 分钟」，附件还在、没有删除日志", async () => {
    const id = await 附件id(await 传一个(沟通id));
    await 传于(id, 31);
    const r = await 删一个(id);
    expect(r.status).toBe(403);
    expect(((await r.json()) as { error: string }).error).toBe(沟通附件超时话);
    expect(await 还在(id)).toBe(true);
    expect(await prisma.auditLog.count({ where: { entity: "Attachment", action: "delete" } })).toBe(0);
  });

  it("别人 30 分钟内也 403：同事、身为负责人的销售管理（项目负责人换成他）", async () => {
    const id = await 附件id(await 传一个(沟通id));
    当(同事);
    expect((await 删一个(id)).status).toBe(403);
    // 销售管理当上项目和客户的负责人：负责人也删不了别人传的
    await prisma.project.update({ where: { id: 项目 }, data: { ownerId: 销管 } });
    await prisma.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 销管 } });
    当(销管);
    expect((await 删一个(id)).status).toBe(403);
    expect(await 还在(id)).toBe(true);
  });

  it("负责人超时也不行（自己传的 31 分钟、负责人是销管）", async () => {
    await prisma.project.update({ where: { id: 项目 }, data: { ownerId: 销管 } });
    await prisma.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 销管 } });
    当(销管);
    const id = await 附件id(await 传一个(沟通id));
    await 传于(id, 31);
    expect((await 删一个(id)).status).toBe(403);
    expect(await 还在(id)).toBe(true);
  });

  it("系统管理员：任何时候都能删（超时 1 天的别人的附件），日志写系统管理员", async () => {
    const id = await 附件id(await 传一个(沟通id));
    await 传于(id, 24 * 60);
    当(老板, "ADMIN");
    expect((await 删一个(id)).status).toBe(200);
    expect(await 还在(id)).toBe(false);
    const 日志 = await prisma.auditLog.findFirstOrThrow({ where: { entity: "Attachment", action: "delete", entityId: id } });
    expect(日志.userId).toBe(老板);
    expect(JSON.parse(日志.detail!)).toMatchObject({ 上传人: 销售, 依据: "系统管理员" });
  });
});

describe("沟通附件删权of（纯函数）", () => {
  const m = (userId: string, bizRole: string) => ({ userId, deptId: null, bizRole, line: null, managerId: null, dottedManagerId: null });
  const org = 建组织(
    ["a", "b", "d"].map((id) => ({ id, role: "SALES", active: true })),
    [m("a", "sales"), m("b", "sales_mgr"), m("d", "director")],
    [],
  );
  const 传时 = new Date("2026-11-28T10:00:00Z");
  const 后 = (秒: number) => new Date(传时.getTime() + 秒 * 1000);
  it("本人：正好 30 分钟能删，30 分 1 秒不行；别人、没有上传人的老附件不行；系统管理员总能", () => {
    expect(沟通附件删权of({ id: "a" }, org, { userId: "a", createdAt: 传时 }, 后(1800))).toMatchObject({ 可删: true, 依据: "上传人本人" });
    expect(沟通附件删权of({ id: "a" }, org, { userId: "a", createdAt: 传时 }, 后(1801))).toMatchObject({ 可删: false });
    expect(沟通附件删权of({ id: "b" }, org, { userId: "a", createdAt: 传时 }, 后(60))).toMatchObject({ 可删: false });
    expect(沟通附件删权of({ id: "a" }, org, { userId: null, createdAt: 传时 }, 后(60))).toMatchObject({ 可删: false });
    expect(沟通附件删权of({ id: "d" }, org, { userId: null, createdAt: 传时 }, 后(99999))).toMatchObject({ 可删: true, 依据: "系统管理员" });
  });
  it("附件带删权（项目详情、客户详情沟通记录共用）：本人 30 分钟内给 限时 + 删截止、超时不给、系统管理员给 总；上传人 id 都不带出去", () => {
    const 刚传 = new Date(Date.now() - 5 * 60_000);
    const 附 = (传的人: string | null) => ({ id: "x", name: "n.png", mime: "image/png", size: 1, width: 1, height: 1, createdAt: 刚传.toISOString(), 有文件: true, 传的人 });
    const 止 = new Date(刚传.getTime() + 30 * 60_000).toISOString();
    const 本人内 = 附件带删权({ id: "a" }, org, 附("a"));
    expect(本人内).toMatchObject({ 可删: "限时", 删截止: 止 });
    const 超时 = 附件带删权({ id: "a" }, org, { ...附("a"), createdAt: new Date(Date.now() - 31 * 60_000).toISOString() });
    expect(超时.可删).toBeUndefined();
    const 管理员 = 附件带删权({ id: "d" }, org, { ...附(null), createdAt: new Date(Date.now() - 99 * 3600_000).toISOString() });
    expect(管理员.可删).toBe("总");
    expect(附件带删权({ id: "b" }, org, 附("a")).可删).toBeUndefined();
    expect(附件带删权(null, org, 附("a")).可删).toBeUndefined();
    for (const r of [本人内, 超时, 管理员, 附件带删权(null, org, 附("a"))]) expect("传的人" in r).toBe(false);
  });
});
