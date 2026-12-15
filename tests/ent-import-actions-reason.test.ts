/**
 * 企业版导入动作里剩下的业务提示（1216A B）：生产构建里 server action 抛错到界面只剩「没成功，请重试」，
 * 所以这些要回 { ok: false, 原因 } 带原话（同 改同步 / 从接口拉全量）。库错等别的异常照旧抛。
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "总管", email: "dir@x", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 下载对照表, 填回对照表, 撤回一段, 恢复一段, 正式导入一段, 定这些冲突, 改映射重新试跑 } from "@/app/(app)/settings/enterprise-import-actions";

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  mocks.user.id = (await prisma.user.create({ data: { email: "dir", name: "总管", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: mocks.user.id, bizRole: "director" } });
});

const 拒 = (r: unknown): string | null => (r && typeof r === "object" && (r as { ok?: unknown }).ok === false ? String((r as { 原因?: unknown }).原因) : null);

describe("导入动作的业务提示回原因、不抛错", () => {
  it("撤回一段：这个来源的自动同步开着", async () => {
    const 批 = await prisma.entImportBatch.create({ data: { source: "feishu", status: "done", kind: "full" } });
    await setSetting("entSync.feishu", { 开: true, 频率: "每晚", 几点: 2 });
    invalidateSettingsCache();
    const r = await 撤回一段(批.id);
    expect(拒(r)).toContain("自动同步开着");
  });
  it("下载对照表：找不到试跑", async () => {
    expect(拒(await 下载对照表("不存在"))).toContain("找不到这次试跑");
  });
  it("填回对照表：找不到试跑、没收到文件", async () => {
    const 空 = new FormData();
    expect(拒(await 填回对照表("不存在", 空))).toContain("没收到对照表");
    const 表 = new FormData();
    表.append("file", new File(["a,b"], "对照表.csv"));
    expect(拒(await 填回对照表("不存在", 表))).toContain("找不到这次试跑");
  });
  it("改映射重新试跑：找不到试跑、已经开始导入的", async () => {
    expect(拒(await 改映射重新试跑("不存在", {}))).toContain("找不到这次试跑");
    const 批 = await prisma.entImportBatch.create({ data: { source: "excel", status: "done", kind: "full" } });
    expect(拒(await 改映射重新试跑(批.id, {}))).toContain("已经开始导入");
  });
  it("定这些冲突：选项不对", async () => {
    expect(拒(await 定这些冲突(["x"], "乱选" as never))).toContain("只能选采用原系统或保留我们");
  });
  it("正式导入一段：找不到这一批 / 没有映射；撤回一段：还没导完；恢复一段：没有撤回过", async () => {
    expect(拒(await 正式导入一段("不存在"))).toContain("找不到这一批");
    expect(拒(await 正式导入一段("不存在", "内贸"))).toContain("找不到这一批");
    const 空映射 = await prisma.entImportBatch.create({ data: { source: "excel", status: "preview", kind: "full" } });
    expect(拒(await 正式导入一段(空映射.id, "内贸"))).toContain("没有字段映射");
    const 导一半 = await prisma.entImportBatch.create({ data: { source: "excel", status: "applying", kind: "full" } });
    expect(拒(await 撤回一段(导一半.id))).toContain("还没导完");
    expect(拒(await 撤回一段("不存在"))).toContain("找不到这一批");
    const 没撤过 = await prisma.entImportBatch.create({ data: { source: "excel", status: "preview", kind: "full" } });
    expect(拒(await 恢复一段(没撤过.id))).toContain("没有撤回");
    expect(拒(await 恢复一段("不存在"))).toContain("找不到这一批");
  });
});
