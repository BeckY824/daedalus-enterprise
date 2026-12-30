import { 包没装 } from "@/lib/packs-off";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SignJWT, jwtVerify } from "jose";
import { prisma } from "./prisma";
import { readSecret } from "./secret";
import { multiTenant, runWithTenant } from "./tenant/context";
import { resolveTenant } from "./tenant/workspaces";
import { control } from "./tenant/control";
import { 会话已作废 } from "./tenant/session-cutoff";
import { 请求内记住 } from "./request-memo";
import { 有规矩 } from "@/lib/house-rules";
import { 视图票, 验视图票, 读会话身份, 能切换视图, 能被看, 切换视图开着 } from "./enterprise/view-as";
import { 全进程上下文 } from "./process-als";
import { 发货待办入口 } from "./enterprise/nav";

export const SECRET = new TextEncoder().encode(
  readSecret(),
);

export const COOKIE = "crm_session";

/** 会话天数（2026-10-30 由 7 天改 30 天，保持登录）。src/proxy.ts 每天顺延一次，两边要一致 */
export const SESSION_DAYS = 30;

/**
 * 是否要求 HTTPS 才下发会话 cookie。
 * 用域名 + HTTPS 部署时设为 true；用 IP + HTTP 临时访问时必须为 false，
 * 否则浏览器会直接丢弃 cookie，表现为「密码正确但一直停在登录页」。
 */
export const COOKIE_SECURE =
  process.env.COOKIE_SECURE === "true" ||
  (process.env.COOKIE_SECURE === undefined && process.env.NODE_ENV === "production");

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  role: string;
  title: string;
  avatar?: string | null;
  /** 托管身份用于跨工作区隔离；业务User.id只在本库唯一。 */
  accountId?: string;
  workspaceId?: string;
  /** 企业版切换视图（M-权限-08）：这是总管理员在以别人的视图查看，这里是真身。有它 = 服务端只读 */
  视图由?: { id: string; name: string };
  /** 场景引导（7.1）：true = 已看过 / 不弹。会话里就带着，layout 先看它，老账号不用再查一次库 */
  guideSeen?: boolean;
};

/**
 * 建立会话。
 *
 * 自部署：sub 是业务库的 User.id，和以前一样。
 * 托管版：sub 是控制面的 Account.id，另外带一个 ws（工作区 id）——
 *   「你是谁」和「你现在在哪个工作区」必须都在票据里，
 *   否则每次请求都要再查一次成员关系才知道该开哪个库。
 */
export async function createSession(userId: string, workspaceId?: string) {
  // ims：签发时刻到毫秒（改密作废按它比，iat 只有秒，见 lib/tenant/session-cutoff.ts）
  const ims = Date.now();
  const cutoff = workspaceId ? await control.sessionCutoff.findUnique({ where: { accountId: userId }, select: { since: true } }) : null;
  const token = await new SignJWT(workspaceId ? { sub: userId, ws: workspaceId, ims, sc: cutoff?.since.toISOString() ?? null } : { sub: userId, ims })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_DAYS}d`)
    .sign(SECRET);

  const store = await cookies();
  store.set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: COOKIE_SECURE,
    path: "/",
    maxAge: 60 * 60 * 24 * SESSION_DAYS,
  });
}

export async function destroySession() {
  const store = await cookies();
  store.delete(COOKIE);
  // 切换视图的票跟着会话走（lib/enterprise/view-as.ts）：退出登录一起清
  store.delete(视图票);
}

/** 服务端代某人跑（飞书入站直写，没有浏览器会话）：这一段里 getCurrentUser 回这个人。只有服务端代码能设，浏览器传不进来 */
const 代跑的人 = 全进程上下文<SessionUser>("代某人跑");
export function 代某人跑<T>(user: SessionUser, fn: () => Promise<T>): Promise<T> {
  return 代跑的人.run(user, async () => await fn());
}

/**
 * 读取当前登录用户，未登录返回 null。
 * 企业版总管理员切换视图时（带着有效的 crm_view_as）回的是**被看的那个人**，视图由 = 真身——
 * 全站按这个人的权限渲染；写库在 加上限定 里一律拒（lib/enterprise/view-as.ts）
 */
export async function getCurrentUser(): Promise<SessionUser | null> {
  const u = await 认当前的人();
  // 岗位账号（T-1056）：一律当没登录，全站页面、动作、接口、首页 AI 都从这里认人，不逐处补；他唯一的一页用 岗位登录人
  return u && (await 只当岗位(u)) ? null : u;
}

const 只当岗位 = async (u: SessionUser): Promise<boolean> => !u.accountId && (await import("./enterprise/finance-people")).是岗位账号(u.id);

/** 登录的是岗位账号就回他，别的人回 null。只有 (app)/layout.tsx 和发货待办页用，别处用了就等于把那一处放给岗位账号 */
export async function 岗位登录人(): Promise<SessionUser | null> {
  const u = await 认当前的人();
  return u && (await 只当岗位(u)) ? u : null;
}

async function 认当前的人(): Promise<SessionUser | null> {
  const 代 = 代跑的人.getStore();
  if (代) return 代;
  const 真 = await getSessionUser();
  // 开关关着（CRM_ENT_VIEW_AS=0）连 cookie 都不读：和没有这个功能一样
  if (!真 || 真.accountId || !有规矩("部署") || !切换视图开着()) return 真;
  const store = await cookies();
  const 票 = store.get(视图票)?.value;
  return (票 && (await 视图里的人(票, 真, store.get(COOKIE)?.value))) || 真;
}

/** 切换视图：票是这个会话（sub + ims）签的、真身现在还是总管理员、被看的人还在，才认 */
async function 视图里的人(票: string, 真: SessionUser, 会话票: string | undefined): Promise<SessionUser | null> {
  try {
    const 会话 = await 读会话身份(会话票);
    if (!会话 || 会话.sub !== 真.id) return null;
    const v = await 验视图票(票, 会话);
    if (!v) return null;
    const { 读组织 } = await import("./enterprise/org");
    const org = await 读组织();
    if (!能切换视图(org, 真.id) || !能被看(org, v.谁)) return null;
    const t = await prisma.user.findUnique({ where: { id: v.谁 } });
    if (!t || !t.active) return null;
    return { id: t.id, name: t.name, email: t.email, role: t.role, title: t.title, avatar: t.avatar, guideSeen: t.guideSeen, 视图由: { id: 真.id, name: 真.name } };
  } catch {
    return null;
  }
}

/**
 * 会话票上的那个人（真身）：不认切换视图。只有切换视图自己的 action 用它，别处一律 getCurrentUser。
 * 一次渲染里布局、页面、各栏都要问（每页 2–3 遍）：按会话票请求内只认一遍（lib/request-memo.ts，11-16 F1）——
 * 不跨请求；同一请求里库写过（指纹变了）就重认；换了票（登录、退出、切工作区）键就不同
 */
export async function getSessionUser(): Promise<SessionUser | null> {
  const store = await cookies();
  const token = store.get(COOKIE)?.value;
  if (!token) return null;
  return 请求内记住(`会话用户:${token}`, () => 按票认人(token));
}

async function 按票认人(token: string): Promise<SessionUser | null> {
  try {
    const { payload } = await jwtVerify(token, SECRET);
    const id = payload.sub as string;

    if (multiTenant()) {
      /**
       * 改过密码之后签发在改密之前的票据一律不认。
       * JWT 收不回来，找回密码只换密码的话，拿着旧 Cookie 的人还能再用 7 天。
       *
       * 同一道闸在 resolve.ts 里还有一份（那边是数据面的，prisma 直接问它要工作区）。
       * 这里这份不走那边的 10 秒缓存，为的是改完密码**立刻**把别的设备踢下线；
       * 那边那份管的是「连库都开不了」。两份都要，少哪一份都漏一类入口。
       *
       * 都不放在 proxy.ts：那里跑在 Edge 运行时，连不了控制面库。
       */
      if (await 会话已作废(id, typeof payload.iat === "number" ? payload.iat : undefined, new Date(), typeof payload.ims === "number" ? payload.ims : undefined, payload.sc === null || typeof payload.sc === "string" ? payload.sc : undefined)) return null;
      // 成员关系被撤销 / 工作区被删 → 会话立刻失效，不给宽限
      const account = await control.account.findUnique({ where: { id }, select: { active: true } });
      if (!account?.active || typeof payload.ws !== "string") return null;
      const tenant = await resolveTenant(id, payload.ws);
      if (!tenant) return null;
      // 这几条查询显式包在工作区上下文里，省掉各自再解析一次
      return runWithTenant(tenant, async () => {
        // 账号 → 这个工作区里的那个 User。映射表见 migrations/004
        const link = await prisma.workspaceAccount.findFirst({ where: { accountId: id } });
        if (!link) return null;
        const me = await prisma.user.findFirst({ where: { id: link.userId, active: true } });
        if (!me) return null;
        return { id: me.id, name: me.name, email: me.email, role: me.role, title: me.title, avatar: me.avatar, guideSeen: me.guideSeen, accountId: id, workspaceId: tenant.workspaceId };
      });
    }

    const user = await prisma.user.findUnique({ where: { id } });
    if (!user || !user.active) return null;
    // 改过密：比改密早签发的会话（别的设备上的）作废；没有 ims 的老票也当作废
    if (user.passwordChangedAt && !(typeof payload.ims === "number" && payload.ims >= user.passwordChangedAt.getTime())) return null;
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      title: user.title,
      avatar: user.avatar,
      guideSeen: user.guideSeen,
    };
  } catch {
    return null;
  }
}

/**
 * 页面/Server Action 内强制要求登录。
 *
 * 会话无效时必须跳去 /api/auth/logout 而不是直接跳 /login：
 * 无效的 Cookie 仍然存在，proxy.ts 只看 Cookie 是否存在，
 * 直接跳 /login 会被 proxy 再弹回 /dashboard，形成重定向死循环。
 * 该路由会先清除 Cookie，再跳转登录页。
 */
export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect(!包没装("财务") && (await 岗位登录人()) ? 发货待办入口 : "/api/auth/logout");
  return user;
}
