/**
 * T-1384：同一客户，AI 放行的短句连着只认第 1 条。结论直接写表（不调模型）；写入时间从固定时刻按分钟排。
 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 二期起键, 整词起键, 首条起键, 无效原因话 } from "@/lib/biz-core/tri-state-quota";
import { 读沟通附件们, 存沟通后重算三态 } from "@/lib/enterprise/tri-state-db"; import { 读占位词 } from "@/lib/biz-core/judge-words";
import { 记无效标记 } from "@/lib/enterprise/meaningless-dup";
import { 落AI复核 } from "@/lib/enterprise/ai-judge";
import { 短句起键 } from "@/lib/biz-core/short-judge-keys";
import { 规则 } from "@/lib/biz-core/rules";

const 长 = "和客户确认了下周到厂看生产线的时间安排";
let 乙 = "", 甲户 = "", 乙户 = "", 序 = 0;

async function 记(content: string, 结论?: "认真" | "不认真", customerId = 甲户) {
  const f = await prisma.followUp.create({ data: { type: "PHONE", title: "电话", status: "已完成", content, customerId, ownerId: 乙, createdAt: new Date(60_000 * ++序) } });
  if (结论) await 落AI复核(prisma, f.id, content, 结论);
  await 记无效标记(prisma, f.id, undefined, { 不请复核: true });
  return f.id;
}
const 原因们 = async (...ids: string[]) => Promise.all(ids.map(async (id) => (await prisma.entFollowUpInvalid.findUnique({ where: { followUpId: id } }))?.reason ?? null));

describe("短句连续只认第 1 条", () => {
  beforeEach(async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb();
    invalidateSettingsCache();
    乙 = (await prisma.user.create({ data: { email: "乙", name: "乙", title: "", role: "SALES", password: "x" } })).id;
    甲户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "", salesOwnerId: 乙 } })).id;
    乙户 = (await prisma.customer.create({ data: { name: "客户乙", phone: "", salesOwnerId: 乙 } })).id;
    for (const k of [二期起键, 整词起键, 首条起键, 短句起键]) await setSetting(k, new Date(0).toISOString());
    invalidateSettingsCache();
  });
  afterAll(async () => { await prisma.$disconnect(); });

  it("没有短句结论：判法照旧，不往前找", async () => {
    const [a, b] = [await 记("去考察了"), await 记(长, "认真")];
    const 查 = vi.spyOn(prisma.followUp, "findMany");
    await 读沟通附件们([a, b], await 读占位词(prisma));
    expect(查).not.toHaveBeenCalled();
    查.mockRestore();
    expect(await 原因们(a, b)).toEqual(["太短", null]);
  });

  it("有 AI 结论、没有放行短句：读附件的 SQL 里不多读来源和重复两张表", async () => {
    const id = await 记(长, "认真");
    const 源 = vi.fn((a: unknown) => prisma.entFollowAiJudge.findMany(a as never));
    const 库 = new Proxy(prisma, { get: (t, k) => (k === "entFollowAiJudge" ? { findMany: 源 } : Reflect.get(t, k)) });
    await 读沟通附件们([id], await 读占位词(prisma), 库 as never);
    expect(源).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(源.mock.calls[0][0])).not.toMatch(/"source"|"dup"/);
  });

  it("连着三条不同短句都认真 → 只认第 1 条；批量读同样", async () => {
    const ids = [await 记("去考察了", "认真"), await 记("寄了样品", "认真"), await 记("报过价了", "认真")];
    expect(await 原因们(...ids)).toEqual([null, "短句连续", "短句连续"]);
    const 附件 = await 读沟通附件们(ids, await 读占位词(prisma));
    expect(ids.map((id) => 附件.get(id)?.AI复核)).toEqual(["有效", "连续", "连续"]);
    expect(无效原因话["短句连续"]).toBe("上一条短的已经算过，这条补到 10 个字就算");
  });

  it("短句、正常有效、短句 → 两条短句都认", async () => {
    const ids = [await 记("去考察了", "认真"), await 记(长), await 记("寄了样品", "认真")];
    expect(await 原因们(...ids)).toEqual([null, null, null]);
  });

  it("短句、无效沟通、短句 → 第 2 条短句不认", async () => {
    const ids = [await 记("去考察了", "认真"), await 记("好的", "不认真"), await 记("寄了样品", "认真")];
    expect((await 原因们(...ids))[2]).toBe("短句连续");
  });

  it("开关关了再开（启用时刻变晚）→ 上一轮放行的照样算进连着", async () => {
    await setSetting(规则.短句AI看意思.key, true);
    const [a, b] = [await 记("去考察了", "认真"), await 记("寄了样品", "认真")];
    await setSetting(短句起键, new Date(60_000 * ++序).toISOString());
    invalidateSettingsCache();
    expect((await 读占位词(prisma)).短句起?.getTime()).toBe(60_000 * 序);
    await 存沟通后重算三态(甲户);
    expect(await 原因们(a, b)).toEqual([null, "短句连续"]);
    expect(await 原因们(await 记("测完样品了", "认真"))).toEqual(["短句连续"]);
    // 关着重算，结论不变
    await setSetting(规则.短句AI看意思.key, false);
    invalidateSettingsCache();
    await 存沟通后重算三态(甲户);
    expect(await 原因们(a, b)).toEqual([null, "短句连续"]);
  });

  it("第 1 条被删、改长 → 第 2 条重新判", async () => {
    const [a, b] = [await 记("去考察了", "认真"), await 记("寄了样品", "认真")];
    await prisma.followUp.update({ where: { id: a }, data: { deletedAt: new Date(0) } });
    await 存沟通后重算三态(甲户);
    expect(await 原因们(b)).toEqual([null]);
    await prisma.$executeRawUnsafe(`UPDATE "FollowUp" SET "deletedAt" = NULL WHERE id = ?`, a);
    await 存沟通后重算三态(甲户);
    expect(await 原因们(b)).toEqual(["短句连续"]);
    await prisma.followUp.update({ where: { id: a }, data: { content: 长 } });
    await 记无效标记(prisma, a, undefined, { 不请复核: true });
    await 存沟通后重算三态(甲户);
    expect(await 原因们(a, b)).toEqual([null, null]);
  });

  it("不同客户各一条 → 各认各的", async () => {
    const ids = [await 记("去考察了", "认真"), await 记("寄了样品", "认真", 乙户)];
    expect(await 原因们(...ids)).toEqual([null, null]);
  });

  it("两人同时记，后写那条的结论先到 → 先写的结论到了以后只认先写的", async () => {
    const [a, b] = [await 记("去考察了"), await 记("寄了样品", "认真")];
    expect(await 原因们(b)).toEqual([null]);
    await 落AI复核(prisma, a, "去考察了", "认真");
    await 记无效标记(prisma, a, undefined, { 不请复核: true });
    await 存沟通后重算三态(甲户);
    expect(await 原因们(a, b)).toEqual([null, "短句连续"]);
  });
});
