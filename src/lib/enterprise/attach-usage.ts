/**
 * 附件占比（二阶段 5.2，总控 12-08 定按 C 方案）：设置 → 附件占比，只读统计页，只给系统管理员。
 * 按部门 / 人 / 文件类型汇总附件的体积和件数。附件表没有来源字段、授权文件没有额度字段，
 * 所以「无感 vs 手工占比」和「存储额度预警」本单不做，页面不显示（留口子，待补）。
 * 门：新功能开着("attach-usage")（显式 true 才开）→ 企业版（权限组织() 判空）→ 系统管理员；只读查询，不写库；没有任何入参，权限挡先于一切。
 */
import type { PrismaClient } from "@/generated/prisma";
import { 新功能开着 } from "@/lib/capability";
import { 分段查 } from "@/lib/sql-chunk";
import { 权限组织 } from "@/lib/biz-core/org";
import { 是系统管理员 } from "@/lib/biz-core/permissions";
import type { 组织 } from "@/lib/project-core/org-core";

/** 已登记能力表（T-0810），按授权模式还要授权文件含它 */
export const 附件占比键 = "attach-usage";
export const 只有系统管理员能看附件占比 = "只有系统管理员能看附件占比";
export const 附件占比没开 = "附件占比没有开启";
export const 文件类型们 = ["图片", "音频", "视频", "PDF", "文档", "其他"] as const;
export type 文件类型 = (typeof 文件类型们)[number];

export type 占比分组 = { key: string; 名: string; 件数: number; 字节: number };
export type 附件占比结果 = {
  总件数: number;
  总字节: number;
  按部门: 占比分组[];
  按人: (占比分组 & { 部门: string })[];
  按类型: 占比分组[];
};
type 结果 = { ok: true; 数据: 附件占比结果 } | { ok: false; error: string };
/** groupBy 出来的一行：谁传的 × mime */
export type 原始行 = { userId: string | null; mime: string; 件数: number; 字节: number };

export const 无部门名 = "未分部门";
export const 未知人名 = "未知（无上传人）";

export function 文件类型of(mime: string): 文件类型 {
  const m = (mime || "").toLowerCase();
  if (m.startsWith("image/")) return "图片";
  if (m.startsWith("audio/")) return "音频";
  if (m.startsWith("video/")) return "视频";
  if (m === "application/pdf") return "PDF";
  if (m.startsWith("text/") || m.includes("word") || m.includes("excel") || m.includes("spreadsheet") || m.includes("powerpoint") || m.includes("presentation") || m.includes("officedocument") || m.includes("msword") || m.includes("ms-excel")) return "文档";
  return "其他";
}

const 排 = (a: 占比分组, b: 占比分组) => b.字节 - a.字节 || b.件数 - a.件数 || a.名.localeCompare(b.名, "zh");

/** 纯函数：把 groupBy 行汇总成三张表（体积大的在前） */
export function 汇总附件占比(行们: readonly 原始行[], 人名: ReadonlyMap<string, string>, 人部门: ReadonlyMap<string, string>): 附件占比结果 {
  const 部门 = new Map<string, 占比分组>();
  const 人 = new Map<string, 占比分组 & { 部门: string }>();
  const 类型 = new Map<string, 占比分组>();
  let 总件数 = 0;
  let 总字节 = 0;
  const 加 = <T extends 占比分组>(m: Map<string, T>, key: string, n: number, b: number, 新: () => T) => {
    const 行 = m.get(key) ?? 新();
    行.件数 += n;
    行.字节 += b;
    m.set(key, 行);
  };
  for (const r of 行们) {
    const n = Number(r.件数) || 0;
    const b = Number(r.字节) || 0;
    总件数 += n;
    总字节 += b;
    const 部 = r.userId ? (人部门.get(r.userId) ?? 无部门名) : 无部门名;
    const 名 = r.userId ? (人名.get(r.userId) ?? 未知人名) : 未知人名;
    加(部门, 部, n, b, () => ({ key: 部, 名: 部, 件数: 0, 字节: 0 }));
    const 人key = r.userId ?? "";
    加(人, 人key, n, b, () => ({ key: 人key, 名, 件数: 0, 字节: 0, 部门: 部 }));
    const 类 = 文件类型of(r.mime);
    加(类型, 类, n, b, () => ({ key: 类, 名: 类, 件数: 0, 字节: 0 }));
  }
  return { 总件数, 总字节, 按部门: [...部门.values()].sort(排), 按人: [...人.values()].sort(排), 按类型: [...类型.values()].sort(排) };
}

type 库 = Pick<PrismaClient, "$queryRawUnsafe" | "user">;

/** 设置页入口（SettingsBody）和动作共用的一处条件 */
export async function 能看附件占比(me: { id: string; role?: string | null }, org?: 组织 | null): Promise<boolean> {
  if (!新功能开着(附件占比键)) return false;
  const o = org === undefined ? await 权限组织() : org; // 非企业版 = null
  return !!o && 是系统管理员(me, o);
}

export async function 读附件占比(db: 库, me: { id: string; role?: string | null }): Promise<结果> {
  if (!新功能开着(附件占比键)) return { ok: false, error: 附件占比没开 };
  const org = await 权限组织(); // 非企业版 = null
  if (!org) return { ok: false, error: "只有企业版有附件占比" };
  if (!是系统管理员(me, org)) return { ok: false, error: 只有系统管理员能看附件占比 };
  // 含已删记录上的附件（附件表按行统计，不看挂在哪）。SUM / COUNT 在 SQLite 是 64 位，Prisma 回 bigint，逐组转 Number，单组超 2^31 不溢出
  const 组 = await db.$queryRawUnsafe<{ userId: string | null; mime: string; n: number | bigint; s: number | bigint | null }[]>(
    'SELECT "userId" AS userId, "mime" AS mime, COUNT(*) AS n, SUM("size") AS s FROM "Attachment" GROUP BY "userId", "mime"',
  );
  const 行们: 原始行[] = 组.map((g) => ({ userId: g.userId, mime: g.mime, 件数: Number(g.n), 字节: Number(g.s ?? 0) }));
  const ids = [...new Set(行们.map((r) => r.userId).filter((x): x is string => !!x))];
  const 人们 = ids.length ? await 分段查(ids, (段) => db.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } })) : [];
  const 人名 = new Map(人们.map((u) => [u.id, u.name]));
  const 人部门 = new Map<string, string>();
  for (const id of ids) {
    const d = org.成员.get(id)?.deptId;
    const 名 = d ? org.部门.get(d)?.name : null;
    if (名) 人部门.set(id, 名);
  }
  return { ok: true, 数据: 汇总附件占比(行们, 人名, 人部门) };
}
