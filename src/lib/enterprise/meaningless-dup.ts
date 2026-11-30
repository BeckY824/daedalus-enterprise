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
import type { Prisma } from "@/generated/prisma";
import { 不算沟通的类型, 是重复上一条, 无效沟通原因of, type 判定词表, type 无效沟通原因 } from "./tri-state-quota";
import { prisma } from "@/lib/prisma";
import { 读占位词 } from "./tri-state-db";
import { 不是同号留痕 } from "./same-number-mark";

type 库 = Pick<Prisma.TransactionClient, "followUp" | "entFollowUpDup" | "entFollowUpInvalid" | "entFollowUpP2Pending" | "setting">;

/** 判这条沟通是不是重复上一条，写 / 删标记；回判的结果（true = 重复）。任务、提醒、同号留痕不判 */
export async function 记重复标记(db: 库, followUpId: string, 选: { 只记重复?: boolean; 入口?: string } = {}): Promise<boolean> {
  const 本 = await db.followUp.findUnique({ where: { id: followUpId }, select: { id: true, type: true, title: true, content: true, customerId: true, ownerId: true, createdAt: true } });
  if (!本 || 不算沟通的类型.includes(本.type) || 本.title.startsWith("同号再次录入")) return false;
  const 上 = await db.followUp.findFirst({
    where: {
      customerId: 本.customerId, ownerId: 本.ownerId, deletedAt: null, id: { not: 本.id }, type: { notIn: [...不算沟通的类型] }, ...不是同号留痕,
      OR: [{ createdAt: { lt: 本.createdAt } }, { createdAt: 本.createdAt, id: { lt: 本.id } }],
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true, content: true, createdAt: true },
  });
  const 重复 = !!上 && 是重复上一条(本.content, { 内容: 上.content, 时刻: 上.createdAt }, 本.createdAt);
  if (重复) await db.entFollowUpDup.upsert({ where: { followUpId }, create: { followUpId, prevId: 上!.id }, update: { prevId: 上!.id } });
  else await db.entFollowUpDup.deleteMany({ where: { followUpId } });
  // 只记重复 = E-562 客户待定的那 4 个入口（建档向导 ×2、线索转项目、查重领取）：只写拨钟用的重复标记，先不打「未计入」标签、不写 EntFollowUpInvalid
  // 同时落「待定」标记（迁移 195）：之后改内容 / 重算 / 回填都认它，不会再给这条沟通打 Invalid（以后客户要标：删这张表的行再重算）
  if (选.只记重复) {
    await db.entFollowUpP2Pending.upsert({ where: { followUpId }, create: { followUpId, entry: 选.入口 ?? null }, update: {} });
    await db.entFollowUpInvalid.deleteMany({ where: { followUpId } });
  } else await 记无效标记(db, followUpId);
  return 重复;
}

/**
 * 判这条沟通算不算有效沟通，不算就记 EntFollowUpInvalid（统计分列用，见 schema 那段说明），算有效就删。
 * 任务、提醒、同号留痕不是沟通：不记。判定 = 无效沟通原因of（拨钟、额度同一个函数），带写入时间 → 上线前的沟通照一期口径。
 * 保存沟通 / 改了沟通内容时调（记重复标记 结尾自带）；词表是后台读来的，批量时由调用方预读传入
 */
export async function 记无效标记(db: 库, followUpId: string, 预读词们?: 判定词表): Promise<无效沟通原因 | null> {
  const f = await db.followUp.findUnique({
    where: { id: followUpId },
    select: { id: true, type: true, title: true, content: true, createdAt: true, source: { select: { followUpId: true } }, dup: { select: { followUpId: true } }, p2Pending: { select: { followUpId: true } } },
  });
  if (!f) return null;
  return 落无效标记(db, f, 预读词们 ?? await 读占位词(db));
}

type 待判 = { id: string; type: string; title: string; content: string | null; createdAt: Date; source: { followUpId: string } | null; dup: { followUpId: string } | null; p2Pending: { followUpId: string } | null };
function 判一条(f: 待判, 词们: 判定词表): 无效沟通原因 | null {
  if (不算沟通的类型.includes(f.type) || f.title.startsWith("同号再次录入")) return null;
  // E-562 待定的 4 个入口带出的沟通：永远不打标（有待定行就回 null，改内容 / 重算 / 记无效标记都走这里）
  if (f.p2Pending) return null;
  // 标记（统计的「无效」、列表的「未计入」）只覆盖二期启用时刻以后写入的沟通（E-562）；没有启用时刻 = 二期未启用，不记
  const 起 = 词们.二期起;
  if (!起 || f.createdAt.getTime() < 起.getTime()) return null;
  return 无效沟通原因of(f.content, { 占位词: 词们, AI生成: !!f.source, 重复上一条: !!f.dup, 写入: f.createdAt });
}
async function 落无效标记(db: 库, f: 待判, 词们: 判定词表): Promise<无效沟通原因 | null> {
  const 因 = 判一条(f, 词们);
  if (因) await db.entFollowUpInvalid.upsert({ where: { followUpId: f.id }, create: { followUpId: f.id, reason: 因 }, update: { reason: 因 } });
  else await db.entFollowUpInvalid.deleteMany({ where: { followUpId: f.id } });
  return 因;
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
    for (const f of 批) {
      const 因 = 判一条(f, 词们);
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
