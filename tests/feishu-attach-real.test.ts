/**
 * 飞书转来的微信附件挂到跟进（真测试库，权限链是网页上传同一条：认父记录 / 认附件父记录）。T-0389 第三段乙。
 * 钉住：负责人本人挂得上（图片按图片、假图片 / html / 视频 / 文件按下载文件）；同事挂不上（整批没存、写原因）；项目模式关着整批没存；
 *       超大小跳过、别的照挂；撤附件：上传人 30 分钟内删得了、超时删不了、系统管理员随时；清单外 id 不动；挂后的收尾（重算停表 / 三态）不抛。
 * 暂存根与附件目录都是临时目录；时间靠把附件入库时刻拨回去，不看真实今天。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const 罐 = vi.hoisted(() => ({
  user: { id: "", name: "QA", email: "qa-fa", role: "SALES", title: "", avatar: null } as { id: string; name: string; email: string; role: string; title: string; avatar: null },
  项目模式: true,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => 罐.user, requireUser: async () => 罐.user }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: 罐.项目模式 }) };
});

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import "@/app/api/attachments/access"; // 认附件父记录开机时登记，这里照样登记（T-1798）
import { 记项目沟通Action } from "@/actions/project-followup-actions";
import { 暂存附件们, 挂附件们, 真挂依赖, 撤附件, 挂后收尾, 清暂存 } from "@/packs/feishu/lib/feishu-attach";

const 数据夹 = fs.mkdtempSync(path.join(os.tmpdir(), "crm-fattach-"));
const 原数据夹 = process.env.CRM_DATA_DIR;
process.env.CRM_DATA_DIR = 数据夹;
const 根 = path.join(数据夹, "stage");
afterAll(async () => {
  if (原数据夹 === undefined) delete process.env.CRM_DATA_DIR;
  else process.env.CRM_DATA_DIR = 原数据夹;
  fs.rmSync(数据夹, { recursive: true, force: true });
  await prisma.$disconnect();
});

let 老板: string, 销售: string, 同事: string, 沟通id: string;
const 当 = (id: string, role = "SALES") => { 罐.user = { ...罐.user, id, role, name: id }; };
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
const 入站 = "inbound_real_1";
const 暂 = (项们: { 类: "图片" | "视频" | "文件"; 名: string; 字节: Uint8Array }[]) => 暂存附件们(入站, 项们, 根);
const 我 = () => ({ id: 罐.user.id, name: 罐.user.name });
const 挂 = async (序们: number[]) => 挂附件们(沟通id, 序们, 入站, await 真挂依赖(罐.user), 根);
const 传于 = async (id: string, 分钟: number) => {
  const 行 = await raw.attachment.findUniqueOrThrow({ where: { id }, select: { createdAt: true } });
  return raw.attachment.update({ where: { id }, data: { createdAt: new Date(行.createdAt.getTime() - 分钟 * 60_000) } });
};

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  罐.项目模式 = true;
  fs.rmSync(根, { recursive: true, force: true });
  const 人 = async (email: string, role: string, bizRole: string) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole } });
    return id;
  };
  老板 = await 人("fa-boss", "ADMIN", "director");
  销售 = await 人("fa-s1", "SALES", "sales");
  同事 = await 人("fa-s2", "SALES", "sales");
  const 客户 = (await prisma.customer.create({ data: { contacts: { create: { name: "王经理", isPrimary: true } }, name: "QA-沟通客户", phone: "13800001190", salesOwnerId: 销售 } })).id;
  const 项目 = (await prisma.project.create({ data: { customerId: 客户, ownerId: 销售, creatorId: 销售, name: "QA-沟通项目", phase: "线索", node: "潜客培育" } })).id;
  当(销售);
  const r = await 记项目沟通Action(项目, { type: "PHONE", content: "电话聊了报价", occurredAt: "2000-10-20 10:00", 阶段: "线索", 明确回复: true, 下一步: "周五前发报价单" } as never);
  if (!r.ok) throw new Error(r.error);
  沟通id = r.followUpId!;
});
afterEach(() => {
  vi.unstubAllEnvs();
  清暂存(入站, 根);
});

describe("挂附件（真库）", () => {
  it("负责人本人：真图片按图片收；假扩展名图片、html、视频、文件按下载文件（聊天记录类型），不放宽；留操作记录", async () => {
    暂([
      { 类: "图片", 名: "现场.png", 字节: PNG },
      { 类: "图片", 名: "假图.png", 字节: new TextEncoder().encode("<html>x</html>") },
      { 类: "文件", 名: "页.html", 字节: new TextEncoder().encode("<script>alert(1)</script>") },
      { 类: "视频", 名: "演示.mp4", 字节: new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]) },
      { 类: "文件", 名: "方案.pdf", 字节: new Uint8Array([0x25, 0x50, 0x44, 0x46]) },
    ]);
    const r = await 挂([0, 1, 2, 3, 4]);
    expect(r.没存).toEqual([]);
    expect(r.存了.length).toBe(5);
    const 行们 = await prisma.attachment.findMany({ where: { followUpId: 沟通id }, orderBy: { name: "asc" } });
    const 按名 = new Map(行们.map((a) => [a.name, a]));
    expect(按名.get("现场.png")).toMatchObject({ mime: "image/png", tag: null });
    for (const n of ["假图.png", "页.html", "演示.mp4", "方案.pdf"]) expect(按名.get(n), n).toMatchObject({ mime: "application/octet-stream", tag: "聊天记录" });
    expect(await prisma.auditLog.count({ where: { entity: "Attachment", action: "create" } })).toBe(5);
    await expect(挂后收尾(沟通id)).resolves.toBeUndefined();
  });

  it("同事（不是负责人也不是记这条的人）：整批没存，原因同一句，库里没附件", async () => {
    暂([{ 类: "图片", 名: "a.png", 字节: PNG }, { 类: "文件", 名: "b.pdf", 字节: PNG }]);
    当(同事);
    const r = await 挂([0, 1]);
    expect(r.存了).toEqual([]);
    expect(r.没存.map((x) => x.名)).toEqual(["a.png", "b.pdf"]);
    expect(new Set(r.没存.map((x) => x.原因)).size).toBe(1);
    expect(await prisma.attachment.count()).toBe(0);
  });

  it("项目模式关着：整批没存并写「此版本未开放」", async () => {
    暂([{ 类: "图片", 名: "a.png", 字节: PNG }]);
    罐.项目模式 = false;
    const r = await 挂([0]);
    expect(r.存了).toEqual([]);
    expect(r.没存[0].原因).toContain("未开放");
  });

  it("超大小的跳过、别的照挂；清单外序号记「文件已经不在了」", async () => {
    暂([{ 类: "视频", 名: "大.mp4", 字节: new Uint8Array(20 * 1024 * 1024 + 1) }, { 类: "图片", 名: "a.png", 字节: PNG }]);
    const r = await 挂([0, 1, 9]);
    expect(r.没存.map((x) => x.名)).toEqual(["大.mp4", ""]);
    expect(r.没存[1].原因).toBe("文件已经不在了");
    expect(r.存了.map((x) => x.名)).toEqual(["a.png"]);
  });
});

describe("撤附件（真库）", () => {
  const 挂一个 = async () => {
    暂([{ 类: "图片", 名: "a.png", 字节: PNG }]);
    return (await 挂([0])).存了[0].附件id;
  };
  it("上传人本人 29 分钟内能撤；撤了没了并留日志", async () => {
    const id = await 挂一个();
    await 传于(id, 29);
    expect(await 撤附件(id, 我(), 沟通id)).toBeNull();
    expect(await prisma.attachment.findUnique({ where: { id } })).toBeNull();
    expect(await prisma.auditLog.count({ where: { entity: "Attachment", action: "delete", entityId: id } })).toBe(1);
  });
  it("超过 30 分钟本人撤不了（回原因、附件还在）；系统管理员随时能撤", async () => {
    const id = await 挂一个();
    await 传于(id, 31);
    const 话 = await 撤附件(id, 我(), 沟通id);
    expect(话).toBeTruthy();
    expect(await prisma.attachment.findUnique({ where: { id } })).not.toBeNull();
    当(老板, "ADMIN");
    expect(await 撤附件(id, 我(), 沟通id)).toBeNull();
    expect(await prisma.attachment.findUnique({ where: { id } })).toBeNull();
  });
  it("别人撤不了；限定的跟进 id 对不上（伪造 / 别的跟进）当不存在，不动", async () => {
    const id = await 挂一个();
    当(同事);
    expect(await 撤附件(id, 我(), 沟通id)).toBeTruthy();
    当(销售);
    expect(await 撤附件(id, 我(), "别的跟进id")).toBeNull();
    expect(await prisma.attachment.findUnique({ where: { id } })).not.toBeNull();
  });
});
