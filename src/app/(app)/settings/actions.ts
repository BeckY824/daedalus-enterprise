"use server";

import { 验证待办跟人 } from "@/lib/enterprise/notice-sources";
import { 交接跨线问题 } from "@/lib/enterprise/owner-same-line";
import { 补来源 } from "@/lib/customer-extra-db";

import { 钉住老签约 } from "@/lib/contract-owner";
import { 企业版 } from "@/lib/enterprise/switch";
import { 停用成员录音, 没发出的录音数 } from "@/lib/enterprise/coach-rec-db"; import { 记没数出 } from "@/lib/enterprise/coach-rec-count";
import { 还原收着的录音 } from "@/lib/enterprise/coach-rec-restore";
import { beijingDay } from "@/lib/business-clock";
import { 进公海挂靠通知 } from "@/lib/enterprise/attach-approval";
import { 解绑飞书 } from "@/lib/enterprise/feishu-login";
import { 读组织, 直属上级of, 权限组织, 是系统管理员of, 有人能管设置, 读组织于, 留一位系统管理员错, 留一位系统管理员话, 拆角色, 合角色 } from "@/lib/enterprise/org";
import { 是业务角色, 角色名, 角色组合问题, type 业务角色 } from "@/lib/sync/dept-policy";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 能改后台设置, 是总管理, 只读角色 } from "@/lib/enterprise/permissions";
import { 规则开着 } from "@/lib/enterprise/rules";
import { 停用分拣, 停用方式们, type 停用方式 } from "@/lib/offboard-db";
import { 停用会作废的转让, 停用作废转让, 旧转让作废通知, 停用待交接通知 } from "@/lib/enterprise/offboard-void";
import { 离职转给接手人, 离职放进公海 } from "@/lib/offboard-move";
import { 离职交接中, 了结 } from "@/lib/enterprise/handover-db";
import { 恢复启用撤回交接通知 } from "@/lib/enterprise/notice-sources";
import { 交接卡点 } from "@/lib/project/blocker";
import { 哈希密码, 核对密码串 } from "@/lib/password";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { 不能当负责人 } from "@/lib/owners";
import { 交接分出后只能销售 } from "@/lib/enterprise/owner-sales-only";
import { 回收暂停问题 } from "@/lib/enterprise/recycle-cap";
import { 存本人接收, 读本人接收, 记新成员待提示 } from "@/lib/enterprise/receive-self";
import { requireUser, 岗位登录人 } from "@/lib/auth";
import { ROLES } from "@/lib/constants";
import { wouldLoseLastAdmin } from "./last-admin";
import { recordAudit } from "@/lib/audit";
import { 读令牌, 生成令牌, 撤销令牌 } from "@/lib/mcp/token";
import { MCP地址 } from "@/lib/mcp/address";
import { 停用删钥匙, 停用带钥匙话 } from "@/lib/mcp/ent-keys";
import { multiTenant } from "@/lib/tenant/context";
import { resolveCurrentTenant } from "@/lib/tenant/resolve";
import { 配账号, 改密码 as 改控制面密码, 核对密码, 撤成员, 复成员, 是创建者 } from "@/lib/tenant/members";
import { 列出 as 列出设备, 吊销 as 吊销设备 } from "@/lib/tenant/device-token";
import { isEmail } from "@/lib/tenant/accounts";
import { createSession } from "@/lib/auth";
import { saveLlmConfig, clearLlmConfig, resolveLlmConfigForTest, testLlm, type ModelOption } from "@/lib/llm";
import { getBusiness, saveBusiness, mergeBusiness, 企业版锁定, 状态名问题, 阶段名问题, type BusinessConfig } from "@/lib/business";
import { 是历史创建人账号, 历史创建人话 } from "@/lib/pool";
import { 判断可用 } from "@/lib/jev/client";
import { 自动判断开着, 设自动判断 } from "@/lib/jev/settings";
import { 客户背调开着, 设客户背调 } from "@/lib/research/ent-switch";
import { 视图外部拒, 正在切换视图, 视图只读错误 } from "@/lib/enterprise/view-as";

/** 密码最短长度。界面上有校验，但接口直调能绕开，空密码会让任何人登进来 */
const MIN_PASSWORD = 8;

/**
 * 登录用户名的格式。**这个字段存的是登录名，不是邮箱**——
 * 界面上填什么、登录页就用什么登，既有账号是 admin / zhangsan / lisi。
 * 登录时会 toLowerCase 后比对，所以这里只收小写，避免填了 LiSi 却登不进去。
 */
const 用户名格式 = /^[a-z0-9._-]{2,32}$/;

/** 命中同名在职成员时回传，供界面弹窗让人确认 */
export type NameDuplicate = { name: string; email: string; title: string };

/** 这个部署是不是托管版。托管版的「能不能登录」由控制面说了算，见 lib/tenant/members.ts */
function 托管版(): boolean {
  return multiTenant();
}

/** 能改设置：企业版只认业务角色（QA #9，11-01）= 总管理 director，勾了「不管设置」的不行；管理员 admin 能进来看、不能改。别的版本照旧账号 ADMIN */
async function 能改设置(me: { id: string; role: string }): Promise<boolean> {
  if (企业版()) return 能改后台设置(me, await 权限组织());
  return me.role === "ADMIN";
}

/** 设置页的所有写操作都要过这里 */
async function requireAdmin() {
  const me = await requireUser();
  if (!(await 能改设置(me))) throw new Error("FORBIDDEN");
  return me;
}

/**
 * 谁能给这个人办离职（停用、停用前清点）：管理员；企业版 = 系统管理员 + 他明确填了的直属上级（D-36，11-03 B7-2）。
 * 上级不能停用总管理。不是企业版和原来一样，只认管理员。
 * 11-03 起直属上级这一条不再跟「按组织看客户」开关走：办离职只是停用，名下数据原地不动，不多给谁看什么
 */
async function 能办离职(id: string) {
  if (!企业版()) return requireAdmin();
  const me = await requireUser();
  const org = await 权限组织();
  if (能改后台设置(me, org)) return requireAdmin();
  // 11-01 只认业务角色：上级不能停用总管理（原来看账号 ADMIN）；管理员 admin 只读，当了上级也不能办
  const 有人 = typeof id === "string" && id ? await prisma.user.count({ where: { id } }) : 0;
  if (有人 && org && !是总管理({ id, role: "" }, org) && !只读角色(me, org) && 直属上级of(await 读组织(), id) === me.id) return me;
  throw new Error("FORBIDDEN");
}

export async function saveUser(input: {
  id?: string;
  name: string;
  email: string;
  title: string;
  role: string;
  password?: string | null;
  active: boolean;
  /** 用户已在弹窗里确认「确实是另一个人」 */
  force?: boolean;
  /**
   * 企业版新增成员当场给的业务角色（11-19，可多选，空 = 不设）。只收新建：改已有成员的角色走组织架构 org-actions.ts 设成员
   * （那边连着系统管理员标记、留一位系统管理员的守卫）。组合规则和 设成员 同一份 角色组合问题
   */
  业务角色?: string[] | null;
}): Promise<
  | { ok: true; id?: string }
  | { ok: false; error: string }
  | { ok: false; duplicateName: NameDuplicate }
> {
  const me = await requireAdmin();

  if (!input || typeof input !== "object" || typeof input.name !== "string" || !input.name.trim() ||
      typeof input.email !== "string" || typeof input.title !== "string" || typeof input.role !== "string" ||
      typeof input.active !== "boolean" || (input.id !== undefined && (typeof input.id !== "string" || !input.id)) ||
      (input.password != null && typeof input.password !== "string")) {
    return { ok: false, error: "成员信息不完整或格式不正确" };
  }
  // 历史创建人账号（E-1186）不是成员：不能新建这种登录名、不能改、不能借编辑框启用
  if (是历史创建人账号(input.email.trim())) return { ok: false, error: 历史创建人话 };
  if (input.id) {
    const 原号 = await prisma.user.findUnique({ where: { id: input.id }, select: { email: true } });
    if (原号 && 是历史创建人账号(原号.email)) return { ok: false, error: 历史创建人话 };
  }
  // 职位（E-384）：去首尾空格，空串照存，最多 20 字
  const 职位 = input.title.trim();
  // 编辑时一次读库：职位、登录名都和库里原值比对（飞书 / 钉钉同步、导入来的值不被格式校验拦）
  const 库原值 = input.id ? await prisma.user.findUnique({ where: { id: input.id }, select: { title: true, email: true } }) : null;
  // 编辑时职位和库里一样就不查长度（飞书 / 钉钉同步写进来的超长职位，改名、改角色、重置密码不被拦）；变了才限 20 字
  if (职位.length > 20) {
    const 库职位 = 库原值?.title;
    if (库职位 == null || 库职位.trim() !== 职位) return { ok: false as const, error: "职位最多 20 个字" };
  }
  if (!ROLES.some((r) => r.value === input.role)) {
    return { ok: false as const, error: `角色「${input.role}」不是合法取值` };
  }
  // 业务角色：能走到这里的已经是能管设置的系统管理员（requireAdmin），总管理 / 管理员 / 销售教练都能给，同组织架构页
  let 新角色们: 业务角色[] | null = null;
  if (input.业务角色 != null) {
    if (!Array.isArray(input.业务角色) || !input.业务角色.every((r) => typeof r === "string")) return { ok: false, error: "成员信息不完整或格式不正确" };
    const 传 = input.业务角色.map((r) => r.trim()).filter(Boolean);
    if (传.length) {
      if (!企业版() || 托管版()) return { ok: false, error: "这个版本没有业务角色" };
      if (input.id) return { ok: false, error: "改业务角色请到「组织架构」里改" };
      if (!传.every(是业务角色)) return { ok: false, error: "没有这个角色" };
      新角色们 = 拆角色(传.join(","));
      // 只读管理员不兼别的（教练除外，E-821 起教练可兼别的角色）——同 设成员
      const 组合 = 角色组合问题(新角色们);
      if (组合) return { ok: false, error: 组合 };
    }
  }
  const 登录名 = input.email.trim().toLowerCase();
  /**
   * 两种部署的登录标识不是一回事，校验也不能共用一条：
   *   自部署 —— 用户名（admin / zhangsan），业务库的 User 直接参与登录校验
   *   托管版 —— 邮箱，登录校验走控制面账号，而且找回密码要靠它收验证码
   * 之前这里只有用户名那条正则，托管版填邮箱会被 `@` 卡死——界面改成邮箱之后
   * 保存永远失败，而失败的话说的还是「只能用小写字母、数字和 . _ -」。
   */
  if (托管版()) {
    if (!isEmail(登录名)) return { ok: false as const, error: "请填写正确的邮箱，他要用它登录，也要用它找回密码" };
  } else if (!用户名格式.test(登录名) && !(库原值 && 库原值.email.trim().toLowerCase() === 登录名)) {
    return {
      ok: false as const,
      error: "登录用户名只能用小写字母、数字和 . _ -，长度 2–32 位",
    };
  }
  if (input.password && input.password.length < MIN_PASSWORD) {
    return { ok: false as const, error: `密码至少 ${MIN_PASSWORD} 位` };
  }
  if (input.id && ((!企业版() && input.role !== "ADMIN") || !input.active) && (await wouldLoseLastAdmin(input.id))) {
    return {
      ok: false as const,
      error: "这是系统里最后一个管理员，不能停用或降级，否则将无人可以管理成员。请先指定另一位管理员。",
    };
  }
  /**
   * 停用必须走「停用并转交」，不能在编辑框里勾掉。
   * 直接勾掉的话名下学员、商机、待办全留在一个已停用的人名下，
   * 而各处下拉只列在职成员，这些数据的负责人就变成一个选不出来的空值。
   */
  if (input.id && !input.active) {
    const before = await prisma.user.findUnique({ where: { id: input.id }, select: { active: true } });
    if (before?.active) {
      return { ok: false as const, error: "请使用「停用」按钮，停用时需要指定名下数据转交给谁" };
    }
  }

  /**
   * 同名成员不硬拦——同名同事在真实团队里很正常，拦下来管理员就建不了人。
   * 但重名之后各处负责人下拉会出现两个一样的选项，所以要确认一次；
   * 确认过就照建，下拉那边会自动把登录名带出来做区分。
   */
  if (!input.force) {
    const 同名 = await prisma.user.findFirst({
      where: {
        name: input.name.trim(),
        active: true,
        ...(input.id ? { id: { not: input.id } } : {}),
      },
      select: { name: true, email: true, title: true },
    });
    if (同名) return { ok: false as const, duplicateName: 同名 };
  }

  const base = {
    name: input.name.trim(),
    email: 登录名,
    title: 职位,
    role: input.role,
    active: input.active,
  };

  /** 新建出来的那个人：审计 entityId 记他（编辑记 input.id） */
  let 新id: string | null = null;
  if (input.id) {
    const 之前 = await prisma.user.findUnique({ where: { id: input.id }, select: { active: true } });
    if (!之前) return { ok: false, error: "这个成员已不存在，请刷新重试" };
    if (托管版()) {
      /**
       * 托管版的密码在控制面，业务库那一列存的是不可用的占位符。
       * 写进业务库的话「重置了密码」会显示成功，而那个人用新密码照样登不进来。
       * 登录名（email）在托管版**不能改**：它同时是控制面账号的标识，
       * 改一边不改另一边就对不上了；界面上那一栏在编辑时是锁住的。
       */
      const link = await prisma.workspaceAccount.findFirst({ where: { userId: input.id } });
      const 恢复 = !之前.active && input.active;
      const t = 恢复 ? await resolveCurrentTenant() : null;
      if (恢复 && (!link || !t)) return { ok: false, error: "无法恢复成员的登录资格，请刷新重试或联系管理员" };
      // 密码在控制面、在职状态在业务库，避免恢复失败却已改掉密码的部分结果。
      if (恢复 && input.password) return { ok: false, error: "请先恢复成员，再单独重置密码" };
      if (input.password) {
        if (!link) return { ok: false as const, error: "这个成员还没有可登录的账号（老数据），请删掉重建" };
        const r = await 改控制面密码(link.accountId, input.password);
        if (!r.ok) return r;
      }
      const { email: _忽略登录名, ...可改 } = base;
      /*
        在编辑框里把停用的人拨回在职：和「恢复」按钮一样，把停用时撤掉的成员资格补回来。
        原来只改了业务库的 active，提示「已保存」，那个人照样登不进来（2026-10-02 排查 A4）
      */
      try {
        await prisma.$transaction(async (tx) => {
          await tx.user.update({ where: { id: input.id }, data: 可改 });
          if (恢复 && link && t) await 复成员(link.accountId, t.workspaceId, input.role);
        });
      } catch (error) {
        console.error("保存托管成员失败：", error);
        return { ok: false, error: 恢复 ? "成员保存失败，登录资格未恢复，请稍后重试" : "成员保存失败，请稍后重试" };
      }
    } else {
      const occupied = await prisma.user.findUnique({ where: { email: base.email }, select: { id: true } });
      if (occupied && occupied.id !== input.id) return { ok: false, error: "该登录用户名已被占用" };
      try {
        await prisma.user.update({
          where: { id: input.id },
          // 重置了密码：记下改密时刻，这个人别的设备上的旧会话随之作废（lib/auth.ts getSessionUser）
          data: input.password ? { ...base, password: await 哈希密码(input.password), passwordChangedAt: new Date() } : base,
        });
        // 给自己重置的：当场续一张新票，别把自己也踢下线
        if (input.password && input.id === me.id) await createSession(me.id);
      } catch (error) {
        if (error && typeof error === "object" && "code" in error && error.code === "P2002") return { ok: false, error: "该登录用户名已被占用" };
        throw error;
      }
    }
  } else {
    if (!input.password) return { ok: false as const, error: "新成员必须设置初始密码" };
    const exists = await prisma.user.findUnique({ where: { email: base.email } });
    if (exists) return { ok: false as const, error: 托管版() ? "这个邮箱在本工作区已经有人用了" : "该登录用户名已被占用" };

    /**
     * **托管版要连控制面账号一起建，不然这个人进不来。**
     * 那边登录校验的是控制面的 Account，业务库这条记录的 password 根本不参与——
     * 只建业务库那条的话，他有身份、有归属、能被选成负责人，就是登不进去。
     * 见 lib/tenant/members.ts。
     */
    if (托管版()) {
      const t = await resolveCurrentTenant();
      if (!t) return { ok: false as const, error: "解析不到当前工作区，请刷新重试" };
      const user = await prisma.user.create({ data: { ...base, password: "!managed", guideSeen: false } });
      新id = user.id;
      const 配 = await 配账号({
        workspaceId: t.workspaceId,
        userId: user.id,
        email: base.email,
        password: input.password,
        name: base.name,
        role: base.role,
      });
      if (!配.ok) {
        // 账号没配成，业务库那条也不能留：留着就是一个永远登不进来的人
        await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
        return 配;
      }
      await prisma.workspaceAccount.create({ data: { userId: user.id, accountId: 配.accountId } });
    } else {
      const 密码 = await 哈希密码(input.password);
      // 账号和业务角色一起落：角色没存上账号也别留（留下的是一个没角色、什么都做不了的人）
      // 企业版库只开一条连接：默认 2 秒排队会报 P2028，等待时长照 org-actions 的 事务选项
      新id = await prisma.$transaction(async (tx) => {
        const user = await tx.user.create({ data: { ...base, password: 密码, guideSeen: false } });
        if (新角色们) await tx.entMember.create({ data: { userId: user.id, bizRole: 合角色(新角色们) } });
        return user.id;
      }, { maxWait: 15_000, timeout: 20_000 });
      // 组织一变谁看得到谁就变了：清掉可见范围缓存（同 org-actions 改完了）
      if (新角色们) 忘掉企业版范围();
    }
  }

  if (!input.id && 新id) await 记新成员待提示(新id); // E-1240：新成员首次登录提示一次「周末、节假日也接收」已打开
  await recordAudit({
    user: me, action: input.id ? "update" : "create", entity: "User", entityId: input.id ?? 新id,
    summary: `${input.id ? "修改" : "新建"}成员「${base.name}」（${base.role}）` +
      (新角色们 ? `，业务角色：${新角色们.map((r) => 角色名[r]).join("、")}` : "") +
      (input.password ? "，并重置了密码" : "") +
      (input.force ? "（已确认与既有同名成员不是同一人）" : ""),
    detail: { name: base.name, email: base.email, role: base.role, active: base.active, ...(新角色们 ? { 业务角色: 新角色们 } : {}) },
  });

  revalidatePath("/settings");
  return input.id ? { ok: true as const } : { ok: true as const, id: 新id ?? undefined };
}

/**
 * 停用成员前先把名下数据转交他人。
 *
 * 托管版还要把控制面的成员资格一起撤掉：光把业务库那条设成 active=false
 * 也能挡住他（getCurrentUser 只认在职的），但他会被静静地弹回登录页，
 * 不知道为什么。撤掉成员资格之后，登录那一步会明确说这个账号没有工作区。
 */
export async function deactivateUser(id: string, transferToId: string, 方式: 停用方式 = "转交") {
  const me = await 能办离职(id);
  if (企业版()) return 离职原地不动(me, id, 方式);
  if (!停用方式们.includes(方式)) return { ok: false as const, error: "交接方式不对，刷新再试" };
  if (方式 === "公海" && !企业版()) return { ok: false as const, error: "退回公海交接是企业版的功能" };
  // 必须在业务库转交、停用之前拒绝，不能写到一半才发现永久 OWNER 身份丢失。
  if (托管版()) {
    const t = await resolveCurrentTenant();
    const link = await prisma.workspaceAccount.findFirst({ where: { userId: id } });
    if (t && link && await 是创建者(link.accountId, t.workspaceId)) {
      return { ok: false as const, error: "工作区创建者不能停用" };
    }
  }
  if (id === transferToId) return { ok: false as const, error: "不能转交给自己" };

  const receiver = await prisma.user.findUnique({
    where: { id: transferToId },
    select: { active: true },
  });
  // 转交给一个已停用的人等于把数据丢进黑洞：各处下拉只列在职成员，之后谁都选不到
  if (!receiver?.active) {
    return { ok: false as const, error: "接收人不存在或已停用，请选择一位在职成员" };
  }
  // 接收人要能当负责人（11-03 完成度 C3-1）：原来能交给只读管理员，客户转过去谁都动不了
  const 接收不行 = (await 不能当负责人(transferToId)) ?? (await 回收暂停问题(transferToId, undefined, "管理员交接")); // 停用交接是运维动作：休息日不拦
  if (接收不行) return { ok: false as const, error: 接收不行.includes("回收次数已满") ? 接收不行 : `接收人${接收不行.startsWith("管理员") ? "是只读管理员" : 接收不行.startsWith("销售教练") ? "是销售教练（只读）" : "还没设业务角色"}，不能接手` };
  // T-0226：名下有已分出的客户 / 项目，接收人只能是销售
  const 接收非销售 = await 交接分出后只能销售(transferToId, { 名下全部: id });
  if (接收非销售) return { ok: false as const, error: 接收非销售 };
  const 接收跨线 = await 交接跨线问题(transferToId, { 名下全部: id }); // 1212A-70：停用交接也不跨业务线，名下两条线都有的请分别交接
  if (接收跨线) return { ok: false as const, error: 接收跨线 };
  if (await wouldLoseLastAdmin(id)) {
    return {
      ok: false as const,
      error: 企业版()
        ? "这是最后一位能管设置的总管理，停用后就没人能管成员、改角色了。请先在组织架构里给另一位设上总管理。"
        : "这是系统里最后一个管理员，停用后将无人可以管理成员。请先指定另一位管理员。",
    };
  }
  // 企业版「交接中」：上一次离职交接还没确认，不能再交给第二个人（先撤回再办）
  if (企业版() && (await 离职交接中(id))) {
    return { ok: false as const, error: "这位成员的离职交接还在等接手人确认：先在客户页「交接中」里撤回，再重新办" };
  }

  /*
    转交的是「往后要跟的活」，不是历史（2026-10-02 排查 B2，09 月拍板「谁的数据没动，谁的归属就不变」）：
      客户的销售负责人、线索、渠道（管以后新来的）—— 全转，不然没人跟
      商机 —— 只转进行中的；赢单、丢单的留在他名下，业绩排行按赢单商机算
      计划、待办 —— 只转没完成的；完成了的是他做的
      已有客户身上的渠道负责人 —— **不改写**：那是业绩归属，不是活。原来这里一起改了，
        他带来的学员整批算到接手人头上（签约的业绩现在按签约那一刻记，见 lib/contract-owner.ts）
    企业版离职交接（D-36）多了「放进公海」方式，哪些给接手人、哪些进公海见 lib/offboard-db.ts 停用分拣。
    转走了哪些记下 id，留痕里查得到，要手工退回也有据可依。
  */
  // 转之前先钉住老签约「签约那一刻是谁的」：停用留痕说「历史业绩不动」，就得真不动（2026-10-02 排查 X1）
  await 钉住老签约();
  const 记分配 = await 规则开着("线索分配");
  // 函数式事务：数组式在托管版的工作区代理下会抛错，而且抛之前已经写了（2026-10-02 排查 A3）。
  // 分拣也放在事务里：清点到写完之间有人改了负责人，不会漏转、错转。一个人名下一两百条，给足时间
  let 删了钥匙 = false;
  const 转走了 = await prisma.$transaction(async (tx) => {
    const 分 = await 停用分拣(tx, id, 方式, 企业版());
    const 项目 = await 离职转给接手人(tx, 分, id, transferToId, me.id, 记分配);
    await 离职放进公海(tx, 分, me.id);
    // 企业版卡点：他手上没解决的转给接手人待接受；项目进了公海的回看板（跟着项目走）
    await 交接卡点(tx, id, transferToId, me.id, 分.进公海项目);
    await tx.user.update({ where: { id }, data: { active: false } });
    // 停用就删掉 TA 的外部 AI 工具钥匙，重新启用要自己再生成（T-1029）
    删了钥匙 = await 停用删钥匙(tx, id);
    const { 订单项目: _, ...记 } = 分;
    return { ...记, 项目 };
  }, { timeout: 30_000 });

  await 撤托管成员(id);
  await 验证待办跟人(); // T-1276：停用转交换了项目负责人
  await 进公海挂靠通知(转走了.进公海客户); // 进公海关掉的挂靠申请，事务提交了再通知申请人（P-挂靠-01 / 02）

  const [被停, 接手] = await Promise.all([
    prisma.user.findUnique({ where: { id }, select: { name: true } }),
    prisma.user.findUnique({ where: { id: transferToId }, select: { name: true } }),
  ]);
  const 进公海 = 转走了.进公海客户.length + 转走了.本来在公海.length;
  await recordAudit({
    user: me, action: "deactivate", entity: "User", entityId: id,
    summary: `停用成员「${被停?.name ?? id}」，转交给「${接手?.name ?? transferToId}」：` +
      `${转走了.客户.length} 位客户、${转走了.商机.length} 个进行中商机、${转走了.计划.length + 转走了.待办.length} 条没完成的计划和待办、` +
      `${转走了.线索.length} 条线索、${转走了.渠道.length} 个渠道` + (转走了.项目.length ? `、${转走了.项目.length} 个项目` : "") +
      (方式 === "公海" ? `；${进公海} 位客户退回公海` + (转走了.进公海项目.length ? `、${转走了.进公海项目.length} 个项目退回线索公海` : "") : "") +
      "（历史业绩不动）" + (删了钥匙 ? 停用带钥匙话 : ""),
    // 转交时详情和开关加入前一字不差（差分测试逐字段比）；只有放进公海才多记方式和进公海的清单
    detail: 方式 === "公海"
      ? { userId: id, transferToId, 方式, 转走了 }
      : {
          userId: id, transferToId,
          转走了: {
            客户: 转走了.客户, 商机: 转走了.商机, 待办: 转走了.待办, 计划: 转走了.计划, 线索: 转走了.线索, 渠道: 转走了.渠道,
            ...(转走了.项目.length ? { 项目: 转走了.项目 } : {}),
          },
        },
  });

  revalidatePath("/settings");
  revalidatePath("/customers");
  revalidatePath("/leads");
  revalidatePath("/channels");
  revalidatePath("/projects");
  return { ok: true as const };
}

/**
 * 企业版办离职（11-03 C4-4 / B7-2）：只停用，名下客户、项目、商机、线索、渠道原地不动（负责人仍是他），
 * 不再有「放进公海」，也不当场选接手人；之后由他的直属上级或系统管理员在「项目 → 离职交接」里交给接手人
 * （lib/enterprise/offboard-handover.ts）。他手上没解决的卡点照旧给直属上级（交接卡点 接手人传空）。
 * 重新启用时数据还在他名下，不用退回
 */
async function 离职原地不动(me: Awaited<ReturnType<typeof requireUser>>, id: string, 方式: 停用方式) {
  if (方式 === "公海") return { ok: false as const, error: "离职不再放进公海：停用后名下客户原地不动，到「项目 → 离职交接」里交给接手人" };
  if (!停用方式们.includes(方式)) return { ok: false as const, error: "交接方式不对，刷新再试" };
  if (托管版()) {
    const t = await resolveCurrentTenant();
    const link = await prisma.workspaceAccount.findFirst({ where: { userId: id } });
    if (t && link && await 是创建者(link.accountId, t.workspaceId)) return { ok: false as const, error: "工作区创建者不能停用" };
  }
  const 被停 = typeof id === "string" && id ? await prisma.user.findUnique({ where: { id }, select: { name: true, active: true } }) : null;
  if (!被停) return { ok: false as const, error: "这个成员已不存在，请刷新重试" };
  if (!被停.active) return { ok: true as const };
  if (await wouldLoseLastAdmin(id)) {
    return { ok: false as const, error: "这是最后一位能管设置的总管理，停用后就没人能管成员、改角色了。请先在组织架构里给另一位设上总管理。" };
  }
  if (await 离职交接中(id)) {
    return { ok: false as const, error: "这位成员的离职交接还在等接手人确认：先在客户页「交接中」里撤回，再重新办" };
  }
  let 分: Awaited<ReturnType<typeof 停用分拣>>;
  let 删了钥匙 = false;
  let 真停了 = false, 作废了: Awaited<ReturnType<typeof 停用作废转让>> = [];
  try {
    分 = await prisma.$transaction(async (tx) => {
      // 「留一位能管设置的系统管理员」在事务里再守一遍：和别人同时改组织架构、停用另一位时，写完重查一位不剩就回滚（P-判定-06）
      const 原有 = 有人能管设置(await 读组织于(tx));
      const 分 = await 停用分拣(tx, id, "转交", true);
      await 交接卡点(tx, id, null, me.id, []);
      // 带「还在职」条件改：连点两次、两人同时停用，只有真停掉的那次发通知、记日志
      真停了 = (await tx.user.updateMany({ where: { id, active: true }, data: { active: false } })).count === 1;
      作废了 = await 停用作废转让(tx, id, me.id);
      if (真停了) 删了钥匙 = await 停用删钥匙(tx, id);
      if (原有 && !有人能管设置(await 读组织于(tx))) throw new 留一位系统管理员错(留一位系统管理员话);
      return 分;
    }, { timeout: 30_000, maxWait: 15_000 });
  } catch (e) {
    if (e instanceof 留一位系统管理员错) return { ok: false as const, error: "这是最后一位能管设置的总管理，停用后就没人能管成员、改角色了。请先在组织架构里给另一位设上总管理。" };
    throw e;
  }
  if (!真停了) return { ok: true as const };
  await 撤托管成员(id);
  // 录音点评（PR6）：TA 没发出的录音（草稿、转写中、整理中）放弃、文件当场删；出错不挡停用，清理一轮兜底
  await 停用成员录音(id).catch((e) => console.warn(`[录音清理] 停用成员录音出错：${e instanceof Error ? e.message.slice(0, 200) : e}`));
  const 项目 = (await getBusiness()).projectMode === true ? 分.项目.length : 0;
  await recordAudit({
    user: me, action: "deactivate", entity: "User", entityId: id,
    summary: `停用成员「${被停.name}」：名下 ${分.客户.length} 位客户` + (项目 ? `、${项目} 个项目` : "") + "原地不动（负责人仍是 TA），到「离职交接」里交给接手人" + (作废了.length ? `；${作废了.length} 笔没确认的转让作废` : "") + (删了钥匙 ? 停用带钥匙话 : ""),
    detail: { userId: id, ...(作废了.length ? { 作废转让: 作废了.map((h) => h.id) } : {}), 原地不动: { 客户: 分.客户.length, 项目, 商机: 分.商机.length, 线索: 分.线索.length, 渠道: 分.渠道.length } },
  });
  await 旧转让作废通知(作废了, id, me.id);
  await 停用待交接通知(id, 被停.name, { 客户: 分.客户.length, 项目 }, me.id);
  for (const p of ["/settings", "/customers", "/leads", "/channels", "/projects", "/projects/handover"]) revalidatePath(p);
  return { ok: true as const };
}

async function 撤托管成员(id: string) {
  if (!托管版()) return;
  const t = await resolveCurrentTenant();
  const link = await prisma.workspaceAccount.findFirst({ where: { userId: id } });
  if (t && link) await 撤成员(link.accountId, t.workspaceId);
}

/** 一次最多停用多少人：和离职交接「200 条一次做完」同一个量 */
const 批量停用上限 = 200;

/**
 * 批量离职（企业版 D-36）：同一个接手人、同一种交接方式，一个个停用，各自一笔事务。
 * 先看每个人都办得了再动手，不会停到一半才发现有人没权限；单个人失败（比如接手人刚好在里面）记下来接着办别人
 */
export async function 批量停用(ids: string[], transferToId: string, 方式: 停用方式 = "转交") {
  if (!企业版()) {
    await requireAdmin();
    return { ok: false as const, error: "批量离职是企业版的功能" };
  }
  const 们 = Array.isArray(ids) ? [...new Set(ids.filter((x) => typeof x === "string" && x))] : [];
  if (!们.length) return { ok: false as const, error: "先选要停用的成员" };
  if (们.length > 批量停用上限) return { ok: false as const, error: `一次最多停用 ${批量停用上限} 人` };
  // 企业版 11-03 起办离职不选接手人（名下原地不动，到离职交接里交），这一条只防老调用传进来的
  if (transferToId && 们.includes(transferToId)) return { ok: false as const, error: "接手人不能在要停用的人里" };
  for (const id of 们) await 能办离职(id);
  const 失败: { id: string; error: string }[] = [];
  let 交接中 = 0;
  for (const id of 们) {
    const r = await deactivateUser(id, transferToId, 方式).catch((e) => {
      console.error("批量停用失败：", id, e);
      return { ok: false as const, error: "停用没成功，刷新再试" };
    });
    if (!r.ok) 失败.push({ id, error: r.error });
    else if ("交接中" in r) 交接中++;
  }
  // 交接中只在有的时候给（规则关着、不是企业版时返回值和原来一样）
  return { ok: true as const, 停了: 们.length - 失败.length, 失败, ...(交接中 ? { 交接中 } : {}) };
}

/**
 * 停用前清点（离职对话框用，企业版才有）：停用后有多少客户、项目原地留在他名下，和停用时同一套分法（停用分拣）。
 * 只是数个数，真停用时在事务里重新分。不是企业版对话框照原来的说，不来清点
 */
export async function 停用清点(id: string) {
  await 能办离职(id);
  if (typeof id !== "string" || !id) return { ok: false as const, error: "这个成员已不存在，请刷新重试" };
  if (!企业版()) return { ok: false as const, error: "离职交接是企业版的功能" };
  // 11-03 C4-4：只剩「原地不动」一种，清点的是停用后还留在他名下、要到离职交接里交的；没开项目模式不数项目
  const 分 = await 停用分拣(prisma, id, "转交", true);
  const 项目模式 = (await getBusiness()).projectMode === true;
  // 没发出的录音点评（录音点评跟进 11-22）：停用时自动删掉，确认框里有才提一句
  const 录音 = await 没发出的录音数(id).catch(记没数出);
  return { ok: true as const, 原地: { 客户: 分.客户.length, 项目: 项目模式 ? 分.项目.length : 0 }, 录音, 作废转让: await 停用会作废的转让(id) };
}

export async function reactivateUser(id: string) {
  const me = await requireAdmin();
  const u = typeof id === "string" && id ? await prisma.user.findUnique({ where: { id } }) : null;
  if (!u) return { ok: false as const, error: "这个成员已不存在，请刷新重试" };
  if (u.active) return { ok: true as const };
  if (是历史创建人账号(u.email)) return { ok: false as const, error: 历史创建人话 };
  // 企业版「交接中」：人回来了，还没确认的离职交接都撤回（不然接手人之后一确认，在职的人名下的东西被转走）；撤了的合成一条告诉每位接手人（11-13）
  const 撤了: { id: string; toUserId: string }[] = [];
  if (企业版()) {
    for (let 在交接 = await 离职交接中(id); 在交接; 在交接 = await 离职交接中(id)) {
      if (!(await 了结(prisma, 在交接.id, "已撤回", me))) break;
      撤了.push({ id: 在交接.id, toUserId: 在交接.toUserId });
    }
  }
  // 托管版：停用时撤掉的成员资格要加回来，否则他登录会被告知「没有工作区」
  if (托管版()) {
    const t = await resolveCurrentTenant();
    const link = await prisma.workspaceAccount.findFirst({ where: { userId: id } });
    if (!t || !link) return { ok: false as const, error: "无法恢复成员的登录资格，请刷新重试或联系管理员" };
    try {
      await prisma.$transaction(async (tx) => {
        await tx.user.update({ where: { id }, data: { active: true } });
        await 复成员(link.accountId, t.workspaceId, u.role);
      });
    } catch (error) {
      console.error("恢复托管成员失败：", error);
      return { ok: false as const, error: "成员恢复失败，仍保持停用，请稍后重试" };
    }
  } else {
    await prisma.user.update({ where: { id }, data: { active: true } });
  }
  // 企业版：停用时系统管理员标记不摘，复职回来还是系统管理员，留痕里说一句（P-判定-06）
  const 仍是系管 = 企业版() && 是系统管理员of(await 读组织于(prisma), id);
  await recordAudit({
    user: me, action: "reactivate", entity: "User", entityId: id,
    summary: `恢复成员「${u.name}」${仍是系管 ? "，复职，仍是系统管理员" : ""}`,
  });
  if (撤了.length) await 恢复启用撤回交接通知(me, u.name, 撤了);
  revalidatePath("/settings");
  return { ok: true as const, ...(await 还原收着的录音({ 停用人: id })) };
}

/**
 * 企业版飞书登录：解绑这个成员记下的飞书身份（换了飞书号、第一次按姓名绑错了人）。
 * 解了之后他下次用飞书登录，重新按姓名认。只有管理员能解。
 */
export async function 解绑飞书身份(id: string) {
  const me = await requireAdmin();
  const u = typeof id === "string" && id ? await prisma.user.findUnique({ where: { id }, select: { name: true, feishuOpenId: true } }) : null;
  if (!u) return { ok: false as const, error: "这个成员已不存在，请刷新重试" };
  if (!u.feishuOpenId) return { ok: true as const };
  await 解绑飞书(id);
  await recordAudit({
    user: me, action: "update", entity: "User", entityId: id,
    summary: `解绑成员「${u.name}」的飞书身份`,
  });
  revalidatePath("/settings");
  return { ok: true as const };
}

/**
 * 改自己的名字。**任何人都可以改自己的名字**——不需要管理员；职位按 E-384 一律去「设置 → 成员与部门」改，这里改不了。
 *
 * 在这之前，改名只存在于「团队成员 → 编辑成员」那个弹窗里，而那个弹窗只有管理员打得开：
 * 一个销售想把自己的名字从邮箱前缀改成中文名，得去求管理员。
 * 名字不是权限，是称呼——它出现在左下角、在每一条跟进的署名上、在业绩榜上。
 *
 * 登录名（email 那一列）**不在这里改**：它同时是控制面账号的标识，
 * 改一边不改另一边就登不进来（见 saveUser 里那段注释）。
 */
export async function 改我的资料(input: { name: string; title?: string }) {
  const me = await requireUser();
  // 切换视图（只读）：写库会抛只读错，冒到界面只剩「保存失败」，这里直说
  if (await 正在切换视图()) return { ok: false as const, error: new 视图只读错误().message };
  const name = input.name.trim();
  if (!name) return { ok: false as const, error: "名字不能为空" };
  if (name.length > 20) return { ok: false as const, error: "名字最多 20 个字" };

  const 旧 = await prisma.user.findUnique({ where: { id: me.id }, select: { name: true, title: true } });
  if (!旧) return { ok: false as const, error: "用户不存在" };
  /*
    职位只让系统管理员在「团队成员」里改（E-384）：已开票名单认「职位是财务」，本人能自改职位就能绕过。
    不带职位（或带的不是字符串）= 不改；带了且和库里不同 = 想改，一律拒绝（系统管理员也统一去团队成员改，这里只留名字）。
    飞书 / 钉钉同步走 org-sync，不经过这里，不受影响。
  */
  // 比较时库里值和传入值都 trim：库里带首尾空格的老数据不会让正常改名被误拒；相等就写回库里原值
  const title = typeof input.title !== "string" || input.title.trim() === 旧.title.trim() ? 旧.title : input.title.trim();
  if (title !== 旧.title) return { ok: false as const, error: "职位只能由系统管理员在「设置 → 成员与部门」里修改" };
  if (旧.name === name && 旧.title === title) return { ok: true as const };

  await prisma.user.update({ where: { id: me.id }, data: { name, title } });
  await recordAudit({
    user: me, action: "update", entity: "User", entityId: me.id,
    summary: `改了自己的资料：${旧.name}${旧.title ? `（${旧.title}）` : ""} → ${name}${title ? `（${title}）` : ""}`,
    detail: { from: { name: 旧.name, title: 旧.title }, to: { name, title } },
  });
  // 名字出现在左栏、署名、业绩榜上，改完整站都要跟着变
  revalidatePath("/", "layout");
  return { ok: true as const };
}

/**
 * 接收设置·本人开关（E-1141 / T-0222）：只改自己，两个开关（接收、周末假日接收）。
 * 谁能用：企业版里能当负责人的（销售、销售管理）；别人没有这一栏。管理员暂停（回收次数满）本人开着也解不开，读的时候才合并（receive-self.ts）。
 * 切换视图（只读）拦；留一条操作记录（谁、何时、原 → 新）
 */
export async function 改我的接收设置(input: { 接收?: boolean; 周末假日接收?: boolean }) {
  const me = await requireUser();
  if (await 正在切换视图()) return { ok: false as const, error: new 视图只读错误().message };
  if (!企业版()) return { ok: false as const, error: "这个版本没有接收设置" };
  const 新: { 接收?: boolean; 周末假日接收?: boolean } = {};
  if (typeof input?.接收 === "boolean") 新.接收 = input.接收;
  if (typeof input?.周末假日接收 === "boolean") 新.周末假日接收 = input.周末假日接收;
  if (新.接收 === undefined && 新.周末假日接收 === undefined) return { ok: false as const, error: "没有要改的" };
  const 不行 = await 不能当负责人(me.id);
  if (不行) return { ok: false as const, error: "你的身份不接收新的线索，没有这一项设置" };
  const 旧 = await 读本人接收(me.id);
  const 出 = await 存本人接收(me.id, 新);
  if (旧.接收 !== 出.接收 || 旧.周末假日接收 !== 出.周末假日接收) {
    const 话 = (x: { 接收: boolean; 周末假日接收: boolean }) => `接收${x.接收 ? "开" : "关"}、周末假日接收${x.周末假日接收 ? "开" : "关"}`;
    await recordAudit({
      user: me, action: "update", entity: "User", entityId: me.id,
      summary: `改了自己的接收设置：${话(旧)} → ${话(出)}`,
      detail: { from: 旧, to: 出 },
    });
  }
  revalidatePath("/", "layout");
  return { ok: true as const, 设置: 出 };
}

/**
 * 改自己的密码。任何人都可以改自己的。
 *
 * **托管版改的是控制面那把。** 业务库这一列存的是不可用的占位符 `!managed`
 * （见 lib/tenant/workspaces.ts），拿它去核对密码永远不成立——
 * 也就是说在那之前，托管版里**没有人改得了自己的密码**，界面一律回「原密码错误」。
 * 我们发给试用公司的初始密码，他们自己换不掉。
 */
export async function changeMyPassword(oldPwd: string, newPwd: string) {
  // 岗位账号（T-1056）进不了别的页，改自己的密码单独认他
  const me = (await 岗位登录人()) ?? (await requireUser());
  // 切换视图（只读）：写库会抛只读错，冒到界面只剩「保存失败」，这里直说
  if (await 正在切换视图()) return { ok: false as const, error: new 视图只读错误().message };
  const user = await prisma.user.findUnique({ where: { id: me.id } });
  if (!user) return { ok: false as const, error: "用户不存在" };

  const link = 托管版() ? await prisma.workspaceAccount.findFirst({ where: { userId: me.id } }) : null;
  if (托管版() && !link) return { ok: false as const, error: "这个账号还没接到登录体系上，请联系我们" };
  /**
   * 工作区要**在改密之前**解析好。改完之后手上这张票就作废了，
   * 那时再去解析只会拿到 null，续出来的新票没有 ws 字段，
   * 结果是「改完密码页面全都打不开」。
   */
  const 我的工作区 = link ? (await resolveCurrentTenant())?.workspaceId : undefined;

  const 对得上 = link ? await 核对密码(link.accountId, oldPwd) : await 核对密码串(oldPwd, user.password);
  if (!对得上) return { ok: false as const, error: "原密码错误" };
  // 界面上有长度校验，但接口直调能绕开——空密码会让任何人用这个账号登进来
  if (!newPwd || newPwd.length < MIN_PASSWORD) {
    return { ok: false as const, error: `新密码至少 ${MIN_PASSWORD} 位` };
  }
  if (newPwd === oldPwd) {
    return { ok: false as const, error: "新密码不能与原密码相同" };
  }
  if (link) {
    const r = await 改控制面密码(link.accountId, newPwd);
    if (!r.ok) return r;
    /**
     * 改密会把这个账号之前签出去的会话全部作废，包括**我自己现在这张**。
     * 当场再签一张：改完密码被踢回登录页，没人会觉得那是「安全」。
     * 别的设备上那些票据的 iat 更早，照样进不来。
     */
    await createSession(link.accountId, 我的工作区);
  } else {
    /*
      自部署（11-03）：记下改密时刻，比它早签发的会话——别的设备上的——一律作废（lib/auth.ts getSessionUser）。
      本人这张也早于它，当场再签一张，免得改完密码被踢回登录页。
    */
    await prisma.user.update({
      where: { id: me.id },
      data: { password: await 哈希密码(newPwd), passwordChangedAt: new Date() },
    });
    await createSession(me.id);
  }
  // 只记「改过密码」这件事，不记任何密码内容
  await recordAudit({
    user: me, action: "password", entity: "User", entityId: me.id,
    summary: `${me.name} 修改了自己的登录密码`,
  });
  return { ok: true as const };
}

/* ---------- 已登录的机器 ---------- */

/**
 * 这个人背后的控制面账号。设备令牌挂在它名下，不在业务库那条 User 上。
 *
 * 自部署版返回 null，那时「已登录的机器」整栏不出现：桌面端不连我们的控制面，也就没有设备令牌这回事。
 */
async function 我的控制面账号(userId: string): Promise<string | null> {
  if (!托管版()) return null;
  const link = await prisma.workspaceAccount.findUnique({ where: { userId } });
  return link?.accountId ?? null;
}

/** 一台已登录的机器。时间序列化成字符串——这东西要过 Server → Client 那道边界 */
export type 机器 = { id: string; 名字: string; 登录于: string; 最近使用: string | null };

/**
 * 我这个账号上还活着的设备令牌。**null 表示这一栏不适用**，空数组表示一台都没有。
 *
 * 改密码是一把大闩，一拉全部退出（见 members.ts 的 改密码）。但「只丢了备用本，
 * 不想让另外两台重登」之前没有任何路：`列出` / `吊销` 两个函数一直是现成的，
 * 界面上一处都没有（`列出` 全仓引用次数曾经是 0）。这一栏就是那个缺口。
 */
export async function 我的机器(): Promise<机器[] | null> {
  const me = await requireUser();
  const accountId = await 我的控制面账号(me.id);
  if (!accountId) return null;
  return (await 列出设备(accountId)).map((d) => ({
    id: d.id,
    名字: d.name,
    登录于: d.createdAt.toISOString(),
    最近使用: d.lastUsedAt?.toISOString() ?? null,
  }));
}

/**
 * 退出其中一台。
 *
 * `吊销` 的第二个参数就是那道闸：少了它，猜到一个 id 就能把别人的机器踢下线
 * （gateway.test.ts 钉着这条）。这里只传自己的 accountId，别人的 id 传进来会一无所获。
 *
 * 那台机器不用等到下次调 AI 才发现：它切回前台时会问一句自己还认不认
 * （cloud.js 的 校验），然后说清原因回到登录界面。
 */
export async function 退出这台机器(id: string) {
  const me = await requireUser();
  const accountId = await 我的控制面账号(me.id);
  if (!accountId) return { ok: false as const, error: "这个部署没有云端账号，也就没有已登录的机器" };
  // 名字要在吊销之前取：吊销之后 列出 就查不到它了，而日志里得写清是哪一台
  const 名字 = (await 列出设备(accountId)).find((d) => d.id === id)?.name ?? "";
  if (!(await 吊销设备(id, accountId))) {
    return { ok: false as const, error: "这台机器已经退出了" };
  }
  await recordAudit({
    user: me, action: "device_revoke", entity: "Device", entityId: id,
    summary: `${me.name} 退出了已登录的机器「${名字 || "未命名设备"}」`,
  });
  revalidatePath("/settings");
  return { ok: true as const };
}

/* ---------- AI 接入 ---------- */

const 是网址 = (s: string) => /^https?:\/\//.test(s.trim());

/**
 * 本机的设置（AI 接入、MCP、自动判断）：只有管理员能改。
 * 原来桌面端本地模式下业务员在自己电脑上也能改，那条分支死代码第三批删了（企业版里 DESKTOP_LOCAL 恒不为 1）
 */
async function 能改本机设置() {
  await requireUser();
  return requireAdmin();
}
/** 本机的口子（MCP 令牌、导入让 AI 认列）：同 能改设置（企业版 = 总管理，管理员 admin 只读不给令牌） */
const 本机说了算 = (me: { id: string; role: string }) => 能改设置(me);

/**
 * 保存 AI 接入配置。只有管理员能改；日志只记"改了"，不记任何值——
 * 地址与模型名无所谓，但同一条日志里不能出现 key，哪怕是尾号。
 */
export async function saveLlmSettings(input: { baseUrl: string; model: string; apiKey?: string | null; options?: ModelOption[] }) {
  const me = await 能改本机设置();
  if (!是网址(input.baseUrl)) return { ok: false as const, error: "接口地址要以 http:// 或 https:// 开头" };
  if (!input.model.trim()) return { ok: false as const, error: "请填写模型名" };
  await saveLlmConfig(input);
  await recordAudit({ user: me, action: "update", entity: "Setting", entityId: "llm", summary: "修改了 AI 接入配置" });
  revalidatePath("/", "layout");
  return { ok: true as const };
}

export async function clearLlmSettings() {
  const me = await 能改本机设置();
  await clearLlmConfig();
  await recordAudit({ user: me, action: "update", entity: "Setting", entityId: "llm", summary: "清除了界面里的 AI 接入配置" });
  revalidatePath("/", "layout");
  return { ok: true as const };
}

/** 用表单里当前填的值发一次最小请求；key 留空则用已保存的 */
export async function testLlmSettings(input: { baseUrl: string; model: string; apiKey?: string | null }) {
  await 能改本机设置();
  const 拒 = await 视图外部拒();
  if (拒) return 拒;
  if (!是网址(input.baseUrl)) return { ok: false as const, error: "接口地址要以 http:// 或 https:// 开头" };
  const cfg = await resolveLlmConfigForTest(input);
  if (!cfg) return { ok: false as const, error: "还没有 API Key：请先填写" };
  return testLlm(cfg);
}

/* ---------- 业务配置 ---------- */

export async function saveBusinessSettings(cfg: BusinessConfig) {
  const me = await requireAdmin();
  // 企业版先锁住（模版、项目模式、公海天数不认表单的），改了哪几项、补不补来源都按锁过的算
  const merged = 企业版() ? 企业版锁定(mergeBusiness(cfg)) : mergeBusiness(cfg);
  const 状态错误 = Object.values(状态名问题(merged))[0];
  if (状态错误) return { ok: false as const, error: 状态错误 };
  const 阶段错误 = Object.values(阶段名问题(merged))[0];
  if (阶段错误) return { ok: false as const, error: 阶段错误 };
  if (merged.customer.length > 6) return { ok: false as const, error: "核心名词请控制在 6 个字以内，它会出现在表头和按钮上" };
  if (merged.brief.length > 500) return { ok: false as const, error: "业务简介请控制在 500 字以内" };
  const before = await getBusiness();
  await saveBusiness(merged);
  const changed = (Object.keys(merged) as (keyof BusinessConfig)[]).filter(
    (k) => JSON.stringify(merged[k]) !== JSON.stringify(before[k]),
  );
  await recordAudit({
    user: me, action: "update", entity: "Setting", entityId: "business",
    summary: `修改了业务配置：${changed.length ? changed.map((k) => BUSINESS_FIELD_LABELS[k]).join("、") : "无实际变化"}`,
    detail: Object.fromEntries(changed.map((k) => [BUSINESS_FIELD_LABELS[k], { 改前: before[k], 改后: merged[k] }])),
  });
  // 切到外贸：给老客户补一次来源（渠道 / 线索上的），外贸模版不摆渠道（lib/customer-extra-db.ts 补来源）
  const 补了来源 = before.template !== "trade" && merged.template === "trade" ? await 补来源() : 0;
  if (补了来源) {
    await recordAudit({ user: me, action: "update", entity: "Customer", entityId: "business", summary: `切到外贸模版：${补了来源} 位${merged.customer}的来源从渠道 / 线索补进了外贸档案` });
  }
  revalidatePath("/", "layout");
  return { ok: true as const, 补了来源 };
}

const BUSINESS_FIELD_LABELS: Record<keyof BusinessConfig, string> = {
  brief: "业务简介", customer: "核心名词", fields: "档案字段名", grades: "档案字段 2 的选项", sources: "线索来源", industries: "行业选项", statusLabels: "状态显示名", stageLabels: "商机阶段名",
  template: "模版", currency: "本位币", poolDays: "自动放进公海", projectMode: "项目模式",
};

/* ---------- 桌面端 ---------- */

/* ---------- MCP 接入 ---------- */

/**
 * 让别人的 agent 连进来查这个 CRM（Claude Code / Codex / Claude 桌面端）。
 *
 * 这是我们**唯一**一处「反过来」的接口：平时是我们去调模型，这条是别人来调我们。
 * 对一人公司那个人群最有用——他多半已经在付 Claude 或 ChatGPT 的钱，
 * 用自己的订阅和 agent 来问自己的客户本，数据一步不出本机。
 *
 * 令牌在这里明着回给管理员：它是本机的一把钥匙，而这一页只有管理员进得来。
 * 「只显示一次」在这里帮倒忙——人复制到一半被打断，就只剩「重新生成」一条路，
 * 而重新生成会把已经配好的客户端全部踢下线。
 */
export async function 查MCP接入(): Promise<{
  可用: boolean;
  已开: boolean;
  地址: string;
  令牌: string | null;
}> {
  const me = await requireUser();
  // 企业版没有共用令牌了（T-1029，每人一把钥匙，见 mcp-actions.ts）
  const 可用 = !multiTenant() && !企业版();
  if (!可用 || !(await 本机说了算(me))) return { 可用: false, 已开: false, 地址: "", 令牌: null };
  const t = await 读令牌();
  return { 可用: true, 已开: Boolean(t), 地址: MCP地址(), 令牌: t?.token ?? null };
}

export async function 开启MCP(): Promise<{ ok: true; 令牌: string; 地址: string } | { ok: false; error: string }> {
  const me = await requireUser();
  if (multiTenant()) return { ok: false, error: "托管版不提供 MCP 接口" };
  if (!(await 本机说了算(me))) return { ok: false, error: "只有管理员能开这个口子" };
  if (企业版()) return { ok: false, error: "这个版本改成每人一把钥匙了：到「设置 → 个人资料 → 接外部 AI 工具」里生成" };
  const t = await 生成令牌(me.id);
  await recordAudit({ user: me, action: "update", entity: "Setting", entityId: "mcpToken", summary: "生成了 MCP 接入令牌（旧的同时作废）" });
  return { ok: true, 令牌: t.token, 地址: MCP地址() };
}

export async function 关闭MCP(): Promise<{ ok: boolean }> {
  const me = await requireUser();
  if (multiTenant() || !(await 本机说了算(me)) || 企业版()) return { ok: false };
  await 撤销令牌();
  await recordAudit({ user: me, action: "update", entity: "Setting", entityId: "mcpToken", summary: "关掉了 MCP 接入（令牌已撤销）" });
  return { ok: true };
}

/* ---------- 导入时让 AI 认列（判断类模型；存储和函数名还叫「自动判断」） ---------- */
/**
 * 开着时导入第 1 步多一颗「让 AI 认一下」，人点了才发（2026-10-04 L-076，原来是读完表就自动发）。默认关。
 *
 * 没配 JEV_API_KEY 的部署（自部署的开源版多半如此）一律「不可用」，界面上不摆这个开关：
 * 摆一个关了也没区别的开关，只会让人以为自己关掉了什么。
 */
export async function 查自动判断(): Promise<{ 可用: boolean; 已开: boolean }> {
  const me = await requireUser();
  if (!判断可用() || !(await 本机说了算(me))) return { 可用: false, 已开: false };
  return { 可用: true, 已开: await 自动判断开着() };
}

export async function 设自动判断开关(开: boolean): Promise<void> {
  const me = await requireUser();
  if (!(await 本机说了算(me))) throw new Error("只有管理员能改");
  await 设自动判断(开);
  await recordAudit({
    user: me, action: "update", entity: "Setting", entityId: "assist",
    summary: 开 ? "打开了「导入时让 AI 认列」" : "关掉了「导入时让 AI 认列」",
  });
}

/**
 * 设置 →「全公司规则」里改不了的那一项点「找总管理开通」（原型 st.lock，P-界面-46）：给在职的系统管理员各发一条站内通知，
 * 写明谁想改哪一项。同一人同一项一天只发一次（去重键带日期），连点不刷屏。回发给了谁，按钮原地写「已发给 xx」
 */
export async function 找总管理开通(项: string): Promise<{ ok: true; 发给: string[] } | { ok: false; error: string }> {
  const me = await requireUser();
  if (!企业版()) return { ok: false, error: "这个版本没有这项" };
  const { 锁着的规则 } = await import("@/lib/enterprise/settings-scope");
  const 那项 = 锁着的规则.find((x) => x.key === 项);
  if (!那项) return { ok: false, error: "没有这一项设置" };
  const org = await 读组织();
  const 管们 = [...org.成员.keys()].filter((id) => id !== me.id && 是系统管理员of(org, id));
  if (!管们.length) return { ok: false, error: "现在没有在职的系统管理员，请直接联系公司负责人" };
  const { notify } = await import("@/lib/enterprise/notify");
  // 一天按北京算（审核 11-18 通知 P2-1）：原来取 UTC 日，北京 00:00–08:00 和当天白天被记成两天
  const 今天 = beijingDay(new Date());
  await notify(管们, {
    kind: "设置", title: `${me.name} 想改「${那项.名}」`,
    body: `${me.name} 在设置里点了「找总管理开通」：${那项.说明}。这一项只有系统管理员能改，要改请到 设置 里处理或和他沟通。`,
    link: "/settings", key: `ask-setting:${me.id}:${项}:${今天}`,
  });
  const 人 = await prisma.user.findMany({ where: { id: { in: 管们 } }, select: { name: true } });
  return { ok: true, 发给: 人.map((u) => u.name) };
}

/* ---------- 企业版「客户背调」总开关（默认关；系统管理员在设置 → AI 接入里拨） ---------- */
/** 12-02：只有系统管理员能拨（条线总管理、别的管理员都不行）：开着就是花中转站的钱 */
async function 是系统管理员(me: { id: string; role: string }): Promise<boolean> {
  const org = await 权限组织();
  return !!org && 是系统管理员of(org, me.id) && (await 本机说了算(me));
}

export async function 查客户背调开关(): Promise<{ 可用: boolean; 已开: boolean }> {
  const me = await requireUser();
  if (!企业版() || !(await 是系统管理员(me))) return { 可用: false, 已开: false };
  return { 可用: true, 已开: await 客户背调开着() };
}

export async function 设客户背调开关(开: boolean): Promise<void> {
  const me = await requireUser();
  if (!企业版() || !(await 是系统管理员(me))) throw new Error("只有系统管理员能改");
  if (typeof 开 !== "boolean") throw new Error("开关只能开或关");
  await 设客户背调(开);
  revalidatePath("/", "layout");
  await recordAudit({
    user: me, action: "update", entity: "Setting", entityId: "entResearchOn",
    summary: 开 ? "打开了「客户背调」" : "关掉了「客户背调」",
  });
}
