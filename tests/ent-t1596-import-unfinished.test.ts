/**
 * T-1596：分段导入中途断掉，设置页要看得出没导完（没有完成日志 = 没导完）；
 * 撤回导入时，导入之后名下新建了项目的客户留下（删客户会连带删项目）。
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, beforeEach, afterAll, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "我", email: "me@local", role: "ADMIN", title: "管理员", avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 造本人 } from "./r2-data-helpers";
import { 执行导入, 分段导入, 最近批次, 撤销批次, type 导入方案 } from "@/app/(app)/customers/import-actions";
import { 字段表, 猜列 } from "@/lib/import/fields";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

beforeEach(async () => {
  await resetDb();
  const 我 = (await 造本人()).id;
  mocks.user = { ...mocks.user, id: 我 };
  // 实际库里导入之前早有别的操作记录；老批次的判断靠它
  await prisma.auditLog.create({ data: { userId: 我, userName: "我", action: "create", entity: "User", summary: "建账号" } });
});
afterEach(() => { delete process.env.IMPORT_SEGMENT_MS; });
afterAll(async () => { await prisma.$disconnect(); });

const 表头 = ["姓名", "手机号"];
const 造表 = (n: number) => Array.from({ length: n }, (_, i) => [`客户${i}`, `1390000${String(i + 1).padStart(4, "0")}`]);
const 方案 = (n: number): 导入方案 => ({ 表头, 数据: 造表(n), 映射: 猜列(表头, 字段表(DEFAULT_BUSINESS)), 重复行: "跳过" });

async function 导一趟(n: number, 续: { batchId?: string; 起: number } = { 起: 0 }) {
  const r = await 分段导入(方案(n), "表.csv", 续);
  if (!r.ok) throw new Error(r.error);
  return r;
}
const 清单 = async () => new Map((await 最近批次()).map((b) => [b.id, b]));

describe("没导完的批次", () => {
  it("第一趟就停 = 没导完；另一次导完的不带；旧那批仍带着；撤销后不带", async () => {
    process.env.IMPORT_SEGMENT_MS = "1";
    const 断 = await 导一趟(250);
    expect(断.下一个).not.toBeNull();
    expect((await 清单()).get(断.batchId)?.没导完).toBe(true);

    delete process.env.IMPORT_SEGMENT_MS;
    const 再 = await 导一趟(250);
    expect(再.下一个).toBeNull();
    expect((await 清单()).get(再.batchId)?.没导完).toBe(false);
    expect((await 清单()).get(断.batchId)?.没导完).toBe(true);

    expect((await 撤销批次(断.batchId)).ok).toBe(true);
    expect((await 清单()).get(断.batchId)?.没导完).toBe(false);
  });

  it("照提示办：撤销断掉的那批，整张重新导，一位不多一位不少", async () => {
    process.env.IMPORT_SEGMENT_MS = "1";
    const 断 = await 导一趟(250);
    expect(断.下一个).not.toBeNull();
    delete process.env.IMPORT_SEGMENT_MS;
    expect((await 撤销批次(断.batchId)).ok).toBe(true);
    expect(await prisma.customer.count()).toBe(0);
    expect((await 导一趟(250)).下一个).toBeNull();
    expect(await prisma.customer.count()).toBe(250);
  });

  it("接着同一批导完就不带了；一次写完的老入口也不带", async () => {
    process.env.IMPORT_SEGMENT_MS = "1";
    const 头 = await 导一趟(250);
    const 尾 = await 导一趟(250, { batchId: 头.batchId, 起: 头.下一个! });
    expect(尾.下一个).toBeNull();
    const 老 = await 执行导入(方案(2), "小.csv");
    if (!老.ok) throw new Error(老.error);
    expect((await 清单()).get(头.batchId)?.没导完).toBe(false);
    expect((await 清单()).get(老.batchId)?.没导完).toBe(false);
  });

  it("比库里最早一条操作记录还早的批次不标", async () => {
    const 最早 = await prisma.auditLog.findFirstOrThrow({ orderBy: { at: "asc" } });
    const 旧 = await prisma.importBatch.create({ data: { userId: mocks.user.id, userName: "我", fileName: "旧.csv", at: new Date(最早.at.getTime() - 60_000) } });
    expect((await 清单()).get(旧.id)?.没导完).toBe(false);
  });
});

describe("撤回导入", () => {
  it("导入之后名下新建了项目（没写进程）的客户留下并写明；没动过的照旧删", async () => {
    const r = await 执行导入(方案(2), "表.csv");
    if (!r.ok) throw new Error(r.error);
    expect({ 新建: r.新建, 进不了: r.进不了, 客户: await prisma.customer.count() }).toEqual({ 新建: 2, 进不了: 0, 客户: 2 });
    const 有项目 = await prisma.customer.findFirstOrThrow();
    await prisma.project.create({ data: { name: "新项目", customerId: 有项目.id, ownerId: mocks.user.id, creatorId: mocks.user.id } });

    const 撤 = await 撤销批次(r.batchId);
    if (!撤.ok) throw new Error(撤.error);
    expect({ 删掉: 撤.删掉, 原因: 撤.没动.map((x) => x.原因) }).toEqual({ 删掉: 1, 原因: ["导入之后名下新建了项目"] });
    expect(await prisma.customer.count()).toBe(1);
    expect(await prisma.project.count()).toBe(1);
  });
});
