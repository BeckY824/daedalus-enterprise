/**
 * 企业版沟通录音（T-0519）：复用录音点评的录、传、转写，录音行用途 = 沟通。这里放和点评不一样的三样：开关、谁能录、和沟通同一事务保存。
 * - 开关：Setting「enterprise.followRec.on」存 JSON true 才算开，默认关；和录音点评分开。
 * - 谁能录 = 能在这个项目记沟通的人（follow-needs-project.ts，不新增规则）；开始、传片、传完、提交各核一遍，保存由 记项目沟通 自己核。
 * - 保存后状态写「已发出」、followUpId 指向那条沟通：进公海、停用的删除名单都跳过已发出，不会误删。
 */
import { defaultClient } from "@/lib/prisma";
import { 主题写 } from "@/lib/team-scope";
import { getSetting } from "@/lib/settings";
import { 带钩写 } from "@/lib/check-then-write";
import { 能往项目记沟通, 核售后回访 } from "@/lib/biz-core/follow-needs-project";
import { 是交付 } from "@/lib/project-core/stage-dict";
import { 能力 } from "@/lib/capability";
import { 是录音编号 } from "@/lib/biz-core/rec-words";
import { 沟通录音开关键 } from "@/lib/follow-rec-list";
import type { 组织 } from "@/lib/project-core/org-core";
import type { 谁 } from "@/lib/biz-core/permissions";
import type { 沟通附件 } from "@/lib/biz-core/tri-state-quota";

export { 沟通录音开关键 };
export async function 沟通录音开着(): Promise<boolean> {
  return 能力("coach-recording") && (await getSetting<boolean>(沟通录音开关键)) === true;
}
export const 沟通录音没开放话 = "沟通录音还没开放";

/** 能不能在这个项目上录沟通：能 = null，不能 = 给人看的一句 */
export async function 不能录沟通话(me: 谁, projectId: string, org: 组织 | null): Promise<string | null> {
  const p = await defaultClient.project.findUnique({
    where: { id: projectId },
    select: { customerId: true, ownerId: true, pooledAt: true, awaitAssignAt: true, result: true, deletedAt: true, members: { where: { userId: me.id }, select: { inviteStatus: true } } },
  });
  if (!p) return "项目不在了，刷新看看";
  const 不能 = "你不能在这个项目上记沟通，录不了音";
  if (p.deletedAt || p.pooledAt) return 不能; // 不说进了公海还是被删了：看不到这个项目的人也会走到这里
  const 组员 = p.members[0]?.inviteStatus;
  if (是交付(p.result)) return 核售后回访(me, p, true, 组员);
  if (p.result) return 不能;
  return 能往项目记沟通(me, p, org, 组员) ? null : 不能;
}

export const 沟通录音变了话 = "这条录音刚变了（可能已经存过或删掉了），刷新看看";
class 录音没挂上 extends Error {}

/**
 * 记沟通带着录音一起存：写 = 记项目沟通 那一笔；它的事务提交之前，把这条录音改成已发出、记上沟通编号和保存时刻，
 * 没改到（不是本人的、不是沟通用途、别的项目、没整理好、已存过）就抛错，沟通一起回滚。没带录音（undefined / null）原样走
 */
export async function 带沟通录音<T extends { ok: boolean }>(me: 谁, projectId: string, 录音id: unknown, 写: () => Promise<T>, now: Date = new Date()): Promise<T | { ok: false; error: string }> {
  if (录音id === undefined || 录音id === null) return 写();
  if (!(await 沟通录音开着())) return { ok: false, error: 沟通录音没开放话 };
  if (!是录音编号(录音id)) return { ok: false, error: "找不到这条录音" };
  try {
    const 果 = await 带钩写({
      前: async () => null,
      后: async (tx, 结果) => {
        const r = 结果 as { ok?: boolean; followUpId?: string } | null;
        if (!r?.ok) return;
        if (!r.followUpId) throw new 录音没挂上();
        const 改 = await 主题写(() => tx.entCoachRecording.updateMany({
          where: { id: 录音id, authorId: me.id, projectId, purpose: "沟通", status: { in: ["待确认", "整理失败"] }, followUpId: null, deletedAt: null },
          data: { status: "已发出", followUpId: r.followUpId, endedAt: now },
        }));
        if (改.count !== 1) throw new 录音没挂上();
      },
    }, 写);
    // 写沟通那一刻录音还没挂上，短正文会先判成无效：挂上以后重判一次（同附件落库后）
    const 号 = 果.ok ? (果 as { followUpId?: string }).followUpId : undefined;
    if (号) await (await import("./follow-rec-saved")).沟通录音变后重判(号, false);
    return 果;
  } catch (e) {
    if (e instanceof 录音没挂上) return { ok: false, error: 沟通录音变了话 };
    throw e;
  }
}

/** 新记沟通判「无意义」时：带了录音编号的，录音这一格只认库里那行（本人、这个项目、沟通用途、没存过），前端说有不算 */
export async function 并待存录音(摘要: 沟通附件 | undefined, me: 谁, projectId: string, 录音id: unknown): Promise<沟通附件 | undefined> {
  if (录音id === undefined || 录音id === null) return 摘要;
  const { 录音通话: _前端说的, ...余 } = 摘要 ?? {};
  const 有 = 是录音编号(录音id) && (await 沟通录音开着()) && (await defaultClient.entCoachRecording.count({
    where: { id: 录音id, authorId: me.id, projectId, purpose: "沟通", status: { in: ["待确认", "整理失败"] }, followUpId: null, deletedAt: null },
  })) === 1;
  if (有) return { ...余, 录音通话: true };
  return Object.keys(余).length ? 余 : undefined;
}

/** 改已有沟通时：这条上挂着没删的沟通录音（声音到期删了也算），就当带着录音 */
export async function 并已存录音(摘要: 沟通附件 | undefined, followUpId: string | null | undefined): Promise<沟通附件 | undefined> {
  if (!followUpId || !(await defaultClient.entCoachRecording.count({ where: { followUpId, purpose: "沟通", deletedAt: null } }))) return 摘要;
  return { ...摘要, 录音通话: true };
}
