/**
 * 客户页 能看的项目（project-zone.ts）：对「本人建、在公海」的项目不再逐个查放回人——放回人（poolPrevOwnerId）跟取项目那句一起带出，
 * 项目表的读取次数不随项目数涨（原来每个本人建的公海项目多一句 项目回避人）。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

const 计 = vi.hoisted(() => ({ 开: false, 次: 0 }));
vi.mock("@/lib/prisma", async (原) => {
  const m = await 原<typeof import("@/lib/prisma")>();
  const 数读 = new Set(["findMany", "findFirst", "findUnique", "findUniqueOrThrow", "findFirstOrThrow", "count", "groupBy"]);
  const 包 = (db: object): object =>
    new Proxy(db, {
      get(t, k, r) {
        const v = Reflect.get(t, k, r);
        if (k === "project" && v && typeof v === "object") {
          return new Proxy(v as object, {
            get(t2, k2, r2) {
              const f = Reflect.get(t2, k2, r2);
              return typeof f === "function" && 数读.has(String(k2)) ? (...a: unknown[]) => { if (计.开) 计.次++; return (f as (...x: unknown[]) => unknown).apply(t2, a); } : f;
            },
          });
        }
        return v;
      },
    });
  return { ...m, prisma: 包(m.prisma) as typeof m.prisma };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 能看的项目 } from "@/app/(app)/customers/[id]/project-zone";

let 渠运: { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 客: string;
const 基准 = new Date(1_750_000_000_000); // 固定毫秒数，不写日历日期

async function 造公海项目们(n: number): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const p = await prisma.project.create({ data: { name: `本人建公海${i}`, customerId: 客, ownerId: 渠运.id, creatorId: 渠运.id, phase: "商机", node: "方案报价", pooledAt: 基准, poolPrevOwnerId: 渠运.id } });
    ids.push(p.id);
  }
  return ids;
}

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("enterprise.rule.org_scope", true);
  const u = await prisma.user.create({ data: { email: "quyun@x", name: "quyun", title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "channel_ops" } });
  渠运 = { id: u.id, name: "quyun", email: "quyun@x", role: "SALES", title: "", avatar: null };
  客 = (await prisma.customer.create({ data: { name: "客户", phone: "", salesOwnerId: u.id, creator: { create: { userId: u.id } } } })).id;
  忘掉企业版范围();
});
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

const 数次 = async (ids: string[]) => {
  计.次 = 0; 计.开 = true;
  try { await 以谁的身份(渠运.id, () => 能看的项目(渠运, ids)); } finally { 计.开 = false; }
  return 计.次;
};

describe("能看的项目：读项目表的次数不随本人建的公海项目数涨", () => {
  it("2 个和 12 个本人建的公海项目，读次数一样", async () => {
    const 少 = await 造公海项目们(2);
    const 次少 = await 数次(少);
    const 多 = [...少, ...(await 造公海项目们(10))];
    const 次多 = await 数次(多);
    expect(次少).toBeGreaterThan(0);
    expect(次多).toBe(次少);
  });
});
