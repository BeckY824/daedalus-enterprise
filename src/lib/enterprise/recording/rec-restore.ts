/**
 * 企业版录音点评 · 把系统收着的没发出录音放回去（T-0889）：撤销进公海、回收站恢复、重新启用成员时调。
 * 放回的条件：收起不到 1 天（停用清理时不限；改回来以后从那一刻起再算 1 天，T-1150）、文件还在、项目不在回收站也不在公海、录音人在职；不满足的不动（到点照删），回一句原因给操作的人。
 * 超时回收后领回项目不走这里（照现口径不还原）
 * 一条写库出错不停整批：记下来，清理每轮再试；记着的再次撤销 / 恢复 / 启用时不按 1 天判过期、记号留着（T-1201）
 * 放回时旧的到期提醒一起收掉（同一事务）：员工重新收到一次提醒、再留满一天才删
 */
import fs from "node:fs";
import type { Prisma } from "@/generated/prisma";
import { prisma, defaultClient } from "@/lib/prisma";
import { 主题写 } from "@/lib/team-scope";
import { recordAudit, type Actor } from "@/lib/audit";
import { 放弃留存毫秒, 自动删头, 自动删话, 草稿保留天 } from "./rec";
import { 录音目录, 删录音文件 } from "./rec-store";
import { 停用状态 } from "./rec-keep-old";
import { 收掉到期提醒 } from "./rec-notice"; import { 页面停用清理 } from "./rec-keep-old";
import { 搬归属 } from "@/lib/packs-paused";

/** 要放回的项目，连同收起它名下录音的那一下的时刻：撤销进公海 = 进公海的时刻，回收站恢复 = 删除时刻 */
export type 收起批 = { id: string; 收于: Date };
type 范围型 = { 项目们: () => Promise<收起批[]> } | { 停用人: string };

/**
 * 项目们：撤销进公海、回收站恢复的那几个，只放回这一下收起的（别的一次收起的不跟着回来：超时回收的，领走后照口径不还原）。
 * 停用人：重新启用的人（只放回因停用收起的，项目进公海收起的不跟着回来）。
 * 调用方的撤销 / 恢复已经提交了：这里出错只记一条错、照实回一句，不往外抛
 */
export async function 还原收着的录音(范围: 范围型, 现在 = Date.now()): Promise<{ 录音话?: string }> {
  try {
    return await 放回(范围, 现在);
  } catch (e) {
    console.error(`[录音放回] 出错：${e instanceof Error ? e.message.slice(0, 200) : e}`);
    return { 录音话: "录音放回时出错，收起的录音可能没放回来" };
  }
}

const 找 = (where: Prisma.EntCoachRecordingWhereInput) => defaultClient.entCoachRecording.findMany({
  where: { heldStatus: { not: null }, audioPurgedAt: null, ...where },
  select: { id: true, projectId: true, authorId: true, status: true, chunks: true, createdAt: true, deletedAt: true, heldStatus: true, heldError: true },
});
type 收着行 = Awaited<ReturnType<typeof 找>>[number];

/**
 * 欠着放回的记号（Setting，不加库字段）：动手放之前先记（值 = 记的时刻），放回成功在同一事务里销掉。
 * 出错、进程中途重启都留着，清理每轮照它再试（补放回收着的）
 */
const 欠放键 = "enterprise.coachRec.restore:";
const 报错 = (id: string, e: unknown) => console.error(`[录音放回] ${id} 出错：${e instanceof Error ? e.message.slice(0, 200) : e}`);
async function 记欠(id: string, 现在: number): Promise<boolean> {
  try {
    await defaultClient.setting.upsert({ where: { key: 欠放键 + id }, update: {}, create: { key: 欠放键 + id, value: String(现在) } });
    return true;
  } catch (e) {
    报错(id, e);
    return false;
  }
}
const 销欠 = (id: string) => defaultClient.setting.deleteMany({ where: { key: 欠放键 + id } }).catch((e) => 报错(id, e));

/** 放一条：true = 放回了；false = 两次都没改上；字串 = 不满足放回条件的原因。写库出错照抛 */
async function 放一条(初: 收着行, 现在: number, 过期: (删于: Date) => boolean): Promise<boolean | string> {
  // 改之前又变了的（拼合刚写完结果）重读再放一次
  for (let r: 收着行 | undefined = 初, 次 = 0; r && 次 < 2; 次++) {
    const p = await defaultClient.project.findUnique({ where: { id: r.projectId }, select: { deletedAt: true, pooledAt: true } });
    const 人 = await defaultClient.user.findUnique({ where: { id: r.authorId }, select: { active: true } });
    // 上传中一片都还没收到的，本来就没有目录
    const 文件在 = (r.heldStatus === "上传中" && !r.chunks) || fs.existsSync(录音目录(r));
    const 因 = !r.deletedAt || 过期(r.deletedAt) ? "收起超过 1 天"
      : !文件在 ? "录音文件已经不在"
      : !p || p.deletedAt ? "项目在回收站里"
      : p.pooledAt ? "项目在公海里"
      : !人?.active ? "录音的人账号已停用"
      : null;
    if (因) return 因;
    const 这: 收着行 = r;
    const { id, status, heldStatus, heldError } = 这;
    const 改到 = await 搬归属(() => 主题写(() => prisma.$transaction(async (tx) => {
      const 改 = await tx.entCoachRecording.updateMany({
        where: { id, status, heldStatus, audioPurgedAt: null },
        data: { status: heldStatus!, error: heldError, deletedAt: null, heldStatus: null, heldError: null },
      });
      if (改.count) {
        await 收掉到期提醒(tx, 这);
        await tx.setting.deleteMany({ where: { key: 欠放键 + id } });
      }
      return 改.count;
    })));
    if (改到) return true;
    r = (await 找({ id }))[0];
  }
  return false;
}

async function 放回(范围: 范围型, 现在: number): Promise<{ 录音话?: string }> {
  const 项目们 = "项目们" in 范围 ? await 范围.项目们() : null;
  if (项目们 && !项目们.length) return {};
  const 们: 收着行[] = [];
  if (项目们) for (const x of 项目们) 们.push(...(await 找({ projectId: x.id, deletedAt: x.收于 })));
  else 们.push(...(await 找({ authorId: (范围 as { 停用人: string }).停用人, error: `${自动删头}${自动删话.停用}` })));
  // 读停用设置出错：不按时限卡（多放回一条不丢东西），不停整批
  const { 留旧, 改回 } = await 停用状态(现在).catch((e) => (报错("停用设置", e), { 留旧: true, 改回: 0 }));
  const 过期 = (删于: Date) => !留旧 && 现在 - Math.max(删于.getTime(), 改回) >= 放弃留存毫秒;
  // 之前放回出错、还记着的（停用又启用又走到这里）：答应过留 7 天，不按 1 天判过期，记号留给 补放回收着的 收尾。读记号出错按都记着算
  const 欠过 = await defaultClient.setting.findMany({ where: { key: { startsWith: 欠放键 } }, select: { key: true } })
    .then((xs) => new Set(xs.map((x) => x.key.slice(欠放键.length))), (e) => (报错("放回记号", e), null));
  const 记着 = (id: string) => !欠过 || 欠过.has(id);
  // 先把这一批该放的都记上，再一条条放：中途断了，剩下的清理接着放
  for (const r of 们) if (r.deletedAt && !过期(r.deletedAt)) await 记欠(r.id, 现在);
  const 没回: string[] = [];
  let 出错 = 0, 没记上 = 0;
  for (const r of 们) {
    // 一条出错再试一次，还不行记下、接着放下一条
    for (let 次 = 0; 次 < 2; 次++) {
      try {
        const 果 = await 放一条(r, 现在, 记着(r.id) ? () => false : 过期);
        if (typeof 果 === "string") {
          没回.push(果);
          if (!记着(r.id)) await 销欠(r.id);
        }
        break;
      } catch (e) {
        报错(r.id, e);
        if (次 === 0) continue;
        出错 += 1;
        if (!(await 记欠(r.id, 现在))) 没记上 += 1;
      }
    }
  }
  const 话 = [
    没回.length ? `有 ${没回.length} 条没发出的录音没放回来（${[...new Set(没回)].join("、")}）` : "",
    出错 > 没记上 ? `有 ${出错 - 没记上} 条录音因系统出错这次没放回来，录音还留着，系统每小时自动再试（最多 ${草稿保留天} 天）；一直没回来请联系系统管理员` : "",
    没记上 ? `有 ${没记上} 条录音没放回来，也没记上自动再试，${(await 页面停用清理()) ? "" : "1 天后会删，"}请马上联系系统管理员` : "",
  ].filter(Boolean).join("；");
  return 话 ? { 录音话: 话 } : {};
}

/**
 * 清理每轮调：上次没放成的再放一次（不再卡 1 天时限），返回还欠着、这一轮不许删的录音编号。
 * 欠了满 草稿保留天 还放不回来的销掉记号，照收起的录音删（删完照常通知录的人），不会永远留。读记号出错照抛
 */
export async function 补放回收着的(现在: number): Promise<Set<string>> {
  const 欠 = new Set<string>();
  for (const x of await defaultClient.setting.findMany({ where: { key: { startsWith: 欠放键 } } })) {
    const id = x.key.slice(欠放键.length);
    try {
      const [r] = await 找({ id });
      if (!r) {
        await 销欠(id);
        continue;
      }
      if ((await 放一条(r, 现在, () => false)) === true) continue;
    } catch (e) {
      报错(id, e);
    }
    if (现在 - Number(x.value) < 草稿保留天 * 24 * 60 * 60 * 1000) 欠.add(id);
    else await 销欠(id);
  }
  return 欠;
}

/**
 * 本人在旧页面上点「删掉」一条已经收着的（T-0889）：记下来，撤销 / 恢复 / 重新启用不再放回；文件当场删。
 * error 清掉：清理那一轮不再发「已自动删除」
 */
export async function 本人删收着的(r: { id: string; createdAt: Date }, me: Actor): Promise<void> {
  const 改 = await 主题写(() => prisma.entCoachRecording.updateMany({ where: { id: r.id, heldStatus: { not: null } }, data: { heldStatus: null, heldError: null, error: null } }));
  if (!改.count) return;
  await 删录音文件(r);
  await 主题写(() => prisma.entCoachRecording.updateMany({ where: { id: r.id, audioPurgedAt: null }, data: { audioPurgedAt: new Date() } }));
  await recordAudit({ user: me, action: "delete", entity: "EntCoachRecording", entityId: r.id, summary: "删掉录音" });
}
