/**
 * 客户在公海时：附件名（客户页、项目详情、附件接口列表、下载文件名、无效凭证）、教练主题和回复、卡点看板里的号码都打码；
 * 客户不在公海（只有项目在公海也算）一字不变。号码、人名全是编的；时刻从注入的时钟往前推。
 */
import fs from "node:fs";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const 桩 = vi.hoisted(() => ({ 我: "" }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书直写开着: () => true }));
vi.mock("@/lib/auth", async (原) => {
  const 谁 = async () => ({ id: 桩.我, name: `名${桩.我}`, email: `${桩.我}@t`, role: "SALES", title: "", avatar: null });
  return { ...(await 原<object>()), requireUser: 谁, getCurrentUser: 谁 };
});
vi.mock("@/app/(app)/projects/[id]/ProjectDetail", () => ({ default: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { GET as 列, POST as 传 } from "@/app/api/attachments/route";
import { GET as 取 } from "@/app/api/attachments/[id]/route";
import { 附件文件, 存附件 } from "@/lib/biz-core/attachments";
import { 客户沟通汇总 } from "@/lib/enterprise/customer-follow-feed";
import { 待回复主题of, 复盘主题of, 读一条主题, 读项目主题 } from "@/packs/coach/lib/coach-topic-db";
import { 卡点看板, 可选原因们 } from "@/lib/biz-core/blocker";
import { 待确认列表 } from "@/packs/feishu/lib/feishu-inbox";
import { 角色字典, 异常类别字典 } from "@/lib/project/db";
import { 公海附件名 } from "@/lib/biz-core/pool-attach-name";
import { 录音点评开关键 } from "@/lib/enterprise/recording/rec-db";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 列凭证附件 } from "@/packs/finance/lib/proof-db";

const 现在 = new Date("2001-01-31T04:00:00.000Z");
const 刚才 = new Date(现在.getTime() - 600_000);
const 负责 = "pa_owner", 管理员 = "pa_admin", 原主 = "pa_prev", 教练 = "pa_coach";
const 号 = "13800001234", 码 = "138****1234";
const 文 = `改打 ${号}`, 码文 = `改打 ${码}`;
const 存的: string[] = [];

async function 造(客户在: boolean, 项目在 = false) {
  const c = await prisma.customer.create({ data: { name: "编造客户", phone: "13900000021", salesOwnerId: 客户在 ? 原主 : 负责 } });
  const p = await prisma.project.create({ data: { name: "编造项目", customerId: c.id, ownerId: 项目在 ? "" : 负责, creatorId: 原主, phase: "线索", node: "潜客培育", ...(项目在 ? { pooledAt: 刚才, poolPrevOwnerId: 原主 } : {}) } });
  if (客户在) await prisma.customerPool.create({ data: { customerId: c.id, userId: 原主, at: 刚才 } });
  const f = await prisma.followUp.create({ data: { type: "PHONE", title: "", content: "聊了报价", customerId: c.id, ownerId: 负责, occurredAt: 刚才, createdAt: 刚才, projectNode: { create: { projectId: p.id, node: "潜客培育" } } } });
  const 人 = await prisma.contact.create({ data: { name: "编造联系人", customerId: c.id } });
  const 传 = async (挂在: object, name: string) => { const a = await 存附件(prisma, { 挂在: 挂在 as never, name, mime: "text/plain", 字节: new Uint8Array([65]), userId: 负责 }); 存的.push(a.id); return a; };
  const 沟 = await 传({ followUpId: f.id }, `通话_${号}.txt`), 项 = await 传({ projectId: p.id }, `合同 ${号}.txt`), 联 = await 传({ contactId: 人.id }, `名片${号}.txt`), 证 = await 传({}, `停机 ${号}.txt`);
  await prisma.entInvalidProof.create({ data: { attachmentId: 证.id, customerId: c.id, projectId: p.id, createdById: 负责, usedAt: 刚才, reason: "无效" } as never });
  const t = await prisma.entCoachTopic.create({ data: { projectId: p.id, node: "潜客培育", title: 文, body: 文, authorId: 教练, authorRole: "销售教练", createdAt: 刚才, replies: { create: { userId: 负责, body: 文 } } } });
  await prisma.entBlocker.create({ data: { code: `BLK_${p.id}`, customerId: c.id, obstacle: "客户", dueDays: 3, dueAt: 现在, title: 文, description: 文, resourceRequest: 文, projectId: p.id, creatorId: 负责, phase: "线索", type: "内部", impact: "高", status: "待解决", logs: { create: { userId: 负责, action: "publish", note: 文 } } } });
  return { c, p, f, t, 人, 沟, 项, 联, 证 };
}
const 用 = async <T,>(人: string, fn: () => Promise<T>) => { 桩.我 = 人; 忘掉企业版范围(); return 以谁的身份(人, fn); };
const 我 = (id: string) => ({ id, name: id, email: `${id}@t`, role: "SALES", title: "", avatar: null }) as never;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  for (const [id, bizRole] of [[负责, "sales_mgr"], [管理员, "admin"], [原主, "sales"], [教练, "coach"]] as const) {
    await prisma.user.create({ data: { id, name: `名${id}`, email: `${id}@t`, password: "x", title: "", role: "SALES", feishuOpenId: `ou_${id}` } });
    await prisma.entMember.create({ data: { userId: id, bizRole } });
  }
  await 角色字典();
  await 异常类别字典();
  await 可选原因们();
  忘掉企业版范围();
});
afterEach(() => { for (const id of 存的.splice(0)) fs.rmSync(附件文件(id), { force: true }); vi.useRealTimers(); vi.unstubAllEnvs(); 清能力缓存(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

describe.each([["客户在公海", true, false, 码], ["都不在公海", false, false, 号]] as const)("附件名：%s", (_名, 客户在, 项目在, 要) => {
  it("项目详情、客户页沟通记录、无效凭证", async () => {
    const { p, c } = await 造(客户在, 项目在);
    const r = await 用(负责, () => 读项目详情(我(负责), p.id));
    if (r.种 !== "有") throw new Error("打不开");
    expect.soft(r.props.p.followUps[0].附件?.map((a) => a.name)).toEqual([`通话_${要}.txt`]);
    expect.soft(r.props.p.无效凭证?.map((a) => a.name)).toEqual([`停机 ${要}.txt`]);
    const 页 = await 用(负责, () => 客户沟通汇总(我(负责), c.id));
    expect.soft(页.rows.flatMap((x) => x.附件 ?? []).map((a) => a.name)).toEqual([`通话_${要}.txt`]);
  });
  it("飞书收件页", async () => {
    const { c, p } = await 造(客户在, 项目在);
    await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: "m_pa", senderExternalId: `ou_${负责}`, status: "confirmed", customerId: c.id, projectId: p.id, receivedAt: 刚才, rawContent: "在", draftJson: JSON.stringify({ 卡片态: { 附: [{ 类: "file", 名: `录音_138_0000_1234.m4a` }], 条: [] } }) } });
    const [行] = await 用(负责, () => 待确认列表({ id: 负责 }, 现在.getTime()));
    expect(行.附名们).toEqual([客户在 ? `录音_${码}.m4a` : "录音_138_0000_1234.m4a"]);
  });
  it("附件接口的列表、下载下来的文件名", async () => {
    const x = await 造(客户在, 项目在);
    const 名单 = async (q: string) => ((await (await 用(负责, () => 列(new Request(`http://t/api/attachments?${q}`)))).json()) as { 附件: { name: string }[] }).附件.map((a) => a.name);
    expect.soft(await 名单(`projectId=${x.p.id}`)).toEqual([`合同 ${要}.txt`]);
    expect.soft(await 名单(`contactId=${x.人.id}`)).toEqual([`名片${要}.txt`]);
    for (const [a, 头] of [[x.沟, "通话_"], [x.项, "合同 "], [x.联, "名片"], [x.证, "停机 "]] as const) {
      const r = await 用(负责, () => 取(new Request(`http://t/api/attachments/${a.id}?download`), { params: Promise.resolve({ id: a.id }) }));
      expect.soft(decodeURIComponent(r.headers.get("content-disposition") ?? "")).toContain(`''${头}${要}.txt`);
    }
    expect((await prisma.attachment.findUniqueOrThrow({ where: { id: x.沟.id } })).name).toBe(`通话_${号}.txt`);
  });
  // T-0519：沟通录音开关关着不再收纪要原文，这两条先打开
  const 开录音 = async () => { await setSetting("enterprise.followRec.on", true); invalidateSettingsCache(); };
  it("贴纪要的原文：接口只收带专门分类的那份；下载时公海、教练看到的号码打码，负责人看原文", async () => {
    await 开录音();
    for (const 在 of [true, false]) {
      const { f } = await 造(在);
      const 交 = (name: string, tag: string, 型 = "text/plain") => 用(负责, () => 传(new Request(`http://t/api/attachments?${new URLSearchParams({ followUpId: f.id, name, ...(tag ? { tag } : {}) })}`, { method: "POST", body: 文, headers: { "content-type": 型 } })));
      for (const [n, t, m] of [["会议纪要原文.txt", ""], ["随手记.txt", ""], ["随手记.txt", "会议纪要原文"], ["会议纪要原文.txt", "会议纪要原文", "text/html"]] as [string, string, string?][]) expect((await 交(n, t, m)).status).toBe(415);
      const r = await 交("会议纪要原文.txt", "会议纪要原文");
      expect(r.status).toBe(200);
      const { 附件: a } = (await r.json()) as { 附件: { id: string } };
      存的.push(a.id);
      expect((await prisma.attachment.findUnique({ where: { id: a.id } }))?.tag).toBe("会议纪要原文");
      const 看 = (人: string) => 用(人, async () => (await 取(new Request(`http://t/api/attachments/${a.id}?download`), { params: Promise.resolve({ id: a.id }) })).text());
      expect(await 看(负责)).toBe(在 ? 码文 : 文);
      expect(await 看(教练)).toBe(码文);
    }
  });
  it("飞书的聊天原文.txt：和会议纪要原文同一把尺，教练看到的号码打码，负责人看原文；别的聊天记录文件照旧", async () => {
    const { f } = await 造(false);
    const 挂 = async (name: string) => { const a = await 存附件(prisma, { 挂在: { followUpId: f.id }, name, mime: "application/octet-stream", 字节: new TextEncoder().encode(文), userId: 负责, tag: "聊天记录" }); 存的.push(a.id); return a.id; };
    const 原 = await 挂("聊天原文.txt"), 别 = await 挂("聊天记录.txt");
    const 下 = async (人: string, id: string) => 用(人, async () => (await 取(new Request(`http://t/api/attachments/${id}`), { params: Promise.resolve({ id }) })).text());
    expect(await 下(教练, 原)).toBe(码文);
    expect(await 下(负责, 原)).toBe(文);
    expect(await 下(教练, 别)).toBe(文);
  });

  it("贴纪要的原文同一条沟通只留一份：同时传两次、之后再传都回同一份，文件还在", async () => {
    await 开录音();
    const { f } = await 造(false);
    const 交 = () => 用(负责, async () => {
      const r = await 传(new Request(`http://t/api/attachments?${new URLSearchParams({ followUpId: f.id, name: "会议纪要原文.txt", tag: "会议纪要原文" })}`, { method: "POST", body: 文, headers: { "content-type": "text/plain" } }));
      expect(r.status).toBe(200);
      return ((await r.json()) as { 附件: { id: string } }).附件.id;
    });
    const 们 = [...(await Promise.all([交(), 交()])), await 交()];
    存的.push(...new Set(们));
    expect(await prisma.attachment.count({ where: { followUpId: f.id, tag: "会议纪要原文" } })).toBe(1);
    expect(new Set(们).size).toBe(1);
    expect(await prisma.auditLog.count({ where: { entity: "Attachment", entityId: 们[0] } })).toBe(1);
    expect(await 用(负责, async () => (await 取(new Request(`http://t/api/attachments/${们[0]}?download`), { params: Promise.resolve({ id: 们[0] }) })).text())).toBe(文);
  });
  it("回款凭证、发票附件：列表和下载下来的文件名", async () => {
    const { p } = await 造(客户在, 项目在);
    for (const k of ["finance-mgmt", "invoice-by-amount", "finance-proof"] as const) await 写能力开关(k, true);
    invalidateSettingsCache();
    const 款 = await prisma.entProjectPayment.create({ data: { projectId: p.id, paidAt: 刚才, currency: "CNY", amount: 5, userId: 负责 } });
    const 票 = await prisma.entProjectInvoice.create({ data: { projectId: p.id, amount: 5, currency: "CNY", invoiceDate: 刚才, createdById: 管理员 } });
    for (const 挂 of [{ paymentId: 款.id }, { invoiceId: 票.id }]) {
      const a = await 存附件(prisma, { 挂在: { projectId: p.id, ...挂 } as never, name: `凭证 ${号}.pdf`, mime: "application/pdf", 字节: new Uint8Array([65]), userId: 管理员 });
      存的.push(a.id);
      const r = await 用(管理员, () => 列凭证附件({ id: 管理员, role: "SALES" } as never, 挂));
      expect.soft(r.ok && r.附件们.map((x) => x.name)).toEqual([`凭证 ${要}.pdf`]);
      const 下 = await 用(管理员, () => 取(new Request(`http://t/api/attachments/${a.id}?download`), { params: Promise.resolve({ id: a.id }) }));
      expect.soft(decodeURIComponent(下.headers.get("content-disposition") ?? "")).toContain(`''凭证 ${要}.pdf`);
    }
  });
});

describe.each([["客户在公海", true, false, 码文], ["都不在公海", false, false, 文], ["只有项目在公海", false, true, 文]] as const)("教练主题、卡点看板：%s", (_名, 客户在, 项目在, 要) => {
  it.each([["系统管理员", 管理员], ["教练本人", 教练]] as const)("项目详情的主题、按编号读一条、复盘列表：%s", async (_谁, 人) => {
    const { p, t } = await 造(客户在, 项目在);
    const [一] = (await 用(人, () => 读项目主题(我(人), p.id)))!.们;
    expect.soft([一.title, 一.body, 一.回复们[0].body]).toEqual([要, 要, 要]);
    expect.soft((await 用(人, () => 读一条主题(我(人), t.id)))?.title).toBe(要);
    expect.soft((await 用(人, () => 复盘主题of(我(人), undefined, { 范围: "all" }))).行.map((x) => x.标题)).toEqual([要]);
  });
  it("录音点评发出的主题：转写全文", async () => {
    const { p, t } = await 造(客户在, 项目在);
    await setSetting(录音点评开关键, true);
    invalidateSettingsCache();
    await prisma.entCoachRecording.create({ data: { projectId: p.id, authorId: 教练, sourceKind: "上传", status: "已发出", topicId: t.id, transcript: 文, durationMs: 22_000, format: "m4a" } });
    const [一] = (await 用(管理员, () => 读项目主题(我(管理员), p.id)))!.们;
    expect(一.录音?.转写).toBe(要);
  });
  it("首页待回复主题的标题", async () => {
    await 造(客户在, 项目在);
    expect((await 用(负责, () => 待回复主题of(负责))).最早?.title).toBe(项目在 ? undefined : 要);
  });
  it("卡点看板", async () => {
    await 造(客户在, 项目在);
    const d = await 用(管理员, () => 卡点看板(我(管理员)));
    const 卡 = Object.values(d.栏).flat();
    expect(卡.map((k) => [k.title, k.description, k.resourceRequest, k.流转[0].note])).toEqual([[要, 要, 要, 要]]);
  });
  it("卡点的阻碍原因：整号、截剩半截的号在公海都收起，标题跟着收", async () => {
    const { p } = await 造(客户在, 项目在);
    const b = await prisma.entBlocker.update({ where: { code: `BLK_${p.id}` }, data: { title: "" } });
    for (const [i, name] of [`整号 ${号}`, `半截 ${号.slice(0, 10)}`].entries()) {
      const r = await prisma.entBlockerReason.upsert({ where: { name }, update: {}, create: { name, sort: i } });
      await prisma.entBlockerReasonLink.create({ data: { blockerId: b.id, reasonId: r.id } });
    }
    const d = await 用(管理员, () => 卡点看板(我(管理员)));
    const 卡 = Object.values(d.栏).flat().find((k) => k.id === b.id)!;
    const 名们 = 卡.原因们.map((r) => r.name).sort();
    const 收 = 要 === 码文;
    expect(名们).toContain(收 ? `整号 ${码}` : `整号 ${号}`);
    expect(名们.filter((n) => /\d{7,}/.test(n))).toHaveLength(收 ? 0 : 2);
    expect(/\d{7,}/.test(卡.title)).toBe(!收);
  });
});

describe("附件名的扩展名不跟着号码打掉", () => {
  it.each([
    [`${号}.3gp`, `${码}.3gp`], [`通话_${号}.7z`, `通话_${码}.7z`], [`138.0000.1234.m4a`, `${码}.m4a`],
    [`${号}.tar.gz`, `${码}.tar.gz`], [`${号}.3gp.zip`, `${码}.3gp.zip`],
    [号, 码], ["138.0000.1234", 码],
    [`.${号}`, `.${码}`], [`.${号}.3gp`, `.${码}.3gp`], [".3gp", ".3gp"], ["报价.docx", "报价.docx"],
  ])("%s → %s", (名, 要) => {
    expect(公海附件名(名, true)).toBe(要);
    expect(公海附件名(名, false)).toBe(名);
  });
});
