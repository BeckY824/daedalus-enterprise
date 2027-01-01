/**
 * 停用账号名下客户没交接，到期前先催停用前的直属上级（T-1334 丙）。由 tri-state-notice.ts「交接挂起兜底」那一遍调，
 * 只收还没到期的人（到期的照旧推系统管理员）。只发通知：不转人、不改谁能看。
 *   - 两条各只发一次：第一条；过半期限（8 个工作日）还没人发起再催一次。上线时已过半的只收催的那条，不补第一条
 *   - 第一条：停用当时已经收到「等交接」通知（offboard-void.ts 停用待交接通知）的人不再发
 *   - 发给停用前的直属上级；没有、也停用了或办不了交接的给总管理（与停用当时那条同一套找人）
 */
import { 分段查 } from "@/lib/sql-chunk";
import { prisma } from "@/lib/prisma";
import { 工作日数 } from "@/lib/biz-core/tri-state";
import { 离职交接链接 } from "./offboard-notice-link";
import { 不能处理离职, 能办的总管理 } from "./offboard-void";
import { 列项, type 一轮, type 汇总种 } from "./digest-round";
import type { 组织 } from "@/lib/biz-core/org";

/** 交接期限 15 个工作日过半 */
export const 交接过半工作日 = 8;

const 催上级种: 汇总种 = {
  种: "停用交接催上级", 类名: "停用账号客户没交接", kind: "三态", 称: "三态通知",
  文: (条们) => ({ 标题: `${条们.length} 位停用同事名下客户没交接`, 正文: ["这几位同事的账号停用了，名下客户还没交接，请安排接手人：", ...列项(条们)].join("\n"), 链接: "/projects/handover" }),
};

/** 人们：停用账号 id → 挂起起点、还没交接的客户。返回发了几条 */
export async function 催停用前上级(轮: 一轮, org: 组织, 人们: readonly (readonly [string, { 起日: string; 数: number }])[], 今天: string): Promise<number> {
  if (!人们.length) return 0;
  const 名 = new Map((await 分段查(人们.map(([id]) => id), (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
  let n = 0;
  for (const [id, v] of 人们) {
    const 催 = 工作日数(v.起日, 今天) >= 交接过半工作日;
    const key = `tri-offboard-${催 ? "half" : "first"}:${id}`;
    // 按人只发一次：收件人后来换了（上级也停用了）也不重发
    if (await prisma.entNotice.findFirst({ where: { dedupeKey: key }, select: { id: true } })) continue;
    const 上 = org.离职上级?.get(id);
    let 收 = 上 && org.成员.has(上) && !不能处理离职({ id: 上 }, org) ? [上] : 能办的总管理(org);
    if (!催) {
      const 已知道 = new Set((await 分段查(收, (段) => prisma.entNotice.findMany({ where: { userId: { in: 段 }, dedupeKey: { startsWith: `停用待交接:${id}:` } }, select: { userId: true } }))).map((x) => x.userId));
      收 = 收.filter((u) => !已知道.has(u));
    }
    if (!收.length) continue;
    const 谁 = 名.get(id) ?? "（已停用）";
    await 轮.记(收, 催上级种, `${谁} 名下 ${v.数} 位客户`, {
      kind: "三态", title: 催 ? `再催一次：${谁} 名下客户还没交接` : `${谁} 的账号停用了，客户没交接`,
      body: `${谁}的账号停用了，名下还有 ${v.数} 位客户没交接，请安排接手人`,
      link: 离职交接链接(id), key,
    });
    n++;
  }
  return n;
}
