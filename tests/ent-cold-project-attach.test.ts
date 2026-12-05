/**
 * 冷项目判定带附件（E-848 前后端同口径，tri-state-quota.ts「一把尺管三处」）：
 * 新门槛启用后，只带录音 / 聊天记录文件的沟通对客户钟有效、对冷项目也有效；只带图片仍无效；未启用 = 与改前一致（不查附件表）。
 * 日子全是固定远期基准 + 相对天数，启用时刻靠注入 Setting，时钟一律显式传入。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 加天 } from "@/lib/enterprise/tri-state";
import { 读冷项目, 冷项目看沟通条数 } from "@/lib/enterprise/tri-state-detail";
import { 首条起键 } from "@/lib/enterprise/tri-state-quota";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";

const 基 = "2090-01-01";
const 日 = (n: number) => 加天(基, n);
const 白天 = (n: number) => new Date(`${日(n)}T10:00:00+08:00`);

let 乙: string, 客户: string, 项目: string;
const 挂 = async (内容: string, 附件?: { name: string; mime: string; tag?: string }, 写 = 白天(100)) => {
  const f = await prisma.followUp.create({ data: { customerId: 客户, ownerId: 乙, type: "PHONE", title: "", content: 内容, status: "已完成", occurredAt: 写, createdAt: 写, projectNode: { create: { projectId: 项目, node: "初步接触" } } } });
  if (附件) await prisma.attachment.create({ data: { followUpId: f.id, size: 1, sha256: "a", userId: 乙, ...附件 } });
  return f;
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  乙 = (await prisma.user.create({ data: { email: "乙", name: "乙", title: "", role: "SALES", password: "x" } })).id;
  客户 = (await prisma.customer.create({ data: { name: "测试客户", phone: "13800000001", salesOwnerId: 乙, createdAt: new Date(`${日(-10)}T10:00:00+08:00`) } })).id;
  项目 = (await prisma.project.create({ data: { name: "线索", customerId: 客户, ownerId: 乙, creatorId: 乙, createdAt: new Date(`${日(0)}T10:00:00+08:00`) } })).id;
  await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 基 }, 三态: { ...默认三态规则, 开: true } });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

const 启用 = () => setSetting(首条起键, new Date(`${日(50)}T00:00:00+08:00`).toISOString());

describe("冷项目带附件", () => {
  it("启用后：只带录音的沟通 → 不判冷（和客户钟同一把尺）", async () => {
    await 启用();
    await 挂("", { name: "通话.mp3", mime: "audio/mpeg" });
    expect(await 读冷项目([项目], 白天(100))).toEqual({});
  });

  it("启用后：只带转发聊天记录文件的沟通 → 不判冷", async () => {
    await 启用();
    await 挂("", { name: "聊天.txt", mime: "text/plain", tag: "聊天记录" });
    expect(await 读冷项目([项目], 白天(100))).toEqual({});
  });

  it("启用后：只带图片 → 仍判冷", async () => {
    await 启用();
    await 挂("", { name: "x.jpg", mime: "image/jpeg" });
    expect(await 读冷项目([项目], 白天(100))).toEqual({ [项目]: 100 });
  });

  it("启用后：最近 50 条都是空的无附件、更早有一条只带录音的 → 往前翻到它（冷天数从它算）", async () => {
    await 启用();
    for (let i = 0; i < 冷项目看沟通条数 + 5; i++) await 挂("OK", undefined, 白天(100 + (i % 10)));
    await 挂("", { name: "通话.mp3", mime: "audio/mpeg" }, 白天(60));
    expect(await 读冷项目([项目], 白天(160))).toEqual({ [项目]: 100 });
  });

  it("未启用：只带录音的沟通照旧不算动静，不查附件表", async () => {
    await 挂("", { name: "通话.mp3", mime: "audio/mpeg" });
    const 查 = vi.spyOn(prisma.attachment, "findMany");
    expect(await 读冷项目([项目], 白天(100))).toEqual({ [项目]: 100 });
    expect(查).not.toHaveBeenCalled();
  });
});
