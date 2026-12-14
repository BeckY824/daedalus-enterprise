/**
 * F-079 / E-1290 选 A + Even 12-14 补充：潜客培育和线索验证里没判定不能直接终止——「终止进程」/ 结局改线索流失 = 判无效（必选无效原因）。
 *   - 要不要送审只看 创建人是销售（初判即终判）：销售建的当场结束留判定记录，其余送市场复核；仅记录用 / 负责人是市场成员 / 待分配 照旧
 *   - 潜客培育：节点不动，写等复核；复核有效 → 销售终验接受 / 异议 → 终判 → 认领，都回潜客培育继续跟（不推进、不算有效线索）；复核无效 → 线索流失，节点停在潜客培育
 *   - 等复核期间改节点 / 放公海 / 改派被拦，撤回验证可用；收件页（待我复核的）看得到
 * 全程不依赖真实今天（没有日期期望）
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 改节点, 放回公海, 终止进程 } from "@/lib/project/db";
import { 销售初判, 市场复核, 销售终验, 总管理终判, 销售认领, 读线索验证, 待我复核的, 撤回验证 } from "@/lib/project/lead-verify";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 终止项目进程, 改项目节点 } from "@/app/(app)/projects/actions";

type 人 = { id: string; role: string };

describe("潜客培育 / 线索验证判无效、终止进程 = 判无效（销售建的当场结束，其余送复核）", () => {
  let 老板: 人, 总管: 人, 市场: 人, 市管: 人, 乙: 人, 丙: 人, 销售建: 人;
  let 客户: string;

  async function 建人(email: string, role = "SALES") {
    const u = await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } });
    return { id: u.id, role };
  }
  const 项目 = async (补: Record<string, unknown> = {}) =>
    (await prisma.project.create({ data: { name: "一号项目", customerId: 客户, ownerId: 乙.id, creatorId: 市场.id, phase: "线索", node: "潜客培育", ...补 } })).id;
  const 现 = (id: string) => prisma.project.findUniqueOrThrow({ where: { id } });
  const 状态 = (id: string) => prisma.entLeadVerify.findUnique({ where: { projectId: id } });
  const 痕 = (id: string) => prisma.entLeadVerifyLog.findMany({ where: { projectId: id }, orderBy: { at: "asc" } });
  const 判无效 = (id: string, 谁: 人 = 乙) => 销售初判(谁, id, "无效", { invalidReason: "联系方式无效", verifyNote: "打了三次" });
  const 当 = (谁: 人) => { mocks.user = { ...mocks.user, id: 谁.id, role: 谁.role }; };

  beforeEach(async () => {
    await resetDb();
    invalidateSettingsCache();
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await setSetting("business", { projectMode: true });
    invalidateSettingsCache();
    老板 = await 建人("boss", "ADMIN");
    总管 = await 建人("director");
    市场 = await 建人("mkt");
    市管 = await 建人("mktmgr");
    乙 = await 建人("yi");
    丙 = await 建人("bing");
    销售建 = await 建人("salescreator");
    await prisma.entMember.createMany({
      data: [
        { userId: 老板.id, bizRole: "director" },
        { userId: 总管.id, bizRole: "director" },
        { userId: 市管.id, bizRole: "marketing_mgr" },
        { userId: 市场.id, bizRole: "channel_ops", managerId: 市管.id },
        { userId: 乙.id, bizRole: "sales" },
        { userId: 丙.id, bizRole: "sales" },
        { userId: 销售建.id, bizRole: "sales" },
      ],
    });
    客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "", salesOwnerId: 乙.id, contacts: { create: { name: "甲联系人", phone: "13900001234", isPrimary: true } } } })).id;
  });
  afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

  describe("潜客培育直接判无效", () => {
    it("市场建的：只选无效原因就行（不查必填、有效沟通），节点不动，写等市场复核 + 一行痕", async () => {
      const id = await 项目();
      expect(await 判无效(id)).toEqual({ ok: true });
      expect(await 现(id)).toMatchObject({ phase: "线索", node: "潜客培育", result: null });
      expect(await 状态(id)).toMatchObject({ verdict: "初验无效", pending: "市场复核", invalidReason: "联系方式无效", verifiedById: 乙.id });
      expect((await 痕(id)).map((l) => [l.step, l.verdict, l.reason])).toEqual([["销售初判", "无效", "联系方式无效"]]);
      // 已在等：不能再判
      expect((await 判无效(id)).ok).toBe(false);
    });

    it("原因照旧核：乱写 / 「其他」不写一句都拦，一行不写", async () => {
      const id = await 项目();
      expect((await 销售初判(乙, id, "无效", { invalidReason: "随便写的" })).ok).toBe(false);
      expect((await 销售初判(乙, id, "无效", { invalidReason: "其他" })).ok).toBe(false);
      expect(await 状态(id)).toBeNull();
      expect(await 痕(id)).toHaveLength(0);
    });

    it("「有效」「还需培育」在潜客培育不出现（服务端也拦）", async () => {
      const id = await 项目();
      expect((await 销售初判(乙, id, "有效")).ok).toBe(false);
      expect((await 销售初判(乙, id, "还需培育", { 计划内容: "x" })).ok).toBe(false);
      expect(await 状态(id)).toBeNull();
      expect((await 现(id)).node).toBe("潜客培育");
    });

    it("不是负责人（丙）不能判；有结局 / 在公海的不能判", async () => {
      const id = await 项目();
      expect((await 判无效(id, 丙)).ok).toBe(false);
      expect((await 判无效(await 项目({ name: "结了", result: "线索流失" }))).ok).toBe(false);
      expect((await 判无效(await 项目({ name: "公海", pooledAt: new Date(0) }))).ok).toBe(false);
    });

    it("销售建的：潜客培育判无效 = 初判即终判，当场结束、留判定记录、不产生待复核", async () => {
      const id = await 项目({ creatorId: 销售建.id });
      expect(await 判无效(id)).toEqual({ ok: true });
      expect(await 现(id)).toMatchObject({ node: "潜客培育", result: "线索流失" });
      expect(await 状态(id)).toMatchObject({ verdict: "无效线索", finalResult: "无效线索", pending: null, invalidReason: "联系方式无效" });
      expect((await 痕(id)).map((l) => [l.step, l.verdict])).toEqual([["销售初判", "无效"]]);
      expect(await 待我复核的(市管)).toHaveLength(0);
    });

    it("总管理建 / 系统补建（创建人不在组织里）：送复核（和线索验证里 销售初判 同一个判据）", async () => {
      const a = await 项目({ creatorId: 总管.id });
      expect(await 判无效(a)).toEqual({ ok: true });
      expect(await 状态(a)).toMatchObject({ pending: "市场复核" });
      const b = await 项目({ name: "系统建", creatorId: "system-gone" });
      expect(await 判无效(b)).toEqual({ ok: true });
      expect(await 状态(b)).toMatchObject({ pending: "市场复核" });
      expect((await 现(b)).result).toBeNull();
    });

    it("仅记录用的项目不归线索判定管：不能判", async () => {
      const { 仅记录用来源 } = await import("@/lib/project/system-created");
      expect((await 判无效(await 项目({ source: 仅记录用来源 }))).ok).toBe(false);
    });

    it("创建人已离职：不在组织里算不是销售，一律送复核", async () => {
      const 离市场 = await 建人("gone-mkt");
      await prisma.entMember.create({ data: { userId: 离市场.id, bizRole: "channel_ops", managerId: 市管.id } });
      await prisma.user.update({ where: { id: 离市场.id }, data: { active: false } });
      const 离销售 = await 建人("gone-sales");
      await prisma.entMember.create({ data: { userId: 离销售.id, bizRole: "sales" } });
      await prisma.user.update({ where: { id: 离销售.id }, data: { active: false } });
      const 离无角色 = await 建人("gone-none");
      await prisma.user.update({ where: { id: 离无角色.id }, data: { active: false } });
      for (const c of [离市场, 离销售, 离无角色]) {
        const id = await 项目({ name: `离${c.id}`, creatorId: c.id });
        expect(await 判无效(id)).toEqual({ ok: true });
        expect(await 状态(id)).toMatchObject({ pending: "市场复核" });
      }
    });

    it("负责人还是市场成员（市场自己名下没分出去的）：不送复核，照旧", async () => {
      const id = await 项目({ ownerId: 市场.id });
      expect((await 判无效(id, 市场)).ok).toBe(false);
      expect((await 读线索验证(市场, { ...(await 现(id)) }))?.终止送复核).toBeUndefined();
    });

    it("线索验证里市场建的判无效：照旧交复核（不变）；隐藏潜客培育开着时潜客培育里判无效照常", async () => {
      expect(await 判无效(await 项目({ node: "线索验证" }))).toEqual({ ok: true });
      const { 默认组织规则 } = await import("@/lib/project/org-rules");
      await setSetting("orgRules", { ...默认组织规则, 阶段: { ...默认组织规则.阶段, 隐藏潜客培育: true } });
      invalidateSettingsCache();
      const id = await 项目({ name: "隐藏开" });
      expect(await 判无效(id)).toEqual({ ok: true });
      expect((await 现(id)).node).toBe("潜客培育");
    });

    it("两人同时判：先到的成，后到的回已被别人判过（一行痕）", async () => {
      const id = await 项目();
      const [a, b] = await Promise.all([判无效(id), 判无效(id)]);
      expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
      expect((await 痕(id)).filter((l) => l.step === "销售初判")).toHaveLength(1);
    });
  });

  describe("复核之后（节点停在潜客培育）", () => {
    it("复核有效 → 销售接受复核：清掉等的步、留在潜客培育、暂未判定，不推进不查必填", async () => {
      const id = await 项目();
      await 判无效(id);
      expect((await 市场复核(市场, id, true, "看了，客户有兴趣")).ok).toBe(true);
      expect(await 状态(id)).toMatchObject({ pending: "销售终验" });
      expect((await 销售终验(乙, id, true)).ok).toBe(true);
      expect(await 现(id)).toMatchObject({ node: "潜客培育", result: null });
      expect(await 状态(id)).toMatchObject({ verdict: "暂未判定", pending: null, finalResult: null, invalidReason: null });
      expect((await 痕(id)).map((l) => [l.step, l.verdict])).toEqual([["销售初判", "无效"], ["市场复核", "有效"], ["销售终验", "接受复核"]]);
      // 回到原样：可以再判一次
      expect(await 判无效(id)).toEqual({ ok: true });
    });

    it("复核有效 → 异议 → 总管理终判有效 → 认领继续：留在潜客培育；认领也能放回公海", async () => {
      const id = await 项目();
      await 判无效(id);
      await 市场复核(市场, id, true);
      expect((await 销售终验(乙, id, false, "还是无效")).ok).toBe(true);
      expect(await 状态(id)).toMatchObject({ pending: "总管理终判" });
      expect((await 总管理终判(总管, id, true, "有效")).ok).toBe(true);
      expect(await 状态(id)).toMatchObject({ pending: "销售认领", verdict: "暂未判定" });
      expect((await 销售认领(乙, id, true)).ok).toBe(true);
      expect(await 现(id)).toMatchObject({ node: "潜客培育", result: null });
      expect(await 状态(id)).toMatchObject({ pending: null, verdict: "暂未判定" });
    });

    it("复核无效：结束为线索流失，节点停在潜客培育，验证结果 无效线索", async () => {
      const id = await 项目();
      await 判无效(id);
      expect((await 市场复核(市场, id, false, "确认无效")).ok).toBe(true);
      expect(await 现(id)).toMatchObject({ node: "潜客培育", result: "线索流失" });
      expect(await 状态(id)).toMatchObject({ verdict: "无效线索", finalResult: "无效线索", pending: null });
    });

    it("复核异议后终判无效：同样结束", async () => {
      const id = await 项目();
      await 判无效(id);
      await 市场复核(市场, id, true);
      await 销售终验(乙, id, false, "还是无效");
      expect((await 总管理终判(总管, id, false)).ok).toBe(true);
      expect(await 现(id)).toMatchObject({ node: "潜客培育", result: "线索流失" });
    });

    it("复核人 = 创建人或他的直属市场管理；别的销售不行", async () => {
      const id = await 项目();
      await 判无效(id);
      expect((await 市场复核(丙, id, true)).ok).toBe(false);
      expect((await 市场复核(市管, id, true)).ok).toBe(true);
    });
  });

  describe("等复核期间", () => {
    it("改节点、放回公海被拦；撤回验证可用，撤回后恢复原样", async () => {
      const id = await 项目();
      await 判无效(id);
      expect((await 改节点(乙, id, { phase: "线索", node: "线索验证" })).ok).toBe(false);
      expect((await 放回公海(乙, id)).ok).toBe(false);
      expect((await 撤回验证(乙, id)).ok).toBe(true);
      expect(await 状态(id)).toMatchObject({ pending: null, verdict: "暂未判定" });
      expect((await 现(id)).node).toBe("潜客培育");
    });

    it("收件页（待我复核的）：市场建线索创建人 / 直属市场管理看得到，销售不在等复核时看不到", async () => {
      const id = await 项目();
      expect(await 待我复核的(市场)).toHaveLength(0);
      await 判无效(id);
      expect((await 待我复核的(市场)).map((x) => [x.projectId, x.步])).toEqual([[id, "市场复核"]]);
      expect((await 待我复核的(市管)).map((x) => x.projectId)).toEqual([id]);
      expect(await 待我复核的(丙)).toHaveLength(0);
    });

    it("详情读数：潜客培育 我能 = 初判 + 潜客标记 + 终止送复核；等复核时标记留着、终止送复核不再给", async () => {
      const id = await 项目();
      const 看 = async () => 读线索验证(乙, await 现(id));
      expect(await 看()).toMatchObject({ 我能: "初判", 潜客: true, 终止送复核: "市场复核" });
      await 判无效(id);
      const 后 = await 看();
      expect(后).toMatchObject({ 待: "市场复核", 潜客: true });
      expect(后?.终止送复核).toBeUndefined();
      // 销售建的潜客培育：什么都没有
      const 销 = await 读线索验证(乙, await 现(await 项目({ name: "销售建", creatorId: 销售建.id })));
      expect(销).toMatchObject({ 我能: "初判", 潜客: true, 终止送复核: "直接结束" });
    });
  });

  describe("终止进程 / 结局改线索流失（服务端改送复核）", () => {
    it("市场建 × 潜客培育 × 终止进程：送市场复核，不直接结束；成功话", async () => {
      const id = await 项目();
      当(乙);
      const r = await 终止项目进程(id, { 无效原因: "联系方式无效", 备注: "打了三次" });
      expect(r).toMatchObject({ ok: true, 送复核: "市场复核", 成了话: expect.stringContaining("已送市场复核") });
      expect(await 现(id)).toMatchObject({ node: "潜客培育", result: null });
      expect(await 状态(id)).toMatchObject({ pending: "市场复核", invalidReason: "联系方式无效", verifyNote: "打了三次" });
    });

    it("市场建 × 线索验证 × 终止进程 / 进程下拉改线索流失：同样送复核（不查需求类型等必填）", async () => {
      const a = await 项目({ node: "线索验证" });
      当(乙);
      expect(await 终止项目进程(a, { 无效原因: "联系方式无效" })).toMatchObject({ ok: true, 送复核: "市场复核" });
      const b = await 项目({ name: "二号", node: "线索验证" });
      expect(await 改项目节点(b, { phase: "线索", node: "线索验证", result: "线索流失" }, { 无效原因: "联系方式无效" })).toMatchObject({ ok: true, 送复核: "市场复核" });
      expect((await 现(b)).result).toBeNull();
    });

    it("只给一句话（首页 AI 卡）：当「其他：这句话」送复核", async () => {
      const id = await 项目();
      当(乙);
      expect(await 终止项目进程(id, { 备注: "客户已经换了方向" })).toMatchObject({ ok: true, 送复核: "市场复核" });
      expect((await 状态(id))?.invalidReason).toBe("其他：客户已经换了方向");
    });

    it("没选原因：拦下说话，项目一点不动", async () => {
      const id = await 项目();
      当(乙);
      expect(await 终止项目进程(id, { 无效原因: "" })).toMatchObject({ ok: false });
      expect(await 状态(id)).toBeNull();
      expect((await 现(id)).result).toBeNull();
    });

    it("已在等复核：终止还是被「等复核」拦，不再送一次", async () => {
      const id = await 项目();
      await 判无效(id);
      当(乙);
      expect(await 终止项目进程(id, { 无效原因: "联系方式无效" })).toMatchObject({ ok: false });
    });

    it("销售建 × 两个节点 × 终止进程：当场结束，留判定记录，不产生待复核；不带原因被拒", async () => {
      for (const node of ["潜客培育", "线索验证"]) {
        const a = await 项目({ name: node, node, creatorId: 销售建.id });
        当(乙);
        expect(await 终止项目进程(a, {})).toMatchObject({ ok: false });
        expect(await 终止项目进程(a, { 无效原因: "" })).toMatchObject({ ok: false });
        expect((await 现(a)).result).toBeNull();
        expect(await 终止项目进程(a, { 无效原因: "联系方式无效" })).toMatchObject({ ok: true, 已结束: true });
        expect((await 现(a)).result).toBe("线索流失");
        expect(await 状态(a)).toMatchObject({ verdict: "无效线索", pending: null });
        expect((await 痕(a)).map((l) => [l.step, l.verdict])).toEqual([["销售初判", "无效"]]);
      }
    });

    it("销售建 × 改项目节点（进程下拉 / 看板）改线索流失：同样按判无效当场结束", async () => {
      const a = await 项目({ creatorId: 销售建.id });
      当(乙);
      expect(await 改项目节点(a, { phase: "线索", node: "潜客培育", result: "线索流失" }, { 无效原因: "联系方式无效" })).toMatchObject({ ok: true, 已结束: true });
      expect((await 现(a)).result).toBe("线索流失");
    });

    it("系统补建 × 终止进程：送复核", async () => {
      const b = await 项目({ name: "系统建", creatorId: "system-gone" });
      当(乙);
      expect(await 终止项目进程(b, { 无效原因: "联系方式无效" })).toMatchObject({ ok: true, 送复核: "市场复核" });
      expect((await 现(b)).result).toBeNull();
    });

    it("线索推进及以后：照旧直接终止", async () => {
      const id = await 项目({ node: "线索推进" });
      当(乙);
      expect(await 终止项目进程(id, { 无效原因: "联系方式无效" })).toMatchObject({ ok: true });
      expect((await 现(id)).result).toBe("线索流失");
    });

    it("不改道的：市场判定终止（lib 终止进程 市场判定终止）、负责人是市场成员的，照旧直接结束", async () => {
      const id = await 项目({ ownerId: 市场.id });
      expect(await 终止进程(市场, id, { 备注: "判不合格" }, { 市场判定终止: true })).toMatchObject({ ok: true });
      expect((await 现(id)).result).toBe("线索流失");
      const 另 = await 项目({ name: "市场自有", ownerId: 市场.id });
      当(市场);
      // 市场成员自己名下的：不改道（服务端不走复核），由原来的权限判断说话
      const r = await 终止项目进程(另, { 无效原因: "联系方式无效" });
      expect(r).not.toHaveProperty("送复核");
    });
  });
});
