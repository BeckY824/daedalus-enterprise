/**
 * 录音点评 · 清理（11-22，录音点评 PR6，方案 PR6 一节）。转写钟（rec-jobs.ts 启动转写钟）每小时调一轮；只在跑后台任务的那个进程跑。
 * 第 1、2、3 步和点评的到期、兜底只管开着的用途（点评、沟通各有开关，T-0519；关着的原样放着，开回来接着清）；
 * 第 4 步删已标删的文件、清掉没存成的满 7 天的内容（清没存成的内容）、第 5 步已保存的沟通录音到期，两个开关都关着也照做。一轮依次：
 *   1. 没发出的草稿（上传中 / 待提交 / 待确认 / 整理失败）：放满 6 天提醒录的人一次（明天到期），满 7 天自动删；
 *      起点往后推了（补录、丢段、回到待提交）要重新提醒，这次到期没提醒过的不删，先提醒、满一天再删（T-0871）
 *      沟通录音的草稿开关关着也照提醒、照删（本人在「新建沟通」里看得见、删得掉）
 *      起算见 rec.ts 草稿起点（上传中看最后一次动，别的看进这个状态的时刻）；提醒记 remindedAt（裸 SQL，不顶 updatedAt）
 *   2. 没发出的（草稿 + 转写中 + 整理中）项目不在了（进了回收站、连客户删了）或在公海里：放弃、文件留 1 天（T-0889）
 *      （进公海时 pool-owner.ts 进公海关主题 在事务里已经先放弃了，这里兜底）
 *   3. 没发出的，录的人停用了：自动删（停用时 settings/actions.ts 已经当场删，这里兜底）
 *   4. 已放弃、文件还没删掉的（audioPurgedAt 空；heldStatus 非空的满 1 天才删）：删文件、记 audioPurgedAt；系统自动删的（error 带 自动删头）给录的人发通知、留痕（录的人停用了不发）
 *      接着把没存成、满 7 天、放不回来的转写文字、点评草稿、文件名一起清掉，行只留时刻和状态（T-0889；存成沟通、发出点评的一个字不动）
 *   5. 音频到期：发出的点评从录的那天算 180 天（没发出的不在这里，走第 1 步）；已保存的沟通录音从保存那刻算（天数是设置值，follow-rec-keep.ts）。删音频文件、记 audioPurgedAt，文字留着
 *   6. 兜底：已经拼好的录音还剩的片目录删掉；转写成了的只留规整件（删原始段）；录音根下没主的目录（库里没有、或音频已删）放满 1 天的删掉
 *   7. 这个月转写超过 200 小时：给系统管理员铃铛提醒一次（防密钥被刷）
 *   8. 沟通录音用到空间上限的 80%、磁盘剩不到 6.5GB：各给系统管理员铃铛提醒一次，回到线外再到线才再提醒（rec-storage.ts，沟通开关开着才查）
 * 停用清理（T-1150，判法和设置值在 rec-keep-old.ts）。停用时：
 *   第 1 步不提醒不删草稿；已发过的到期提醒收掉（删那条通知、remindedAt 清空），改回来以后下一轮重新提醒、满一天才删
 *   第 2、3 步照旧收起（只改状态、文件留着）；收起超过 1 天的也放得回来（撤销 / 恢复 / 重新启用）；第 4 步系统自动收起的不删文件，本人自己删的照删；清没存成的内容整段跳过
 *   第 6 步没发出的不删片目录和原始段，没主的目录一个不删
 *   已发出的点评、已保存的沟通录音照旧到期删
 *   改回 "0" 以后：收着的从改回来那时起重新留满 1 天
 * 放回时写库出错的收起录音（rec-restore.ts 记的记号）：每轮先补放，欠着的不删，满 草稿保留天 还放不回来的照删
 * 通知发了、remindedAt 没记上：正常开着时下一轮认出通知已在、从补记那一刻起满一天才删（只会比看到提醒晚）；停用 / 关着时照样收掉通知
 * 单条出错只记日志、接着下一条，不挡整轮。
 */
import fsp from "node:fs/promises";
import { prisma, defaultClient } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma";
import { 主题写 } from "@/lib/team-scope";
import { recordAudit } from "@/lib/audit";
import { businessDayjs } from "@/lib/business-clock";
import { 系统 } from "@/lib/project-core/timeout";
import { 开着的用途 } from "./rec-db";
import { 读沟通音频保留天, 到期沟通录音 } from "../follow-rec-keep";
import { 沟通空间提醒 } from "./rec-storage";
import { 用途条件, 草稿状态, 草稿保留天, 草稿起点, 草稿到期, 草稿该提醒, 草稿该删, 音频保留天, 自动删头, 自动删话, 放弃留存毫秒, 每月转写提醒秒 } from "./rec";
import { 录音根, 删录音文件, 只留规整件, 删剩下的片目录, 全部录音目录 } from "./rec-store";
import { 文件名打码 } from "@/lib/biz-core/notice-mask";
import { 停用状态 } from "./rec-keep-old";
import { 收掉到期提醒 } from "./rec-notice";
import { 补放回收着的 } from "./rec-restore";
import { 分片, 分段查 } from "@/lib/sql-chunk";
import { 录音草稿快到期通知, 录音自动删除通知, 录音转写超量通知 } from "../notice-sources";
import { 包停了 } from "@/lib/packs-off";

export const 清理间隔毫秒 = 60 * 60 * 1000;
/** 录音根下没主的目录放多久才删（刚开始的录音库里一定有行，这只是再保险一点） */
const 没主目录留毫秒 = 24 * 60 * 60 * 1000;
/** 一轮最多清几条没存成的内容，剩下的下一轮接着清 */
export const 清内容每批 = 500;
export { 保留旧录音键 } from "./rec-keep-old";
const 没发出 = ["上传中", "待提交", "待确认", "整理失败", "转写中", "整理中"];

export type 清理结果 = { 提醒: number; 到期: number; 项目没了: number; 停用: number; 删文件: number; 清内容: number; 音频到期: number; 兜底: number; 没主目录: number; 超量提醒: boolean };

type 行 = { id: string; purpose: string; projectId: string; authorId: string; status: string; fileName: string | null; endedAt: Date | null; updatedAt: Date; createdAt: Date; remindedAt: Date | null; audioPath: string | null; error: string | null; heldStatus: string | null; deletedAt: Date | null };
const 选 = { id: true, purpose: true, projectId: true, authorId: true, status: true, fileName: true, endedAt: true, updatedAt: true, createdAt: true, remindedAt: true, audioPath: true, error: true, heldStatus: true, deletedAt: true } as const;

const 记错 = (事: string, id: string, e: unknown) => console.warn(`[录音清理] ${id} ${事}出错：${e instanceof Error ? e.message.slice(0, 200) : e}`);

/** 系统放弃一条：还在原状态、没删的才改；回改到没有 */
async function 自动放弃(r: { id: string; status: string; error: string | null }, 话: string, 现在: Date, 没动过?: Date): Promise<boolean> {
  // 到期的不留（已经提醒过、放满了）；项目没了、停用的收着，撤销 / 恢复 / 重新启用能放回去（T-0889）
  const 收着 = 话 === 自动删话.到期 ? {} : { heldStatus: r.status, heldError: r.error };
  const 改 = await 主题写(() => prisma.entCoachRecording.updateMany({
    where: { id: r.id, status: r.status, deletedAt: null, ...(没动过 ? { updatedAt: 没动过 } : {}) },
    data: { status: "已放弃", deletedAt: 现在, error: `${自动删头}${话}`, ...收着 },
  }));
  return 改.count === 1;
}

/**
 * 没存成的满 7 天整条清掉（T-0889）：声音文件已经删了、放不回来的，把转写文字、点评草稿、文件名这些内容清空，行留着时刻和状态（留痕、通知链接、用量记账还按编号认它）。
 * 存成了沟通（followUpId）、发出了点评（topicId）的不动。条件写在改的那一句里：挑完到改之间存成了的照样不动。中间：测试用，插在挑和改之间
 */
export async function 清没存成的内容(现在: number, 中间?: () => Promise<void>): Promise<number> {
  const 条件 = {
    status: "已放弃", followUpId: null, topicId: null, heldStatus: null, audioPurgedAt: { not: null },
    createdAt: { lte: new Date(现在 - 草稿保留天 * 24 * 60 * 60 * 1000) },
    OR: [{ transcript: { not: null } }, { segments: { not: null } }, { draftTitle: { not: null } }, { draftBody: { not: null } }, { fileName: { not: null } }, { interrupts: { not: null } }, { asrTaskId: { not: null } }],
  };
  const 们 = await defaultClient.entCoachRecording.findMany({ where: 条件, select: { id: true }, take: 清内容每批 });
  if (!们.length) return 0;
  await 中间?.();
  let 数 = 0;
  for (const 段 of 分片(们.map((r) => r.id))) {
    数 += (await 主题写(() => prisma.entCoachRecording.updateMany({
      where: { id: { in: 段 }, ...条件 },
      data: { transcript: null, segments: null, speakers: null, draftTitle: null, draftBody: null, fileName: null, interrupts: null, asrTaskId: null, audioPath: null },
    }))).count;
  }
  return 数;
}

export async function 清理一轮(opt: { 现在?: number } = {}): Promise<清理结果> {
  const 果: 清理结果 = { 提醒: 0, 到期: 0, 项目没了: 0, 停用: 0, 删文件: 0, 清内容: 0, 音频到期: 0, 兜底: 0, 没主目录: 0, 超量提醒: false };
  if (包停了("教练")) return 果;
  const 用途们 = await 开着的用途();
  const 现在 = opt.现在 ?? Date.now();
  const 此刻 = new Date(现在);

  // 沟通录音关着时，停在转写 / 整理里的不会再往前走（那两步只管开着的用途）：停满 1 天改成整理失败，本人看得见、能删，下面照样提醒和到期删
  if (!用途们.includes("沟通")) {
    const 卡住 = { purpose: "沟通", status: { in: ["转写中", "整理中"] }, deletedAt: null, updatedAt: { lt: new Date(现在 - 24 * 60 * 60 * 1000) } };
    for (const r of await defaultClient.entCoachRecording.findMany({ where: 卡住, select: { id: true, authorId: true } })) {
      try {
        await 主题写(() => defaultClient.$transaction(async (tx) => {
          const 改 = await tx.entCoachRecording.updateMany({ where: { ...卡住, id: r.id }, data: { status: "整理失败", error: "沟通录音关了，没整理完" } });
          // 起点（endedAt）没变：旧提醒不收掉，重发会被当成发过
          if (改.count) await 收掉到期提醒(tx, r);
        }));
      } catch (e) {
        记错("沟通关着改整理失败", r.id, e);
      }
    }
  }

  // 上次放回时出错的先补放；读记号都出错（null）：收着的这一轮一条不删
  const 欠着 = await 补放回收着的(现在).catch((e) => (记错("补放回", "-", e), null));

  // 1. 草稿到期：满 6 天提醒一次，提醒过、满 7 天才删
  const { 留旧, 改回 } = await 停用状态(现在);
  const 草稿们 = (await defaultClient.entCoachRecording.findMany({ where: { ...用途条件(["点评", "沟通"]), status: { in: [...草稿状态] }, deletedAt: null }, select: 选 })) as 行[];
  const 不提醒 = (r: 行) => 留旧 || (r.purpose !== "沟通" && !用途们.includes(r.purpose));
  // 通知发出了、remindedAt 没记上的：一次查出谁还挂着到期通知，不逐条删
  const 挂通知的 = [...new Set(草稿们.filter((r) => 不提醒(r) && !r.remindedAt).map((r) => r.authorId))];
  const 有旧通知 = new Set((await 分段查(挂通知的, (段) => defaultClient.entNotice.findMany({ where: { userId: { in: 段 }, dedupeKey: { startsWith: "coach-rec-expire-soon:" } }, select: { dedupeKey: true } }))).map((n) => n.dedupeKey!.split(":")[1]));
  for (const r of 草稿们) {
    try {
      if (不提醒(r)) {
        // 停用清理、或点评开关关着（页面打不开，也不删）：「明天自动删除」不作数，收掉；开回来重新提醒、再留一天
        if (!r.remindedAt && !有旧通知.has(r.id)) continue;
        await defaultClient.$transaction((tx) => 收掉到期提醒(tx, r));
      } else if (r.remindedAt && r.remindedAt.getTime() < 改回) {
        // 停用期间没收成（写库出错）的旧提醒不算数：收掉，下一轮重新提醒
        await defaultClient.$transaction((tx) => 收掉到期提醒(tx, r));
      } else if (草稿该删(r, 现在)) {
        if (await 自动放弃(r, 自动删话.到期, 此刻, r.updatedAt)) 果.到期 += 1;
      } else if (草稿该提醒(r, 现在)) {
        // 先发、确认通知表里真有了才记 remindedAt（T-0871）：没写成的下一轮补发，满一天从真提醒到算起。通知键带起点，重跑、几个进程同时跑都只有一条
        const 起点 = 草稿起点(r);
        if (!(await 录音草稿快到期通知(r.authorId, r, 草稿到期({ ...r, remindedAt: 此刻 }), 起点, r.purpose === "沟通" && !用途们.includes("沟通")))) continue;
        // 裸 SQL：只记 remindedAt，不顶 updatedAt（上传中的草稿按 updatedAt 算到期）；发的这会儿又动过的（起点变了）不记，下次按新起点再说
        果.提醒 += await defaultClient.$executeRaw(Prisma.sql`UPDATE "EntCoachRecording" SET "remindedAt" = ${现在} WHERE "id" = ${r.id} AND "status" = ${r.status} AND "updatedAt" = ${r.updatedAt.getTime()} AND ("remindedAt" IS NULL OR "remindedAt" <= ${起点.getTime()})`);
      }
    } catch (e) {
      记错("草稿到期", r.id, e);
    }
  }

  // 2、3. 没发出的：项目不在了 / 在公海里；录的人停用了
  const 没发出们 = (await defaultClient.entCoachRecording.findMany({ where: { ...用途条件(用途们), status: { in: 没发出 }, deletedAt: null }, select: 选 })) as 行[];
  if (没发出们.length) {
    const 项目们 = new Map((await defaultClient.project.findMany({ where: { id: { in: [...new Set(没发出们.map((r) => r.projectId))] } }, select: { id: true, pooledAt: true, deletedAt: true } })).map((p) => [p.id, p]));
    const 在职 = new Set((await defaultClient.user.findMany({ where: { id: { in: [...new Set(没发出们.map((r) => r.authorId))] }, active: true }, select: { id: true } })).map((u) => u.id));
    for (const r of 没发出们) {
      try {
        const p = 项目们.get(r.projectId);
        if (!在职.has(r.authorId)) {
          if (await 自动放弃(r, 自动删话.停用, 此刻, r.updatedAt)) 果.停用 += 1;
        } else if (!p || p.pooledAt || p.deletedAt) {
          // 事件不到 1 天的，记成删除 / 进公海那一刻：撤销、恢复按它认（T-0889）。早过了的照旧从现在起留 1 天
          const 事 = p?.deletedAt ?? p?.pooledAt;
          if (await 自动放弃(r, 自动删话.项目没了, 事 && 现在 - 事.getTime() < 放弃留存毫秒 ? 事 : 此刻, r.updatedAt)) 果.项目没了 += 1;
        }
      } catch (e) {
        记错("项目 / 成员检查", r.id, e);
      }
    }
  }

  // 4. 已放弃、文件还没删的：删文件；系统自动删的发通知、留痕
  const 待删们 = (await defaultClient.entCoachRecording.findMany({
    // 收着的（T-0889）满 1 天才删
    where: { deletedAt: { not: null }, audioPurgedAt: null, OR: [{ heldStatus: null }, { deletedAt: { lte: new Date(现在 - 放弃留存毫秒) } }] }, select: 选,
  })) as 行[];
  const 待删在职 = new Set((await defaultClient.user.findMany({ where: { id: { in: [...new Set(待删们.map((r) => r.authorId))] }, active: true }, select: { id: true } })).map((u) => u.id));
  for (const r of 待删们) {
    try {
      if (留旧 && (r.heldStatus || r.error?.startsWith(自动删头))) continue; // 停用清理：系统收起的文件留着
      if (r.heldStatus && (!欠着 || 欠着.has(r.id))) continue; // 放回出错、还在自动再试的
      if (r.heldStatus && 现在 - 改回 < 放弃留存毫秒) continue; // 停用改回来不到 1 天的：收着的重新给足 1 天
      // 收着的先改库认下、再删文件：和撤销 / 恢复撞上时只有一边成，不会放回一条没声音的
      if (r.heldStatus && (await 主题写(() => prisma.entCoachRecording.updateMany({ where: { id: r.id, audioPurgedAt: null, heldStatus: r.heldStatus, deletedAt: r.deletedAt }, data: { heldStatus: null, heldError: null } }))).count !== 1) continue;
      await 删录音文件(r);
      const 记 = await 主题写(() => prisma.entCoachRecording.updateMany({ where: { id: r.id, audioPurgedAt: null }, data: { audioPurgedAt: 此刻 } }));
      if (记.count !== 1) continue;
      果.删文件 += 1;
      if (!r.error?.startsWith(自动删头)) continue;
      const 话 = r.error.slice(自动删头.length);
      await recordAudit({ user: 系统, action: "delete", entity: "EntCoachRecording", entityId: r.id, summary: `${r.fileName ? `录音文件「${文件名打码(r.fileName)}」` : "录音"}${话}` });
      if (待删在职.has(r.authorId)) await 录音自动删除通知(r.authorId, r, 话);
    } catch (e) {
      记错("删文件", r.id, e);
    }
  }

  try {
    if (!留旧) 果.清内容 = await 清没存成的内容(现在);
  } catch (e) {
    记错("清内容", "-", e);
  }

  // 5. 音频到期：删音频，文字留着。没保存的沟通录音走第 1 步的草稿规则，不在这里
  const 几天前 = (天: number) => new Date(现在 - 天 * 24 * 60 * 60 * 1000);
  const 沟通天 = await 读沟通音频保留天(); // null = 设置值坏了或读不出：沟通的一条不删
  const 到期们 = [
    ...(用途们.includes("点评") ? [{ purpose: "点评", createdAt: { lte: 几天前(音频保留天) }, status: "已发出" }] : []),
    ...(沟通天 === null ? [] : [到期沟通录音(沟通天, 现在)]),
  ];
  // 两样都不到期就一条不删，不拿空条件去查
  const 老的 = (到期们.length ? await defaultClient.entCoachRecording.findMany({ where: { deletedAt: null, audioPurgedAt: null, OR: 到期们 }, select: 选 }) : []) as 行[];
  for (const r of 老的) {
    try {
      await 删录音文件(r);
      const 记 = await 主题写(() => prisma.entCoachRecording.updateMany({ where: { id: r.id, audioPurgedAt: null }, data: { audioPurgedAt: 此刻 } }));
      if (记.count === 1) 果.音频到期 += 1;
    } catch (e) {
      记错("音频到期", r.id, e);
    }
  }

  // 有动作的一轮留一条操作日志，只写条数
  const 删声音 = 果.删文件 + 果.音频到期;
  if (果.清内容 || 删声音) await recordAudit({ user: 系统, action: "delete", entity: "EntCoachRecording", entityId: "cleanup", summary: `录音清理：清内容 ${果.清内容} 条、删声音文件 ${删声音} 条` });

  if (!用途们.length) return 果;

  // 6. 兜底：剩下的片目录、转写成了的原始段、没主的目录
  // 在用的和收着的一次查出：分两次查的话，中间刚放回的两边都不在，会当没主的删掉
  const 有主 = await defaultClient.entCoachRecording.findMany({
    where: { OR: [{ deletedAt: null, audioPurgedAt: null }, { heldStatus: { not: null } }] },
    select: { id: true, purpose: true, status: true, createdAt: true, audioPath: true, transcript: true, deletedAt: true, audioPurgedAt: true },
  });
  const 在用 = 有主.filter((r) => !r.deletedAt && !r.audioPurgedAt);
  const 在用id = new Set(有主.map((r) => r.id));
  for (const r of 在用) {
    if (!用途们.includes(r.purpose)) continue;
    try {
      // 本轮开头的快照可能旧了（这期间用户「再录一段」回到上传中、或者重新交了转写）：动文件前按编号重读一遍（PR6 二审）
      const 现 = await defaultClient.entCoachRecording.findUnique({ where: { id: r.id }, select: { status: true, deletedAt: true, transcript: true } });
      if (!现 || 现.deletedAt || 现.status === "上传中" || (留旧 && 没发出.includes(现.status))) continue;
      果.兜底 += await 删剩下的片目录(r, 录音根(), undefined, 现在);
      // 转写成了（有转写、不在转写中）：只留规整件。转写中的不动（交的时候还要原始段）
      if (现.transcript && 现.status !== "转写中") 果.兜底 += await 只留规整件(r);
    } catch (e) {
      记错("兜底", r.id, e);
    }
  }
  // 停用清理：库里对不上的目录分不出是不是草稿，一个不删
  for (const d of 留旧 ? [] : await 全部录音目录(录音根())) {
    if (在用id.has(d.id)) continue;
    try {
      const st = await fsp.stat(d.dir);
      if (现在 - st.mtimeMs < 没主目录留毫秒) continue;
      await fsp.rm(d.dir, { recursive: true, force: true });
      果.没主目录 += 1;
    } catch (e) {
      记错("没主目录", d.id, e);
    }
  }

  // 7. 这个月转写超过 200 小时：提醒系统管理员（键带年月，一个月一次）
  try {
    const 月初 = businessDayjs(此刻).startOf("month").toDate();
    let 秒 = 0;
    for (const x of await defaultClient.auditLog.findMany({ where: { action: "ai_use", entityId: "asr", at: { gte: 月初 } }, select: { detail: true } })) {
      try {
        const n = Number((JSON.parse(x.detail ?? "{}") as { 秒?: unknown }).秒);
        if (Number.isFinite(n) && n > 0) 秒 += n;
      } catch {
        /* 明细坏了的不算 */
      }
    }
    if (秒 > 每月转写提醒秒) {
      await 录音转写超量通知(秒, businessDayjs(此刻).format("YYYYMM"));
      果.超量提醒 = true;
    }
  } catch (e) {
    记错("转写时长", "-", e);
  }

  // 8. 沟通录音用到 80%、磁盘快不够：前面该删的都删完了再量
  if (用途们.includes("沟通")) await 沟通空间提醒();

  const 动了 = 果.提醒 + 果.到期 + 果.项目没了 + 果.停用 + 果.删文件 + 果.清内容 + 果.音频到期 + 果.兜底 + 果.没主目录;
  if (动了) console.log(`[录音清理] 提醒 ${果.提醒}、到期删 ${果.到期}、项目没了 ${果.项目没了}、停用 ${果.停用}、删文件 ${果.删文件}、清内容 ${果.清内容}、音频到期 ${果.音频到期}、兜底 ${果.兜底}、没主目录 ${果.没主目录}`);
  return 果;
}
