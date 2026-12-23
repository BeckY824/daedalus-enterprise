/** T-0869：设了备用模型时，粘贴整理几批合起来过了总截止就停在已整理好的那几批、可以接着做；没设备用照旧全做完。时钟注入，不真等。 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const 我 = vi.hoisted(() => ({ id: "", name: "甲", email: "jia", role: "ADMIN", title: "", avatar: null as string | null }));
const 调 = vi.hoisted(() => ({ 次: 0 }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 我 }));
vi.mock("@/lib/llm", async (原) => ({
  ...(await 原<object>()),
  chatJSON: async (提示: string) => {
    调.次++;
    vi.setSystemTime(Date.now() + 271_000);
    const 行 = [...提示.matchAll(/学员(\d+) (139\d{8})/g)].map((m) => [`学员${m[1]}`, m[2]]);
    return { 表头: ["姓名", "手机号"], 数据: 行 };
  },
}));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 分批粘贴 } from "@/lib/import/paste";
import { 粘成表格 } from "@/app/(app)/customers/ai";

const 名单 = Array.from({ length: 150 }, (_, i) => `学员${i} 13912${String(i).padStart(6, "0")} 某某公司第${i}分部`).join("\n");

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(20_000 * 86_400_000); // 固定时钟，不用真实今天
  await resetDb();
  调.次 = 0;
  我.id = (await prisma.user.create({ data: { email: "jia", name: "甲", title: "", role: "ADMIN", password: "x" } })).id;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("粘贴整理的总截止", () => {
  it("设了备用：第一批就过了截止 → 不再发第二批，已整理的那批留着可接着做", async () => {
    vi.stubEnv("LLM_FALLBACK_MODEL", "backup-model");
    const r = await 粘成表格(名单);
    expect(调.次).toBe(1);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toContain("已保留前 1 批");
    expect(r.续作?.已完成).toHaveLength(1);
  });
  it("没设备用：照旧各批都做完", async () => {
    vi.stubEnv("LLM_FALLBACK_MODEL", "");
    const r = await 粘成表格(名单);
    expect(调.次).toBe(分批粘贴(名单).length);
    expect(r.ok).toBe(true);
  });
});
