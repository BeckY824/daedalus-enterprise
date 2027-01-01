/**
 * 打法的表、版本、送审、审过、退回（T-0670 甲）。不依赖日期：时刻一律注入。
 */
import { describe, it, expect, beforeEach } from "vitest";
import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 补两边分 } from "./playbook-scores";
import { 存草稿, 送审, 撤回, 审过, 退回修改, 退回到某一版, 取生效的, type 草稿入 } from "@/packs/coach/lib/playbook-db";

const 时 = (n: number) => new Date(1_000_000_000_000 + n * 60_000);
type 人 = { id: string; name: string; role: string };
let 作者: 人, 审人: 人, 审人2: 人, 管理员: 人, 别人: 人;

async function 建人(name: string, role = "SALES"): Promise<人> {
  const u = await raw.user.create({ data: { name, role, email: `${name}@example.com`, password: "x" } });
  return { id: u.id, name, role };
}

beforeEach(async () => {
  await resetDb();
  作者 = await 建人("author"); 审人 = await 建人("reviewer"); 审人2 = await 建人("reviewer2");
  管理员 = await 建人("boss", "ADMIN"); 别人 = await 建人("other");
});

const 稿 = (改: Partial<草稿入> = {}): 草稿入 => ({
  层: "教练", 标题: "嫌价格高", 业务线: "内贸", 阶段: null, 信号: "客户说贵",
  怎么判断: "先分清是嫌贵还是没预算", 怎么说: "您是跟哪一家比的", 不许说: "不许直接降价", ...改,
});

async function 存(改: Partial<草稿入> = {}, 人_ = 作者) {
  const r = await 存草稿(人_, 稿(改), 时(1));
  if (!r.ok) throw new Error(r.error);
  return r;
}
async function 存并送(改: Partial<草稿入> = {}, t = 2) {
  const r = await 存(改);
  expect(await 送审(作者, r.versionId, 时(t))).toEqual({ ok: true });
  return r;
}
const 批 = async (versionId: string, t = 2, 人_ = 审人, 能审 = true) => {
  await 补两边分(versionId);
  return 审过(人_, { versionId, 送审于: 时(t), 能审 }, 时(10));
};
const 版 = (id: string) => raw.entPlaybookVersion.findUniqueOrThrow({ where: { id } });
const 停用 = () => raw.user.update({ where: { id: 作者.id }, data: { active: false } });
const 错 = (r: { ok: boolean; error?: string }) => (r.ok ? "" : r.error!);

describe("打法：版本和审核", () => {
  it("审过才生效，带出处；每次写一条操作日志", async () => {
    const r = await 存并送();
    expect(await 取生效的()).toEqual([]);
    expect(await 批(r.versionId)).toEqual({ ok: true });
    expect(await 取生效的()).toEqual([{ id: r.id, 层: "教练", 标题: "嫌价格高", 什么情况用: "客户说贵", 阶段: null, 怎么判断: "先分清是嫌贵还是没预算", 怎么说: "您是跟哪一家比的", 不许说: "不许直接降价", 出处: { 作者: "author", 第几版: 1 } }]);
    expect(await raw.auditLog.count({ where: { entity: "EntPlaybook", entityId: r.id } })).toBe(3);
    expect(await 版(r.versionId)).toMatchObject({ reviewerId: 审人.id, reviewedAt: 时(10) });
  });

  it("改已生效的一条：出新一版草稿，取生效的仍是旧版", async () => {
    const r = await 存并送();
    await 批(r.versionId);
    const 二 = await 存({ id: r.id, 怎么说: "第二版的说法" });
    expect(二.第几版).toBe(2);
    expect((await 版(二.versionId)).status).toBe("草稿");
    expect((await 取生效的())[0]).toMatchObject({ 怎么说: "您是跟哪一家比的", 出处: { 第几版: 1 } });
  });

  it("改已生效的一条：标题和适用情况不分版本，不让改", async () => {
    const r = await 存并送();
    await 批(r.versionId);
    for (const 改 of [{ 标题: "换个标题" }, { 信号: "别的信号" }, { 业务线: "外贸" as const }, { 阶段: "报价" }]) {
      expect(错(await 存草稿(作者, 稿({ id: r.id, ...改 }), 时(3)))).toContain("另建一条");
    }
    expect((await 取生效的())[0].标题).toBe("嫌价格高");
  });

  it("审核人就是作者：拒", async () => {
    const r = await 存并送();
    expect(错(await 批(r.versionId, 2, 作者))).toBe("自己写的要由别人审");
    expect(错(await 退回修改(作者, { versionId: r.versionId, 送审于: 时(2), 能审: true, 意见: "改" }, 时(3)))).toBe("自己写的要由别人审");
    expect((await 版(r.versionId)).status).toBe("待审");
  });

  it("作者已停用：不能存、不能送审", async () => {
    const r = await 存();
    await 停用();
    expect(错(await 存草稿(作者, 稿({ id: r.id }), 时(2)))).toContain("停用");
    expect(错(await 存草稿(作者, 稿(), 时(2)))).toContain("停用");
    expect(错(await 送审(作者, r.versionId, 时(2)))).toContain("停用");
    expect((await 版(r.versionId)).status).toBe("草稿");
  });

  it("作者已停用：待审的在审时改成作废，已生效的照取", async () => {
    const r = await 存并送();
    await 批(r.versionId);
    const 二 = await 存并送({ id: r.id, 怎么说: "第二版" }, 3);
    await 停用();
    expect(错(await 批(二.versionId, 3))).toContain("作废");
    expect((await 版(二.versionId)).status).toBe("作废");
    expect((await 取生效的())[0]).toMatchObject({ 出处: { 作者: "author", 第几版: 1 } });
  });

  it("两人同时审：只成一次，另一位看到刚被别人改过", async () => {
    const r = await 存并送();
    const 果 = await Promise.all([批(r.versionId), 批(r.versionId, 2, 审人2)]);
    expect(果.filter((x) => x.ok)).toHaveLength(1);
    expect(错(果.find((x) => !x.ok)!)).toBe("刚被别人改过，请刷新");
  });

  it("审的那一下作者已撤回改过又送：不算数", async () => {
    const r = await 存并送();
    await 撤回(作者, r.versionId);
    await 存({ id: r.id, 怎么说: "改过的" });
    await 送审(作者, r.versionId, 时(5));
    expect(错(await 批(r.versionId, 2))).toBe("刚被别人改过，请刷新");
    expect(await 批(r.versionId, 5)).toEqual({ ok: true });
  });

  it("退回修改：要写意见，改后出新一版", async () => {
    const r = await 存并送();
    const 入 = { versionId: r.versionId, 送审于: 时(2), 能审: true };
    expect(错(await 退回修改(审人, { ...入, 意见: " " }, 时(3)))).toContain("意见");
    expect(await 退回修改(审人, { ...入, 意见: "说得太硬" }, 时(3))).toEqual({ ok: true });
    expect(await 版(r.versionId)).toMatchObject({ status: "没通过", rejectNote: "说得太硬", reviewerId: 审人.id });
    expect((await 存({ id: r.id })).第几版).toBe(2);
  });

  it("退回到某一版：审过的能退回，没审过的拒", async () => {
    const r = await 存并送();
    await 批(r.versionId);
    const 二 = await 存并送({ id: r.id, 怎么说: "第二版" }, 3);
    await 批(二.versionId, 3);
    const 三 = await 存({ id: r.id, 怎么说: "第三版" });
    expect(错(await 退回到某一版(审人, { id: r.id, 第几版: 三.第几版, 能审: true }, 时(20)))).toContain("没审过");
    expect(错(await 退回到某一版(审人, { id: r.id, 第几版: 9, 能审: true }, 时(20)))).toContain("没有这一版");
    expect(错(await 退回到某一版(别人, { id: r.id, 第几版: 1, 能审: false }, 时(20)))).toContain("不能审");
    expect(await 退回到某一版(审人, { id: r.id, 第几版: 1, 能审: true }, 时(20))).toEqual({ ok: true });
    expect((await 取生效的())[0]).toMatchObject({ 怎么说: "您是跟哪一家比的", 出处: { 第几版: 1 } });
    expect(await raw.auditLog.count({ where: { entityId: r.id, summary: { contains: "退回到第 1 版" } } })).toBe(1);
  });

  it("同一条已有草稿就地改；待审的先撤回才能改", async () => {
    const r = await 存();
    const 再 = await 存({ id: r.id, 怎么说: "改了" });
    expect(再.versionId).toBe(r.versionId);
    expect(await raw.entPlaybookVersion.count()).toBe(1);
    await 送审(作者, r.versionId, 时(2));
    expect(错(await 存草稿(作者, 稿({ id: r.id }), 时(3)))).toContain("撤回");
    expect(await 撤回(作者, r.versionId)).toEqual({ ok: true });
    expect((await 存({ id: r.id })).versionId).toBe(r.versionId);
  });

  it("别人不能改、送审、撤回这条", async () => {
    const r = await 存();
    expect(错(await 存草稿(别人, 稿({ id: r.id }), 时(2)))).toContain("作者");
    expect(错(await 送审(别人, r.versionId, 时(2)))).toContain("作者");
    await 送审(作者, r.versionId, 时(2));
    expect(错(await 撤回(别人, r.versionId))).toContain("作者");
  });

  it("含手机号、邮箱、客户全名不让存，说清哪一格", async () => {
    await raw.customer.create({ data: { name: "示例远航贸易", phone: "13800000000", salesOwnerId: 作者.id } });
    await raw.customer.create({ data: { name: "张三", phone: "13800000001", salesOwnerId: 作者.id } });
    const 试 = async (改: Partial<草稿入>) => 错(await 存草稿(作者, 稿(改), 时(1)));
    expect(await 试({ 怎么说: "打 138 0000 0000 找他" })).toMatch(/「怎么说」.*手机号/);
    expect(await 试({ 标题: "１３８００００００００" })).toMatch(/「标题」.*手机号/);
    expect(await 试({ 信号: "来电 +44 20 7946 0000" })).toMatch(/「什么情况用」.*手机号/);
    expect(await 试({ 怎么判断: "发到 a.b@example.com" })).toMatch(/「怎么判断」.*邮箱/);
    expect(await 试({ 不许说: "别提示例远航贸易的价" })).toMatch(/「不许说」.*客户/);
    expect(await raw.entPlaybook.count()).toBe(0);
    // 两个字的名字不比对；金额不当号码
    expect(await 试({ 怎么说: "张三这种预算 2000000 元的" })).toBe("");
  });

  it("送审和退回意见也查", async () => {
    const r = await 存({ 怎么说: "示例远航贸易那次" });
    await raw.customer.create({ data: { name: "示例远航贸易", phone: "13800000000", salesOwnerId: 作者.id } });
    expect(错(await 送审(作者, r.versionId, 时(2)))).toMatch(/「怎么说」.*客户/);
    const 二 = await 存并送({ 标题: "另一条" });
    expect(错(await 退回修改(审人, { versionId: 二.versionId, 送审于: 时(2), 能审: true, 意见: "问 a@example.com" }, 时(3)))).toMatch(/退回意见.*邮箱/);
  });

  it("谁能审：只看参数，账号角色 ADMIN 也不放行", async () => {
    const r = await 存并送();
    expect(错(await 批(r.versionId, 2, 别人, false))).toContain("不能审");
    expect(错(await 批(r.versionId, 2, 管理员, false))).toContain("不能审");
    expect(await 批(r.versionId, 2, 管理员, true)).toEqual({ ok: true });
  });

  it("取生效的按层、作者、业务线筛；行业层没有作者", async () => {
    const 上 = async (改: Partial<草稿入>) => { const r = await 存并送(改); await 批(r.versionId); return r.id; };
    const 内 = await 上({ 标题: "内" });
    const 外 = await 上({ 标题: "外", 业务线: "外贸" });
    const 通 = await 上({ 标题: "通", 业务线: null });
    const 行 = await 上({ 标题: "行", 层: "行业", 业务线: null });
    const ids = async (q: Parameters<typeof 取生效的>[0]) => (await 取生效的(q)).map((x) => x.id).sort();
    expect(await ids({ 业务线: "内贸" })).toEqual([内, 通, 行].sort());
    expect(await ids({ 层: "教练", 业务线: "外贸" })).toEqual([外, 通].sort());
    expect(await ids({ 作者: 作者.id })).toEqual([内, 外, 通].sort());
    expect((await 取生效的({ 层: "行业" }))[0].出处.作者).toBeNull();
  });
});
