/**
 * E-843 首条有效统一超时（30 提醒 / 60 再提醒 / 90 收回）+ 统一有效沟通尺子（新门槛只管启用后写的、历史不重判、附件认法）。纯函数，不连库
 */
import { describe, expect, it, beforeEach, afterEach, afterAll, vi } from "vitest";
import { 超时转扫一遍, 附件落库后重算停表, 超时转生效key } from "@/lib/enterprise/reply-overdue";
import { 首条步后, 首条提醒到期, 首条转出到期, 首条该做 } from "@/lib/biz-core/overdue-clock";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 自动分配不参与key } from "@/lib/biz-core/lead-assign";
import { 规则 } from "@/lib/biz-core/rules";
import { 待回复客户of } from "@/lib/enterprise/reply-notice";
import { 记重复标记, 记无效标记 } from "@/lib/enterprise/meaningless-dup";
import { 首条起键 } from "@/lib/biz-core/tri-state-quota";
import { 读占位词 } from "@/lib/biz-core/judge-words";
import { readFileSync } from "node:fs";
import { 截止钟点话 } from "@/lib/project-core/time-fields";
import { 无效沟通原因of, 默认占位词, 默认敷衍词, 带敷衍词, 挂词表属性, 门槛of, 判沟通无意义, 首条状态of, 附件认法, 附件类型们, type 判定词表 as 词表类型 } from "@/lib/biz-core/tri-state-quota";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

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
  it("夜间顺延：21:50 拿到 → 次日 08:30 提醒、09:00 再提醒、09:30 收回", () => {
    const 起 = 北京(12, 8, 21, 50);
    expect(首条提醒到期(起)).toEqual(北京(12, 9, 8, 30));
    expect(首条步后(北京(12, 9, 8, 30))).toEqual(北京(12, 9, 9, 0));
    expect(首条转出到期({ overdueAt: 北京(12, 9, 8, 30) })).toEqual(北京(12, 9, 9, 30));
    expect(首条该做({ since: 起, overdueAt: null }, 北京(12, 8, 23, 0))).toBeNull(); // 夜里什么都不做
  });
  it("90 分钟内补有效沟通 = 链停（由调用方不再调 首条该做），夜里不执行", () => {
    expect(首条该做({ since: 北京(12, 8, 10), overdueAt: null }, 北京(12, 8, 22, 30))).toBeNull();
  });
});

describe("统一有效沟通尺子", () => {
  const 启用 = (起: Date, 字 = 10, 词 = 5): 词表类型 =>
    Object.defineProperty([...默认占位词], "首条", { value: { 起, 字, 词 }, enumerable: false });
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
  it("附件：录音 / 通话记录 / 转发的聊天记录文件直接算有效，单张截图不够字数不算", () => {
    const 选 = (附件: { 录音通话?: boolean; 聊天记录文件?: boolean; 图片?: boolean }) => ({ 占位词: 启用(起, 10, 5), 写入: 北京(12, 6, 9), 附件 });
    expect(无效沟通原因of("", 选({ 录音通话: true }))).toBeNull();
    expect(无效沟通原因of("太短了", 选({ 录音通话: true }))).toBeNull();
    expect(无效沟通原因of("太短了", 选({ 聊天记录文件: true }))).toBeNull();
    expect(无效沟通原因of("太短了", 选({ 图片: true }))).toBe("太短");
  });
  it("二期起 + 首条起都启用：前端（拆开的数组）和服务端（挂属性的词表）对凑字 / 敷衍结论一致（审查必改 1）", () => {
    // 服务端：词表数组上挂 敷衍 / 二期起 / 首条；前端：只拿到占位词数组 + 敷衍词数组 + 门槛
    const 服务端词表 = 挂词表属性(挂词表属性(带敷衍词(默认占位词, 默认敷衍词), "二期起", new Date(0)), "首条", { 起: new Date(0), 字: 10, 词: 5 });
    const 前端选 = { 占位词: [...默认占位词] as 词表类型, 敷衍词: 默认敷衍词, 门槛: { 字: 10, 词: 5 } };
    for (const 内容 of ["收到收到收到收到收到", "哈哈哈哈哈哈哈哈哈哈", "好的好的好的好的好的", "客户在忙回头联系下周再约时间"]) {
      const 后端 = 首条状态of(内容, "PHONE", { 占位词: 服务端词表 });
      const 前端 = 首条状态of(内容, "PHONE", 前端选);
      expect(前端, 内容).toEqual(后端);
      expect(判沟通无意义(内容, "PHONE", 前端选).种, 内容).toBe(判沟通无意义(内容, "PHONE", { 占位词: 服务端词表 }).种);
    }
    expect(首条状态of("收到收到收到收到收到", "PHONE", 前端选)).toMatchObject({ 算: false, 种: "敷衍短句" });
    expect(首条状态of("哈哈哈哈哈哈哈哈哈哈", "PHONE", 前端选)).toMatchObject({ 算: false, 种: "凑字" });
  });
  it("带录音 / 通话记录 / 聊天记录文件直接算有效：「好的」+ 通话录音有效，复制文字 + 新录音也有效（审查必改 2）", () => {
    const 词 = 挂词表属性(挂词表属性(带敷衍词(默认占位词, 默认敷衍词), "二期起", new Date(0)), "首条", { 起, 字: 10, 词: 5 });
    const 选 = (附件: { 录音通话?: boolean; 聊天记录文件?: boolean; 图片?: boolean }, 重复上一条 = false) => ({ 占位词: 词, 写入: 北京(12, 6, 9), 附件, 重复上一条 });
    expect(无效沟通原因of("好的", 选({ 录音通话: true }))).toBeNull();
    expect(无效沟通原因of("哈哈哈哈哈哈哈哈哈哈", 选({ 录音通话: true }))).toBeNull();
    expect(无效沟通原因of("收到收到收到收到收到", 选({ 聊天记录文件: true }))).toBeNull();
    expect(无效沟通原因of("客户在忙回头联系下周再约时间", 选({ 录音通话: true }, true))).toBeNull(); // 复制文字 + 新录音
    expect(无效沟通原因of("好的", 选({ 图片: true }))).not.toBeNull(); // 截图不算
    expect(无效沟通原因of("好的", 选({}))).toBe("太短");
    expect(首条状态of("好的", "PHONE", { 占位词: 词, 写入: 北京(12, 6, 9), 附件: { 录音通话: true } })).toMatchObject({ 算: true });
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

  it("删录音后首条不再有效：停了的链恢复计时（起点重置到删的那刻、从头 30 / 60 / 90，不提前收回）；还有别的有效沟通、链是别的原因停的不恢复", async () => {
    const { id } = await 分来(甲, 京("2026-12-08 10:00"));
    expect(await 超时转扫一遍(京("2026-12-08 10:30"))).toMatchObject({ 提醒: 1 });
    const 短 = await 记(id, 甲, "太短了", 京("2026-12-08 10:40"));
    const 录 = await prisma.attachment.create({ data: { followUpId: 短, name: "通话.mp3", mime: "audio/mpeg", size: 1, sha256: "d", userId: 甲 } });
    expect(await 附件落库后重算停表(短, 京("2026-12-08 10:43"))).toBe(true);
    expect(await prisma.entReplyOverdue.findUnique({ where: { projectId: id } })).toMatchObject({ stoppedAt: 京("2026-12-08 10:43") });
    // 不是删附件的路径（恢复 = false）：不动
    await prisma.attachment.delete({ where: { id: 录.id } });
    expect(await 附件落库后重算停表(短, 京("2026-12-08 10:50"))).toBe(false);
    expect(await prisma.entReplyOverdue.findUnique({ where: { projectId: id } })).toMatchObject({ stoppedAt: 京("2026-12-08 10:43") });
    // 删附件路径：首条不再有效 → 恢复计时，起点 = 删的那刻
    expect(await 附件落库后重算停表(短, 京("2026-12-08 11:00"), true)).toBe(true);
    expect(await prisma.entReplyOverdue.findUnique({ where: { projectId: id } })).toMatchObject({ stoppedAt: null, since: 京("2026-12-08 11:00"), overdueAt: null, overdue2At: null });
    expect(await 超时转扫一遍(京("2026-12-08 11:29"))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 超时转扫一遍(京("2026-12-08 11:30"))).toMatchObject({ 提醒: 1, 转出: 0 });
    expect(await 超时转扫一遍(京("2026-12-08 12:00"))).toMatchObject({ 提醒: 1, 转出: 0 });
    expect(await 超时转扫一遍(京("2026-12-08 12:30"))).toMatchObject({ 转出: 1 });
    // 负责人在这位客户上还有别的有效沟通：删这条的附件也不恢复
    const 二 = await 分来(甲, 京("2026-12-09 10:00"));
    await 超时转扫一遍(京("2026-12-09 10:30"));
    expect(await prisma.entReplyOverdue.findUnique({ where: { projectId: 二.id } })).toMatchObject({ overdueAt: 京("2026-12-09 10:30") });
    const 短二 = await 记(二.id, 甲, "太短了", 京("2026-12-09 10:40"));
    await prisma.attachment.create({ data: { followUpId: 短二, name: "通话.mp3", mime: "audio/mpeg", size: 1, sha256: "e", userId: 甲 } });
    expect(await 附件落库后重算停表(短二, 京("2026-12-09 10:41"))).toBe(true);
    await 记(二.id, 甲, "电话联系上了，客户说下周二来看样品，约好了上午十点", 京("2026-12-09 10:50"));
    await prisma.attachment.deleteMany({ where: { followUpId: 短二 } });
    expect(await 附件落库后重算停表(短二, 京("2026-12-09 11:00"), true)).toBe(false);
    expect(await prisma.entReplyOverdue.findUnique({ where: { projectId: 二.id } })).toMatchObject({ stoppedAt: 京("2026-12-09 10:41") });
  });

  it("提交固化：保存沟通就把状态条结论 + 原因 + 门槛版本存进 EntFollowJudgeNote；后传聊天记录文件重判成「已带转发聊天记录 ✓」", async () => {
    const { id } = await 分来(甲, 京("2026-12-08 10:00"));
    const f = await 记(id, 甲, "太短了", 京("2026-12-08 10:10"));
    await 记重复标记(prisma, f);
    expect(await prisma.entFollowJudgeNote.findUniqueOrThrow({ where: { followUpId: f } })).toMatchObject({ ok: false, text: "还差 7 个字，暂不算", reason: "还差 7 个字", version: "E843-v1 10字/5词" });
    await prisma.attachment.create({ data: { followUpId: f, name: "聊天.txt", mime: "text/plain", tag: "聊天记录", size: 1, sha256: "c", userId: 甲 } });
    await 记无效标记(prisma, f);
    expect(await prisma.entFollowJudgeNote.findUniqueOrThrow({ where: { followUpId: f } })).toMatchObject({ ok: true, text: "已带转发聊天记录 ✓", reason: null });
    expect(await prisma.entFollowUpInvalid.findUnique({ where: { followUpId: f } })).toBeNull();
    // 启用前写的沟通不固化
    const 老 = await 记(id, 甲, "太短了", 京("2026-11-20 10:10"));
    await 记重复标记(prisma, 老);
    expect(await prisma.entFollowJudgeNote.findUnique({ where: { followUpId: 老 } })).toBeNull();
  });

  it("状态条前后端一致：前端只拿到 门槛 / 占位词（服务端读库的词表拆开送去），同输入同结论", async () => {
    const 词 = await 读占位词(prisma);
    const 门槛 = { 字: 词.首条!.字, 词: 词.首条!.词 };
    const 写入 = 京("2026-12-08 10:10");
    const 例子: [string, 沟通附件们][] = [["", {}], ["太短了", {}], ["跟进", {}], ["已联系", {}], ["客户在忙回头联系", {}], ["客户在忙回头联系下周再约时间", {}], ["太短了", { 图片: true }], ["太短了", { 录音通话: true }], ["", { 聊天记录文件: true }], ["call back later", {}], ["好的", {}]];
    for (const [内容, 附件] of 例子) {
      const 后端 = 首条状态of(内容, "PHONE", { 占位词: 词, 写入, 附件 });
      const 前端 = 首条状态of(内容, "PHONE", { 占位词: [...词], 门槛, 附件 });
      expect(前端, `${内容}|${JSON.stringify(附件)}`).toEqual(后端);
    }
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
    // 21:20 分来：21:50 提醒、22:20 再提醒落在夜里 → 收回 = 次日 08:30 推出的那一步（首条步后），不写夜里的钟点
    const 晚 = await 分来(乙, 京("2026-12-08 21:20"));
    expect(await 超时转扫一遍(京("2026-12-08 21:50"))).toMatchObject({ 提醒: 2 }); // 乙第一次提醒 + 甲（上面那条）补发的再提醒
    const 晚现在 = 京("2026-12-08 21:51");
    const 晚收回 = 首条转出到期({ overdueAt: 京("2026-12-08 21:50") });
    expect(晚收回).toEqual(new Date(晚现在.getTime() + 669 * 60_000)); // 22:20 → 08:30 再提醒，+30 = 09:00 收回
    const 晚待办 = await 待回复客户of(乙, 晚现在);
    expect(晚待办?.最早).toMatchObject({ projectId: 晚.id, 超时: true, 截止话: `请在 ${截止钟点话(晚收回, 晚现在)} 前记录一条有效沟通` });
    expect(晚待办?.最早?.截止话).toContain("明天（12-09）09:00");
  });
});

type 沟通附件们 = { 录音通话?: boolean; 聊天记录文件?: boolean; 图片?: boolean; 其它?: boolean };

describe("E-848 附件类型 / 截图配字 / 状态条文案", () => {
  const 门 = { 字: 10, 词: 5 };
  const 状 = (内容: string, 附件: 沟通附件们 = {}) => 首条状态of(内容, "PHONE", { 门槛: 门, 附件 });
  it("附件类型三种：普通 / 聊天记录 / 通话记录；认法只此一处", () => {
    expect(附件类型们).toEqual(["普通", "聊天记录", "通话记录"]);
    expect(附件认法({ mime: "audio/mpeg" })).toBe("录音通话");
    expect(附件认法({ mime: "application/pdf", tag: "通话记录" })).toBe("录音通话");
    expect(附件认法({ mime: "text/plain", tag: "聊天记录" })).toBe("聊天记录文件");
    expect(附件认法({ mime: "image/png", tag: "聊天记录" })).toBe("图片"); // 聊天记录选了图片 = 当截图，不算文件
    expect(附件认法({ mime: "text/plain" })).toBe("其它"); // 普通文件不算
    expect(状("", { 其它: true }).算).toBe(false);
    expect(状("", { 录音通话: true })).toMatchObject({ 算: true });
    expect(状("", { 聊天记录文件: true })).toMatchObject({ 算: true, 话: "已带转发聊天记录 ✓" });
    expect(状("", { 图片: true }).算).toBe(false);
  });
  it("截图配字：单张截图配够 10 个字才算，配不够照说还差几个字", () => {
    expect(状("太短了", { 图片: true })).toMatchObject({ 算: false, 话: "还差 7 个字，暂不算" });
    expect(状("客户在忙回头联系下周再约时间", { 图片: true })).toMatchObject({ 算: true, 话: "当前这条：算有效 ✓" });
  });
  it("状态条文案：算有效 / 还差 N 个字 / 占位词 / 带转发聊天记录；不算的都带原因", () => {
    expect(状("客户在忙回头联系下周再约时间").话).toBe("当前这条：算有效 ✓");
    expect(状("太短了")).toMatchObject({ 话: "还差 7 个字，暂不算", 原因: "还差 7 个字", 版本: "E843-v1 10字/5词" });
    expect(状("跟进")).toMatchObject({ 话: "这是占位词，不算", 原因: "这是占位词" });
    expect(状("好的").算).toBe(false);
  });
  it("下一步时间 + 下一步动作不顶替有效沟通：判定入口没有这类输入，源码里判有效的几处也不读下一步", () => {
    for (const f of ["src/lib/biz-core/tri-state-quota.ts", "src/lib/enterprise/reply-notice.ts", "src/lib/enterprise/meaningless-dup.ts", "src/lib/biz-core/effective-follow.ts"]) {
      expect(readFileSync(f, "utf8"), f).not.toMatch(/nextStep|nextAction|下一步时间|下一步动作/);
    }
    expect(状("", {}).算).toBe(false);
  });
});
