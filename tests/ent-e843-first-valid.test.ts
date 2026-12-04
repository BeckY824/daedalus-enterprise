/**
 * E-843 首条有效统一超时（30 提醒 / 60 再提醒 / 90 收回）+ 统一有效沟通尺子（新门槛只管启用后写的、历史不重判、附件认法）。纯函数，不连库
 */
import { describe, expect, it, beforeEach, afterEach, afterAll, vi } from "vitest";
import { 首条步后, 首条提醒到期, 首条转出到期, 首条该做, 超时转扫一遍, 附件落库后重算停表, 超时转生效key } from "@/lib/enterprise/reply-overdue";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 规则 } from "@/lib/enterprise/rules";
import { 待回复客户of } from "@/lib/enterprise/reply-notice";
import { 记重复标记 } from "@/lib/enterprise/meaningless-dup";
import { 首条起键 } from "@/lib/enterprise/tri-state-quota";
import { 截止钟点话 } from "@/lib/project/time-fields";
import { 无效沟通原因of, 默认占位词, 门槛of, 判沟通无意义, type 判定词表 as 词表类型 } from "@/lib/enterprise/tri-state-quota";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

const 北京 = (m: number, d: number, h: number, mi = 0) => new Date(Date.UTC(2026, m - 1, d, h - 8, mi));

describe("首条有效 30 / 60 / 90", () => {
  it("工作时段拿到：+30 提醒、+60 再提醒、+90 收回", () => {
    const 起 = 北京(12, 8, 10, 0); // 周二
    expect(首条提醒到期(起)).toEqual(北京(12, 8, 10, 30));
    expect(首条该做({ since: 起, overdueAt: null }, 北京(12, 8, 10, 29))).toBeNull();
    expect(首条该做({ since: 起, overdueAt: null }, 北京(12, 8, 10, 30))).toBe("提醒");
    const 一 = 北京(12, 8, 10, 30);
    expect(首条该做({ since: 起, overdueAt: 一 }, 北京(12, 8, 10, 59))).toBeNull();
    expect(首条该做({ since: 起, overdueAt: 一 }, 北京(12, 8, 11, 0))).toBe("再提醒");
    const 二 = 北京(12, 8, 11, 0);
    expect(首条该做({ since: 起, overdueAt: 一, overdue2At: 二 }, 北京(12, 8, 11, 29))).toBeNull();
    expect(首条该做({ since: 起, overdueAt: 一, overdue2At: 二 }, 北京(12, 8, 11, 30))).toBe("转");
    expect(首条转出到期({ overdueAt: 一 })).toEqual(北京(12, 8, 11, 30));
  });
  it("夜间顺延：21:50 拿到 → 次日 08:00 提醒、08:30 再提醒、09:00 收回", () => {
    const 起 = 北京(12, 8, 21, 50);
    expect(首条提醒到期(起)).toEqual(北京(12, 9, 8, 0));
    expect(首条步后(北京(12, 9, 8, 0))).toEqual(北京(12, 9, 8, 30));
    expect(首条转出到期({ overdueAt: 北京(12, 9, 8, 0) })).toEqual(北京(12, 9, 9, 0));
    expect(首条该做({ since: 起, overdueAt: null }, 北京(12, 8, 23, 0))).toBeNull(); // 夜里什么都不做
  });
  it("90 分钟内补有效沟通 = 链停（由调用方不再调 首条该做），夜里不执行", () => {
    expect(首条该做({ since: 北京(12, 8, 10), overdueAt: null }, 北京(12, 8, 22, 30))).toBeNull();
  });
});

describe("统一有效沟通尺子", () => {
  const 启用 = (起: Date, 字 = 10, 词 = 5, 附件全算 = false): 词表类型 =>
    Object.defineProperty([...默认占位词], "首条", { value: { 起, 字, 词, 附件全算 }, enumerable: false });
  const 起 = 北京(12, 5, 0, 0);
  it("没启用 = 老门槛 4 字；启用后新写的 10 字，历史（早于启用）仍 4 字不重判", () => {
    expect(无效沟通原因of("客户在忙回头联系", {})).toBeNull(); // 8 字，老门槛
    expect(无效沟通原因of("客户在忙回头联系", { 占位词: 启用(起), 写入: 北京(12, 6, 9) })).toBe("太短");
    expect(无效沟通原因of("客户在忙回头联系", { 占位词: 启用(起), 写入: 北京(12, 4, 9) })).toBeNull();
    expect(无效沟通原因of("客户在忙回头联系下周再约时间", { 占位词: 启用(起), 写入: 北京(12, 6, 9) })).toBeNull();
  });
  it("阈值设置生效：字数 6 时 8 字算有效；英文 5 词门槛", () => {
    expect(无效沟通原因of("客户在忙回头联系", { 占位词: 启用(起, 6), 写入: 北京(12, 6, 9) })).toBeNull();
    expect(门槛of({ 占位词: 启用(起, 12, 7), 写入: 北京(12, 6, 9) })).toEqual({ 字: 12, 词: 7 });
    expect(无效沟通原因of("call back later", { 占位词: 启用(起), 写入: 北京(12, 6, 9) })).toBe("太短");
    expect(无效沟通原因of("call the client back later today", { 占位词: 启用(起), 写入: 北京(12, 6, 9) })).toBeNull();
  });
  it("附件：录音 / 通话记录直接算有效，单张截图不够字数不算，设置项「所有附件都算」开了才算", () => {
    const 选 = (附件全算: boolean, 附件: { 录音通话?: boolean; 图片?: boolean }) => ({ 占位词: 启用(起, 10, 5, 附件全算), 写入: 北京(12, 6, 9), 附件 });
    expect(无效沟通原因of("", 选(false, { 录音通话: true }))).toBeNull();
    expect(无效沟通原因of("太短了", 选(false, { 录音通话: true }))).toBeNull();
    expect(无效沟通原因of("太短了", 选(false, { 图片: true }))).toBe("太短");
    expect(无效沟通原因of("太短了", 选(true, { 图片: true }))).toBeNull();
  });
  it("客户端填写时提示用同一门槛（服务端传来的 门槛）", () => {
    const 判 = 判沟通无意义("客户在忙回头联系", "PHONE", { 门槛: { 字: 10, 词: 5 } });
    expect(判).toMatchObject({ 无意义: true, 种: "太短", 还差: 2, 门: { 字: 10, 词: 5 } });
    expect(判沟通无意义("客户在忙回头联系", "PHONE", {}).无意义).toBe(false);
  });
});


/** 落库的三件事（连库）：录音附件落库后当场停表；复制不限作者、启用后才生效；首页待办的截止钟点 = 收回时刻 */
describe("E-843 落库行为", () => {
  const 京 = (x: string) => new Date(`${x.replace(" ", "T")}:00+08:00`);
  let 老板: string, 甲: string, 乙: string;
  let 序 = 0;
  async function 造人(email: string, name: string) {
    return (await prisma.user.create({ data: { email, name, title: "", role: "SALES", password: "x" } })).id;
  }
  /** 老板建、分给 owner 的线索（分配记录在 分于） */
  async function 分来(owner: string, 分于: Date) {
    序++;
    const c = await prisma.customer.create({ data: { name: `客户${序}`, phone: "", salesOwnerId: owner, contacts: { create: { name: `联系人${序}`, phone: `1390001${String(序).padStart(4, "0")}`, isPrimary: true } } } });
    const p = await prisma.project.create({ data: { name: `线索${序}`, customerId: c.id, ownerId: owner, creatorId: 老板, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: 分于 } });
    await prisma.entLeadAssign.create({ data: { projectId: p.id, toUserId: owner, fromUserId: 老板, byUserId: 老板, month: "2026-12", counted: false, createdAt: 分于 } });
    return { id: p.id, customerId: c.id };
  }
  async function 记(projectId: string, ownerId: string, content: string, at: Date) {
    const p = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
    const f = await prisma.followUp.create({ data: { type: "PHONE", content, occurredAt: at, createdAt: at, title: "", status: "已完成", customerId: p.customerId, ownerId } });
    await prisma.followUpProject.create({ data: { followUpId: f.id, projectId, node: p.node } });
    return f.id;
  }
  beforeEach(async () => {
    await resetDb();
    invalidateSettingsCache();
    忘掉企业版范围();
    vi.stubEnv("CRM_ENTERPRISE", "1");
    老板 = await 造人("boss", "老板");
    甲 = await 造人("jia", "甲");
    乙 = await 造人("yi", "乙");
    await prisma.entMember.createMany({ data: [{ userId: 老板, bizRole: "director" }, { userId: 甲, bizRole: "sales", line: "内贸" }, { userId: 乙, bizRole: "sales", line: "内贸" }] });
    await setSetting("business", { projectMode: true });
    await setSetting(规则.线索分配.key, true);
    await setSetting(自动分配不参与key, { [老板]: "禁止" });
    await setSetting(超时转生效key, 京("2026-01-01 00:00").toISOString());
    await setSetting(首条起键, 京("2026-12-01 00:00").toISOString());
    invalidateSettingsCache();
  });
  afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });
  afterAll(async () => { await prisma.$disconnect(); });

  it("录音附件落库后当场停表：文字太短不算 → 传上录音（audio）立刻停链，之后不再提醒；截图不停", async () => {
    const { id } = await 分来(甲, 京("2026-12-08 10:00"));
    expect(await 超时转扫一遍(京("2026-12-08 10:30"))).toMatchObject({ 提醒: 1 });
    const 短 = await 记(id, 甲, "太短了", 京("2026-12-08 10:40"));
    expect(await 附件落库后重算停表(短, 京("2026-12-08 10:41"))).toBe(false); // 还没有附件、文字不够
    await prisma.attachment.create({ data: { followUpId: 短, name: "截图.jpg", mime: "image/jpeg", size: 1, sha256: "a", userId: 甲 } });
    expect(await 附件落库后重算停表(短, 京("2026-12-08 10:42"))).toBe(false); // 单张截图 + 太短 = 不算
    await prisma.attachment.create({ data: { followUpId: 短, name: "通话.mp3", mime: "audio/mpeg", size: 1, sha256: "b", userId: 甲 } });
    expect(await 附件落库后重算停表(短, 京("2026-12-08 10:43"))).toBe(true);
    expect(await prisma.entReplyOverdue.findUnique({ where: { projectId: id } })).toMatchObject({ stoppedAt: 京("2026-12-08 10:43") });
    expect(await 超时转扫一遍(京("2026-12-08 11:00"))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 超时转扫一遍(京("2026-12-08 11:30"))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect((await prisma.project.findUniqueOrThrow({ where: { id } })).ownerId).toBe(甲);
  });

  it("同客户一字不差的复制不算：不限作者、不限 24 小时，启用时刻之后才生效；启用之前照老口径（只看同作者 24 小时内）", async () => {
    const { id, customerId } = await 分来(甲, 京("2026-12-08 10:00"));
    const 内容 = "电话里客户说下周来公司看样品，要带报价单";
    // 启用之后：别人（乙）先记，甲原样复制（跨作者、隔了 3 天）= 重复
    await 记(id, 乙, 内容, 京("2026-12-05 09:00"));
    const 复制 = await 记(id, 甲, 内容, 京("2026-12-08 10:20"));
    expect(await 记重复标记(prisma, 复制)).toBe(true);
    expect(await prisma.entFollowUpDup.findUnique({ where: { followUpId: 复制 } })).toMatchObject({ prevId: expect.any(String) });
    expect(await prisma.entFollowUpInvalid.findUnique({ where: { followUpId: 复制 } })).toMatchObject({ reason: "重复上一条" });
    // 改了一个字就不算复制
    const 改 = await 记(id, 甲, 内容 + "。", 京("2026-12-08 10:25"));
    expect(await 记重复标记(prisma, 改)).toBe(false);
    // 启用之前写的：别人的一字不差不算复制（老口径只比自己 24 小时内的）
    const 前一条 = await 记(id, 乙, "老口径下别人写的一条记录内容很长很长", 京("2026-11-20 09:00"));
    const 前复制 = await 记(id, 甲, "老口径下别人写的一条记录内容很长很长", 京("2026-11-20 10:00"));
    expect(前一条).not.toBe(前复制);
    expect(await 记重复标记(prisma, 前复制)).toBe(false);
    expect(customerId).toBeTruthy();
  });

  it("首页待办「请在 HH:MM 前」= 收回时刻（首条转出到期）：10:00 分来、10:30 提醒、收回 11:30；夜里顺延的写顺延后的钟点", async () => {
    const { id } = await 分来(甲, 京("2026-12-08 10:00"));
    expect(await 超时转扫一遍(京("2026-12-08 10:30"))).toMatchObject({ 提醒: 1 });
    const 现在 = 京("2026-12-08 10:31");
    const 收回 = 首条转出到期({ overdueAt: 京("2026-12-08 10:30") });
    expect(收回).toEqual(京("2026-12-08 11:30"));
    const 待办 = await 待回复客户of(甲, 现在);
    expect(待办?.最早).toMatchObject({ projectId: id, 超时: true, 截止话: `请在 ${截止钟点话(收回, 现在)} 前记录一条有效沟通` });
    expect(待办?.最早?.截止话).toBe("请在 今天 11:30 前记录一条有效沟通");
    // 21:20 分来：21:50 提醒、22:20 再提醒落在夜里 → 收回 = 次日 08:00 推出的那一步（首条步后），不写夜里的钟点
    const 晚 = await 分来(乙, 京("2026-12-08 21:20"));
    expect(await 超时转扫一遍(京("2026-12-08 21:50"))).toMatchObject({ 提醒: 2 }); // 乙第一次提醒 + 甲（上面那条）补发的再提醒
    const 晚现在 = 京("2026-12-08 21:51");
    const 晚收回 = 首条转出到期({ overdueAt: 京("2026-12-08 21:50") });
    expect(晚收回).toEqual(京("2026-12-09 08:30")); // 22:20 → 08:00 再提醒，+30 = 08:30 收回
    const 晚待办 = await 待回复客户of(乙, 晚现在);
    expect(晚待办?.最早).toMatchObject({ projectId: 晚.id, 超时: true, 截止话: `请在 ${截止钟点话(晚收回, 晚现在)} 前记录一条有效沟通` });
    expect(晚待办?.最早?.截止话).toContain("明天（12-09）08:30");
  });
});
