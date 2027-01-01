/**
 * 企业版沟通记录 P3（10-31）：F-跟进-08 记沟通时顺手标卡点、F-跟进-07 沟通记录挂截图 / 录音、M-权限-09 谁能改删沟通。
 *
 * 钉的是：
 *   - 卡点（lib/project-core/blocker-rules.ts 沟通卡点）：没给、类型「暂无卡点」或没选 → 不生成（描述写了也不生成，11-01 答复 #5）；选了别的类型 → 生成，
 *     影响没选按默认；11-19 起阻碍原因必填（没选 / 纯空格报「请选阻碍原因」）、标题和描述不再要、不写占位；坏取值报错、一行不写
 *   - 记项目沟通Action 带卡点：生成的卡点挂在这条沟通上、标题存空、显示名「类型 · 原因」；暂无 + 空描述一个卡点都不建；没选原因整条不记；客户页带的标题 / 状态 / 时长 / 参与人 / 联系人一次存好
 *   - 附件：?followUpId= 记这条的本人能传截图、录音（m4a 没类型按扩展名认），别的文件 415；同事传 403；
 *     删 = 上传人本人 30 分钟内、系统管理员（P-删-11，11-28 起；超时、别人、身为负责人的管理细节见 ent-e490-b-attach-del.test.ts），同事 403 附件原样；没挂项目的沟通、项目模式关着 404；沟通进回收站附件不当孤儿清
 *   - 权限（M-权限-09 原口径，11-09）：管理以下（销售负责人本人也算）改、删都被拒（原样还在）；本人刚记的也删不了（P-沟通-01），AI 卡片撤销照常；
 *     身为负责人的销售管理能改能删；账号主管不放行；总管理改不了、删得了，删了是软删、老板回收站里看得到
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "QA", email: "qa-p3", role: "SALES", title: "", avatar: null } as { id: string; name: string; email: string; role: string; title: string; avatar: null },
  项目模式: true,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => mocks.user, requireUser: async () => mocks.user }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: mocks.项目模式 }) };
});

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 改项目沟通, 删项目沟通 } from "@/app/(app)/projects/actions";
import { 记项目沟通Action } from "@/actions/project-followup-actions";
import { deleteFollowUp } from "@/app/(app)/customers/[id]/actions";
import { undoProposal } from "@/app/(app)/dashboard/apply";
import { 沟通卡点, 默认卡点默认, 缺原因话, 卡点角色键, 默认卡点角色开关 } from "@/lib/project-core/blocker-rules";
import { 能改沟通of, 能删沟通of, 负责人能改of, 能改这条沟通, 能删沟通, 不能改沟通话, 不能删沟通话, 本人改沟通过时话 } from "@/lib/enterprise/follow-perm";
import { 建组织 } from "@/lib/project-core/org-core";
import { 回收站列表 } from "@/lib/enterprise/soft-delete";
import { 清孤儿 } from "@/lib/biz-core/attachments";
import { POST as 传, GET as 列 } from "@/app/api/attachments/route";
import { DELETE as 删 } from "@/app/api/attachments/[id]/route";

const 附件夹 = fs.mkdtempSync(path.join(os.tmpdir(), "crm-p3fu-"));
const 原数据夹 = process.env.CRM_DATA_DIR;
process.env.CRM_DATA_DIR = 附件夹;
afterAll(async () => {
  if (原数据夹 === undefined) delete process.env.CRM_DATA_DIR;
  else process.env.CRM_DATA_DIR = 原数据夹;
  fs.rmSync(附件夹, { recursive: true, force: true });
  await prisma.$disconnect();
});

let 老板: string, 经理: string, 销管: string, 销售: string, 同事: string, 客户: string, 别的客户: string, 项目: string;
const 当 = (id: string, role = "SALES") => { mocks.user = { ...mocks.user, id, role, name: id }; };
const 沟通 = (x: Record<string, unknown> = {}) => ({ type: "PHONE", content: "电话聊了报价", occurredAt: "2026-10-20 10:00", 阶段: "线索", 明确回复: true, 下一步: "周五前发报价单", ...x });
const 记一条 = async (x: Record<string, unknown> = {}, 卡点?: Parameters<typeof 记项目沟通Action>[2]) => {
  const r = await 记项目沟通Action(项目, 沟通(x) as never, 卡点);
  if (!r.ok) throw new Error(r.error);
  return r;
};
/** 记下来超过 AI 卡片撤销窗口（10 分钟）了 */
const 变老 = (id: string) => raw.followUp.update({ where: { id }, data: { createdAt: new Date(Date.now() - 60 * 60_000) } });

const 字节 = (s: string) => new TextEncoder().encode(s) as Uint8Array<ArrayBuffer>;
const 传一个 = (followUpId: string, 名字 = "截图.png", 类型 = "image/png") => {
  const 体 = 字节(`\x89PNG ${名字}`);
  const headers: Record<string, string> = { "Content-Length": String(体.byteLength) };
  if (类型) headers["Content-Type"] = 类型;
  return 传(new Request(`http://x/api/attachments?followUpId=${followUpId}&name=${encodeURIComponent(名字)}`, { method: "POST", body: 体, headers }));
};
const 附件id = async (r: Response) => ((await r.json()) as { 附件: { id: string } }).附件.id;
const 删一个 = (id: string) => 删(new Request(`http://x/api/attachments/${id}`, { method: "DELETE" }), { params: Promise.resolve({ id }) });
const 还在 = async (id: string) => !!(await prisma.attachment.findUnique({ where: { id } }));

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  mocks.项目模式 = true;
  await resetDb();
  invalidateSettingsCache();
  const 人 = async (email: string, role = "SALES", bizRole?: string) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
    if (bizRole) await prisma.entMember.create({ data: { userId: id, bizRole } });
    return id;
  };
  // 11-01 权限只认业务角色：老板 = 总管理（director）；经理只有账号 MANAGER、没设业务角色 = 什么都不能做
  老板 = await 人("p3-boss", "ADMIN", "director");
  经理 = await 人("p3-mgr", "MANAGER");
  销管 = await 人("p3-smgr", "SALES", "sales_mgr");
  销售 = await 人("p3-s1", "SALES", "sales");
  同事 = await 人("p3-s2", "SALES", "sales");
  客户 = (await prisma.customer.create({ data: { contacts: { create: { name: "王经理", isPrimary: true } }, name: "QA-沟通客户", phone: "13800001103", salesOwnerId: 销售 } })).id;
  别的客户 = (await prisma.customer.create({ data: { contacts: { create: { name: "王经理", isPrimary: true } }, name: "QA-别的客户", phone: "13800001104", salesOwnerId: 销售 } })).id;
  项目 = (await prisma.project.create({ data: { customerId: 客户, ownerId: 销售, creatorId: 销售, name: "QA-沟通项目", phase: "线索", node: "潜客培育" } })).id;
  当(销售);
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("F-跟进-08 卡点：生成 / 不生成", () => {
  const 默 = 默认卡点默认;
  it("没给、暂无卡点 + 描述空、什么都没选 → 不生成", () => {
    expect(沟通卡点(null, 默)).toBeNull();
    expect(沟通卡点(undefined, 默)).toBeNull();
    expect(沟通卡点({}, 默)).toBeNull();
    expect(沟通卡点({ type: "暂无卡点", impact: null, description: "" }, 默)).toBeNull();
    expect(沟通卡点({ type: "暂无卡点", impact: "项目暂停", description: "   " }, 默)).toBeNull();
    // 11-01 答复 #5：选暂无就不生成，描述写了也一样
    expect(沟通卡点({ type: "暂无卡点", description: "预算还没批" }, 默)).toBeNull();
    expect(沟通卡点({ description: "等对方技术评估" }, 默)).toBeNull();
  });
  it("选了别的类型 → 生成；影响没选按默认；描述不再写占位", () => {
    expect(沟通卡点({ type: "重要卡点", reasons: ["需求变更"] }, 默)).toEqual({ type: "重要卡点", impact: 默.默认影响, reasons: ["需求变更"], title: undefined, description: undefined });
    // 老调用方还传单个阻碍主体：不归类、不往下传（B9）
    const 老 = 沟通卡点({ type: "中度卡点", impact: "项目暂停", description: "x", obstacle: "价格", reasons: ["其他"] } as never, 默);
    expect(老).toMatchObject({ impact: "项目暂停" });
    expect(老).not.toHaveProperty("obstacle");
    expect(沟通卡点({ type: "轻度卡点", reasons: ["其他"] }, 默)).toMatchObject({ reasons: ["其他"] });
  });
  it("11-19 选了类型没选阻碍原因 → 报「请选阻碍原因」；空白、纯空格不算", () => {
    expect(沟通卡点({ type: "重要卡点" }, 默)).toEqual({ error: 缺原因话 });
    expect(沟通卡点({ type: "重要卡点", reasons: [] }, 默)).toEqual({ error: 缺原因话 });
    expect(沟通卡点({ type: "轻度卡点", reasons: ["", "   "] }, 默)).toEqual({ error: 缺原因话 });
    expect(沟通卡点({ type: "轻度卡点", reasons: "  " }, 默)).toEqual({ error: 缺原因话 });
    // 暂无卡点：原因空也不报，照旧不生成
    expect(沟通卡点({ type: "暂无卡点", reasons: [] }, 默)).toBeNull();
  });
  it("坏取值报错", () => {
    expect(沟通卡点({ type: "瞎填" }, 默)).toHaveProperty("error");
    expect(沟通卡点({ type: "重要卡点", impact: "瞎填" }, 默)).toHaveProperty("error");
    expect(沟通卡点("重要卡点" as never, 默)).toHaveProperty("error");
    expect(沟通卡点({ type: "轻度卡点", reasons: ["其他"], description: "字".repeat(501) }, 默)).toHaveProperty("error");
  });

  it("记沟通带卡点：暂无 + 空描述一个都不建；选了重要卡点建一个、挂在这条沟通上", async () => {
    const 没 = await 记一条({}, { type: "暂无卡点", impact: null, description: "" });
    expect(没).not.toHaveProperty("卡点");
    expect(没).not.toHaveProperty("卡点没发");
    expect(await prisma.entBlocker.count()).toBe(0);

    const 有 = await 记一条({}, { type: "重要卡点", impact: "项目暂停", reasons: ["价格预算分歧", "  ", "客户自填的原因"] });
    expect(有).toMatchObject({ ok: true, 卡点: expect.stringMatching(/^BLK/) });
    const 卡 = await prisma.entBlocker.findFirstOrThrow({ include: { reasons: { include: { reason: true } } } });
    // 11-19：标题、描述不再写（存空），第一个原因记进 obstacle；自填的原因进字典「待审核」
    expect(卡).toMatchObject({ followUpId: 有.followUpId, projectId: 项目, customerId: 客户, type: "重要卡点", impact: "项目暂停", obstacle: "价格预算分歧", title: "", description: "", creatorId: 销售 });
    expect(卡.reasons.map((l) => l.reason.name).sort()).toEqual(["价格预算分歧", "客户自填的原因"].sort());
    expect(await prisma.entBlockerReason.findUniqueOrThrow({ where: { name: "客户自填的原因" } })).toMatchObject({ status: "待审核" });
    expect(await prisma.entBlocker.count()).toBe(1);
  });

  it("11-19 零宽字符不算原因：只有零宽字符的拦；带零宽字符的认成字典里那条，不新建近似重复的待审核原因", async () => {
    expect(沟通卡点({ type: "轻度卡点", reasons: ["\u200b", "\ufeff \u2060"] }, 默)).toEqual({ error: 缺原因话 });
    expect(await 记项目沟通Action(项目, 沟通() as never, { type: "轻度卡点", reasons: ["\u200b"] })).toMatchObject({ ok: false, error: `卡点：${缺原因话}` });
    expect(await prisma.followUpProject.count({ where: { projectId: 项目 } })).toBe(0);
    await 记一条({}, { type: "轻度卡点", reasons: ["需求变更\u200b", "\u200c需求变更"] });
    const 卡 = await prisma.entBlocker.findFirstOrThrow({ include: { reasons: { include: { reason: true } } } });
    expect(卡.reasons.map((l) => l.reason.name)).toEqual(["需求变更"]);
    expect(await prisma.entBlockerReason.count({ where: { status: "待审核" } })).toBe(0);
  });

  it("11-19 先查后写：原因已停用（没并到别处）、没有发卡点的权限 → 整条拦下说清原因，沟通也不写；停用但并进别的原因的照常", async () => {
    await 记一条({}, { type: "轻度卡点", reasons: ["其他"] });  // 先补上种子字典
    await prisma.entBlocker.deleteMany();
    await prisma.followUpProject.deleteMany();
    const 沟通数 = await prisma.followUp.count();
    await prisma.entBlockerReason.update({ where: { name: "需求变更" }, data: { status: "停用" } });
    expect(await 记项目沟通Action(项目, 沟通() as never, { type: "中度卡点", reasons: ["需求变更"] })).toEqual({ ok: false, error: "卡点：阻碍原因「需求变更」已停用，换一个" });
    expect(await prisma.followUp.count()).toBe(沟通数);
    expect(await prisma.entBlocker.count()).toBe(0);
    // 停用了但并进「其他」：照常记，挂的是「其他」
    const 其他 = await prisma.entBlockerReason.findUniqueOrThrow({ where: { name: "其他" } });
    await prisma.entBlockerReason.update({ where: { name: "需求变更" }, data: { mergedIntoId: 其他.id } });
    expect(await 记项目沟通Action(项目, 沟通() as never, { type: "中度卡点", reasons: ["需求变更"] })).toMatchObject({ ok: true, 卡点: expect.any(String) });
    expect((await prisma.entBlockerReasonLink.findFirstOrThrow({ include: { reason: true } })).reason.name).toBe("其他");
    // 销售这个业务角色的卡点关了：没权限发卡点 → 整条拦下（原来是沟通记上、卡点没发）
    await setSetting(卡点角色键, { ...默认卡点角色开关, 启用: { ...默认卡点角色开关.启用, sales: false } });
    invalidateSettingsCache();
    const 前 = await prisma.followUp.count();
    expect(await 记项目沟通Action(项目, 沟通() as never, { type: "中度卡点", reasons: ["其他"] })).toMatchObject({ ok: false, error: expect.stringMatching(/^卡点：你的业务角色没开卡点/) });
    expect(await prisma.followUp.count()).toBe(前);
    // 不带卡点（暂无）照常记
    expect(await 记项目沟通Action(项目, 沟通() as never, { type: "暂无卡点", reasons: [] })).toMatchObject({ ok: true });
  });

  it("11-19 选了类型没选阻碍原因：整条不记（沟通、卡点都不建）", async () => {
    expect(await 记项目沟通Action(项目, 沟通() as never, { type: "中度卡点", reasons: ["   "] })).toMatchObject({ ok: false, error: `卡点：${缺原因话}` });
    expect(await prisma.followUpProject.count({ where: { projectId: 项目 } })).toBe(0);
    expect(await prisma.entBlocker.count()).toBe(0);
  });

  it("卡点取值坏的：整条不记（沟通、卡点都不建）", async () => {
    expect(await 记项目沟通Action(项目, 沟通() as never, { type: "瞎填" })).toMatchObject({ ok: false, error: expect.stringContaining("卡点") });
    expect(await prisma.followUpProject.count({ where: { projectId: 项目 } })).toBe(0);
    expect(await prisma.entBlocker.count()).toBe(0);
  });

  it("没开项目模式：不建沟通也不建卡点", async () => {
    mocks.项目模式 = false;
    expect(await 记项目沟通Action(项目, 沟通() as never, { type: "重要卡点" })).toMatchObject({ ok: false });
    expect(await prisma.followUp.count()).toBe(0);
    expect(await prisma.entBlocker.count()).toBe(0);
  });
});

describe("F-跟进-06 客户页「更多」里的格子一次存好（额外）", () => {
  it("标题、状态、时长、参与人、另选的联系人都落库", async () => {
    const 联系人 = (await prisma.contact.create({ data: { customerId: 客户, name: "对接人" } })).id;
    const r = await 记一条({ 额外: { title: "报价沟通", contactId: 联系人, status: "待处理", durationMinutes: 1.5, participants: "甲、乙" } });
    expect(await prisma.followUp.findUniqueOrThrow({ where: { id: r.followUpId } })).toMatchObject({
      title: "报价沟通", contactId: 联系人, status: "待处理", duration: 90, participants: "甲、乙", ownerId: 销售,
    });
  });
  it("别家客户的联系人、坏状态：挡下，一条不记", async () => {
    const 外人 = (await prisma.contact.create({ data: { customerId: 别的客户, name: "外人" } })).id;
    expect(await 记项目沟通Action(项目, 沟通({ 额外: { contactId: 外人 } }) as never)).toMatchObject({ ok: false, error: expect.stringContaining("联系人") });
    expect(await 记项目沟通Action(项目, 沟通({ 额外: { status: "瞎填" } }) as never)).toMatchObject({ ok: false });
    expect(await prisma.followUp.count()).toBe(0);
  });
});

describe("F-跟进-07 沟通记录挂截图、录音", () => {
  it("本人传截图、录音（m4a 没类型按扩展名认）挂在这条沟通上；别的文件 415", async () => {
    const { followUpId } = await 记一条();
    const 图 = await 传一个(followUpId!);
    expect(图.status).toBe(200);
    const 图id = await 附件id(图);
    expect(await prisma.attachment.findUniqueOrThrow({ where: { id: 图id } })).toMatchObject({ followUpId, projectId: null, mime: "image/png" });

    const 音 = await 传一个(followUpId!, "通话.m4a", "");
    expect(音.status).toBe(200);
    expect((await prisma.attachment.findUniqueOrThrow({ where: { id: await 附件id(音) } })).mime).toBe("audio/mp4");
    expect((await 传一个(followUpId!, "录音.mp3", "audio/mpeg")).status).toBe(200);

    expect((await 传一个(followUpId!, "合同.pdf", "application/pdf")).status).toBe(415);
    const 列表 = await 列(new Request(`http://x/api/attachments?followUpId=${followUpId}`));
    expect(列表.status).toBe(200);
    expect(((await 列表.json()) as { 附件: unknown[] }).附件).toHaveLength(3);
  });

  it("同事（不是记这条的）传、删 403；经理、销售负责人删不掉；系统管理员删得掉", async () => {
    const { followUpId } = await 记一条();
    const id = await 附件id(await 传一个(followUpId!));
    const 第二个 = await 附件id(await 传一个(followUpId!));
    当(同事);
    expect((await 传一个(followUpId!)).status).toBe(403);
    expect((await 删一个(id)).status).toBe(403);
    expect(await 还在(id)).toBe(true);
    // 权限只认业务角色：账号 MANAGER 不放行；V3.5.1 删附件 = 负责人本人或系统管理员
    当(经理, "MANAGER");
    expect((await 删一个(id)).status).toBe(403);
    expect(await 还在(id)).toBe(true);
    // P-删-11（E-490 第 6 条）：删 = 上传人本人 30 分钟内、系统管理员；这里的销售就是上传人，30 分钟内能删（超时、别人的口径见 ent-e490-b-attach-del.test.ts）
    当(销售);
    expect((await 删一个(第二个)).status).toBe(200);
    expect(await 还在(第二个)).toBe(false);
    当(老板, "ADMIN");
    expect((await 删一个(id)).status).toBe(200);
    expect(await 还在(id)).toBe(false);
  });

  it("没挂项目的沟通、项目模式关着：404", async () => {
    const 光杆 = await prisma.followUp.create({ data: { customerId: 客户, ownerId: 销售, type: "PHONE", title: "", content: "客户页记的", status: "已完成", occurredAt: new Date() } });
    expect((await 传一个(光杆.id)).status).toBe(404);
    const { followUpId } = await 记一条();
    mocks.项目模式 = false;
    expect((await 传一个(followUpId!)).status).toBe(404);
    expect(await prisma.attachment.count()).toBe(0);
  });

  it("清孤儿：沟通进了回收站附件留着（能恢复），彻底删了才清", async () => {
    const { followUpId } = await 记一条();
    const id = await 附件id(await 传一个(followUpId!));
    await raw.followUp.update({ where: { id: followUpId! }, data: { deletedAt: new Date() } });
    await 清孤儿(raw, 附件夹, Date.now() + 48 * 3600 * 1000, true);
    expect(await raw.attachment.findUnique({ where: { id } })).not.toBeNull();
    await raw.followUpProject.deleteMany({ where: { followUpId: followUpId! } });
    await raw.followUp.delete({ where: { id: followUpId! } });
    // 第一次只记下「没了」的时间，满 1 天再清
    const 起 = Date.now();
    await 清孤儿(raw, 附件夹, 起, true);
    expect(await raw.attachment.findUnique({ where: { id } })).not.toBeNull();
    await 清孤儿(raw, 附件夹, 起 + 25 * 3600 * 1000, true);
    expect(await raw.attachment.findUnique({ where: { id } })).toBeNull();
  });
});

describe("M-权限-09 谁能改删沟通", () => {
  it("能改沟通of / 能删沟通of（11-09 原口径）：管理以下改、删都不行；改 = 身为负责人的管理；删 = 系统管理员或身为负责人的管理", () => {
    const org = 建组织(
      [{ id: "总", role: "SALES", active: true }, { id: "销管", role: "SALES", active: true }, { id: "销", role: "SALES", active: true }, { id: "市", role: "SALES", active: true }, { id: "渠", role: "SALES", active: true }, { id: "组员", role: "SALES", active: true }],
      [
        { userId: "总", deptId: null, bizRole: "director", line: null, managerId: null, dottedManagerId: null },
        { userId: "销管", deptId: null, bizRole: "sales_mgr", line: null, managerId: null, dottedManagerId: null },
        { userId: "销", deptId: null, bizRole: "sales", line: "外贸", managerId: "销管", dottedManagerId: null },
        { userId: "市", deptId: null, bizRole: "marketing_mgr", line: null, managerId: null, dottedManagerId: null },
        { userId: "渠", deptId: null, bizRole: "channel_ops", line: null, managerId: null, dottedManagerId: null },
        { userId: "组员", deptId: null, bizRole: "project_ops", line: null, managerId: null, dottedManagerId: null },
      ],
      [],
    );
    // 权限只认业务角色：org 没给一律拒
    expect(能改沟通of({ id: "销", role: "SALES" }, ["销"], null)).toBe(false);
    expect(能删沟通of({ id: "x", role: "ADMIN" }, ["x"], null)).toBe(false);
    // 管理以下（负责人本人也算）：销售、渠运负责人，项目组员，改、删都不行
    for (const x of ["销", "渠", "组员"]) {
      expect(能改沟通of({ id: x, role: "SALES" }, [x], org)).toBe(false);
      expect(能删沟通of({ id: x, role: "SALES" }, [x], org)).toBe(false);
    }
    // 待办、计划、联系人（客户事项挡）照旧按负责人：销售负责人还能改
    expect(负责人能改of({ id: "销", role: "SALES" }, ["销"], org)).toBe(true);
    expect(负责人能改of({ id: "组员", role: "SALES" }, ["组员"], org)).toBe(false);
    // 改：身为负责人的销售管理；不是负责人的上级、总管理、市场管理都改不了
    expect(能改沟通of({ id: "销管", role: "SALES" }, ["销管"], org)).toBe(true);
    expect(能改沟通of({ id: "销管", role: "SALES" }, ["销"], org)).toBe(false);
    expect(能改沟通of({ id: "总", role: "SALES" }, ["销"], org)).toBe(false);
    expect(能改沟通of({ id: "市", role: "SALES" }, ["市"], org)).toBe(false);
    // 删：系统管理员（总管理没设业务线）谁的都能删；身为负责人的销售管理能删；上级删下属的、市场管理不行
    expect(能删沟通of({ id: "总", role: "SALES" }, ["销"], org)).toBe(true);
    expect(能删沟通of({ id: "总", role: "SALES" }, [], org)).toBe(true);
    expect(能删沟通of({ id: "销管", role: "SALES" }, ["销管"], org)).toBe(true);
    expect(能删沟通of({ id: "销管", role: "SALES" }, ["销", null], org)).toBe(false);
    expect(能删沟通of({ id: "市", role: "SALES" }, ["市"], org)).toBe(false);
  });

  it("不是企业版：照旧谁都能改删（团队版的规矩不在这里管）", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    expect(await 能改这条沟通({ id: 销售, role: "SALES" }, { customerId: 客户 })).toBe(true);
    expect(await 能删沟通({ id: 销售, role: "SALES" }, { customerId: 客户 })).toBe(true);
  });

  it("11-09 原口径：销售负责人本人改（过了 30 分钟）、删都不行（原样还在）；同事也不行；身为负责人的销售管理能改、能删（软删）", async () => {
    const { followUpId } = await 记一条();
    const id = followUpId!;
    // 11-19 起记录人本人 30 分钟内能改（ent-followup-edit-30min）：这里钉过了时限的
    await 变老(id);
    expect(await 改项目沟通(项目, id, { type: "WECHAT", content: "负责人想改", occurredAt: "2026-10-19 09:30" })).toEqual({ ok: false, error: 本人改沟通过时话 });
    expect(await 删项目沟通(项目, id)).toEqual({ ok: false, error: 不能删沟通话 });
    expect(await deleteFollowUp(id, 客户)).toEqual({ ok: false, error: 不能删沟通话 });
    当(同事);
    expect(await 改项目沟通(项目, id, { type: "WECHAT", content: "同事想改", occurredAt: "2026-10-19 09:30" })).toMatchObject({ ok: false });
    expect(await deleteFollowUp(id, 客户)).toEqual({ ok: false, error: 不能删沟通话 });
    const 原样 = await raw.followUp.findUniqueOrThrow({ where: { id } });
    expect(原样.content).toBe("电话聊了报价");
    expect(原样.deletedAt).toBeNull();
    // 客户、项目交给销售管理：管理是负责人了，能改能删
    await raw.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 销管 } });
    await raw.project.update({ where: { id: 项目 }, data: { ownerId: 销管 } });
    当(销管);
    expect(await 改项目沟通(项目, id, { type: "WECHAT", content: "销售管理改过", occurredAt: "2026-10-19 09:30" })).toEqual({ ok: true });
    expect((await prisma.followUp.findUniqueOrThrow({ where: { id } })).content).toBe("销售管理改过");
    await 变老(id);
    expect(await 删项目沟通(项目, id)).toMatchObject({ ok: true });
    expect((await raw.followUp.findUnique({ where: { id }, select: { deletedAt: true } }))?.deletedAt).toBeInstanceOf(Date);
  });

  it("P-沟通-01：不是负责人的本人刚记的也删不了（本人撤销去掉了），原样还在", async () => {
    const f = await prisma.followUp.create({ data: { customerId: 客户, ownerId: 同事, type: "PHONE", title: "", content: "同事刚记的", status: "已完成", occurredAt: new Date() } });
    当(同事);
    expect(await deleteFollowUp(f.id, 客户)).toEqual({ ok: false, error: 不能删沟通话 });
    expect((await raw.followUp.findUnique({ where: { id: f.id }, select: { deletedAt: true } }))?.deletedAt).toBeNull();
  });

  it("P-沟通-01：AI 卡片撤销照常——本人 10 分钟内的能撤（软删）；别人的、过了 10 分钟的不撤", async () => {
    // AI 卡确认时留痕记下跟进 id（审核 11-18 权限 P2-8：撤销只认 AI 卡建的那条）
    const 新 = async () => {
      const f = await prisma.followUp.create({ data: { customerId: 客户, ownerId: 同事, type: "PHONE", title: "", content: "AI 记的", status: "已完成", occurredAt: new Date() } });
      await raw.auditLog.create({ data: { userId: 同事, userName: "同事", action: "ai_apply", entity: "Ai", entityId: "add_followup", summary: "确认 AI 建议", detail: JSON.stringify({ 跟进: f.id }) } });
      return f;
    };
    const 软删了 = async (id: string) => (await raw.followUp.findUnique({ where: { id }, select: { deletedAt: true } }))?.deletedAt instanceof Date;
    const 一 = await 新();
    当(同事);
    expect(await undoProposal({ kind: "add_followup", id: 一.id, customerId: 客户 } as never)).toEqual({ ok: true });
    expect(await 软删了(一.id)).toBe(true);
    const 二 = await 新();
    当(销管);
    expect(await undoProposal({ kind: "add_followup", id: 二.id, customerId: 客户 } as never)).toMatchObject({ ok: false });
    expect(await 软删了(二.id)).toBe(false);
    当(同事);
    await 变老(二.id);
    expect(await undoProposal({ kind: "add_followup", id: 二.id, customerId: 客户 } as never)).toMatchObject({ ok: false, error: expect.stringContaining("10 分钟") });
    expect(await 软删了(二.id)).toBe(false);
  });

  it("经理（账号主管）改不了；总管理改不了但删得了，删了是软删、老板回收站里看得到", async () => {
    const { followUpId } = await 记一条();
    const id = followUpId!;
    await 变老(id);
    // 11-01 权限只认业务角色：账号 MANAGER 不放行；11-02 改沟通只给负责人，删只给总管理
    当(经理, "MANAGER");
    expect(await 改项目沟通(项目, id, { type: "WECHAT", content: "经理改过", occurredAt: "2026-10-19 09:30" })).toMatchObject({ ok: false });
    当(老板, "ADMIN");
    expect(await 改项目沟通(项目, id, { type: "WECHAT", content: "总管理改过", occurredAt: "2026-10-19 09:30" })).toEqual({ ok: false, error: 不能改沟通话 });
    expect((await prisma.followUp.findUniqueOrThrow({ where: { id } })).content).toBe("电话聊了报价");
    expect(await 删项目沟通(项目, id)).toMatchObject({ ok: true });
    expect(await prisma.followUp.findUnique({ where: { id } })).toBeNull();
    expect((await raw.followUp.findUnique({ where: { id }, select: { deletedAt: true } }))?.deletedAt).toBeInstanceOf(Date);
    expect((await 回收站列表({ id: 老板, role: "ADMIN" })).map((x) => x.id)).toContain(id);
  });

  it("组织里的销售管理（账号是普通销售）删不了；总管理（老板）能删", async () => {
    const 一 = (await 记一条()).followUpId!;
    const 二 = (await 记一条()).followUpId!;
    await 变老(一);
    await 变老(二);
    // 11-01 权限只认业务角色：V3.5.1 负责人本人或系统管理员能删，上级（销售管理）不能删
    当(销管);
    expect(await deleteFollowUp(一, 客户)).toEqual({ ok: false, error: 不能删沟通话 });
    当(老板, "ADMIN");
    expect(await deleteFollowUp(一, 客户)).toMatchObject({ ok: true });
    expect(await deleteFollowUp(二, 客户)).toMatchObject({ ok: true });
    const 收 = (await 回收站列表({ id: 老板, role: "ADMIN" })).map((x) => x.id);
    expect(收).toEqual(expect.arrayContaining([一, 二]));
  });
});
