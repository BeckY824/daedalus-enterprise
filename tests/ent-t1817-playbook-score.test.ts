/**
 * 打法把关打分（T-1817 甲）：两边各一半，凑齐就按总分定稿。不依赖日期：时刻一律注入。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 把关人键 } from "@/packs/coach/lib/playbook-gate";
import { 存草稿, 送审, 撤回, 审过, 退回修改, 列 } from "@/packs/coach/lib/playbook-db";
import { 打分 } from "@/packs/coach/lib/playbook-score";

const 时 = (n: number) => new Date(1_700_020_000_000 + n * 60_000);
type 人 = { id: string; name: string; role: string };
const 人们 = {} as Record<"作者" | "把关" | "把关2" | "管理员" | "别人", 人>;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  for (const [k, bizRole] of [["作者", "coach"], ["把关", "sales"], ["把关2", "sales"], ["管理员", "director"], ["别人", "sales"]] as const) {
    const u = await raw.user.create({ data: { email: `sc-${k}`, name: `名-${k}`, role: bizRole === "director" ? "ADMIN" : "SALES", password: "x" } });
    await raw.entMember.create({ data: { userId: u.id, bizRole } });
    人们[k] = { id: u.id, name: u.name, role: u.role };
  }
  await setSetting(把关人键, [人们.把关.id, 人们.把关2.id, 人们.作者.id]);
});
afterEach(() => vi.unstubAllEnvs());

async function 送审版(作者: 人 = 人们.作者) {
  const r = await 存草稿(作者, { 层: "教练", 标题: "嫌价格高", 业务线: null, 阶段: null, 信号: "客户说贵", 怎么判断: "先分清原因", 怎么说: "讲清差别", 不许说: "不承诺" }, 时(1));
  if (!r.ok) throw new Error(r.error);
  expect(await 送审(作者, r.versionId, 时(2))).toEqual({ ok: true });
  return r;
}
const 把关打 = (versionId: string, 分: number, 意见 = "", 送 = 2, t = 3, 人_: 人 = 人们.把关) => 打分(人_, { versionId, 送审于: 时(送), 边: "把关人", 分, 意见 }, 时(t));
const 代录 = (versionId: string, 分: number, 意见 = "", 送 = 2, t = 3, 人_: 人 = 人们.管理员) => 打分(人_, { versionId, 送审于: 时(送), 边: "Claude", 分, 意见 }, 时(t));
const 版 = (id: string) => raw.entPlaybookVersion.findUniqueOrThrow({ where: { id } });
const 生效版 = async (id: string) => (await raw.entPlaybook.findUniqueOrThrow({ where: { id } })).liveVersion;
const 定稿记录 = () => raw.auditLog.count({ where: { entity: "EntPlaybook", OR: [{ summary: { endsWith: "审过生效" } }, { summary: { endsWith: "退回修改" } }] } });
const 错 = (r: { ok: boolean; error?: string }) => (r.ok ? "" : r.error!);

describe("打法把关打分", () => {
  it("只有一边打了分：还是待审，审过也拒", async () => {
    const r = await 送审版();
    expect(await 把关打(r.versionId, 100)).toEqual({ ok: true, 总分: null });
    expect((await 版(r.versionId)).status).toBe("待审");
    expect(错(await 审过(人们.把关, { versionId: r.versionId, 送审于: 时(2), 能审: true }, 时(4)))).toBe("要两边打完分、总分高于 90 才生效");
    expect((await 版(r.versionId)).status).toBe("待审");
    expect(await 生效版(r.id)).toBeNull();
    expect(await 退回修改(人们.把关, { versionId: r.versionId, 送审于: 时(2), 能审: true, 意见: "再改" }, 时(5))).toEqual({ ok: true });
  });

  it.each([
    [59, 60, 59.5, "没通过", "总分 59.5，没通过："],
    [60, 60, 60, "没通过", "总分 60，要改："],
    [90, 90, 90, "没通过", "总分 90，要改："],
    [90, 91, 90.5, "生效过", null],
  ])("%i + %i = %s：%s", async (a, b, 总分, status, 头) => {
    const r = await 送审版();
    await 把关打(r.versionId, a, "开头太硬");
    expect(await 代录(r.versionId, b, "例子不够")).toEqual({ ok: true, 总分 });
    expect(await 版(r.versionId)).toMatchObject({ status, reviewerId: 人们.把关.id, rejectNote: 头 && `${头}把关人：开头太硬；Claude：例子不够` });
    expect(await 生效版(r.id)).toBe(status === "生效过" ? 1 : null);
    expect(await 定稿记录()).toBe(1);
  });

  it.each([["", "", "两边都没写意见"], ["", "例子不够", "Claude：例子不够"], ["开头太硬", "", "把关人：开头太硬"]])("没写的意见不留空位：%j 和 %j", async (甲, 乙, 话) => {
    const r = await 送审版();
    await 把关打(r.versionId, 70, 甲);
    await 代录(r.versionId, 70, 乙);
    expect((await 版(r.versionId)).rejectNote).toBe(`总分 70，要改：${话}`);
  });

  it("同一边打两次：最后一次算数，两行都留着", async () => {
    const r = await 送审版();
    await 把关打(r.versionId, 20, "", 2, 3);
    await 把关打(r.versionId, 96, "", 2, 4);
    expect(await 代录(r.versionId, 96)).toEqual({ ok: true, 总分: 96 });
    expect(await raw.entPlaybookScore.count({ where: { versionId: r.versionId } })).toBe(3);
  });

  it("撤回改过再送审：旧分不算", async () => {
    const r = await 送审版();
    await 把关打(r.versionId, 100);
    await 撤回(人们.作者, r.versionId);
    await 送审(人们.作者, r.versionId, 时(5));
    expect(错(await 代录(r.versionId, 100, "", 2, 6))).toBe("刚被别人改过，请刷新");
    expect(await 代录(r.versionId, 100, "", 5, 6)).toEqual({ ok: true, 总分: null });
    expect((await 版(r.versionId)).status).toBe("待审");
  });

  it("只给待审的版本打", async () => {
    const r = await 送审版();
    await 撤回(人们.作者, r.versionId);
    expect(错(await 把关打(r.versionId, 95))).toBe("刚被别人改过，请刷新");
    expect(await raw.entPlaybookScore.count()).toBe(0);
  });

  it("自己写的、没资格的：拒，不落行", async () => {
    const r = await 送审版();
    expect(错(await 把关打(r.versionId, 95, "", 2, 3, 人们.作者))).toBe("自己写的要由别人审");
    expect(错(await 把关打(r.versionId, 95, "", 2, 3, 人们.别人))).toBe("你不能审打法");
    expect(错(await 代录(r.versionId, 95, "", 2, 3, 人们.把关))).toBe("Claude 的分只能由系统管理员代录");
    expect(await raw.entPlaybookScore.count()).toBe(0);
  });

  it("系统管理员自己写的那版：代录 Claude 分也拒，不落行", async () => {
    await raw.entMember.update({ where: { userId: 人们.管理员.id }, data: { bizRole: "director" } });
    const r = await 存草稿(人们.管理员, { 层: "行业", 标题: "嫌交期长", 业务线: null, 阶段: null, 信号: "客户嫌慢", 怎么判断: "先问用途", 怎么说: "讲清排期", 不许说: "不承诺" }, 时(1));
    if (!r.ok) throw new Error(r.error);
    await 送审(人们.管理员, r.versionId, 时(2));
    await 把关打(r.versionId, 81);
    expect(错(await 代录(r.versionId, 100))).toBe("自己写的要由别人审");
    expect(await raw.entPlaybookScore.count()).toBe(1);
    expect(await 版(r.versionId)).toMatchObject({ status: "待审" });
  });

  it("高于 90 生效：把关人写的意见带给提交人", async () => {
    const 有话 = await 送审版();
    await 把关打(有话.versionId, 95, "问法很实用");
    await 代录(有话.versionId, 95);
    const 们 = await raw.entNotice.findMany({ where: { userId: 人们.作者.id } });
    expect(们).toHaveLength(1);
    expect(JSON.stringify(们[0])).toContain("问法很实用");
  });
  it("意见超过 200 字：拒，不落行", async () => {
    const r = await 送审版();
    expect(错(await 把关打(r.versionId, 95, "好".repeat(201)))).toBe("意见最多 200 字");
    expect(await raw.entPlaybookScore.count()).toBe(0);
  });
  it("高于 90 但没写意见：不发通知", async () => {
    const r = await 送审版();
    await 把关打(r.versionId, 95);
    await 代录(r.versionId, 95);
    expect(await 版(r.versionId)).toMatchObject({ status: "生效过" });
    expect(await raw.entNotice.count({ where: { userId: 人们.作者.id } })).toBe(0);
  });

  it.each([-1, 101, 90.5, NaN, "95" as unknown as number])("分数 %s：拒", async (分) => {
    const r = await 送审版();
    expect(错(await 把关打(r.versionId, 分))).toBe("分数要填 0 到 100 的整数");
    expect(await raw.entPlaybookScore.count()).toBe(0);
  });

  it("意见里有手机号：拒", async () => {
    const r = await 送审版();
    expect(错(await 把关打(r.versionId, 80, "打 13800000000"))).toContain("手机号");
    expect(await raw.entPlaybookScore.count()).toBe(0);
  });

  it("两边同时打、两个把关人同时打：只定稿一次", async () => {
    const r = await 送审版();
    const 回 = await Promise.all([把关打(r.versionId, 95), 代录(r.versionId, 95), 把关打(r.versionId, 95, "", 2, 3, 人们.把关2)]);
    expect(回.filter((x) => x.ok).length).toBeGreaterThanOrEqual(2);
    expect((await 版(r.versionId)).status).toBe("生效过");
    expect(await 定稿记录()).toBe(1);
  });

  it("列：各次打分只给能审的人", async () => {
    const r = await 送审版();
    await 把关打(r.versionId, 70, "再短些");
    const 看 = async (能审: boolean) => (await 列({ id: 人们.作者.id, 能写行业: false, 能写教练: true, 能审 }))[0].版本[0];
    expect(await 看(true)).toMatchObject({ 打分: [{ 边: "把关人", 分: 70, 意见: "再短些", 打分人: "名-把关", 时刻: 时(3), 本轮: true }] });
    expect(await 看(false)).not.toHaveProperty("打分");
  });
});
