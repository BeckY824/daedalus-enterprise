/**
 * 公海操作按业务线（P-公海-07，X-34；E-494 起改认 E-500 判线链条）：公海分配、撤销分配、标无效、恢复有效时，销管、条线总管理只能动本业务线的客户和项目；系统管理员不限。
 * 放公海不在这条里（P-公海-02）。
 *
 * 和看、领同一把尺（pool-line.ts 公海线of：项目地址 → 客户地址 → 首次负责人 → 现负责人 → 管理设线 → 判不出）。不再看业务线标签（bizLine）、不再按放进公海的历史负责人猜：
 *   本线的才能动；别线的不能动；判不出的只有系统管理员能动（设线之后才进对应线）；没设业务线的非系统管理员没有公海权限，什么都不能动。
 * 限的是动哪条线的客户、项目，接手人不限线（P-转-08，permissions.ts 公海分不给话）。
 *
 * 批量里混了别线 / 判不出的：整批不做，回一句点名哪几个，不悄悄跳过。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "../prisma";
import type { 谁 } from "./permissions";
import type { 组织 } from "./org-core";
import type { 业务线 } from "@/lib/sync/dept-policy";
import { 公海看领范围, 公海客户线们, 公海项目线们, 公海判不出的, 公海线待处理报错, 行可领, 未定线 } from "./pool-line";
import { 看全部 } from "@/lib/team-scope";
import { 没设线看公海话 } from "./pool-line-text";

import { 客户显名, 显名列 } from "./customer-title";
type 库 = Prisma.TransactionClient | typeof prisma;

/** 不能动的：别线的、判不出的（未定 = true）、没公海权限的人动的一切 */
export type 别线的 = { 客户: { id: string; name: string; 未定?: boolean }[]; 项目: { id: string; name: string; 未定?: boolean }[] };

/**
 * 这批客户、项目里哪些是操作人不能动的。系统管理员（和不是企业版）回两个空数组。
 * 包 看全部：公海里的客户、项目对原负责人回避，范围限定着会查漏，漏了就等于放行
 */
export async function 公海别线的(
  db: 库, me: 谁, org: 组织 | null, ids: { 客户?: readonly string[]; 项目?: readonly string[] },
): Promise<别线的> {
  const 客户ids = [...new Set(ids.客户 ?? [])];
  const 项目ids = [...new Set(ids.项目 ?? [])];
  const 范 = 公海看领范围(me, org);
  if (范.放行 || (!范.无权 && !范.限) || (!客户ids.length && !项目ids.length)) return { 客户: [], 项目: [] };
  return 看全部(async () => {
    const [客户表, 项目表] = await Promise.all([
      客户ids.length ? 公海客户线们(db, 客户ids, true) : new Map<string, string>(),
      项目ids.length ? 公海项目线们(db, 项目ids) : new Map<string, string>(),
    ]);
    // 没有权限：判得出判不出都不能动；有权限：本线之外（含判不出）不能动。查不到线的（已删）不算
    const 不能 = (l: string | undefined) => l !== undefined && (范.无权 || !行可领(范, l as never));
    const 别客户 = 客户ids.filter((id) => 不能(客户表.get(id)));
    const 别项目 = 项目ids.filter((id) => 不能(项目表.get(id)));
    const [客户行, 项目行] = await Promise.all([
      别客户.length ? db.customer.findMany({ where: { id: { in: 别客户 } }, select: { ...显名列 } }) : [],
      别项目.length ? db.project.findMany({ where: { id: { in: 别项目 } }, select: { id: true, name: true } }) : [],
    ]);
    return {
      客户: 客户行.map((c) => ({ id: c.id, name: 客户显名(c), ...(客户表.get(c.id) === 未定线 ? { 未定: true } : {}) })),
      项目: 项目行.map((p) => ({ id: p.id, name: p.name, ...(项目表.get(p.id) === 未定线 ? { 未定: true } : {}) })),
    };
  });
}

/** 整批拦下时的话：点名前 5 个，多的说个数；有判不出的另说一句请系统管理员设线 */
export function 别线话(别: 别线的, 线: 业务线 | null, 动作: string): string | null {
  const 全 = [...别.客户.map((x) => ({ ...x, n: `「${x.name}」` })), ...别.项目.map((x) => ({ ...x, n: `项目「${x.name}」` }))];
  if (!全.length) return null;
  const 点 = (a: typeof 全) => a.slice(0, 5).map((x) => x.n).join("、") + (a.length > 5 ? ` 等 ${a.length} 个` : "");
  const 未 = 全.filter((x) => x.未定);
  const 别的 = 全.filter((x) => !x.未定);
  const 句 = [
    ...(别的.length ? [`${点(别的)}不是${线 ? `${线}线` : "你这条业务线"}的，只能${动作}本业务线的客户和项目`] : []),
    ...(未.length ? [`${点(未)}还没判出内贸 / 外贸，先请系统管理员设线`] : []),
  ];
  return `${句.join("；")}，整批没有${动作}`;
}

/** 系统管理员分配时：这批公海客户、项目里有判不出内贸 / 外贸的，整批拦，话里点名并说先设线 */
async function 判不出不能分(db: 库, ids: { 客户?: readonly string[]; 项目?: readonly string[] }): Promise<string | null> {
  const 客户ids = [...new Set(ids.客户 ?? [])];
  const 项目ids = [...new Set(ids.项目 ?? [])];
  if (!客户ids.length && !项目ids.length) return null;
  return 看全部(async () => {
    const 公海项目ids = 项目ids.length ? (await db.project.findMany({ where: { id: { in: 项目ids }, pooledAt: { not: null } }, select: { id: true } })).map((p) => p.id) : [];
    const [客户表, 项目表] = await Promise.all([客户ids.length ? 公海客户线们(db, 客户ids) : new Map<string, string>(), 公海项目ids.length ? 公海项目线们(db, 公海项目ids) : new Map<string, string>()]);
    const 未客户 = 客户ids.filter((id) => 客户表.get(id) === 未定线);
    const 未项目 = 公海项目ids.filter((id) => 项目表.get(id) === 未定线);
    if (!未客户.length && !未项目.length) return null;
    const [客户行, 项目行] = await Promise.all([
      未客户.length ? db.customer.findMany({ where: { id: { in: 未客户.slice(0, 5) } }, select: { ...显名列 } }) : [],
      未项目.length ? db.project.findMany({ where: { id: { in: 未项目.slice(0, 5) } }, select: { name: true } }) : [],
    ]);
    const 名 = [...客户行.map((c) => `「${客户显名(c)}」`), ...项目行.map((p) => `项目「${p.name}」`)];
    const 共 = 未客户.length + 未项目.length;
    return `${名.join("、")}${共 > 名.length ? ` 等 ${共} 个` : ""}还没判出内贸 / 外贸，先设业务线再分配，整批没有分配`;
  });
}

/** 一步到位：有不能动的回那句话，全能动（或不限线）回 null。没设业务线的人整批都不能动 */
export async function 公海按线拦(
  db: 库, me: 谁, org: 组织 | null, ids: { 客户?: readonly string[]; 项目?: readonly string[] }, 动作: string,
): Promise<string | null> {
  const 范 = 公海看领范围(me, org);
  if (范.放行) return null;
  // 系统管理员不限线，但判不出的行不能直接分给同事（E-500：设线之后才放进对应线）；只管分配，标无效 / 恢复 / 撤销分配照旧
  if (!范.无权 && !范.限) return 动作 === "分配" ? 判不出不能分(db, ids) : null;
  if (范.无权) return `你还没有设业务线，先请系统管理员给你设上业务线，才能${动作}公海的客户和项目`;
  return 别线话(await 公海别线的(db, me, org, ids), 范.限, 动作);
}

/**
 * 详情页（客户 / 项目）这行公海行对我是什么态（E-494 2b）：只读 = 别线的、判不出的（系统管理员除外，照常）；
 * 判不出 = 没人领得了（系统管理员看到醒目设线入口）；能设线 = 系统管理员（企业版按线开着）。不在公海的行不要调。
 */
export type 公海详情态 = {
  只读: boolean; 判不出: boolean; 能设线: boolean; 无权: boolean;
  /** 非系统管理员、有公海权限：能在这一行上点「线判错了」报错（E-505） */
  能报错?: boolean;
  /** 现在判成哪条线（内贸 / 外贸 / 未定线）；系统管理员改线时灰掉当前这条 */
  线?: string;
  /** 系统管理员看到：这一行上还没处理的报错（谁、理由） */
  待报错?: { by: string; reason: string } | null;
};
export { 没设线看公海话 };
export async function 公海详情态of(db: 库, me: 谁, org: 组织 | null, ids: { 客户?: readonly string[]; 项目?: readonly string[] }): Promise<公海详情态> {
  const 范 = 公海看领范围(me, org);
  if (范.放行) return { 只读: false, 判不出: false, 能设线: false, 无权: false };
  // 没设业务线的非系统管理员：按无权限处理，详情页不给只读整页（E-494 r2，E-500「没设业务线的人先不给公海权限」）
  if (范.无权) return { 只读: true, 判不出: false, 能设线: false, 无权: true };
  if (!范.限) {
    // 系统管理员：判不出的行设线，判得出的行改线（E-494 r3，poolLine 在判线链条最前面认）；带出还没处理的报错
    const 未 = await 公海判不出的(db, ids);
    const 判不出 = 未.客户.size + 未.项目.size > 0;
    const 线表 = new Map<string, string>([...(ids.客户?.length ? await 公海客户线们(db, [...ids.客户]) : []), ...(ids.项目?.length ? await 公海项目线们(db, [...ids.项目]) : [])]);
    const 报 = [...(await 公海线待处理报错(db, ids)).values()][0];
    return { 只读: false, 判不出, 能设线: true, 无权: false, 线: [...线表.values()][0], 待报错: 报 ? { by: 报.by, reason: 报.reason } : null };
  }
  const 别 = await 公海别线的(db, me, org, ids);
  const 全 = [...别.客户, ...别.项目];
  return { 只读: 全.length > 0, 判不出: 全.some((x) => x.未定), 能设线: false, 无权: false, 能报错: true };
}

/**
 * 写入口的服务端兜底（E-494 2b）：别线的、判不出的公海客户 / 项目，业务员从任何入口（改资料、记沟通、改阶段）都不让写，
 * 和详情页只读同一把尺（公海详情态of）。系统管理员照常（原有「在公海里先领取再改」另有挡，不在这里重复）。回 null = 不拦。
 */
export const 别线只读话 = "这是别的业务线（或还没判出业务线）的公海客户 / 项目，只能看，不能改；请联系系统管理员";
export async function 公海写入拦(db: 库, me: 谁, org: 组织 | null, ids: { 客户?: readonly string[]; 项目?: readonly string[] }): Promise<string | null> {
  if (!org) return null;
  const 态 = await 公海详情态of(db, me, org, ids);
  return 态.无权 ? 没设线看公海话 : 态.只读 ? 别线只读话 : null;
}
