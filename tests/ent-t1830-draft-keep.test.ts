/** T-1830 补画像建议卡也留底：出卡记原稿，确认记改没改，忽略记一笔 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";

const 境 = vi.hoisted(() => ({ 开: true, 视图由: undefined as string | undefined }));
vi.mock("@/lib/capability", async (orig) => ({ ...(await orig<typeof import("@/lib/capability")>()), 新功能开着: () => 境.开 }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), getCurrentUser: async () => ({ id: "u_keep", 视图由: 境.视图由 }) }));
vi.mock("@/lib/business", async (orig) => ({ ...(await orig<typeof import("@/lib/business")>()), getBusiness: async () => ({ projectMode: true }) }));
vi.mock("@/lib/house-rules", async (orig) => ({ ...(await orig<typeof import("@/lib/house-rules")>()), 有规矩: () => true }));
vi.mock("@/lib/enterprise/view-as", async (orig) => ({ ...(await orig<typeof import("@/lib/enterprise/view-as")>()), 视图拒绝响应: async () => null }));
const 建议 = () => ({ id: "project_profile-f1", kind: "project_profile", projectId: "p1", followUpId: "f1", 条们: [{ 键: "k", 新: "甲", 勾: true }] });
vi.mock("@/lib/project/follow-autofill", () => ({ 沟通后补画像: async () => ({ 卡: 建议() }) }));

import { POST } from "@/app/api/profile-suggest/route";
import { 记忽略, 记确认, 关留底连接 } from "@/lib/enterprise/ai-card-trace";
import { resetDb } from "./reset";

type 卡 = ReturnType<typeof 建议> & { 卡号?: string; 留样?: true };
const 取卡 = async () => ((await (await POST(new Request("http://x/api/profile-suggest", { method: "POST", body: JSON.stringify({ projectId: "p1", followUpId: "f1" }) }))).json()) as { 卡: 卡 }).卡;
const 行们 = () => prisma.entAiCardTrace.findMany();

afterAll(() => 关留底连接());
beforeEach(async () => {
  境.开 = true;
  境.视图由 = undefined;
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(1_700_020_000_000) });
  await resetDb();
});

describe("补画像建议卡留底", () => {
  it("开关关着：一行不写，卡和原来一样", async () => {
    境.开 = false;
    expect(await 取卡()).toEqual(建议());
    expect(await 行们()).toHaveLength(0);
  });
  it("切换视图：不写", async () => {
    境.视图由 = "u_admin";
    expect(await 取卡()).toEqual(建议());
    expect(await 行们()).toHaveLength(0);
  });
  it("一字没改就确认：记没改；连点只记一次", async () => {
    const c = await 取卡();
    expect(c.留样).toBe(true);
    await 记确认(null, "u_keep", c.卡号!, c);
    await 记确认(null, "u_keep", c.卡号!, { ...c, 条们: [] });
    const r = await 行们();
    expect(r).toHaveLength(1);
    expect([r[0].result, r[0].changed]).toEqual(["确认", ""]);
    expect(JSON.parse(r[0].card).条们).toEqual(建议().条们);
  });
  it("改了再确认：记原来和改成的", async () => {
    const c = await 取卡();
    const 改 = [{ 键: "k", 新: "乙", 勾: true }];
    await 记确认(null, "u_keep", c.卡号!, { ...c, 条们: 改 });
    expect(JSON.parse((await 行们())[0].changed)).toEqual({ 条们: { 原: 建议().条们, 新: 改 } });
  });
  it("点忽略记一笔；没理不记结果", async () => {
    const c = await 取卡();
    expect((await 行们())[0].result).toBe("");
    await 记忽略("u_keep", c.卡号!);
    expect((await 行们())[0].result).toBe("忽略");
  });
});
