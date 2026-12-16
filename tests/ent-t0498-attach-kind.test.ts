/**
 * T-0498 项目附件选类型（服务端 + 规则）：
 *   - 各角色看到哪几类：凭证关着 / 没权限没有「回款凭证」「发票」，有权限才多出，各按各的旗
 *   - 改类型：只在四类之间；权限 = 现在能删这份附件的人（负责人、系统管理员）；同事、别的销售不行（直接调服务端也拦）；
 *     凭证 / 发票附件、沟通附件改不了；留操作日志；批量混类型各落各的格
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "QA", email: "qa-t0498", role: "SALES", title: "", avatar: null } as { id: string; name: string; email: string; role: string; title: string; avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => mocks.user, requireUser: async () => mocks.user }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 改附件类型Action } from "@/app/(app)/projects/[id]/attach-kind-actions";
import { POST as 传 } from "@/app/api/attachments/route";
import { GET as 列 } from "@/app/api/attachments/route";
import { 可选类型, 分类转类型, 类型转分类 } from "@/lib/project/attach-kind-rules";

const 附件夹 = fs.mkdtempSync(path.join(os.tmpdir(), "crm-t0498-"));
const 原数据夹 = process.env.CRM_DATA_DIR;
process.env.CRM_DATA_DIR = 附件夹;
afterAll(async () => {
  if (原数据夹 === undefined) delete process.env.CRM_DATA_DIR; else process.env.CRM_DATA_DIR = 原数据夹;
  fs.rmSync(附件夹, { recursive: true, force: true });
  await prisma.$disconnect();
});

let 老板: string, 负责人: string, 同事: string, 项目: string;
const 当 = (id: string, role = "SALES") => { mocks.user = { ...mocks.user, id, role, name: id }; };
const 传一个 = async (名: string, tag: string) => {
  const 体 = new TextEncoder().encode(`内容 ${名}`) as Uint8Array<ArrayBuffer>;
  const r = await 传(new Request(`http://x/api/attachments?projectId=${项目}&name=${encodeURIComponent(名)}&tag=${encodeURIComponent(tag)}`, { method: "POST", body: 体, headers: { "Content-Length": String(体.byteLength), "Content-Type": "application/pdf" } }));
  return { 状态: r.status, id: r.status === 200 ? ((await r.json()) as { 附件: { id: string } }).附件.id : "" };
};
const 格里 = async (tag: string) => ((await (await 列(new Request(`http://x/api/attachments?projectId=${项目}&tag=${encodeURIComponent(tag)}`))).json()) as { 附件: { name: string }[] }).附件.map((a) => a.name).sort();

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  const 人 = async (email: string, role: string, bizRole: string) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole } });
    return id;
  };
  老板 = await 人("t0498-boss", "ADMIN", "director");
  负责人 = await 人("t0498-s1", "SALES", "sales");
  同事 = await 人("t0498-s2", "SALES", "sales");
  const 客户 = (await prisma.customer.create({ data: { name: "QA-客户", phone: "13800004980", salesOwnerId: 负责人 } })).id;
  项目 = (await prisma.project.create({ data: { customerId: 客户, ownerId: 负责人, creatorId: 负责人, name: "QA-项目", phase: "线索", node: "潜客培育" } })).id;
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("各角色看到哪几类", () => {
  it("凭证关着：只有四类；开着且各按各的旗多出回款凭证 / 发票", () => {
    expect(可选类型({ 凭证开: false, 能传回款凭证: true, 能录发票: true })).toEqual(["合同", "方案", "验收", "其它"]);
    expect(可选类型({ 凭证开: true, 能传回款凭证: false, 能录发票: false })).toEqual(["合同", "方案", "验收", "其它"]);
    expect(可选类型({ 凭证开: true, 能传回款凭证: true, 能录发票: false })).toEqual(["合同", "方案", "验收", "其它", "回款凭证"]);
    expect(可选类型({ 凭证开: true, 能传回款凭证: false, 能录发票: true })).toEqual(["合同", "方案", "验收", "其它", "发票"]);
    expect(可选类型({ 凭证开: true, 能传回款凭证: true, 能录发票: true })).toEqual(["合同", "方案", "验收", "其它", "回款凭证", "发票"]);
  });
  it("只读的人：没有四类，只留自己有权的回款凭证 / 发票；都没权就一类不给", () => {
    expect(可选类型({ 凭证开: true, 能传回款凭证: true, 能录发票: true }, true)).toEqual(["回款凭证", "发票"]);
    expect(可选类型({ 凭证开: false, 能传回款凭证: true, 能录发票: true }, true)).toEqual([]);
  });
  it("界面的「验收」存成验收报告这一格，老附件没分类算其它", () => {
    expect(类型转分类("验收")).toBe("验收报告");
    expect(分类转类型("验收报告")).toBe("验收");
    expect(分类转类型(null)).toBe("其它");
  });
});

describe("批量混类型落对格 + 改类型", () => {
  it("混类型各落各的格；负责人改类型：移格、留日志；同类不重复写", async () => {
    当(负责人);
    const a = await 传一个("a.pdf", "合同"); const b = await 传一个("b.pdf", "验收报告"); await 传一个("c.pdf", "其它");
    expect(await 格里("合同")).toEqual(["a.pdf"]); expect(await 格里("验收报告")).toEqual(["b.pdf"]);
    expect(await 格里("其它")).toEqual(["c.pdf"]);
    const r = await 改附件类型Action(a.id, "方案", 项目);
    expect(r).toMatchObject({ ok: true, 变了: true });
    expect(await 格里("合同")).toEqual([]); expect(await 格里("方案")).toEqual(["a.pdf"]);
    const 日志 = await prisma.auditLog.findMany({ where: { entity: "Attachment", entityId: a.id, action: "update" } });
    expect(日志).toHaveLength(1);
    expect(日志[0].summary).toContain("合同"); expect(日志[0].summary).toContain("方案");
    expect(await 改附件类型Action(a.id, "方案", 项目)).toMatchObject({ ok: true, 变了: false });
    expect(await prisma.auditLog.count({ where: { entity: "Attachment", entityId: a.id, action: "update" } })).toBe(1);
    expect(await 改附件类型Action(b.id, "不是类型", 项目)).toMatchObject({ ok: false });
  });
  it("系统管理员能改；同事（不能删这份附件的人）直接调服务端也改不了，格不变、没日志", async () => {
    当(负责人);
    const a = await 传一个("a.pdf", "合同");
    当(同事);
    const 拒 = await 改附件类型Action(a.id, "其它", 项目);
    expect(拒.ok).toBe(false);
    expect(await 格里("合同")).toEqual(["a.pdf"]);
    expect(await prisma.auditLog.count({ where: { entity: "Attachment", entityId: a.id, action: "update" } })).toBe(0);
    当(老板, "ADMIN");
    expect(await 改附件类型Action(a.id, "其它", 项目)).toMatchObject({ ok: true, 变了: true });
  });
  it("回款凭证 / 发票附件、沟通附件不能从这里改", async () => {
    当(负责人);
    const 凭证 = await prisma.attachment.create({ data: { projectId: 项目, paymentId: "pay-x", name: "凭证.pdf", mime: "application/pdf", size: 1, sha256: "a", userId: 负责人 } });
    const 发票 = await prisma.attachment.create({ data: { projectId: 项目, invoiceId: "inv-x", name: "票.pdf", mime: "application/pdf", size: 1, sha256: "b", userId: 负责人 } });
    const 沟通 = await prisma.attachment.create({ data: { followUpId: "fu-x", name: "截图.png", mime: "image/png", size: 1, sha256: "c", userId: 负责人 } });
    for (const x of [凭证, 发票, 沟通]) {
      expect(await 改附件类型Action(x.id, "合同", 项目)).toMatchObject({ ok: false });
      expect((await prisma.attachment.findUniqueOrThrow({ where: { id: x.id } })).tag).toBeNull();
    }
  });
});
