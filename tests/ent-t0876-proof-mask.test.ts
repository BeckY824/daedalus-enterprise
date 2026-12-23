/**
 * 客户终止凭证和沟通附件同一套遮挡（T-0876）：同一条线索上，沟通截图打不开的人，当终止凭证也打不开、列表里也没有；
 * 本人上传的、市场自己（含直属下级）建的客户（E-745）、审批人、销售这边的人照旧看得到。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 认凭证附件, 认附件父记录 } from "@/app/api/attachments/access";
import { 列无效凭证, 需附件的无效原因 } from "@/lib/enterprise/invalid-attach-gate";
import { 市场复核 } from "@/lib/project/lead-verify";

type 人 = { id: string; name: string; role: string };
const 刻 = new Date(1_000_000_000_000);
let 老板: 人, 销管: 人, 市管: 人, 外市管: 人, 渠运: 人, 甲: 人, 乙: 人;

async function 造人(name: string, role: string, bizRole: string, managerId?: string): Promise<人> {
  const u = await prisma.user.create({ data: { email: `${name}@x.com`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(managerId ? { managerId } : {}) } });
  return { id: u.id, name, role };
}
const 作为 = <T,>(u: 人, fn: () => Promise<T>) => { mocks.user = { ...mocks.user, ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };

/** 一位客户 + 一条线索 + 一条带截图的沟通 + 一份已挂上的凭证（沟通、凭证都是负责人传的） */
async function 造(建客户: 人, 负责: 人, 建项目: 人, 进组: 人[] = []) {
  const c = (await prisma.customer.create({ data: { name: "客户甲", phone: "", salesOwnerId: 负责.id, creator: { create: { userId: 建客户.id } } } })).id;
  const p = (await prisma.project.create({ data: { name: "一号线索", customerId: c, ownerId: 负责.id, creatorId: 建项目.id, phase: "线索", node: "线索验证" } })).id;
  // 另一条进了组的线索：让他们看得到这位客户，但进不了一号线索
  if (进组.length) {
    const q = (await prisma.project.create({ data: { name: "二号线索", customerId: c, ownerId: 负责.id, creatorId: 负责.id, phase: "线索", node: "线索验证" } })).id;
    for (const u of 进组) await prisma.projectMember.create({ data: { projectId: q, userId: u.id, inviteStatus: "JOINED" } });
  }
  const f = (await prisma.followUp.create({ data: { type: "PHONE", title: "沟通", content: "聊了", customerId: c, ownerId: 负责.id, occurredAt: 刻 } })).id;
  await prisma.followUpProject.create({ data: { followUpId: f, projectId: p, node: "线索验证" } });
  const 图 = await prisma.attachment.create({ data: { followUpId: f, name: "聊天截图.png", mime: "image/png", size: 10, sha256: "a".repeat(64), userId: 负责.id } });
  const 证 = await prisma.attachment.create({ data: { name: "聊天截图.png", mime: "image/png", size: 10, sha256: "a".repeat(64), userId: 负责.id } });
  await prisma.entInvalidProof.create({ data: { customerId: c, projectId: p, attachmentId: 证.id, createdById: 负责.id, usedAt: 刻, reason: 需附件的无效原因 } });
  return { c, p, 图, 证 };
}
type 料 = Awaited<ReturnType<typeof 造>>;
const 沟通图 = async (u: 人, x: 料) => !("错" in (await 作为(u, () => 认附件父记录(x.图, false))));
const 凭证图 = async (u: 人, x: 料) => { const r = await 作为(u, () => 认凭证附件(x.证.id, false)); return !!r && !("错" in r); };
const 列表 = async (u: 人, x: 料) => {
  const { 看得到的凭证们 } = await import("@/lib/enterprise/invalid-proof-view");
  return (await 作为(u, async () => 看得到的凭证们(u, await 列无效凭证({ customerId: x.c })))).length;
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  老板 = await 造人("老板", "ADMIN", "director");
  销管 = await 造人("销管", "SALES", "sales_mgr");
  市管 = await 造人("市管", "SALES", "marketing_mgr");
  外市管 = await 造人("外市管", "SALES", "marketing_mgr");
  渠运 = await 造人("渠运", "SALES", "channel_ops", 市管.id);
  甲 = await 造人("甲", "SALES", "sales", 销管.id);
  乙 = await 造人("乙", "SALES", "sales", 销管.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });

describe("市场看不到的沟通，当凭证也看不到", () => {
  it("别人建的客户、线索已在销售手里：渠运、市管沟通图打不开，凭证也打不开、列表不出", async () => {
    const x = await 造(甲, 甲, 甲, [渠运, 市管]);
    for (const u of [渠运, 市管]) {
      expect(await 沟通图(u, x), u.name).toBe(false);
      expect(await 凭证图(u, x), u.name).toBe(false);
      expect(await 列表(u, x), u.name).toBe(0);
    }
  });
  it("自己（市场管理含直属下级）建的客户：沟通、凭证都看得到（E-745）", async () => {
    const x = await 造(渠运, 甲, 甲, [渠运, 市管, 外市管]);
    for (const u of [渠运, 市管]) {
      expect(await 沟通图(u, x), u.name).toBe(true);
      expect(await 凭证图(u, x), u.name).toBe(true);
      expect(await 列表(u, x), u.name).toBe(1);
    }
    expect(await 凭证图(外市管, x)).toBe(false);
  });
  it("只因创建人身份看得到客户的销售（E-613）：别人的沟通打不开，凭证也打不开", async () => {
    const x = await 造(乙, 甲, 甲);
    expect(await 沟通图(乙, x)).toBe(false);
    expect(await 凭证图(乙, x)).toBe(false);
    expect(await 列表(乙, x)).toBe(0);
  });
  it("负责人（上传人）、销售管理、系统管理员照旧看得到", async () => {
    const x = await 造(甲, 甲, 甲, [渠运]);
    for (const u of [甲, 销管, 老板]) {
      expect(await 凭证图(u, x), u.name).toBe(true);
      expect(await 列表(u, x), u.name).toBe(1);
    }
  });
});

describe("终止审批人看得到凭证", () => {
  it("等他复核时看得到；他判完无效、线索结束了，凭证仍看得到；不相干的市场管理看不到", async () => {
    const x = await 造(甲, 甲, 渠运, [市管, 外市管]);
    await prisma.entLeadVerify.create({ data: { projectId: x.p, verdict: "初验无效", pending: "市场复核", invalidReason: 需附件的无效原因, verifiedById: 甲.id, verifiedAt: 刻 } });
    expect(await 凭证图(市管, x)).toBe(true);
    expect(await 列表(市管, x)).toBe(1);
    expect(await 凭证图(外市管, x)).toBe(false);
    expect(await 作为(市管, () => 市场复核(市管, x.p, false))).toMatchObject({ ok: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: x.p } })).result).toBe("线索流失");
    expect(await 凭证图(市管, x)).toBe(true);
    expect(await 列表(市管, x)).toBe(1);
    expect(await 凭证图(外市管, x)).toBe(false);
  });
});

it("页面上列凭证的地方都先过这一道遮挡", () => {
  for (const f of ["src/app/(app)/customers/[id]/page.tsx", "src/app/(app)/projects/[id]/load.ts"]) {
    const 行 = fs.readFileSync(f, "utf8").split("\n").filter((l) => l.includes("列无效凭证({"));
    expect(行.length, f).toBeGreaterThan(0);
    for (const l of 行) expect(l, f).toContain("看得到的凭证们(");
  }
});
