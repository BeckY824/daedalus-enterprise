/**
 * 有效沟通二期 ③「24 小时内和自己上一条沟通一字不差」（P-沟通-16）：保存沟通时判一次、存标记（EntFollowUpDup）。
 *
 * 为什么存标记而不是读的时候现判：拨钟、重置额度、客户详情、列表上的标、统计都要认它，读的地方太多，
 * 且「上一条」是保存那一刻的上一条（上一条后来被删、被改，不追着翻旧账）。判定本身是纯函数 tri-state-quota.ts 是重复上一条，
 * 判成重复的，无效沟通原因of 带上「重复上一条」选项 → 和拨钟、额度同一个函数，不另写一套。
 *
 * 上一条 = 同一作者（FollowUp.ownerId）、同一客户、写入时间更早的最近一条沟通；不含任务 / 提醒、同号再次录入留痕、已软删的。
 * 比的是写入时间（createdAt）：补录的旧日期不改变「是不是刚刚又粘了一遍」。放行能存，不拦
 */
import { 分段查 } from "@/lib/sql-chunk";
import { 登记记重复标记 } from "@/lib/biz-core/follow-dup-enroll";
import type { Prisma } from "@/generated/prisma";
import { 不算沟通的类型, 是重复上一条, 无效沟通原因of, 首条状态of, type 沟通附件, type 判定词表, type 无效沟通原因 } from "@/lib/biz-core/tri-state-quota";
import { prisma } from "@/lib/prisma";
import { 读沟通附件们 } from "./tri-state-db"; import { 读占位词 } from "@/lib/biz-core/judge-words";
import { 可送AI复核, 短句可送 } from "@/lib/biz-core/tri-state-quota";
import { 请AI复核 } from "./ai-judge-run";
import { 规则开着 } from "@/lib/biz-core/rules";
import { AI可用 } from "./ai-judge-llm";
import { 看全部 } from "@/lib/team-scope";
import { getSetting } from "@/lib/settings";
import { 短句起键 } from "@/lib/biz-core/short-judge-keys";
import { 不是同号留痕 } from "@/lib/project-core/same-number-mark";

type 库 = Pick<Prisma.TransactionClient, "followUp" | "entFollowUpDup" | "entFollowUpInvalid" | "entFollowUpP2Pending" | "entFollowJudgeNote" | "attachment" | "setting" | "entNoReach">;

/**
 * 「上一条」怎么找（记重复标记 与 客户页状态条预览 读同客户上一条 共用，E-843 状态条与固化同口径）：
 * 新口径 = 同客户、不限作者、写入更早的最近一条沟通；老口径加「同一作者」。都不含任务 / 提醒、同号留痕、已软删的。
 * 排除id = 本条自己（预览时没有本条，不传）；createdAt 同刻时按编号定先后
 */
async function 找上一条(db: Pick<Prisma.TransactionClient, "followUp">, p: { customerId: string; ownerId: string; createdAt: Date; 排除id?: string; 新口径: boolean }) {
  return db.followUp.findFirst({
    where: {
      customerId: p.customerId, ...(p.新口径 ? {} : { ownerId: p.ownerId }), deletedAt: null, ...(p.排除id ? { id: { not: p.排除id } } : {}), type: { notIn: [...不算沟通的类型] }, ...不是同号留痕,
      ...(p.排除id ? { OR: [{ createdAt: { lt: p.createdAt } }, { createdAt: p.createdAt, id: { lt: p.排除id } }] } : { createdAt: { lte: p.createdAt } }),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true, content: true, createdAt: true },
  });
}

/**
 * 状态条问「现在写这句，会不会被判成复制上一条」（E-843）：和保存时 记重复标记 同一个找法、同一个比法，只回布尔、不回上一条原文
 * （上一条的全文受沟通可见的几层收窄约束，不能整段发给前端）。新口径 = 去首尾空白后与同客户上一条一字不差；老口径再加同作者 24 小时内
 */
export async function 内容是复制上一条(db: 库, p: { customerId: string; ownerId: string; 内容: string; 此刻?: Date }): Promise<boolean> {
  const 此刻 = p.此刻 ?? new Date();
  const 本 = p.内容.trim();
  if (!本) return false;
  const 首 = (await 读占位词(db)).首条;
  const 新口径 = !!首 && 此刻.getTime() >= 首.起.getTime();
  const 上 = await 找上一条(db, { customerId: p.customerId, ownerId: p.ownerId, createdAt: 此刻, 新口径 });
  if (!上) return false;
  return 新口径 ? 上.content.trim() === 本 : 是重复上一条(本, { 内容: 上.content, 时刻: 上.createdAt }, 此刻);
}

/** 判这条沟通是不是重复上一条，写 / 删标记；回判的结果（true = 重复）。任务、提醒、同号留痕不判。调用方须已核这条沟通的写权限，或是本事务刚建的（函数内按 id 取本条用看全部） */
export async function 记重复标记(db: 库, followUpId: string): Promise<boolean> {
  // 本条按 id 取、看全部：交付结清项目负责人记在同事名下的客户上时，限定层看不到刚存的这条，取不到就直接返回会让 记无效标记 一次不跑（E-843 收尾）。
  // 找上一条仍按保存时同一范围（限定层照旧），和客户页状态条预览读的范围一致
  const 本 = await 看全部(() => db.followUp.findUnique({ where: { id: followUpId }, select: { id: true, type: true, title: true, content: true, customerId: true, ownerId: true, createdAt: true } }));
  if (!本 || 不算沟通的类型.includes(本.type) || 本.title.startsWith("同号再次录入")) return false;
  // E-843：首条新门槛启用后写的沟通，「复制」按同客户上一条判——不限作者、不限 24 小时（entFirstValidStartAt 起生效，不依赖二期开关）
  const 首 = (await 读占位词(db)).首条;
  const 新口径 = !!首 && 本.createdAt.getTime() >= 首.起.getTime();
  const 上 = await 找上一条(db, { customerId: 本.customerId, ownerId: 本.ownerId, createdAt: 本.createdAt, 排除id: 本.id, 新口径 });
  const 重复 = !!上 && (新口径 ? !!本.content.trim() && 上!.content.trim() === 本.content.trim() : 是重复上一条(本.content, { 内容: 上.content, 时刻: 上.createdAt }, 本.createdAt));
  if (重复) await db.entFollowUpDup.upsert({ where: { followUpId }, create: { followUpId, prevId: 上!.id }, update: { prevId: 上!.id } });
  else await db.entFollowUpDup.deleteMany({ where: { followUpId } });
  // E-564 定 5 个入口都标，待定表（EntFollowUpP2Pending，迁移 199）留作以后单独豁免用：不再写入，判一条仍读它，表里没行 = 没有豁免
  await 记无效标记(db, followUpId);
  return 重复;
}

/**
 * 判这条沟通算不算有效沟通，不算就记 EntFollowUpInvalid（统计分列用，见 schema 那段说明），算有效就删。
 * 任务、提醒、同号留痕不是沟通：不记。判定 = 无效沟通原因of（拨钟、额度同一个函数），带写入时间 → 上线前的沟通照一期口径。
 * 保存沟通 / 改了沟通内容时调（记重复标记 结尾自带）；词表是后台读来的，批量时由调用方预读传入。
 * 调用方须已核这条沟通的写权限，或是本事务刚建的（函数内按 id 取本条用看全部）
 */
export async function 记无效标记(db: 库, followUpId: string, 预读词们?: 判定词表, 选: { 不请复核?: boolean } = {}): Promise<无效沟通原因 | null> {
  // 按 id 取本条、看全部（同 记重复标记：限定层可能看不到刚存的这条）
  const f = await 看全部(() => db.followUp.findUnique({
    where: { id: followUpId },
    select: { id: true, type: true, title: true, content: true, createdAt: true, source: { select: { followUpId: true } }, dup: { select: { followUpId: true } }, p2Pending: { select: { followUpId: true } } },
  }));
  if (!f) return null;
  const 词们 = 预读词们 ?? await 读占位词(db);
  // 248：和拨钟同口径，带上聊天原文 / 读不到原文的标记
  const 附件: 沟通附件 = (await 看全部(() => 读沟通附件们([followUpId], 词们, db))).get(followUpId) ?? {};
  return 落无效标记(db, f, 词们, 附件, 选.不请复核);
}

type 待判 = { id: string; type: string; title: string; content: string | null; createdAt: Date; source: { followUpId: string } | null; dup: { followUpId: string } | null; p2Pending: { followUpId: string } | null };
export function 判一条(f: 待判, 词们: 判定词表, 附件?: 沟通附件): 无效沟通原因 | null {
  if (不算沟通的类型.includes(f.type) || f.title.startsWith("同号再次录入")) return null;
  // 待定表有行 = 单独豁免：永远不打标（E-564 起不再写入这张表，表里没行就等于没有豁免）
  if (f.p2Pending) return null;
  // 标记（统计的「无效」、列表的「未计入」）只覆盖二期启用时刻以后写入的沟通（E-562）；没有启用时刻 = 二期未启用，不记
  const 起 = 词们.二期起;
  const 首 = 词们.首条;
  const 整 = 词们.整词起;
  if ((!起 || f.createdAt.getTime() < 起.getTime()) && !(首 && f.createdAt.getTime() >= 首.起.getTime()) && !(整 && f.createdAt.getTime() >= 整.getTime())) return null;
  return 无效沟通原因of(f.content, { 占位词: 词们, AI生成: !!f.source, 重复上一条: !!f.dup, 写入: f.createdAt, 附件 });
}
async function 落无效标记(db: 库, f: 待判, 词们: 判定词表, 附件?: 沟通附件, 不请复核?: boolean): Promise<无效沟通原因 | null> {
  const 因 = 判一条(f, 词们, 附件);
  // T-1372：没联系上的短句不送 AI。用本事务查（刚建的行外面还看不到），只在「太短」时查
  const 没通 = 因 === "太短" && (await db.entNoReach.count({ where: { followUpId: f.id } })) > 0 && (await 规则开着("没联系上顺延"));
  await 固化首条状态(db, f, 词们, 附件, 没通);
  // T-0532：软无效（凑字 / 敷衍 / 整词重复）且没有 AI 复核结论：提交后交 AI 复核一次（AI 只会把它改有效）；AI 生成的、重复上一条、按飞书原文判的（E-1374）不送
  // T-1384：太短（开了短句送 AI）上次没看成的，再存一次重送
  const 没看过 = !附件?.AI复核 || (因 === "太短" && 附件.AI复核 === "未复核");
  if (!不请复核 && !没通 && 因 && 可送AI复核(因, f.content, 短句可送(词们, f.createdAt)) && 没看过 && 附件?.原文 === undefined && !f.source && !f.dup) 请AI复核(f.id);
  if (因) await db.entFollowUpInvalid.upsert({ where: { followUpId: f.id }, create: { followUpId: f.id, reason: 因 }, update: { reason: 因 } });
  else await db.entFollowUpInvalid.deleteMany({ where: { followUpId: f.id } });
  return 因;
}

/**
 * T-1384：前面的短句被删、改过、或结论晚到，同客户别的放行短句「连着第几条」会变：重记它们的标记。
 * 短句开关从没开过（没有启用时刻，读设置缓存）= 不会有短句结论，不查库
 */
export async function 重记短句连续(customerIds: readonly string[]): Promise<void> {
  if (!(await getSetting(短句起键))) return;
  const 行们 = await 看全部(() => 分段查([...new Set(customerIds)], (段) => prisma.followUp.findMany({ where: { customerId: { in: 段 }, deletedAt: null, aiJudge: { is: { status: "认真" } } },
    select: { id: true, type: true, title: true, content: true, createdAt: true, source: { select: { followUpId: true } }, dup: { select: { followUpId: true } }, p2Pending: { select: { followUpId: true } } },
  })));
  if (!行们.length) return;
  const ids = 行们.map((f) => f.id);
  const 词们 = await 读占位词(prisma);
  const 附件们 = await 看全部(() => 读沟通附件们(ids, 词们));
  const 旧 = new Map((await 分段查(ids, (段) => prisma.entFollowUpInvalid.findMany({ where: { followUpId: { in: 段 } }, select: { followUpId: true, reason: true } }))).map((x) => [x.followUpId, x.reason]));
  for (const f of 行们) {
    const 因 = 判一条(f, 词们, 附件们.get(f.id));
    if (因 !== (旧.get(f.id) ?? null) && (因 === "短句连续" || 旧.get(f.id) === "短句连续")) await 落无效标记(prisma, f, 词们, 附件们.get(f.id), true);
  }
}

/**
 * E-843 / E-848：把「算不算首条有效沟通」的状态条结论固化进 EntFollowJudgeNote（和前端实时那一行同一个函数 首条状态of）。
 * 只记新门槛启用后写的沟通；任务 / 提醒 / 同号留痕不记；改内容、后传附件时重判覆盖
 */
async function 固化首条状态(db: 库, f: 待判, 词们: 判定词表, 附件?: 沟通附件, 没通?: boolean): Promise<void> {
  const 首 = 词们.首条;
  if (!首 || f.createdAt.getTime() < 首.起.getTime() || 不算沟通的类型.includes(f.type) || f.title.startsWith("同号再次录入")) return;
  const 状 = 首条状态of(f.content, f.type, { 占位词: 词们, AI生成: !!f.source, 重复上一条: !!f.dup, 写入: f.createdAt, 附件, ...(await AI可用() ? { AI已配置: true, 短句送AI: !没通 && 短句可送(词们, f.createdAt) } : {}) });
  const 数据 = { ok: 状.算, text: 状.话, reason: 状.原因, version: 状.版本, at: new Date() };
  await db.entFollowJudgeNote.upsert({ where: { followUpId: f.id }, create: { followUpId: f.id, ...数据 }, update: 数据 });
}

/**
 * 重算无效标记（后台改了占位词 / 敷衍词表之后用，存量回填脚本同口径）：只看二期启用时刻以后写入的沟通（含已软删的，恢复后统计才对），
 * 没有启用时刻 = 二期未启用，什么都不做。按编号分批读，只在和现有标记不一致时才写；传全局 prisma 时每批（默认 500 条）一个事务，
 * 不把全库一行一提交地抢写锁。不动 EntFollowUpDup（重复上一条是保存那一刻的事实，不追着翻旧账）。
 * dryRun 只数不写。回 { 扫, 新记, 删, 改 }
 */
export async function 重算无效标记(db: 库, 选: { 每批?: number; dryRun?: boolean } = {}): Promise<{ 扫: number; 新记: number; 删: number; 改: number }> {
  const 每批 = 选.每批 ?? 500;
  const 词们 = await 读占位词(db);
  const 出 = { 扫: 0, 新记: 0, 删: 0, 改: 0 };
  const 起 = 词们.二期起;
  if (!起) return 出;
  let 游标: string | undefined;
  for (;;) {
    const 批 = await db.followUp.findMany({
      where: { createdAt: { gte: 起 } },
      orderBy: { id: "asc" }, take: 每批, ...(游标 ? { skip: 1, cursor: { id: 游标 } } : {}),
      select: { id: true, type: true, title: true, content: true, createdAt: true, source: { select: { followUpId: true } }, dup: { select: { followUpId: true } }, p2Pending: { select: { followUpId: true } } },
    });
    if (!批.length) break;
    游标 = 批[批.length - 1].id;
    出.扫 += 批.length;
    const 现有 = new Map((await db.entFollowUpInvalid.findMany({ where: { followUpId: { in: 批.map((x) => x.id) } }, select: { followUpId: true, reason: true } })).map((x) => [x.followUpId, x.reason]));
    const 要写: { id: string; 因: 无效沟通原因 | null }[] = [];
    // 和保存路径同口径：按批一次读这些沟通的附件 / 飞书原文 / 已存 AI 复核结论（批量、不 N+1）。飞书来的按原文判（E-1374），AI 结论翻不了按原文判的软无效；只读结论，不触发新的 AI 调用
    const 附件们 = await 看全部(() => 读沟通附件们(批.map((x) => x.id), 词们, db));
    for (const f of 批) {
      const 因 = 判一条(f, 词们, 附件们.get(f.id));
      const 旧 = 现有.get(f.id) ?? null;
      if (因 === 旧) continue;
      if (!因) 出.删++;
      else if (!旧) 出.新记++;
      else 出.改++;
      要写.push({ id: f.id, 因 });
    }
    if (!选.dryRun && 要写.length) {
      const 写 = async (t: 库) => {
        for (const x of 要写) {
          if (!x.因) await t.entFollowUpInvalid.deleteMany({ where: { followUpId: x.id } });
          else await t.entFollowUpInvalid.upsert({ where: { followUpId: x.id }, create: { followUpId: x.id, reason: x.因 }, update: { reason: x.因 } });
        }
      };
      if (db === (prisma as unknown)) await prisma.$transaction((t) => 写(t), { timeout: 30_000 });
      else await 写(db);
    }
    if (批.length < 每批) break;
  }
  return 出;
}

/** 一批沟通里「有效 / 无效」各几条的 Prisma 条件（统计默认只算有效，无效另数）：条件里有标记 = 无效 */
/** 成员表按人数沟通时只数没删的（回收站里的不算） */
export const 沟通没删 = { deletedAt: null } satisfies Prisma.FollowUpWhereInput;
export const 只算有效 = { invalid: { is: null } } satisfies Prisma.FollowUpWhereInput;
export const 只算无效 = { invalid: { isNot: null } } satisfies Prisma.FollowUpWhereInput;
/** 成员表「有效」数的条件：没删、不是任务 / 提醒、不是同号再次录入留痕、没有无效标记 */
export const 成员表有效沟通 = { ...沟通没删, type: { notIn: [...不算沟通的类型] }, ...不是同号留痕, invalid: { is: null } } satisfies Prisma.FollowUpWhereInput;

/**
 * 一批沟通里哪些是「未计入」的（不算有效沟通，列表上标「未计入」、悬停说各自的原因）：id → 原因。
 * 读 EntFollowUpInvalid（和统计同源：保存沟通时按和拨钟、额度同一个判定函数记下的标记，改内容重判）；不在列表里的 = 不标。
 * 范围只有二期启用时刻以后写入的沟通（标记本来就只记这些，E-562）。「现算」只留给保存那一下的醒目提示（保存动作里直接判）
 */
export async function 未计入原因们(ids: readonly string[]): Promise<Map<string, 无效沟通原因>> {
  const 出 = new Map<string, 无效沟通原因>();
  if (!ids.length) return 出;
  const 行们 = await prisma.entFollowUpInvalid.findMany({ where: { followUpId: { in: [...ids] } }, select: { followUpId: true, reason: true } });
  for (const r of 行们) 出.set(r.followUpId, r.reason as 无效沟通原因);
  return 出;
}

登记记重复标记(记重复标记);
