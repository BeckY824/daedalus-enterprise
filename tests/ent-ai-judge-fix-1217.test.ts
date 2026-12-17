/**
 * T-0532 审后修：硬门槛「重复上一条」不被 AI 放行、全量重算不冲掉 AI 结论、落结论前核指纹、AI 没配置不说「由 AI 复核」、
 * 读结论只吞「表不存在」、只送这条自己的正文、AI 改有效的带标记。判官全是注入的假判官，不写日历日期。
 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "乙", email: "乙", role: "SALES", title: "", avatar: null as string | null },
  配置: null as { model: string } | null,
  发出: [] as unknown[],
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/lib/llm", async (原) => ({
  ...(await 原<object>()),
  getLlmConfig: async () => mocks.配置,
  chatMessagesJSON: async (msgs: unknown) => { mocks.发出.push(msgs); return { 认真: true }; },
}));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 二期起键, 整词起键, 敷衍词键, 首条起键, 无效沟通原因of, 首条状态of } from "@/lib/enterprise/tri-state-quota";
import { 记无效标记, 重算无效标记 } from "@/lib/enterprise/meaningless-dup";
import { 读AI复核们, 落AI复核, 读AI改有效们, 指纹 } from "@/lib/enterprise/ai-judge";
import { AI复核并重判, 设AI复核调度 } from "@/lib/enterprise/ai-judge-run";
import { 真判官 } from "@/lib/enterprise/ai-judge-llm";
import { beijingDay } from "@/lib/business-clock";
import { saveFollowUp } from "@/app/(app)/customers/[id]/actions";
import { 等通知推完 } from "@/lib/enterprise/notify";

const 词 = Object.assign([] as string[], { 二期起: new Date(0), 整词起: new Date(0) }) as never;

describe("必改 1：重复上一条是硬门槛，AI 放不了", () => {
  it("凑字正文 + 重复上一条 + AI 复核「有效」仍判无效", () => {
    expect(无效沟通原因of("哈哈哈哈哈哈哈哈", { 占位词: 词, 重复上一条: true, 附件: { AI复核: "有效" } })).not.toBeNull();
    // 没重复时 AI 仍能放行（旧行为不变）
    expect(无效沟通原因of("哈哈哈哈哈哈哈哈", { 占位词: 词, 附件: { AI复核: "有效" } })).toBeNull();
  });
});

describe("必改 4 / 6：AI 没配置时输入状态行不说「由 AI 复核」", () => {
  it("没配置：说原来的「不算」", () => {
    const 话 = 首条状态of("哈哈哈哈哈哈哈哈", "PHONE", { 占位词: 词 }).话;
    expect(话).not.toContain("AI 复核");
    expect(话).toContain("不算");
  });
  it("配置了：说「保存后由 AI 复核」", () => {
    expect(首条状态of("哈哈哈哈哈哈哈哈", "PHONE", { 占位词: 词, AI已配置: true }).话).toContain("保存后由 AI 复核");
  });
});

describe("审后修 2 B / C：不送 AI 的不说「由 AI 复核」", () => {
  it("重复上一条的凑字：输入状态行不说「AI 复核」，没重复才说", () => {
    expect(首条状态of("哈哈哈哈哈哈哈哈", "PHONE", { 占位词: 词, 重复上一条: true, AI已配置: true }).话).not.toContain("AI 复核");
    expect(首条状态of("哈哈哈哈哈哈哈哈", "PHONE", { 占位词: 词, AI已配置: true }).话).toContain("AI 复核");
  });
  it("按飞书原文判的软无效：状态行不说「AI 复核」，AI 结论也不翻它", () => {
    const 附件 = { 原文: "哈哈哈哈哈哈哈哈" };
    expect(首条状态of("今天沟通了报价和交期，对方说下周回复", "PHONE", { 占位词: 词, AI已配置: true, 附件 }).话).not.toContain("AI 复核");
    expect(首条状态of("今天沟通了报价和交期，对方说下周回复", "PHONE", { 占位词: 词, AI已配置: true, 附件 }).算).toBe(false);
    expect(无效沟通原因of("今天沟通了报价和交期，对方说下周回复", { 占位词: 词, 附件: { ...附件, AI复核: "有效" } })).not.toBeNull();
  });
});

describe("必改 5：读结论只吞「表不存在」", () => {
  it("表不存在 → 空结果；别的错 → 记 error 并抛出", async () => {
    const 坏 = (e: unknown) => ({ entFollowAiJudge: { findMany: async () => { throw e; } } }) as never;
    expect((await 读AI复核们(["a"], 坏(Object.assign(new Error("The table `public.EntFollowAiJudge` does not exist"), { code: "P2021" })))).size).toBe(0);
    const 错 = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(读AI复核们(["a"], 坏(new Error("连接断了")))).rejects.toThrow("连接断了");
    expect(错).toHaveBeenCalled();
    错.mockRestore();
  });
});

describe("必改 3：落结论前核指纹", () => {
  let 乙 = "", 客户 = "";
  const 建 = async (content: string) => (await prisma.followUp.create({ data: { customerId: 客户, ownerId: 乙, type: "PHONE", title: "沟通", content, status: "已完成", occurredAt: new Date(0) } })).id;
  beforeEach(async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb();
    invalidateSettingsCache();
    乙 = (await prisma.user.create({ data: { email: "乙", name: "乙", title: "", role: "SALES", password: "x" } })).id;
    客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "", salesOwnerId: 乙 } })).id;
  });
  it("正文已改（指纹对不上）不写结论", async () => {
    const id = await 建("新正文");
    await 落AI复核(prisma, id, "旧正文", "认真", null);
    expect(await prisma.entFollowAiJudge.findUnique({ where: { followUpId: id } })).toBeNull();
    await 落AI复核(prisma, id, "新正文", "认真", null);
    expect(await prisma.entFollowAiJudge.findUnique({ where: { followUpId: id } })).toMatchObject({ status: "认真", hash: 指纹("新正文") });
  });
});

describe("存库场景", () => {
  let 乙 = "", 客户 = "";
  const 记 = (content: string) => saveFollowUp({ customerId: 客户, type: "PHONE", status: "已完成", content, occurredAt: `${beijingDay(new Date(86_400_000))} 00:00` }) as Promise<{ ok: boolean; id: string }>;
  const 无效行 = (id: string) => prisma.entFollowUpInvalid.findUnique({ where: { followUpId: id } });
  beforeEach(async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb();
    invalidateSettingsCache();
    mocks.配置 = null;
    mocks.发出.length = 0;
    乙 = (await prisma.user.create({ data: { email: "乙", name: "乙", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: 乙, bizRole: "sales", line: "内贸" } });
    mocks.user = { ...mocks.user, id: 乙 };
    客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "", salesOwnerId: 乙, contacts: { create: { name: "甲联系人", phone: "13800000001", isPrimary: true } } } })).id;
    await prisma.project.create({ data: { name: "项目", customerId: 客户, ownerId: 乙, creatorId: 乙, phase: "线索", node: "线索验证" } });
    await setSetting(规则.无意义沟通拦.key, false);
    await setSetting(二期起键, new Date(0).toISOString());
    await setSetting(整词起键, new Date(0).toISOString());
    invalidateSettingsCache();
    设AI复核调度(null);
  });
  afterAll(async () => { 设AI复核调度(null); await 等通知推完(); await prisma.$disconnect(); });

  it("必改 1：重复上一条的不送 AI，AI 有效结论也放不了", async () => {
    const 排: string[] = [];
    设AI复核调度((id) => 排.push(id));
    const 一 = await 记("哈哈哈哈哈哈哈哈");
    const 二 = await 记("哈哈哈哈哈哈哈哈");
    expect(await prisma.entFollowUpDup.findUnique({ where: { followUpId: 二.id } })).not.toBeNull();
    expect(排).toEqual([一.id]);
    const 判官 = vi.fn(async () => true);
    expect((await AI复核并重判(二.id, { 判官 })).结果).toBe("不用复核");
    expect(判官).not.toHaveBeenCalled();
    // 即使库里有「认真」结论（比如以前存的），重复上一条仍判无效
    await prisma.entFollowAiJudge.create({ data: { followUpId: 二.id, status: "认真", hash: 指纹("哈哈哈哈哈哈哈哈") } });
    expect(await 记无效标记(prisma, 二.id)).not.toBeNull();
  });

  it("必改 2：改词表触发全量重算，AI 判有效的行仍有效", async () => {
    设AI复核调度(() => {});
    const r = await 记("哈哈哈哈哈哈哈哈");
    await AI复核并重判(r.id, { 判官: async () => true });
    expect(await 无效行(r.id)).toBeNull();
    const 判官 = vi.fn(async () => false);
    await setSetting(敷衍词键, ["好的", "收到", "谢谢", "新词"]);
    invalidateSettingsCache();
    const 出 = await 重算无效标记(prisma);
    expect(出.新记).toBe(0);
    expect(await 无效行(r.id)).toBeNull();
    expect(判官).not.toHaveBeenCalled();
    // 复核过「不认真」的维持无效
    const r2 = await 记("好的收到谢谢");
    await AI复核并重判(r2.id, { 判官: async () => false });
    await 重算无效标记(prisma);
    expect((await 无效行(r2.id))?.reason).toBe("敷衍短句");
  });

  it("必改 4：AI 没配置时固化的首条状态不写「由 AI 复核」；配置了才写", async () => {
    设AI复核调度(() => {});
    const 说 = async (id: string) => (await prisma.entFollowJudgeNote.findUnique({ where: { followUpId: id } }))?.text ?? "";
    await setSetting(首条起键, new Date(0).toISOString());
    const a = await 记("哈哈哈哈哈哈哈哈哈哈哈哈哈哈");
    const 前 = await 说(a.id);
    expect(前).not.toContain("AI 复核");
    mocks.配置 = { model: "测试模型" };
    await 记无效标记(prisma, a.id);
    expect(await 说(a.id)).toContain("AI 复核");
  });

  it("审后修 2 B：只有真排了 AI 复核的保存才带 AI复核中；重复上一条的不带", async () => {
    设AI复核调度(() => {});
    const 取 = (r: unknown) => (r as { AI复核中?: boolean }).AI复核中;
    expect(取(await 记("哈哈哈哈哈哈哈哈"))).toBeUndefined(); // AI 没配置：排了也不说
    mocks.配置 = { model: "测试模型" };
    expect(取(await 记("呵呵呵呵呵呵呵呵"))).toBe(true);
    expect(取(await 记("呵呵呵呵呵呵呵呵"))).toBeUndefined(); // 重复上一条：不排、不带
    expect(取(await 记("今天沟通了报价，对方下周回复交期"))).toBeUndefined(); // 算有效的不带
  });

  it("审后修 2 C：按飞书原文判的软无效不排队、不调 AI、仍无效", async () => {
    const 排: string[] = [];
    设AI复核调度((id) => 排.push(id));
    mocks.配置 = { model: "测试模型" };
    const f = await prisma.followUp.create({ data: { customerId: 客户, ownerId: 乙, type: "PHONE", title: "沟通", content: "今天沟通了报价和交期，对方说下周回复我们", status: "已完成", occurredAt: new Date(0) } });
    await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: "m-2", senderExternalId: "s-2", followUpId: f.id, status: "confirmed", draftJson: JSON.stringify({ 文: "哈哈哈哈哈哈哈哈", 总结: "x" }) } });
    expect(await 记无效标记(prisma, f.id)).toBe("凑字");
    expect(排).toEqual([]);
    const 判官 = vi.fn(async () => true);
    expect((await AI复核并重判(f.id, { 判官 })).结果).toBe("不用复核");
    expect(判官).not.toHaveBeenCalled();
    expect(await 记无效标记(prisma, f.id)).toBe("凑字");
  });

  it("必改 6：只送这条自己的正文（不是原文、不是别的）", async () => {
    设AI复核调度(() => {});
    const 正文 = "哈哈哈哈哈哈哈哈";
    const f = await prisma.followUp.create({ data: { customerId: 客户, ownerId: 乙, type: "PHONE", title: "沟通", content: 正文, status: "已完成", occurredAt: new Date(0) } });
    const 见: string[] = [];
    await AI复核并重判(f.id, { 判官: async (文) => { 见.push(文); return true; } });
    expect(见).toEqual([正文]); // 不能是空数组误过
    mocks.配置 = { model: "测试模型" };
    await 真判官("联系 13800000001 报价 9800", 1000);
    expect(JSON.stringify(mocks.发出)).not.toContain("13800000001");
    expect(JSON.stringify(mocks.发出)).toContain("[号码]");
  });

  it("必改 8：只有 AI 判「认真」的才带「AI 改有效」标记，一次查一批", async () => {
    设AI复核调度(() => {});
    const 甲 = await 记("哈哈哈哈哈哈哈哈");
    const 乙条 = await 记("好的收到谢谢");
    await AI复核并重判(甲.id, { 判官: async () => true });
    await AI复核并重判(乙条.id, { 判官: async () => false });
    const 集 = await 读AI改有效们([{ id: 甲.id, content: "哈哈哈哈哈哈哈哈" }, { id: 乙条.id, content: "好的收到谢谢" }]);
    expect([...集]).toEqual([甲.id]);
    await prisma.followUp.update({ where: { id: 甲.id }, data: { content: "改了正文啦啦啦啦" } });
    expect((await 读AI改有效们([{ id: 甲.id, content: "改了正文啦啦啦啦" }])).size).toBe(0);
  });
});
