/** T-1607：回收站里的客户、项目还用着的渠道不能删，恢复后来源还在；彻底删了才能删 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "老板", name: "老板", email: "boss@local", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { deleteChannel } from "@/app/(app)/channels/actions";

const 删时刻 = new Date(992_570_400_000);
let 渠: string;
beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await prisma.user.create({ data: { id: "老板", email: "boss", name: "老板", title: "", role: "ADMIN", password: "x" } });
  await prisma.entMember.create({ data: { userId: "老板", bizRole: "director" } });
  渠 = (await prisma.channel.create({ data: { name: "编造渠道", attr: "公域引流", platform: "编造渠道", channelOwnerId: "老板" } })).id;
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });

describe("删渠道数上回收站里的", () => {
  it("只有回收站客户：挡住并写明几位，来源还在；彻底删后能删", async () => {
    const c = await raw.customer.create({ data: { name: "编造客户", phone: "", salesOwnerId: "老板", channelId: 渠, deletedAt: 删时刻 } });
    const r = await deleteChannel(渠);
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("回收站里还有 1 名") });
    expect((await raw.customer.findUniqueOrThrow({ where: { id: c.id } })).channelId).toBe(渠);
    await raw.customer.delete({ where: { id: c.id } });
    expect(await deleteChannel(渠)).toEqual({ ok: true });
  });

  it("只有回收站项目：也挡", async () => {
    const c = await raw.customer.create({ data: { name: "编造客户", phone: "", salesOwnerId: "老板" } });
    await raw.project.create({ data: { name: "编造项目", customerId: c.id, ownerId: "老板", creatorId: "老板", channelId: 渠, deletedAt: 删时刻 } });
    expect(await deleteChannel(渠)).toMatchObject({ ok: false, error: expect.stringContaining("1 个项目") });
  });
});
