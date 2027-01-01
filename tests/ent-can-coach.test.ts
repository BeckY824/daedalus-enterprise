/**
 * T-1816 甲：成员「能用教练」开关（EntMember.canCoach，空 = 能用）。关了的人：点评接口回没开放、麦麦取不到打法；
 * 看以前的录音、记沟通时录音照常。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "a@x", role: "ADMIN", title: "", avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));
vi.mock("@/lib/enterprise/view-as", async (原) => ({ ...(await 原<object>()), 视图拒绝响应: async () => null }));
vi.mock("@/packs/coach/lib/playbook-gate", () => ({ 打法开着: () => true, 读我跟的教练: async () => null }));
vi.mock("@/packs/coach/lib/playbook-db", () => ({ 取生效的: async () => [{ title: "行业打法" }] }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 设成员 } from "@/app/(app)/settings/org-actions";
import { 录音点评开关键 } from "@/lib/enterprise/recording/rec-db";
import { 取打法们 } from "@/packs/coach/lib/playbook-take";
import { POST as 开始 } from "@/app/api/coach-rec/start/route";
import { POST as 提交 } from "@/app/api/coach-rec/[id]/submit/route";
import { GET as 看进度 } from "@/app/api/coach-rec/[id]/status/route";

const 现在 = new Date(1_700_020_000_000);
let 老板: string;
let 销售: string;

const 行 = () => prisma.entMember.findUniqueOrThrow({ where: { userId: 销售 } });
const 末条记录 = async () => (await prisma.auditLog.findMany({ orderBy: { at: "asc" } })).at(-1)!.summary;
const 当 = (id: string, role = "SALES") => { mocks.user = { ...mocks.user, id, role }; };
const 请求 = (体: unknown) => new Request("http://x/api", { method: "POST", body: JSON.stringify(体) });
const 带号 = (id: string) => ({ params: Promise.resolve({ id }) });
const 话 = async (r: Response) => ((await r.json()) as { error?: string }).error;
const 没开放 = "录音点评还没开放";
const 开点评 = (用途?: string) => 开始(请求({ 用途, projectId: "没有这个项目", sourceKind: "网页录" }));
const 打法数 = async () => (await 取打法们({ userId: 销售, 业务线: null } as never)).length;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  const 建人 = async (email: string, name: string, role: string) => (await prisma.user.create({ data: { email, name, title: "", role, password: "x" } })).id;
  老板 = await 建人("boss@example.com", "老板", "ADMIN");
  销售 = await 建人("zs@example.com", "张三", "SALES");
  await prisma.entMember.createMany({ data: [{ userId: 老板, bizRole: "director" }, { userId: 销售, bizRole: "sales" }] });
  await setSetting(录音点评开关键, true);
  当(老板, "ADMIN");
});

afterEach(() => { vi.unstubAllEnvs(); });

describe("能用教练", () => {
  it("老成员没动过：空着，点评接口照常往下走、打法照带", async () => {
    expect((await 行()).canCoach).toBeNull();
    expect(await 打法数()).toBeGreaterThan(0);
    当(销售);
    expect(await 话(await 开点评())).not.toBe(没开放);
  });

  it("关掉：新点评（开始、交）回没开放，打法回空；记沟通录音照常放行", async () => {
    expect(await 设成员(销售, { canCoach: false })).toMatchObject({ ok: true });
    expect((await 行()).canCoach).toBe(false);
    expect(await 末条记录()).toBe("组织架构：张三 能用教练 → 关");
    expect(await 打法数()).toBe(0);
    当(销售);
    for (const r of [await 开点评(), await 开点评("点评"), await 提交(请求({}), 带号("没有这条"))]) {
      expect(r.status).toBe(404);
      expect(await 话(r)).toBe(没开放);
    }
    expect(await 话(await 开点评("沟通"))).not.toBe(没开放);
  });

  it("关掉后：以前的录音进度照常能看；沟通录音的提交不拦", async () => {
    const 录 = async (purpose: string) => (await prisma.entCoachRecording.create({
      data: { purpose, projectId: "p1", authorId: 销售, status: "上传中", sourceKind: "网页录", fileName: "a.webm", mime: "audio/webm", bytes: 0, createdAt: 现在 },
    })).id;
    const [点评, 沟通] = [await 录("点评"), await 录("沟通")];
    await 设成员(销售, { canCoach: false });
    当(销售);
    expect(await 话(await 看进度(new Request("http://x"), 带号(点评)))).not.toBe(没开放);
    expect(await 话(await 提交(请求({}), 带号(沟通)))).not.toBe(没开放);
    expect(await 话(await 提交(请求({}), 带号(点评)))).toBe(没开放);
  });

  it("再打开马上恢复", async () => {
    await 设成员(销售, { canCoach: false });
    await 设成员(销售, { canCoach: true });
    expect(await 末条记录()).toBe("组织架构：张三 能用教练 → 开");
    expect(await 打法数()).toBeGreaterThan(0);
    当(销售);
    expect(await 话(await 开点评())).not.toBe(没开放);
  });

  it("没权限的人改、传的不是是否：拒，库里不动", async () => {
    expect(await 设成员(销售, { canCoach: "否" as never })).toMatchObject({ ok: false });
    当(销售);
    expect(await 设成员(销售, { canCoach: false })).toMatchObject({ ok: false });
    expect((await 行()).canCoach).toBeNull();
  });

  it("没装教练包：接口照旧（404 空回）", async () => {
    vi.stubEnv("CRM_PACKS_OFF", "教练");
    当(销售);
    const r = await 开点评();
    expect(r.status).toBe(404);
    expect(await r.text()).toBe("");
  });
});
