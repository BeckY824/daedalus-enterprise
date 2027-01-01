/** T-1853 乙四甲：打法审过、录音提名确认时可附一句。不依赖日期 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import * as 打法 from "@/packs/coach/lib/playbook-db";

const 现在 = new Date(1_700_020_000_000);
const 人 = {} as Record<"写" | "送" | "审", { id: string; name: string; role: string }>;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  for (const k of ["写", "送", "审"] as const) {
    const u = await raw.user.create({ data: { email: `an-${k}`, name: `名-${k}`, role: "SALES", password: "x" } });
    人[k] = { id: u.id, name: u.name, role: u.role };
  }
});
afterEach(() => vi.unstubAllEnvs());

async function 送审版() {
  const r = await 打法.存草稿(人.写, { 层: "行业", 标题: "嫌价格高", 业务线: null, 阶段: null, 信号: "客户说贵", 怎么判断: "先分清原因", 怎么说: "讲清差别", 不许说: "不承诺" }, 现在);
  if (!r.ok) throw new Error(r.error);
  await 打法.送审(人.送, r.versionId, 现在);
  return r.versionId;
}
const 通知们 = () => raw.entNotice.findMany({ select: { userId: true, body: true } });
const 通过记录 = () => raw.auditLog.findFirst({ where: { entity: "EntPlaybook", summary: { endsWith: "审过生效" } } });

describe("打法审过附一句", () => {
  it("写了附言：操作记录记下、只给提交人一条、手机号打码", async () => {
    const v = await 送审版();
    expect(await 打法.审过(人.审, { versionId: v, 送审于: 现在, 能审: true, 附言: " 可以，回头打 13800000000 " }, 现在)).toEqual({ ok: true });
    const 句 = JSON.parse((await 通过记录())!.detail!).附言 as string;
    expect(句).toContain("可以，回头打");
    expect(句).not.toContain("13800000000");
    const n = await 通知们();
    expect(n).toEqual([{ userId: 人.送.id, body: `附言：${句}` }]);
  });
  it("没写：照样通过，不发通知、操作记录没有 detail", async () => {
    const v = await 送审版();
    expect(await 打法.审过(人.审, { versionId: v, 送审于: 现在, 能审: true, 附言: "  " }, 现在)).toEqual({ ok: true });
    expect((await 通过记录())!.detail).toBeNull();
    expect(await 通知们()).toEqual([]);
  });
  it("超过 100 字拒、状态不变；没权限的先判权限", async () => {
    const v = await 送审版();
    const 长 = "好".repeat(101);
    expect(await 打法.审过(人.审, { versionId: v, 送审于: 现在, 能审: false, 附言: 长 }, 现在)).toEqual({ ok: false, error: "你不能审打法" });
    expect(await 打法.审过(人.审, { versionId: v, 送审于: 现在, 能审: true, 附言: 长 }, 现在)).toEqual({ ok: false, error: "附的话最多 100 字" });
    expect((await raw.entPlaybookVersion.findUniqueOrThrow({ where: { id: v } })).status).toBe("待审");
    expect(await 通知们()).toEqual([]);
  });
});
