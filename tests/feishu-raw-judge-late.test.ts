/** 248 第四棒：原文判有效补到「首次有效」和读不到原文的兜底（飞书先写跟进、后挂原文附件） */
import { describe, it, expect, vi, beforeEach } from "vitest";

const 盘 = vi.hoisted(() => ({ 原文: new Map<string, string>(), 读不到: false }));
vi.mock("@/lib/enterprise/feishu-raw-judge", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/feishu-raw-judge")>();
  return { ...m, 读聊天原文们: async (行们: readonly { followUpId: string | null; name: string }[]) => {
    const 出 = new Map<string, string>();
    if (!盘.读不到) for (const a of 行们) if (a.followUpId && 盘.原文.has(a.followUpId)) 出.set(a.followUpId, 盘.原文.get(a.followUpId)!);
    return 出;
  } };
});
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { 补记首次有效, 记首次有效 } from "@/lib/enterprise/tri-state-db";
import { 无效沟通原因of } from "@/lib/enterprise/tri-state-quota";

const 纪要短 = "报价";
const 长原文 = "客户：想要三台设备，预算十万以内\n我：好的，我下周三带方案过来";
const 纪要长 = "谈了什么：客户问候，销售回应并确认有什么可以帮忙。\n下一步：等客户说明需求。";

function 假库(f: { content: string; 有原文附件: boolean; 已记?: boolean }) {
  const 记: string[] = [];
  const db = {
    setting: { findMany: async () => [] },
    followUpSource: { findUnique: async () => null },
    followUp: { findUnique: async () => ({ createdAt: new Date(0), content: f.content }) },
    inboundCommunicationIngest: { findMany: async () => [] },
    attachment: { findMany: async () => (f.有原文附件 ? [{ id: "a1", followUpId: "f1", mime: "text/plain", tag: null, name: "聊天原文.txt" }] : []) },
    entFollowUpFirstValid: {
      findUnique: async () => (f.已记 ? { followUpId: "f1" } : null),
      upsert: async (x: { create: { at: Date } }) => { 记.push(x.create.at.toISOString()); },
    },
  };
  return { db: db as never, 记 };
}
beforeEach(() => { 盘.原文.clear(); 盘.读不到 = false; });

describe("补记首次有效（附件挂完后再算一次）", () => {
  it("原文长 + 纪要短：挂完补记首次有效", async () => {
    盘.原文.set("f1", 长原文);
    const { db, 记 } = 假库({ content: 纪要短, 有原文附件: true });
    expect(await 补记首次有效(db, "f1", new Date(1000))).toBe(true);
    expect(记).toEqual([new Date(1000).toISOString()]);
  });
  it("原文只有「在吗」+ 纪要长：不记", async () => {
    盘.原文.set("f1", "客户：在吗");
    const { db, 记 } = 假库({ content: 纪要长, 有原文附件: true });
    expect(await 补记首次有效(db, "f1", new Date(1000))).toBe(false);
    expect(记).toEqual([]);
  });
  it("原文文件读不到：按算有效，不按短纪要判无效", async () => {
    盘.读不到 = true;
    const { db, 记 } = 假库({ content: 纪要短, 有原文附件: true });
    expect(await 补记首次有效(db, "f1", new Date(1000))).toBe(true);
    expect(记.length).toBe(1);
  });
  it("没有原文附件、纪要短：不记；已记过的不再记", async () => {
    expect(await 补记首次有效(假库({ content: 纪要短, 有原文附件: false }).db, "f1")).toBe(false);
    盘.原文.set("f1", 长原文);
    expect(await 补记首次有效(假库({ content: 纪要短, 有原文附件: true, 已记: true }).db, "f1")).toBe(false);
  });
  it("改正文后再算：有原文时结果不变，不会因改短 / 改长多记或漏记", async () => {
    盘.原文.set("f1", 长原文);
    const { db, 记 } = 假库({ content: 纪要短, 有原文附件: true });
    await 记首次有效(db, "f1", "OK", "客户要华东三个仓的报价", new Date(1000));
    expect(记).toEqual([]); // 原文本来就有效：改前改后都有效，不是「无效变有效」
    expect(无效沟通原因of(纪要短, { 附件: { 原文: 长原文 } })).toBe(无效沟通原因of("别的纪要内容很长很长", { 附件: { 原文: 长原文 } }));
  });
});

describe("原文读不到的兜底", () => {
  it("附件标了读不到原文 = 算有效", () => {
    expect(无效沟通原因of(纪要短, { 附件: { 原文读不到: true } })).toBeNull();
    expect(无效沟通原因of(纪要短, {})).not.toBeNull();
  });
});
