/**
 * 话术库（6.3 组织内教练·话术库，12-11）的数据读写。判权限在 script-perm.ts（这里只管校验数据 + 读写库），开关在 新功能开着(能力表.话术库)。
 * 录音加精（下一段）只需要往 EntScript 里写 sourceKind = "录音" + sourceRecordingId，这里的 新建话术 留了 来源 参数当接口。
 * 场景字典：默认四项首次读取时补进（库里一行都没有才补，一个事务）；只停用不真删，停用后话术并入「未分类」。
 */
import type { Prisma } from "@/generated/prisma";
import { 包库带原始 } from "@/lib/pack-db";
import { 读人员 } from "@/lib/pack-read";
import { 分段查 } from "@/lib/sql-chunk";
import { 系统写 } from "@/lib/team-scope";
import { 视图中跳过 } from "@/lib/enterprise/view-as";

const prisma = 包库带原始("教练");

export const 默认场景们: readonly string[] = ["首次联系", "价格异议", "催回复", "复购"];
export const 标题上限 = 40;
export const 正文上限 = 2000;
export const 场景名上限 = 12;
export const 列表上限 = 500;

export type 话术来源 = "手写" | "录音";
export const 业务线们 = ["内贸", "外贸", "通用"] as const;
const 业务线对 = (v: string | null | undefined): v is string => !!v && (业务线们 as readonly string[]).includes(v);
const 业务线错 = "请选业务线（内贸 / 外贸 / 通用）";
export type 场景行 = { id: string; name: string; preset: boolean; sortOrder: number; 在用: boolean };
export type 话术行 = {
  id: string; title: string; body: string; sceneId: string | null; bizLine: string | null; 场景名: string; 来源: 话术来源;
  createdById: string; 创建人: string; updatedAt: string;
  /** 来源录音的附件 id（来源 = 录音时有；能不能听由页面按附件可见判定） */
  来源录音: string | null;
};
type 结果<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/** 默认四项的固定 id：补种靠主键唯一，多进程 / 双标签同时补也只成一份（后到的撞主键，吞掉） */
const 默认场景id = (i: number) => `preset-scene-${i}`;

/**
 * 库里一个场景都没有时补默认四项（幂等：有任何一行就不动；管理员只能停用不能真删，所以停光了、改过名也不会被补回）。
 * 四条放在一个事务里：要么四条都进、要么都不进（中途断了回滚，下次打开补齐）；补种用固定主键，并发时后到的撞主键 = 别人已补，吞掉。
 * 老库里已有的重复预置场景不再自动合并（c2 是空表、固定主键已防重复；合并会误删管理员停用的场景）。
 */
export async function 确保默认场景(): Promise<void> {
  if ((await prisma.entScriptScene.count()) > 0) return;
  try {
    await prisma.$transaction(async (tx) => {
      if ((await tx.entScriptScene.count()) > 0) return; // 别人刚补完
      for (let i = 0; i < 默认场景们.length; i++) {
        await tx.entScriptScene.create({ data: { id: 默认场景id(i), name: 默认场景们[i], sortOrder: i, preset: true } });
      }
    });
  } catch (e) {
    if ((e as { code?: string })?.code !== "P2002") throw e; // 别的进程先补了
  }
}

/** 切换视图（只读预览）时表还是空的：不落库，内存里给默认四项（同 dict.ts 企业字典） */
function 内存默认场景(): 场景行[] {
  return 默认场景们.map((name, i) => ({ id: 默认场景id(i), name, preset: true, sortOrder: i, 在用: true }));
}

export async function 读场景(含停用 = false): Promise<场景行[]> {
  // 切换视图期间一笔不写（连系统写也拦）：表空就在内存里给默认四项；其余情况补种是系统顺手写，只读管理员 / 教练打开页面也得补得上
  if (await 视图中跳过()) {
    if ((await prisma.entScriptScene.count()) === 0) return 内存默认场景();
  } else {
    await 系统写(确保默认场景);
  }
  const rows = await prisma.entScriptScene.findMany({ where: 含停用 ? {} : { disabledAt: null }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
  return rows.map((r) => ({ id: r.id, name: r.name, preset: r.preset, sortOrder: r.sortOrder, 在用: !r.disabledAt }));
}

export type 查询条件 = { q?: string; sceneId?: string | "未分类" | null };

/** 列表：搜标题 / 正文（不分大小写的包含），按场景筛（"未分类" = 没挂场景或场景已停用），最近更新在前，最多 列表上限 条 */
export async function 查话术(c: 查询条件): Promise<话术行[]> {
  const 场景们 = await 读场景(true);
  const 在用ids = 场景们.filter((s) => s.在用).map((s) => s.id);
  const and: object[] = [{ deletedAt: null }];
  const q = (c.q ?? "").trim();
  if (q) and.push({ OR: [{ title: { contains: q } }, { body: { contains: q } }] });
  const 未分类 = c.sceneId === "未分类";
  if (c.sceneId && !未分类) and.push({ sceneId: c.sceneId });
  // 未分类 = 没挂场景或场景已停用：在内存里判（场景表很小，不用 notIn 大数组）
  const 在用 = new Set(在用ids);
  const 全 = await prisma.entScript.findMany({ where: { AND: and }, orderBy: { updatedAt: "desc" }, ...(未分类 ? {} : { take: 列表上限 }) });
  const rows = (未分类 ? 全.filter((r) => !r.sceneId || !在用.has(r.sceneId)) : 全).slice(0, 列表上限);
  const users = await 分段查([...new Set(rows.map((r) => r.createdById))], (段) => 读人员("教练").user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }));
  const 名 = new Map(users.map((u) => [u.id, u.name]));
  const 场景名 = new Map(场景们.filter((s) => s.在用).map((s) => [s.id, s.name]));
  return rows.map((r) => ({
    id: r.id, title: r.title, body: r.body, sceneId: r.sceneId && 场景名.has(r.sceneId) ? r.sceneId : null, bizLine: r.bizLine,
    场景名: (r.sceneId && 场景名.get(r.sceneId)) || "未分类", 来源: r.sourceKind === "录音" ? "录音" : "手写",
    createdById: r.createdById, 创建人: 名.get(r.createdById) ?? "—", updatedAt: r.updatedAt.toISOString(),
    来源录音: r.sourceKind === "录音" ? r.sourceRecordingId : null,
  }));
}

function 校验话术(标题: string, 正文: string): string | null {
  if (!标题.trim()) return "请填标题";
  if (标题.trim().length > 标题上限) return `标题最多 ${标题上限} 字`;
  if (!正文.trim()) return "请填话术正文";
  if (正文.length > 正文上限) return `正文最多 ${正文上限} 字`;
  return null;
}

type 库 = Pick<Prisma.TransactionClient, "entScript" | "entScriptScene">;

async function 场景可用(sceneId: string | null, db: 库 = prisma): Promise<boolean> {
  if (!sceneId) return true;
  const s = await db.entScriptScene.findUnique({ where: { id: sceneId } });
  return !!s && !s.disabledAt;
}

export async function 新建话术(
  人: string, 入: { title: string; body: string; sceneId: string | null; bizLine?: string | null; 来源?: { kind: 话术来源; recordingId?: string } }, db: 库 = prisma,
): Promise<结果<{ id: string }>> {
  const 错 = 校验话术(入.title, 入.body);
  if (错) return { ok: false, error: 错 };
  if (!业务线对(入.bizLine)) return { ok: false, error: 业务线错 };
  if (!(await 场景可用(入.sceneId, db))) return { ok: false, error: "这个场景不存在或已停用" };
  const r = await db.entScript.create({
    data: {
      title: 入.title.trim(), body: 入.body.trim(), sceneId: 入.sceneId, createdById: 人, bizLine: 入.bizLine,
      sourceKind: 入.来源?.kind ?? "手写", sourceRecordingId: 入.来源?.recordingId ?? null,
    },
  });
  return { ok: true, id: r.id };
}

export async function 读一条(id: string) {
  return prisma.entScript.findFirst({ where: { id, deletedAt: null } });
}

export async function 改话术(id: string, 入: { title: string; body: string; sceneId: string | null; bizLine?: string | null }): Promise<结果> {
  const 错 = 校验话术(入.title, 入.body);
  if (错) return { ok: false, error: 错 };
  if (!业务线对(入.bizLine)) return { ok: false, error: 业务线错 };
  if (!(await 场景可用(入.sceneId))) return { ok: false, error: "这个场景不存在或已停用" };
  await prisma.entScript.update({ where: { id }, data: { title: 入.title.trim(), body: 入.body.trim(), sceneId: 入.sceneId, bizLine: 入.bizLine } });
  return { ok: true };
}

/** 删 = 软删（deletedAt），来源录音链接不动 */
export async function 删话术(id: string, 现在: Date): Promise<void> {
  await prisma.entScript.update({ where: { id }, data: { deletedAt: 现在 } });
}

function 校验场景名(名: string): string | null {
  if (!名.trim()) return "请填场景名";
  if (名.trim().length > 场景名上限) return `场景名最多 ${场景名上限} 字`;
  return null;
}

export async function 新增场景(人: string, 名: string): Promise<结果<{ id: string }>> {
  const 错 = 校验场景名(名);
  if (错) return { ok: false, error: 错 };
  const 现有 = await 读场景(true);
  if (现有.some((s) => s.在用 && s.name === 名.trim())) return { ok: false, error: "已有同名场景" };
  const 末 = 现有.reduce((m, s) => Math.max(m, s.sortOrder), -1);
  const r = await prisma.entScriptScene.create({ data: { name: 名.trim(), sortOrder: 末 + 1, createdById: 人 } });
  return { ok: true, id: r.id };
}

export async function 改场景名(id: string, 名: string): Promise<结果> {
  const 错 = 校验场景名(名);
  if (错) return { ok: false, error: 错 };
  const 现有 = await 读场景(true);
  const 它 = 现有.find((s) => s.id === id);
  if (!它) return { ok: false, error: "没有这个场景" };
  // 重名把停用的也算（停用的场景改名后会让两个同名场景并存，启用 / 归类时分不清）
  const 同名 = 现有.filter((s) => s.id !== id && s.name === 名.trim());
  if (同名.some((s) => s.在用)) return { ok: false, error: "已有同名场景" };
  if (同名.length) return { ok: false, error: "已有一个停用的同名场景" };
  await prisma.entScriptScene.update({ where: { id }, data: { name: 名.trim() } });
  return { ok: true };
}

/** 停用：起始四项也可停用（只留不能删）；停用后话术在列表里归「未分类」 */
export async function 停用场景(id: string, 现在: Date): Promise<结果> {
  const 它 = (await 读场景(true)).find((s) => s.id === id);
  if (!它) return { ok: false, error: "没有这个场景" };
  await prisma.entScriptScene.update({ where: { id }, data: { disabledAt: 现在 } });
  return { ok: true };
}
