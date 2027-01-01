/**
 * 3.1b 审后必核 1：回避豁免（原负责人回避）不因兼管理员的「看全部」失效。
 * 豁免只给总管理、纯只读管理员（含设线的单身份）；管理员兼销售 / 销售管理（设没设线）不豁免，同数据层 公海回避of 不给他豁免；
 * 兼管理员 + 只看某人也不豁免。拷出来的一份库、单连接。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-avoid-exempt-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 只看某人键 } from "@/lib/project-core/org-core";
import { 回避豁免 } from "@/lib/project/pool-owner";
import { invalidateSettingsCache } from "@/lib/settings";

const 兼售 = "ae_as"; // admin + sales
const 兼管线 = "ae_aml"; // admin + sales_mgr，设了业务线
const 兼售只看 = "ae_asw"; // admin + sales，设了只看某人
const 只读 = "ae_ro"; // admin
const 只读线 = "ae_rol"; // admin，设了业务线
const 总管 = "ae_dir"; // director
const 目标 = "ae_tgt"; // sales

const 豁免 = (id: string) => 以谁的身份(id, () => 回避豁免({ id, role: "SALES" } as never));

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  const 全部 = [兼售, 兼管线, 兼售只看, 只读, 只读线, 总管, 目标];
  // 拷来的库里别的表可能引用 User，不整表清；只清自己这几行（不撞唯一键）
  await raw.entMember.deleteMany({ where: { userId: { in: 全部 } } });
  await raw.setting.deleteMany({ where: { key: 只看某人键 } });
  await raw.user.deleteMany({ where: { id: { in: 全部 } } });
  for (const id of 全部) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES", active: true } });
  await raw.entMember.createMany({
    data: [
      { userId: 兼售, bizRole: "admin,sales" },
      { userId: 兼管线, bizRole: "admin,sales_mgr", line: "外贸" },
      { userId: 兼售只看, bizRole: "admin,sales" },
      { userId: 只读, bizRole: "admin" },
      { userId: 只读线, bizRole: "admin", line: "外贸" },
      { userId: 总管, bizRole: "director" },
      { userId: 目标, bizRole: "sales" },
    ],
  });
  await raw.setting.create({ data: { key: 只看某人键, value: JSON.stringify({ [兼售只看]: 目标 }) } });
  invalidateSettingsCache();
}, 60_000);

beforeEach(() => 忘掉企业版范围());
afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

describe("3.1b 审后必核 1：回避豁免不因兼管理员失效", () => {
  it("总管理、纯只读管理员（含设线的）照旧豁免（P-公海-04：看得到自己放回的）", async () => {
    expect(await 豁免(总管)).toBe(true);
    expect(await 豁免(只读)).toBe(true);
    expect(await 豁免(只读线)).toBe(true);
  });
  it("管理员兼销售 / 兼销售管理（设线或不设线）不豁免：自己放回公海的照样回避", async () => {
    expect(await 豁免(兼售)).toBe(false);
    expect(await 豁免(兼管线)).toBe(false);
  });
  it("管理员兼销售 + 只看某人：不豁免", async () => {
    expect(await 豁免(兼售只看)).toBe(false);
  });
});
