"use server";

import { 包没装 } from "@/lib/packs-off";
import { 是岗位账号 } from "@/lib/enterprise/finance-people";
import { 是历史创建人账号 } from "@/lib/pool";
import { 哈希密码, 核对密码串, 要升级 } from "@/lib/password";
import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import { createSession } from "@/lib/auth";
import { 检查限流, 记一次失败, 清除限流, 解析来源IP, 阈值, IP阈值 } from "@/lib/rate-limit";
import { multiTenant } from "@/lib/tenant/context";
import { verifyAccount } from "@/lib/tenant/accounts";
import { accessibleWorkspacesFor } from "@/lib/tenant/workspace-access";
import { 能用密码登录, 密码登录拒绝话 } from "@/lib/enterprise/password-login";
import { 服务端零散口 } from "@/packs/misc-server-steps";

export type LoginResult =
  | { ok: true; 选工作区?: boolean }
  | { ok: false; error: string };

/**
 * 限流的 key 同时按「账号」和「来源 IP」记。
 * 只按账号：换个账号名就绕过了；只按 IP：同一办公室的人会互相牵连。
 * 两个都记，任一触发即拒绝。
 *
 * **取 X-Forwarded-For 的最后一段，不是第一段。**
 * XFF 是一条链：`客户端自称的, 上游代理看到的, ..., 最近一跳看到的`。
 * 前面几段都是客户端能自己伪造的——取第一段的话，攻击者每次换个假 IP
 * 就换一个桶，IP 档的上限形同虚设，还能用假 IP 把内存里的 Map 无限撑大。
 * 最后一段是紧邻的反代（这里是 Caddy）自己拼上去的，伪造不了。
 *
 * 没有反代直连时不会有这个头，返回 null，此时只按账号限流——
 * 那种情况下任何 IP 都是客户端说了算，按它限流没有意义。
 */
async function 来源IP(): Promise<string | null> {
  const h = await headers();
  return 解析来源IP(h.get("x-forwarded-for"));
}

export async function login(email: string, password: string): Promise<LoginResult> {
  const 账号 = email.trim().toLowerCase();
  const ip = await 来源IP();
  /**
   * 两档阈值，因为误伤代价不同：
   *   按账号 —— 严（5 次），误伤只落在打错密码的本人头上
   *   按 IP  —— 松（30 次），整个办公室共用一个出口 IP，
   *             定严了会变成「一个同事手滑，全公司登不上」
   * 拿不到 IP 时干脆不按 IP 限，否则所有请求挤进同一个桶，后果同上。
   */
  const keys: [string, number][] = [[`u:${账号}`, 阈值]];
  if (ip) keys.push([`ip:${ip}`, IP阈值]);

  for (const [k] of keys) {
    const 还要等 = 检查限流(k);
    if (还要等 != null) {
      const 分 = Math.ceil(还要等 / 60);
      return { ok: false, error: `登录失败次数过多，请 ${分} 分钟后再试` };
    }
  }

  // 托管版：校验控制面账号，再把他带进自己的工作区
  if (multiTenant()) {
    const account = await verifyAccount(email, password);
    if (!account) {
      keys.forEach(([k, 上限]) => 记一次失败(k, Date.now(), 上限));
      // 不区分「账号不存在」和「密码错」：区分开就成了查号接口
      return { ok: false, error: "账号或密码不对" };
    }
    const list = await accessibleWorkspacesFor(account.id);
    /**
     * 密码对但一个工作区都没有。2026-09-16 起这是**常态而不是异常**：
     * 注册只开账号，账号是给桌面端用的（桌面端本地模式必须先登录云端账号，
     * 而注册只有网页这一条路）。网页版这边只有一个共享工作区、一套固定账号密码，
     * 由我们发给要试用的团队。
     *
     * 所以这句话要能指路：他的账号是好的，只是这扇门不是为他开的。
     * 别让他去「重新注册」——同一个邮箱注册不了第二次。
     */
    if (list.length === 0) {
      return { ok: false, error: "这个账号用于桌面端。请下载桌面端，用这个账号登录使用。" };
    }
    keys.forEach(([k]) => 清除限流(k));
    // 先建立有效成员会话；多个可用工作区时在进入业务界面前选择。
    await createSession(account.id, list[0].id);
    return { ok: true, ...(list.length > 1 ? { 选工作区: true } : {}) };
  }

  const user = await prisma.user.findUnique({ where: { email: 账号 } });
  // 企业版接了飞书登录（11-03）：密码只给系统管理员兜底，登不进一律同一句（lib/enterprise/password-login.ts）
  const 只给管理员 = (await 服务端零散口.飞书登录凭据()) !== null;

  if (!user || !user.active || 是历史创建人账号(user.email)) {
    keys.forEach(([k, 上限]) => 记一次失败(k, Date.now(), 上限));
    return { ok: false, error: 只给管理员 ? 密码登录拒绝话 : "账号不存在或已停用" };
  }

  const valid = await 核对密码串(password, user.password);
  if (!valid) {
    keys.forEach(([k, 上限]) => 记一次失败(k, Date.now(), 上限));
    return { ok: false, error: 只给管理员 ? 密码登录拒绝话 : "密码错误" };
  }
  if (只给管理员 && !(await 能用密码登录(user))) {
    keys.forEach(([k, 上限]) => 记一次失败(k, Date.now(), 上限));
    return { ok: false, error: 密码登录拒绝话 };
  }
  // 只有发货待办一页的岗位账号，财务包没装时没地方可去：说清，不让登进去又被退出来（T-1704）
  if (包没装("财务") && (await 是岗位账号(user.id))) return { ok: false, error: "这个账号只能用发货待办，这个版本没有开通" };
  // 老的 bcrypt 串趁这次对上换成 scrypt；只认库里还是这一串时才换，别盖掉同一刻刚改的新密码
  if (要升级(user.password)) {
    await prisma.user.updateMany({ where: { id: user.id, password: user.password }, data: { password: await 哈希密码(password) } });
  }

  keys.forEach(([k]) => 清除限流(k));
  await createSession(user.id);
  return { ok: true };
}
