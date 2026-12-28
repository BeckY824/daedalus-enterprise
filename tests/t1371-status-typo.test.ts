/**
 * T-1371：跟进状态写错字，程序直接说没有这个状态，不问模型、不查。样本全编造。
 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";

const 模型 = vi.hoisted(() => vi.fn(async () => { throw new Error("不该问模型"); }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", async (orig) => ({ ...(await orig<typeof import("@/lib/llm")>()), chat: 模型, chatRaw: 模型, chatStream: 模型, chatTools: 模型, chatTextStream: 模型 }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { runAgent } from "@/lib/agent/run";
import { 认意图 } from "@/lib/agent/intents";
import { 状态写错直答, 跟进状态写错, 原话状态注 } from "@/lib/agent/customer-scope";

const b = { ...DEFAULT_BUSINESS, projectMode: true };
let u = { id: "", name: "测试sales" };

beforeEach(async () => {
  模型.mockClear();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  const 建 = await prisma.user.create({ data: { email: "sales", name: u.name, title: "员", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: 建.id, bizRole: "sales" } });
  u = { id: 建.id, name: u.name };
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache(); 忘掉企业版范围();
});
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });

describe("跟进状态写错字", () => {
  it.each(["列一下跟进状态是「根进中」的客户", "跟进状态是根进中的客户有哪些"])("%s：说没有这个状态、问是不是跟进中，不报 0 位", async (q) => {
    expect(认意图(q)).toBeNull();
    let 流 = "";
    const r = await 以谁的身份(u.id, () => runAgent({ question: q, 原话: q, user: u, b }, { onToken: (t) => { 流 += t; } }));
    expect(r.text).toContain("没有「根进中」这个跟进状态，这次没查。是不是「跟进中」？");
    expect(r.text).toContain("跟进状态只有这几个：待跟进、跟进中、");
    expect([r.text.includes("0 位"), r.steps, 流]).toEqual([false, 0, r.text]);
    expect(模型).not.toHaveBeenCalled();
  });

  it("差得远的不猜；写对的、改过叫法的、问空值的、带别的话的不接", () => {
    expect(状态写错直答("跟进状态是洽谈中的客户有几位", b)).not.toContain("是不是");
    const 改 = { ...b, statusLabels: { 跟进中: "推进中" } };
    expect(状态写错直答("跟进状态是退进中的客户有哪些", 改)).toContain("是不是「推进中」？");
    for (const q of ["跟进状态是跟进中的客户有哪些", "列一下跟进状态为「已签约」的客户", "跟进状态是空的客户有哪些", "跟进状态是什么的客户有哪些", "跟进状态是正在跟进的客户有哪些", "跟进状态是跟进中状态的客户有哪些",
      "跟进状态不是跟进中的客户有哪些", "跟进状态是根进中的客户有哪些，顺便看下最近沟通", "跟进状态是根进中的客户最近聊了什么"]) expect([q, 状态写错直答(q, b)]).toEqual([q, null]);
    expect(状态写错直答("跟进状态是推进中的客户有哪些", 改)).toBeNull();
  });

  it("决策状态写错字也说写错，不照着查；写对的、没写的放行", () => {
    expect(跟进状态写错("考虑种", "考虑种", b, "决策状态")?.data.error).toContain("决策状态没有「考虑种」");
    expect(跟进状态写错("了解中", "了解中", b, "决策状态")).toBeNull();
    expect(跟进状态写错("", "", b, "决策状态")).toBeNull();
  });
});

describe("T-1416", () => {
  it("换个语序也直说；空值、否定、带别的话的不接，写对的照常", () => {
    for (const q of ["有哪些客户的跟进状态是根进中", "哪些客户跟进状态是根进中？", "客户里跟进状态是根进中的有谁"]) expect([q, 状态写错直答(q, b)?.includes("是不是「跟进中」")]).toEqual([q, true]);
    for (const q of ["有哪些客户的跟进状态是跟进中", "有哪些客户的跟进状态是空的", "有哪些客户的跟进状态不是跟进中", "有哪些客户的跟进状态是暂缓跟进，回款多少", "客户里跟进状态是根进中的有谁，回款多少"]) expect([q, 状态写错直答(q, b)]).toEqual([q, null]);
    expect(状态写错直答("哪些客户跟进状态是推进中", { ...b, statusLabels: { 跟进中: "推进中" } })).toBeNull();
  });

  it("状态后面粘着条件的不当写错字；两种新语序只在差一个字时直说", () => {
    for (const 尾 of ["跟进中且有回款", "跟进中超7天", "跟进中回款多少", "跟进中并且归我", "昨天改", "一样"]) {
      expect([尾, 状态写错直答(`有哪些客户的跟进状态是${尾}的`, b)]).toEqual([尾, null]);
    }
    expect(状态写错直答("跟进状态是跟进中且有回款的客户有哪些", b)).toBeNull();
    expect(状态写错直答("跟进状态是洽谈中的客户有几位", b)).toContain("没有「洽谈中」");
  });

  it.each([["查得到", {}, true], ["工具报错", { createdFrom: "不是日期" }, false]])("模型改了值去查（%s）：没报错才带原话状态", async (_名, 多传, 带) => {
    let 回给模型 = "", 次 = 0;
    const 原 = 模型.getMockImplementation()!;
    // 第一次问模型让它改了值去查，之后只收下回给它的话
    模型.mockImplementation((async (m: unknown) => {
      if ((次 += 1) === 1) return { text: "", toolCalls: [{ id: "c1", function: { name: "search_customers", arguments: JSON.stringify({ followStatus: "跟进中", ...多传 }) } }] };
      回给模型 ||= JSON.stringify(m);
      return { text: "好的", toolCalls: [] };
    }) as never);
    const q = "帮我数数跟进状态是根进中的客户，顺便说下回款";
    await 以谁的身份(u.id, () => runAgent({ question: q, 原话: q, user: u, b })).finally(() => 模型.mockImplementation(原));
    expect(回给模型).toContain(带 ? "原话写的是「根进中」" : "日期要写成");
    expect(回给模型.includes("原话状态")).toBe(带);
  });

  it("模型把错字改成对的值去查：结果里写明原话和实际查的；照原话传或原话没错的不写", () => {
    expect(原话状态注("帮我数数跟进状态是根进中的有几个，回款多少", { followStatus: "跟进中" }, b)).toContain("原话写的是「根进中」，没有这个状态，这里按「跟进中」查的");
    expect(原话状态注("跟进状态是根进中的情况", { followStatus: "根进中" }, b)).toBeNull();
    expect(原话状态注("跟进状态是跟进中的情况", { followStatus: "跟进中" }, b)).toBeNull();
  });
});
