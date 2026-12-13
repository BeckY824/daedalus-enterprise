import type { Prisma } from "@/generated/prisma";
import { 读冷却设置, 项目收回事件们 } from "@/lib/enterprise/return-cooldown-db";
import { 领客户项目应留公海, type 冷却设置 } from "@/lib/enterprise/return-cooldown";
import { prisma } from "@/lib/prisma";
import { 记转让, 转让痕, 收回提醒尾, 旧收回提醒尾, 将回收提醒跟着换人, 算持有的项目 } from "@/lib/project/db";
import { 企业版 } from "@/lib/enterprise/switch";
import { 能力 } from "@/lib/capability";
import { 看全部 } from "@/lib/team-scope";
import { 卡点随项目换人, 卡点随项目们换人, 转让接手理由 } from "@/lib/project/blocker";
import { 同名们 } from "@/lib/project/stage-dict";
import { 记换负责人, 公海前负责人, 公海前负责人们, type 换负责人种类, type 转让留痕 } from "@/lib/owner-log-db";
import { 历史负责人们 } from "@/lib/project/pool-owner";
import { 公海领走接手理由 } from "@/lib/project/blocker";
import { 是将回收提醒, 将回收提醒头 } from "@/lib/project/timeout";
import { 标接手带来, 换负责人待办, 待办痕, 接上待办痕, 跟着客户痕, 离职交接痕 } from "@/lib/project/carry-tasks";
import { 撞号提醒尾 } from "@/lib/enterprise/contact-format";
import { 预览列几个, type 带走数, type 转走项目预览 } from "@/lib/carry-over";
import { 权限组织, type 组织 } from "@/lib/enterprise/org";
import { 算市场转客户, 市场转一位, 客户层分配方式 } from "@/lib/enterprise/market-transfer";
import { 重算客户分配, 编码还原 } from "@/lib/enterprise/assign-write";
import { 同事待分配随客户通知, type 留下的活, type 同事待分配条 } from "@/lib/enterprise/notice-sources";
import { 停用的同事 } from "@/lib/offboard-db";
import { 换负责人, 还负责人 } from "@/lib/project/owner-write";
import { 分到人补底价提醒 } from "@/lib/project/commission-db";

import { 客户显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 公海名打码 } from "@/lib/enterprise/phone-mask";
import { 进出公海重算 } from "@/lib/enterprise/cust-status-auto-db";
import { SQL_每段, 分段查, 分片 } from "@/lib/sql-chunk";
import { 公海项目带线条件, 读带线 } from "@/lib/enterprise/pool-carry-line";
import { 项目属线条件 } from "@/lib/enterprise/line-viewer";
import { 建留下判 } from "@/lib/project/carry-stay";
/**
 * 客户换了销售负责人，原负责人在他身上**没做完的活**跟着走（2026-10-02 排查 B3）：
 * 没完成的计划、待办，进行中的商机。原来不跟：客户转给李四以后，到点提醒、早报还发给张三，李四收不到。
 * 只动原负责人名下的——别的同事挂在这位客户上的活不碰；做完的、赢单丢单的是历史，不动。
 * 项目（团队版项目模式）不一样，见 跟着客户转的项目：团队版整体转；企业版见 带走一位（转客户连同事在推的一起带，P-转-07）。
 */
export async function 带走没做完的(换: { customerId: string; 旧: string }[], 新: string, 操作人?: string): Promise<带走数> {
  return (await 带走并记下(换, 新, 操作人)).数;
}

/**
 * 客户换人时，哪些项目跟着走（团队版项目模式 1a，2026-10-23 定「整体转」）：这位客户名下的项目
 * 不管原来是谁负责的，都连同客户一起转给新负责人；只有放在项目公海里的不动（等人领）。
 * 企业版传 旧：这一条只管他自己负责的（旧 可传多个：公海里挂占位账号的客户，项目可能还挂占位账号，也一起带）；转客户时公海里的另走 带走公海项目，同事负责的（待分配的、在推的）见 带走一位（P-转-07）
 */
export function 跟着客户转的项目(customerId: string, 旧?: string | string[]): Prisma.ProjectWhereInput {
  return 企业版() && 旧 !== undefined ? { customerId, pooledAt: null, ownerId: Array.isArray(旧) ? { in: 旧 } : 旧 } : { customerId, pooledAt: null };
}

/**
 * 转客户时一起带走的同事在推项目（企业版 P-转-07，Even 规格书 11-08 决策一，用户 11-10「统一以 Even 的口径为准」）：
 * 没进公海、不在待分配（待分配的另走一段，要清待分配）、没结局、负责人不是客户原负责人也不是接手人。
 * 已有结局的同事项目是历史（签约、流失算在同事头上），不动
 */
export function 同事在推的项目(customerId: string, 主人: string, 新: string): Prisma.ProjectWhereInput {
  return { customerId, pooledAt: null, awaitAssignAt: null, result: null, ownerId: { notIn: [主人, 新, ""] } };
}

/**
 * 转之前先数一数会一起转走哪些项目（企业版 D-36「转之前先列出会一起转走的 N 个项目」，2026-10-24；P-转-07 Even 口径）。
 * 条件和真转的一样，数出来的就是转完说的那个数：线索公海里的 + 原负责人（公海里的客户：进公海前负责人）自己的；
 * 不在公海的客户再加同事负责、正在待分配的；再加同事在推的（同事在推的项目，见 带走一位）。
 * 项目数是全部；公海里的、待分配的在预览里写明，同事在推的另给 同事：个数 + 前几个的项目名和负责人（E-1016，Even 12-08 选 A；原来 C4 只给个数）。
 * 客户按调用方能看到的算（限定着查，看不到的本来也转不了）；项目看全部：同事负责的也得列出来
 */
export async function 数转走的项目(ids: string[], 新: string, 除了: string[] = [], 含同事在推 = true): Promise<转走项目预览> {
  if (!ids.length) return { 项目数: 0, 项目: [] };
  // 一位销售名下可上千个客户：in 超 999 又带字段级 not，Prisma 不拆批会报 P2029，走分段查
  const 换人的 = await 分段查([...new Set(ids)], (段) => prisma.customer.findMany({ where: { id: { in: 段 }, salesOwnerId: { not: 新 } }, select: { id: true, salesOwnerId: true, pool: { select: { customerId: true } } } }));
  if (!换人的.length) return { 项目数: 0, 项目: [] };
  return 看全部(async () => {
    if (!企业版()) {
      let 项目数 = 0;
      const 名们: { name: string; createdAt: Date; customer: Parameters<typeof 客户显名>[0] & { pool?: { customerId: string } | null } }[] = [];
      for (const 段 of 分片(换人的, 200)) {
        const where: Prisma.ProjectWhereInput = { AND: [{ OR: 段.map((c) => 跟着客户转的项目(c.id)) }, { ownerId: { not: 新 } }] };
        const [数, 们] = await Promise.all([
          prisma.project.count({ where }),
          prisma.project.findMany({ where, orderBy: { createdAt: "asc" }, take: 预览列几个, select: { name: true, createdAt: true, customer: { select: { ...显名列, pool: { select: { customerId: true } } } } } }),
        ]);
        项目数 += 数;
        名们.push(...们);
      }
      名们.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
      return { 项目数, 项目: 名们.slice(0, 预览列几个).map((p) => ({ name: 公海名打码(p.name, !!p.customer.pool), 客户: 公海名打码(客户显名(p.customer), !!p.customer.pool) })) };
    }
    const 主 = new Map<string, string>();
    const 占 = new Map<string, string>(); // 客户此刻挂的负责人（公海里是占位）：它名下的项目也随转，预览不标「待分配」
    // 整批客户的「进公海前负责人」一次批量查（按段拉，不再每位客户串行两三句）
    const 各主 = await 公海前负责人们(prisma, 换人的.map((c) => ({ id: c.id, 旧: c.salesOwnerId })));
    const 内存滤 = 除了.length > SQL_每段 ? new Set(除了) : null;
    // 「除了」名单：不到一段放进 SQL（id notIn）；超过一段 findMany 会 P2029、Prisma 不替我们拆批，所以不放，先不带这一条取回 id 在内存里求差（数、列表都按差后的算，和放进 SQL 一样）
    const 没选中 = 除了.length && !内存滤 ? [{ id: { notIn: 除了 } }] : [];
    let 列名的数 = 0;
    let 同事数 = 0;
    // 公海按业务线开着：名下公海项目只数接手人这条线的（和真转 带走公海项目 同一把尺），别线的数进 留公海；关着 / 接手人没挑 / 没设线 = null，不筛
    const 带线 = 新 ? await 读带线(prisma, 新) : null;
    let 留公海 = 0;
    // 1212A-70c：别线（和接手人不同线）的非公海项目真转时不带走（带走一位 的 别线项目们），预览用同一把尺排掉并数进 留别线；接手人没挑 / 没设线 = null，不筛
    const 别线 = 新 ? await 别线判(prisma, 新) : null;
    let 留别线 = 0;
    // E-1016：同事在推的项目写名字和负责人，每段取最早建的前 预览列几个 条，最后合起来排一次再切
    const 同事们: { name: string; ownerId: string; createdAt: Date; customerId: string }[] = [];
    const 同事选 = { name: true, ownerId: true, createdAt: true, customerId: true } as const;
    const 们: { name: string; ownerId: string; pooledAt: Date | null; customerId: string; createdAt: Date; customer: Parameters<typeof 客户显名>[0] & { pool?: { customerId: string } | null } }[] = [];
    // 每位客户拼好几条 OR 条件，一段最多 60 位（参数数 ≈ 60 × 条数）
    for (const 段 of 分片(换人的, 60)) {
      const 条件: Prisma.ProjectWhereInput[] = [];
      const 同事条件: Prisma.ProjectWhereInput[] = [];
      for (const c of 段) {
        const 主人 = 各主.get(c.id)!;
        主.set(c.id, 主人);
        占.set(c.id, c.salesOwnerId);
        条件.push(带线 ? { AND: [{ customerId: c.id, pooledAt: { not: null } }, 公海项目带线条件(带线)] } : { customerId: c.id, pooledAt: { not: null } }, { customerId: c.id, pooledAt: null, ownerId: 主人 === c.salesOwnerId ? 主人 : { in: [主人, c.salesOwnerId] } }); // 和 带走一位 同口径：公海前负责人是真人时，挂占位名下的也会带走
        if (!c.pool) 条件.push({ customerId: c.id, pooledAt: null, awaitAssignAt: { not: null } });
        if (含同事在推) { const 同 = 同事在推的项目(c.id, 主人, 新); 同事条件.push(主人 === c.salesOwnerId ? 同 : { AND: [同, { ownerId: { not: c.salesOwnerId } }] }); } // 占位名下的已算进上面，不重数
      }
      // 新 是空串 = 接手人还没挑（批量自动分配）；线索公海里的 ownerId 也是空串，不能拿它排除
      // 别线项目：先按客户取出它们的 id，之后在内存里排除（不能写 NOT(业务线 = 外贸 …)：业务线是空的行 NOT(NULL) 还是 NULL，会被一起筛掉；也不往 SQL 里塞 id 数组，过 999 个会 P2029）
      const 本段客户们: Prisma.ProjectWhereInput = { OR: 段.map((c) => ({ customerId: c.id })) };
      const 别线ids = 别线 ? (await prisma.project.findMany({ where: { AND: [本段客户们, 别线] }, select: { id: true } })).map((p) => p.id) : [];
      const 滤 = 别线ids.length || 内存滤 ? new Set([...(内存滤 ?? []), ...别线ids]) : null;
      const where: Prisma.ProjectWhereInput = { AND: [{ OR: 条件 }, ...(新 ? [{ ownerId: { not: 新 } }] : []), ...没选中] };
      const 同事where: Prisma.ProjectWhereInput = { AND: [{ OR: 同事条件 }, ...没选中] };
      if (别线 && 别线ids.length) {
        // 同 带走一位 的 留下数：原负责人（公海前负责人 / 现挂的）自己的、没结局的（四处同一个条件，见 留别线项目条件）
        留别线 += await prisma.project.count({ where: { AND: [本段客户们, 别线, { OR: 段.map((c) => ({ customerId: c.id, ...留别线项目条件([主.get(c.id)!, c.salesOwnerId]) })) }] } });
      }
      if (带线) {
        const 公海们: Prisma.ProjectWhereInput = { AND: [{ OR: 段.map((c) => ({ customerId: c.id, pooledAt: { not: null } })) }, ...没选中] };
        const [全, 本线] = await Promise.all([prisma.project.count({ where: 公海们 }), prisma.project.count({ where: { AND: [公海们, 公海项目带线条件(带线)] } })]);
        留公海 += 全 - 本线;
      }
      const select = { name: true, ownerId: true, pooledAt: true, customerId: true, createdAt: true, customer: { select: { ...显名列, pool: { select: { customerId: true } } } } } as const;
      if (滤) {
        const 全 = (await prisma.project.findMany({ where, orderBy: { createdAt: "asc" }, select: { id: true, ...select } })).filter((p) => !滤.has(p.id));
        const 同 = !含同事在推 ? [] : (await prisma.project.findMany({ where: 同事where, orderBy: { createdAt: "asc" }, select: { id: true, ...同事选 } })).filter((p) => !滤.has(p.id));
        列名的数 += 全.length;
        同事数 += 同.length;
        同事们.push(...同.slice(0, 预览列几个));
        们.push(...全.slice(0, 预览列几个));
      } else {
        const [数, 这段, 同事, 同事这段] = await Promise.all([
          prisma.project.count({ where }),
          prisma.project.findMany({ where, orderBy: { createdAt: "asc" }, take: 预览列几个, select }),
          含同事在推 ? prisma.project.count({ where: 同事where }) : Promise.resolve(0),
          含同事在推 ? prisma.project.findMany({ where: 同事where, orderBy: { createdAt: "asc" }, take: 预览列几个, select: 同事选 }) : Promise.resolve([]),
        ]);
        列名的数 += 数;
        同事数 += 同事;
        们.push(...这段);
        同事们.push(...同事这段);
      }
    }
    们.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    const 预: 转走项目预览 = {
      项目数: 列名的数 + 同事数,
      ...(留公海 > 0 ? { 留公海 } : {}),
      ...(留别线 > 0 ? { 留别线 } : {}),
      项目: 们.slice(0, 预览列几个).map((p) => {
        // 客户负责人自己的不用写；公海里的写「线索公海」，同事占着、待分配的写「待分配」（P-转-07：转之前列清楚）
        const 负责人 = p.pooledAt ? (带线 ? "" : "线索公海") : p.ownerId && p.ownerId !== 主.get(p.customerId) && p.ownerId !== 占.get(p.customerId) ? "待分配" : "";
        return { name: 公海名打码(p.name, !!p.customer.pool), 客户: 公海名打码(客户显名(p.customer), !!p.customer.pool), ...(负责人 ? { 负责人 } : {}) };
      }),
    };
    // 同事在推的：个数 + 前几个的项目名和负责人（E-1016，Even 12-08 选 A；原来 Even C4 只给个数）。项目名按客户在不在公海打码
    if (!同事数) return 预;
    同事们.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    const 切 = 同事们.slice(0, 预览列几个);
    const 人 = new Map((await 分段查([...new Set(切.map((p) => p.ownerId))], (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
    const 在公海 = new Set(换人的.filter((c) => c.pool).map((c) => c.id));
    return { ...预, 同事: { 项目数: 同事数, 名单: 切.map((p) => ({ 项目: 公海名打码(p.name, 在公海.has(p.customerId)), 负责人: 人.get(p.ownerId) ?? "—" })) } };
  });
}

/**
 * 转 / 领这几位客户时，会新进 新 手上、算持有的项目有几个（M-公海-18 拦持有上限用，算法同 持有数：线索 / 商机阶段、没结局、不在公海、不在待分配）。
 * 条件同真转（带走一位、带走公海项目），哪几样算由调用方挑：
 *   公海：名下在线索公海里的（领 / 分公海客户、转客户都带走）；
 *   自己的：原负责人（公海里的客户：进公海前负责人）自己的，含他自己占着待分配的（跟着客户转并清待分配，P-转-20；直接转原来就不拦，只有确认交接、离职交接算）；
 *   同事待分配：不在公海的客户上别人占着、正在待分配的（转客户时随客户给 新 并清待分配，= 接待分配；新 自己占着的清了也开始算）；
 *   停用同事：不在公海的客户上已停用同事负责、不在待分配的（离职交接随客户给接手人，P-转-18）；
 *   同事在推：不在公海的客户上同事在推的（同事在推的项目；转客户随客户给 新，P-转-07 Even 口径，确认交接算）。
 * 除了：不数的项目（分项目给时手上这个另按 1 个算）。db：事务里调传 tx（事务占着唯一连接），默认全局连接。
 * 不是企业版回 0
 */
export async function 数进手的持有项目(
  ids: string[],
  新: string,
  算: { 公海?: boolean; 自己的?: boolean; 同事待分配?: boolean; 停用同事?: boolean; 同事在推?: boolean; 除了?: string[] },
  db: Pick<Prisma.TransactionClient, "customer" | "project" | "customerOwnerLog" | "user" | "entCustomerMerge"> = prisma,
): Promise<number> {
  if (!企业版() || !ids.length) return 0;
  return 看全部(async () => {
    const 们 = await db.customer.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, salesOwnerId: true, pool: { select: { customerId: true } } } });
    const 条件: Prisma.ProjectWhereInput[] = [];
    const 停用 = 算.停用同事 ? await 停用的同事(db, [新]) : [];
    // 公海按业务线开着：公海项目只数接手人这条线的（真带走的才算持有）；关着 = null 不筛
    const 带线 = 算.公海 ? await 读带线(db as unknown as Parameters<typeof 读带线>[0], 新) : null; // 调用方传的 db 类型窄，运行时是完整客户端 / 事务
    for (const c of 们) {
      if (算.公海) 条件.push(带线 ? { AND: [{ customerId: c.id, pooledAt: { not: null } }, 公海项目带线条件(带线)] } : { customerId: c.id, pooledAt: { not: null } });
      if (c.salesOwnerId === 新 || !(算.自己的 || 算.同事待分配 || 算.同事在推 || 停用.length)) continue;
      const 主人 = await 公海前负责人(db, c.id, c.salesOwnerId);
      if (算.自己的 && 主人 !== 新) 条件.push({ customerId: c.id, pooledAt: null, ownerId: 主人 });
      if (算.同事待分配 && !c.pool) 条件.push({ customerId: c.id, pooledAt: null, awaitAssignAt: { not: null }, ownerId: { notIn: [主人, ""] } });
      if (算.同事在推 && !c.pool) 条件.push(同事在推的项目(c.id, 主人, 新));
      const 别的停用 = 停用.filter((u) => u !== 主人);
      if (别的停用.length && !c.pool) 条件.push({ customerId: c.id, pooledAt: null, awaitAssignAt: null, ownerId: { in: 别的停用 } });
    }
    if (!条件.length) return 0;
    // 「除了」达到一段就不放进 SQL（id notIn 会 P2029，A-4）：取回 id 在内存里求差，数一样
    const 内存滤 = 算.除了 && 算.除了.length > SQL_每段 ? new Set(算.除了) : null;
    const 除了 = 算.除了?.length && !内存滤 ? [{ id: { notIn: 算.除了 } }] : [];
    const where: Prisma.ProjectWhereInput = { AND: [{ OR: 条件 }, 算持有的项目(), ...除了] };
    if (!内存滤) return db.project.count({ where });
    return (await db.project.findMany({ where, select: { id: true } })).filter((p) => !内存滤.has(p.id)).length;
  });
}

/**
 * 市场首次分给销售（X-18）之前要不要先说一句（P-转-07）：这几位客户里，名下有会一起转走的同事项目的（不是客户负责人、不是接手人、不是本次选中的、不在公海、没结局），
 * 才列他们会一起转走的项目（同客户页的预览，除了本次选中的；同事在推的只给个数）；都没有 = 0 个，不弹。接手人没挑（批量自动分配）传空串。调用方先判好 X-18、放开范围
 */
export async function 分配带走的同事项目(客户们: { id: string; salesOwnerId: string }[], 接手人: string, 选中: string[]): Promise<转走项目预览> {
  if (!客户们.length) return { 项目数: 0, 项目: [] };
  // 客户上千、选中上千：id notIn 名单 + 每位客户一支 OR（各带 notIn）一句放不下（P2029，A-4）。
  // 客户按 SQL_每段 的 1/5 一段分着查，选中的不放进 SQL、取回 id 后在内存里去掉（同 数转走的项目 的内存求差）
  const 选了 = new Set(选中);
  const 有 = new Set<string>();
  for (const 段 of 分片(客户们, Math.floor(SQL_每段 / 5))) {
    const 行们 = await prisma.project.findMany({
      where: { OR: 段.map((c) => ({ customerId: c.id, pooledAt: null, result: null, ownerId: { notIn: ["", c.salesOwnerId, ...(接手人 ? [接手人] : [])] } })) },
      select: { id: true, customerId: true },
    });
    for (const p of 行们) if (!选了.has(p.id)) 有.add(p.customerId);
  }
  const 有同事的 = [...有].map((customerId) => ({ customerId }));
  return 数转走的项目(有同事的.map((p) => p.customerId), 接手人, 选中);
}

/**
 * 把挑出来的项目转给新负责人，每个项目记一行转让痕（谁、何时、从谁到谁）；返回转了哪几个。
 * 一次改、一次写痕：停用成员一次转一两百个，逐个改会拖到事务超时（企业版 D-36 要求 200 条一次做完）。
 * 下一步（时间 + 文字）企业版跟着项目走、不清，同手动转让（改项目，11-03 A2-3）；不是企业版照旧清掉。
 * 「再不跟进就回公海」的提醒也跟着项目交给新负责人（将回收提醒跟着换人；事务里读不了规则，不再算回收日）。
 * 卡点跟着（B5）：上一位在这些项目卡点上没完成的认领行给新负责人（同 记转让）；离职交接传 false，交给 交接卡点 按它的规则分
 */
export async function 转项目(tx: Prisma.TransactionClient, where: Prisma.ProjectWhereInput, 新: string, 操作人: string, 卡点跟着 = true, 痕说明: string | null = null): Promise<string[]> {
  const 们 = await tx.project.findMany({ where: { AND: [where, { ownerId: { not: 新 } }] }, select: 转项目要的列 });
  return 转这些项目(tx, 们, 新, 操作人, 卡点跟着, 痕说明);
}

const 转项目要的列 = { id: true, name: true, customerId: true, ownerId: true, phase: true, node: true, result: true } as const;
export type 转项目行 = { id: string; name: string; customerId: string; ownerId: string; phase: string; node: string; result: string | null };

/**
 * 转项目 的后半段：项目行（已按「负责人不是新」挑好）已经在手里时直接转。批量转客户（带走一批）一次挑出一段客户的全部项目再一起转，不逐位客户各查各写。
 * 多个项目时「将回收提醒跟着换人」「卡点随项目换人」按整批做（一次查、按项目在内存里对），结果同逐个项目各做一遍；一个项目时走原来的句数
 */
export async function 转这些项目(tx: Prisma.TransactionClient, 们: 转项目行[], 新: string, 操作人: string, 卡点跟着 = true, 痕说明: string | null = null): Promise<string[]> {
  if (!们.length) return [];
  const ids = 们.map((p) => p.id);
  for (const 段 of 分片(ids, 400)) await tx.project.updateMany({ where: { id: { in: 段 } }, data: { ...换负责人(新), ...(企业版() ? {} : { nextStepAt: null, nextStepText: null }) } });
  await 分到人补底价提醒(tx, ids); // E-797：订单项目新分到在职的人补发一次底价提醒（每项目最多一次）
  if (们.length === 1) await 将回收提醒跟着换人(tx, 们[0], 们[0].ownerId || null, 新);
  else await 将回收提醒们跟着换人(tx, 们, 新);
  await tx.projectNodeLog.createMany({ data: 们.map((p) => 转让痕(p, 操作人, p.ownerId, 新, "transfer", 痕说明)) });
  if (卡点跟着) await 卡点随项目们换人(tx, 们.filter((p) => p.ownerId).map((p) => ({ id: p.id, 原: p.ownerId })), 新, 操作人, 转让接手理由);
  return ids;
}

/** 将回收提醒跟着换人 的整批版：这几个项目各自原负责人名下、同客户、没做完、标题以该项目将回收提醒头开头的待办一起给新负责人（结果同逐个项目各做一遍） */
async function 将回收提醒们跟着换人(tx: Prisma.TransactionClient, 们: readonly 转项目行[], 新: string): Promise<void> {
  if (!企业版()) return;
  const 要 = 们.filter((p) => p.ownerId && p.ownerId !== 新);
  if (!要.length) return;
  const 客户们 = [...new Set(要.map((p) => p.customerId))];
  const 人们 = [...new Set(要.map((p) => p.ownerId))];
  const 要改: string[] = [];
  for (const 段 of 分片(客户们, 400)) {
    // 将回收提醒头 都以「项目「」开头，先在库里按这个头筛掉大多数待办，再在内存里按项目名 / 节点名精确对
    const 行 = await 看全部(() => tx.task.findMany({ where: { customerId: { in: 段 }, ownerId: { in: 人们 }, done: false, title: { startsWith: 将回收提醒头前缀 } }, select: { id: true, title: true, customerId: true, ownerId: true } }));
    if (!行.length) continue;
    const 项目按客户 = new Map<string, 转项目行[]>();
    for (const p of 要) (项目按客户.get(p.customerId) ?? 项目按客户.set(p.customerId, []).get(p.customerId)!).push(p);
    for (const t of 行) {
      if ((项目按客户.get(t.customerId) ?? []).some((p) => p.ownerId === t.ownerId && 同名们(p.node).some((n) => t.title.startsWith(将回收提醒头(p.name, n))))) 要改.push(t.id);
    }
  }
  for (const 段 of 分片(要改, 400)) await 看全部(() => tx.task.updateMany({ where: { id: { in: 段 } }, data: { ownerId: 新 } }));
}
const 将回收提醒头前缀 = "项目「";

/**
 * 撤销时把带过来的项目还回去：只还「还在这位客户下、还归现负责人、没进公海」的。
 * 同事负责、正在待分配的也会被带走，所以各还各的：按这个项目最近一行「转给现负责人」的转让痕还给当时的负责人，
 * 找不到痕的（老数据）还给客户原负责人。
 * 企业版按原样回滚（P-撤销-01）：被撤的那行转让痕删掉，不另记一行；卡点认领行照样还回去
 */
export async function 还项目(tx: Prisma.TransactionClient, ids: string[] | undefined, customerId: string | string[], 现: string, 原: string, 操作人: string) {
  if (!ids?.length) return;
  const 客户 = new Set(typeof customerId === "string" ? [customerId] : customerId);
  // id 和客户 IN 同时过千会超 999 个参数：按 id 分段取行，客户在内存里对
  const 们: { id: string; customerId: string; phase: string; node: string; result: string | null }[] = [];
  for (const 段 of 分片(ids, 400)) {
    const 这段 = await tx.project.findMany({ where: { id: { in: 段 }, ownerId: 现, pooledAt: null }, select: { id: true, customerId: true, phase: true, node: true, result: true } });
    们.push(...这段.filter((p) => 客户.has(p.customerId)));
  }
  if (!们.length) return;
  // 转让痕一次查齐，每个项目取最近那行；项目按还给谁分组一次改（原来逐个查、逐个改，一批 N 位客户 × M 个项目）
  const 痕们: { id: string; projectId: string; fromOwnerId: string | null; at: Date }[] = [];
  for (const 段 of 分片(们.map((p) => p.id), 400)) {
    痕们.push(...await tx.projectNodeLog.findMany({ where: { projectId: { in: 段 }, kind: "transfer", toOwnerId: 现 }, select: { id: true, projectId: true, fromOwnerId: true, at: true } }));
  }
  const 痕of = new Map<string, (typeof 痕们)[number]>();
  // 同原来 orderBy [at desc, id desc]：全量查完在内存里排
  for (const l of 痕们.sort((a, b) => b.at.getTime() - a.at.getTime() || (a.id < b.id ? 1 : -1))) if (!痕of.has(l.projectId)) 痕of.set(l.projectId, l);
  const 组 = new Map<string, typeof 们>();
  for (const p of 们) {
    const 还给 = 痕of.get(p.id)?.fromOwnerId ?? 原;
    if (还给 !== 现) 组.set(还给, [...(组.get(还给) ?? []), p]);
  }
  for (const [还给, ps] of 组) {
    for (const 段 of 分片(ps, 400)) await tx.project.updateMany({ where: { id: { in: 段.map((p) => p.id) } }, data: 还负责人(还给) });
    if (企业版()) for (const p of ps) await 卡点随项目换人(tx, p.id, 现, 还给, 操作人, 转让接手理由);
    else for (const p of ps) await 记转让(tx, p, 操作人, 现, 还给);
  }
  if (企业版()) {
    const 删 = [...组.values()].flat().flatMap((p) => { const l = 痕of.get(p.id); return l ? [l.id] : []; });
    for (const 段 of 分片(删, 400)) await tx.projectNodeLog.deleteMany({ where: { id: { in: 段 } } });
  }
}

/**
 * 企业版撤销转客户之前核对（P-撤销-01 按原样回滚，不半撤）：带过来的每一条都还得是转过去时的样子——
 * 还在这几位客户下、还归 新：计划 / 待办没做完，项目没进公海；市场转给销售清掉的待分配还空着、补上的分配方式还是那一格。
 * 被删了、被人改走了、做完了都算对不上。回对不上几条；0 = 都对得上
 */
export async function 带过来对不上(tx: Prisma.TransactionClient, 带过来: 带走的, customerIds: string[], 新: string): Promise<number> {
  // 条数多时按 id 分段取行、客户在内存里对（id 和客户 IN 同时过千会超 999 个参数）
  const 客户 = new Set(customerIds);
  const 数 = async (ids: string[] | undefined, 查: (段: string[]) => Promise<{ customerId: string }[]>) => {
    const 去重 = [...new Set((ids ?? []).filter((x) => typeof x === "string"))];
    if (!去重.length) return 0;
    let 对上 = 0;
    for (const 段 of 分片(去重, 400)) 对上 += (await 查(段)).filter((r) => 客户.has(r.customerId)).length;
    return 去重.length - 对上;
  };
  const 选 = { customerId: true } as const;
  const 差 = await Promise.all([
    数(带过来.计划, (ids) => tx.followPlan.findMany({ where: { id: { in: ids }, ownerId: 新, done: false }, select: 选 })),
    数(带过来.待办, (ids) => tx.task.findMany({ where: { id: { in: ids }, ownerId: 新, done: false }, select: 选 })),
    数([...(带过来.项目 ?? []), ...(带过来.公海项目 ?? [])], (ids) => tx.project.findMany({ where: { id: { in: ids }, ownerId: 新, pooledAt: null }, select: 选 })),
    数(带过来.清待分配?.map((x) => x.id), (ids) => tx.project.findMany({ where: { id: { in: ids }, ownerId: 新, pooledAt: null, result: null, awaitAssignAt: null }, select: 选 })),
    数(带过来.补方式, (ids) => tx.project.findMany({ where: { id: { in: ids }, ownerId: 新, assignMode: 客户层分配方式 }, select: 选 })),
  ]);
  return 差.reduce((a, b) => a + b, 0);
}

/** 转走的是哪几条（撤销时只还这几条，不碰「转之前就归新负责人」的那些——0.46.15 公海复查）。项目可能没有：老版本撤销条上带回来的没这一项 */
export type 带走的 = {
  计划: string[]; 待办: string[]; 商机: string[]; 项目?: string[]; 公海项目?: string[];
  /** 市场转给销售时清掉的待分配（项目 id、原来的时刻）、补上分配方式的项目：撤销按原样还 */
  清待分配?: { id: string; at: string }[]; 补方式?: string[];
  /** 市场转给销售时随客户带过去、分配方式从「暂不分配」改成这次方式的项目（审核 11-18 第 11 项）：撤销还成暂不分配 */
  转方式?: string[];
  /** 公海领取 / 分配时给零项目客户补的潜客培育项目（M-公海-14，nurture.ts 零项目客户补潜客培育）：撤销时没动过的整条删掉 */
  培育?: string[];
  /** 市场转给销售时客户分配空着、补了「指定分配」的客户：撤销还成空 */
  补分配?: string[];
  /** 市场转给销售时从潜客培育推进线索验证的项目（market-assign-node.ts）：撤销推回潜客培育 */
  推节点?: string[];
  /** 计划 / 待办搬之前各自的 carriedFrom（id → 原标，没有 = null）：撤销按它还回去，不是清成空（E-597 四.3）；老记录没有 = 当空 */
  原标?: Record<string, string | null>;
};

/**
 * 同 带走没做完的，另外返回转走的那几条的 id。操作人记在项目的转让痕上，不给就记新负责人。
 * 同一个事务里记一行换负责人（kind 分得出是改负责人、公海领取还是公海分配，见 owner-log-db.ts）
 * kind = assign 是客户层转让（批量转、确认交接、客户页改负责人）：企业版里算市场转客户的走 市场转一位，
 * 结果和项目分配入口一样，待办、计划不搬（X-45 / P-转-10），别的照旧带活。要在换负责人之前就定好的只有 旧，由调用方传。
 * 调用方是先改负责人、再调这里，两步不在一笔事务：市场转客户这一段进事务后再核对客户还归 新，
 * 中间被别人改走（或进了公海）的什么都不动、不记撤销数据，算没转成，id 回在 没转成、个数回在 数.没转成，调用方别按转成了通知和计数。
 * 留下：真按市场转客户转成的那几位，待办、计划还在原负责人名下，分配 / 交接通知据此写条数（P-转-10）；只给通知用，不回浏览器
 */
export async function 带走并记下(换: { customerId: string; 旧: string }[], 新: string, 操作人: string = 新, kind: 换负责人种类 = "assign"): Promise<{ 数: 带走数; 记下: 带走的; 没转成: string[]; 留下: 留下的活[] }> {
  const 攒 = 新攒();
  // 事务外读：事务占着库的唯一连接，事务里读组织会等到超时
  const org = kind === "assign" && 换.length ? await 权限组织() : null;
  for (const { customerId, 旧 } of 换) {
    if (旧 === 新) continue;
    /*
      函数式事务，不用数组式：托管版的 prisma 是按工作区解析的代理，模型方法一调就执行、返回原生 Promise，
      数组式 $transaction 收到它会直接抛错（而那几条已经写进去了）。函数式拿到的 tx 是真客户端，两边都对（2026-10-02 排查 A3）
      先取 id 再按 id 改：同一个事务里，取到的就是改掉的
    */
    /*
      看全部（团队版业务员，lib/team-scope.ts）：业务员把自己的客户交给同事，客户一换负责人他就看不到了，
      限定着查会漏掉这位客户上的商机（商机跟着客户可见），活带不过去（2026-10-04 五人实测）。要转哪几条由上面的条件定，不靠限定
    */
    攒进(攒, customerId, 旧, await 看全部(() => prisma.$transaction((tx) => 带走一位分市场(tx, customerId, 旧, 新, 操作人, kind, org))));
  }
  // 转客户带走了同事的项目（待分配的、在推的）：告诉这位同事（P-转-19）。事务都提交了才发，发不出去不影响转让
  if (攒.同事待分配.length) await 同事待分配随客户通知(操作人, 新, 攒.同事待分配);
  return { 数: 攒.数, 记下: 攒.记下, 没转成: 攒.没转成, 留下: 攒.留下 };
}

/**
 * 同 带走并记下，但在调用方的事务里一次做完：持有上限整批核要和改负责人在同一个事务里（M-公海-18，11-10 公海领取 / 分配；
 * 11-11 起确认转让交接、直接转客户也走这里）。客户负责人调用方已经在这个事务里改成 新。
 * kind = assign（转客户）要算市场转客户的，org 由调用方在事务外读好传进来（事务里读组织会等到超时）；没传 = 不走市场转客户那一支。
 * 不发通知：同事待分配 回给调用方，事务提交了再发（同事待分配随客户通知），回滚了就不发
 */
export async function 带走并记下在事务里(
  tx: Prisma.TransactionClient, 换: { customerId: string; 旧: string }[], 新: string, 操作人: string, kind: 换负责人种类, org: 组织 | null = null, 逐项?: 逐项选项,
): Promise<{ 数: 带走数; 记下: 带走的; 没转成: string[]; 留下: 留下的活[]; 同事待分配: 同事待分配条[] }> {
  const 攒 = 新攒();
  const 转的客户 = new Set<string>();
  // 批量转客户（企业版、转让、不带逐项勾选的同事项目）：不属于市场转客户的那些客户一段一起做，不逐位各查各写（2000 位曾一个事务 4 万句、36 秒）；
  // 一位客户、市场转客户、逐项勾选走原来逐位的写法（句数不变）
  const 一批做的 = 企业版() && kind === "assign" && !逐项?.随转?.length
    ? 换.filter((x) => x.旧 !== 新 && !(org && 算市场转客户(org, { salesOwnerId: x.旧, pool: null }, 新)))
    : [];
  const 批结果 = 一批做的.length >= 2 ? await 看全部(() => 带走一批(tx, 一批做的, 新, 操作人, kind, 逐项)) : new Map<string, 这位带走的>();
  for (const { customerId, 旧 } of 换) {
    if (旧 === 新) continue;
    攒进(攒, customerId, 旧, 批结果.get(customerId) ?? await 看全部(() => 带走一位分市场(tx, customerId, 旧, 新, 操作人, kind, kind === "assign" ? org : null, 逐项, 转的客户)));
  }
  // 1213A-B4：市场转销售的这批客户整批一次重算分配方式（不逐位查库写库），旧 → 新记进 补分配，撤销按它还
  if (转的客户.size) (攒.记下.补分配 ??= []).push(...(await 重算客户分配(tx, [...转的客户])).map(编码还原));
  return 攒;
}

type 这位带走的 = 带走的 & { 项目: string[]; 公海项目: string[]; 留公海?: number; 留别线?: number; 留在原负责人?: boolean; 同事待分配?: 同事待分配条[] };

/**
 * 一位客户（已经归 新）名下的活跟着走。kind = assign 时企业版里算市场转客户的走 市场转一位（结果和项目分配入口一样，待办、计划不搬，X-45 / P-转-10），
 * 进来先核对客户还归 新：中间被别人改走（或进了公海）的什么都不动，回 null = 没转成
 */
async function 带走一位分市场(tx: Prisma.TransactionClient, customerId: string, 旧: string, 新: string, 操作人: string, kind: 换负责人种类, org: 组织 | null, 逐项?: 逐项选项, 转的客户?: Set<string>): Promise<这位带走的 | null> {
  if (org && 算市场转客户(org, { salesOwnerId: 旧, pool: null }, 新)) {
    const 现在 = await tx.customer.findUnique({ where: { id: customerId }, select: { salesOwnerId: true, pool: { select: { customerId: true } } } });
    if (现在?.salesOwnerId !== 新) return null;
    if (!现在.pool) {
      转的客户?.add(customerId);
      return { ...(await 市场转一位(tx, customerId, 旧, 新, 操作人, 客户层分配方式, true, !!转的客户)), 留在原负责人: true };
    }
  }
  return 带走一位(tx, customerId, 旧, 新, 操作人, kind, true, { 同事在推: 逐项?.随转 ?? [], 留痕: 逐项?.留痕 });
}

/** 转客户时上级在转让框里逐项选的（12-22）：随转 = 同事在推的项目里勾了「随客户转」的 id，没勾的保留原负责人；留痕 = 原因 + 最近跟进 + 重复咨询 */
export type 逐项选项 = { 随转?: readonly string[]; 留痕?: ReadonlyMap<string, 转让留痕> };

type 攒着 = { 数: 带走数; 记下: 带走的; 没转成: string[]; 留下: 留下的活[]; 同事待分配: 同事待分配条[] };

function 新攒(): 攒着 {
  return { 数: { 计划和待办: 0, 商机: 0, 项目: 0 }, 记下: { 计划: [], 待办: [], 商机: [], 项目: [], 公海项目: [] }, 没转成: [], 留下: [], 同事待分配: [] };
}

function 攒进(攒: 攒着, customerId: string, 旧: string, 这位: 这位带走的 | null): void {
  const { 数, 记下 } = 攒;
  if (!这位) {
    攒.没转成.push(customerId);
    数.没转成 = 攒.没转成.length;
    return;
  }
  if (这位.留在原负责人) 攒.留下.push({ customerId, 原: 旧 });
  攒.同事待分配.push(...(这位.同事待分配 ?? []));
  if (这位.清待分配?.length) (记下.清待分配 ??= []).push(...这位.清待分配);
  if (这位.补方式?.length) (记下.补方式 ??= []).push(...这位.补方式);
  if (这位.转方式?.length) (记下.转方式 ??= []).push(...这位.转方式);
  if (这位.补分配?.length) (记下.补分配 ??= []).push(...这位.补分配);
  if (这位.推节点?.length) (记下.推节点 ??= []).push(...这位.推节点);
  if (这位.原标) 记下.原标 = { ...记下.原标, ...这位.原标 };
  数.计划和待办 += 这位.计划.length + 这位.待办.length;
  数.商机 += 这位.商机.length;
  数.项目 = (数.项目 ?? 0) + 这位.项目.length + 这位.公海项目.length;
  if (这位.留公海) 数.留公海 = (数.留公海 ?? 0) + 这位.留公海;
  if (这位.留别线) 数.留别线 = (数.留别线 ?? 0) + 这位.留别线;
  记下.项目!.push(...这位.项目);
  记下.公海项目!.push(...这位.公海项目);
  记下.计划.push(...这位.计划);
  记下.待办.push(...这位.待办);
  记下.商机.push(...这位.商机);
}

/**
 * 换负责人时不跟着转的系统提醒（待办的查询条件）。分配通知数「客户上还有几条待办」也用这份，不算这些。
 * 超时收回的提醒是给原负责人的，不跟着转（企业版单项目客户随项目进了公海，领客户时提醒别落到新负责人头上）；
 * AI 建档撞号的提醒同理：是告诉原负责人「某某撞了你的客户」，客户转给触发人后跟过去就成了「你撞了你自己」（11-04 线上）；
 * 离职交接例外：接手人接的是原负责人的位置，撞号还得有人核对，跟着交过去
 */
/**
 * 撤销转让 / 分配时把带过来的计划、待办还给原负责人，标还成搬之前的（带过来.原标，没有 = 空）。
 * 客户限定 customerId（单个或 in）；现 = 现在挂着的人，还在他名下、没做完的才还
 */
export async function 还带过来的活(tx: Prisma.TransactionClient, 带: 带走的, customerId: string | { in: string[] }, 现: string, 还给: string): Promise<void> {
  // 还原单是前端带回来的、不可信：原标只认真实成员姓名（不是就当空，免得乱写的字落进别人待办 / 喂给对方 AI）；
  // 只还「这次带过来」的：现在的标 = 原负责人姓名（转让时刚标的）；将回收提醒转让时不标，按标题认
  const 传来 = [...new Set(Object.values(带.原标 ?? {}).filter((v): v is string => typeof v === "string" && !!v).map((v) => v.slice(0, 100)))];
  const 真名 = new Set(传来.length ? (await tx.user.findMany({ where: { name: { in: 传来 } }, select: { name: true } })).map((u) => u.name) : []);
  const 还给名 = (await tx.user.findUnique({ where: { id: 还给 }, select: { name: true } }))?.name ?? null;
  const 分 = (idList: string[]) => {
    const m = new Map<string | null, string[]>();
    for (const id of idList) { const v: unknown = 带.原标?.[id]; const k = typeof v === "string" && v && 真名.has(v.slice(0, 100)) ? v.slice(0, 100) : null; m.set(k, [...(m.get(k) ?? []), id]); }
    return m;
  };
  // 计划、待办的 id 和客户 IN 同时过千会超参数：按 id 分段查出归属客户，在内存里对上这几位，再按 id 分段改（bulk-undo-longer）
  const 这几位 = typeof customerId === "string" ? new Set([customerId]) : new Set(customerId.in);
  const 计划们 = new Set((await 分段查(带.计划, (段) => tx.followPlan.findMany({ where: { id: { in: 段 }, ownerId: 现, done: false, ...(还给名 ? { carriedFrom: 还给名 } : {}) }, select: { id: true, customerId: true } }))).filter((x) => x.customerId && 这几位.has(x.customerId)).map((x) => x.id));
  const 待办们 = new Set((await 分段查(带.待办, (段) => tx.task.findMany({ where: { id: { in: 段 }, ownerId: 现, done: false }, select: { id: true, customerId: true, title: true, carriedFrom: true } }))).filter((t) => t.customerId && 这几位.has(t.customerId)).filter((t) => 是将回收提醒(t.title) || (!!还给名 && t.carriedFrom === 还给名) || !还给名).map((t) => t.id));
  for (const [标, ids] of 分(带.计划.filter((id) => 计划们.has(id)))) for (const 段 of 分片(ids)) await tx.followPlan.updateMany({ where: { id: { in: 段 }, ownerId: 现, done: false }, data: { ownerId: 还给, carriedFrom: 标 } });
  for (const [标, ids] of 分(带.待办.filter((id) => 待办们.has(id)))) for (const 段 of 分片(ids)) await tx.task.updateMany({ where: { id: { in: 段 }, ownerId: 现, done: false }, data: { ownerId: 还给, carriedFrom: 标 } });
}

/** 重建「这次转让带走的」时，转让痕和换负责人记录之间允许差的毫秒数（同一笔事务里先转项目、后记换负责人，时刻差几毫秒） */
const 重建窗毫秒 = 120_000;

/**
 * 第三方撤回（条线总管理，P-转-59）拿不到浏览器带回的「带过来」清单，服务端重建（M-公海-48「撤销 = 没发生过」）：
 *   - 计划 / 待办：现在还归接手方、没做完、carriedFrom = 原负责人姓名、且是转让那一刻之后才写的（更新时刻不早于转让前窗口）；
 *     转让之前就在接手方名下的（carriedFrom 空或别人）不动；接手方之后改走了负责人的，归属对不上，也不动。将回收提醒转让时不标 carriedFrom，不还
 *   - 项目：现在还归接手方、没进公海，且最近一行「转给接手方」的转让痕落在转让时刻前后窗口内、从原负责人或别的同事手里转来（还项目 按痕各还各的）
 * 项目转让痕只认发起人做的（操作人 = 发起人）：窗口内别人另做的转让不还
 * 注意：重建还原后 carriedFrom 会被清空（发起人自撤会恢复转让前的 carriedFrom 标记，这里拿不到转让前的值）
 * 返回的结构可直接交给 还带过来的活 / 还项目；发起人自撤（撤销改负责人）仍用浏览器带回的清单，行为不变
 */
export async function 重建带走的(tx: Prisma.TransactionClient, customerId: string, 原负责人: string, 接手方: string, 转让时刻: Date, 发起人: string): Promise<带走的> {
  const 名 = (await tx.user.findUnique({ where: { id: 原负责人 }, select: { name: true } }))?.name;
  const 起 = new Date(转让时刻.getTime() - 重建窗毫秒);
  const 计划 = 名 ? (await tx.followPlan.findMany({ where: { customerId, ownerId: 接手方, done: false, carriedFrom: 名, updatedAt: { gte: 起 } }, select: { id: true } })).map((x) => x.id) : [];
  const 待办 = 名 ? (await tx.task.findMany({ where: { customerId, ownerId: 接手方, done: false, carriedFrom: 名, updatedAt: { gte: 起 } }, select: { id: true } })).map((x) => x.id) : [];
  const 止 = new Date(转让时刻.getTime() + 重建窗毫秒);
  const 候选 = await tx.project.findMany({ where: { customerId, ownerId: 接手方, pooledAt: null }, select: { id: true } });
  const 项目: string[] = [];
  for (const 段 of 分片(候选.map((p) => p.id), 400)) {
    const 痕们 = await tx.projectNodeLog.findMany({ where: { projectId: { in: 段 }, kind: "transfer", toOwnerId: 接手方, userId: 发起人 }, select: { projectId: true, at: true, id: true }, orderBy: [{ at: "desc" }, { id: "desc" }] });
    const 最近 = new Map<string, Date>();
    for (const l of 痕们) if (!最近.has(l.projectId)) 最近.set(l.projectId, l.at);
    for (const [id, at] of 最近) if (at >= 起 && at <= 止) 项目.push(id);
  }
  return { 计划, 待办, 商机: [], 项目 };
}

export function 不跟着转的提醒(kind: 换负责人种类): Prisma.TaskWhereInput[] {
  return [收回提醒尾, 旧收回提醒尾, ...(kind === "deactivate" ? [] : [撞号提醒尾])].map((尾) => ({ NOT: { title: { endsWith: 尾 } } }));
}

/**
 * 带走并记下 里一位客户的那一段，放在调用方自己的事务里做（市场分给销售时客户和项目在同一笔事务里换人；事务里不能再开事务）。
 * 调用方自己管限定（要转哪几条由条件定，不靠限定）。调用前客户要已经归 新（带走公海项目 按这个认）。
 *
 * 旧 可能是占位账号（公海里的客户，M-公海-03）：活都还在进公海前那位名下，按 公海前负责人 找；换负责人记录照旧记 旧 → 新。
 * 项目（企业版）：
 *   都带原负责人自己的；
 *   kind = assign（转客户，含市场首次分给销售）：再加线索公海里的，和同事在推的（同事在推的项目：没结局、不在待分配；P-转-07 Even 口径，
 *     用户 11-10 定统一按 Even），撤销按转让痕还回各自的同事；已有结局的同事项目不动；
 *   assign、deactivate（离职转交）：再加同事负责、正在待分配的（建的人只是占着那一格），随客户给接手人并清待分配，撤销按 清待分配 还；
 *     原负责人自己占着待分配的，跟着转后同样清待分配（P-转-20），撤销同样按 清待分配 还；
 *   deactivate：再加已停用同事负责、没结局的（P-转-18，11-09 定），接手人再定继续还是放回公海；
 *   claim / pool-assign（从客户公海领 / 分）：线索公海里的由调用方 领客户带走公海项目 带（M-公海-05）；
 * 留下待办计划（只有市场转给销售传，X-18 / X-45 / P-转-10）：原负责人的待办、计划不搬、不关，还归他；
 * 客户负责人、项目、公海项目、联系人（跟客户走）照走。别的入口不传，照旧带活
 * 项目痕（同样只有市场转给销售传）：被带走的项目那行转让痕记这一句，「我分出去的」按它认
 * 记录种类（同样只有市场转给销售传 market-assign）：换负责人记录记成「分配」、不算转客户（P-转-03、P-公海-11）；带什么照 kind
 */
export async function 带走一位(tx: Prisma.TransactionClient, customerId: string, 旧: string, 新: string, 操作人: string, kind: 换负责人种类, 带项目 = true, 选项: { 留下待办计划?: boolean; 项目痕?: string; 记录种类?: 换负责人种类; 同事在推?: "全带" | readonly string[]; 留痕?: ReadonlyMap<string, 转让留痕> } = {}) {
  const 企 = 企业版();
  const 实际旧 = 企 ? await 公海前负责人(tx, customerId, 旧) : 旧;
  const 留下 = 选项.留下待办计划 === true;
  // 1212A-70b / 70f：名下别线（和接手人不同线）的项目不随客户带走，留在原负责人名下；挂在这些项目上的待办、跟进计划也留下（认法 project/carry-stay.ts）
  // 非企业版没有业务线规矩：项目照旧跟着客户走，不留别线（1212A-70i，和 main 一致）
  const 别线 = 带项目 && 企 ? await 别线项目们(tx, customerId, 新, [实际旧, 旧]) : { 都: new Set<string>(), 留下数: 0 };
  const 留 = 带项目 && 企 && !留下 ? await 建留下判(tx, [customerId], 别线.都) : null;
  const 计划们 = 留下 ? [] : (await tx.followPlan.findMany({ where: { customerId, ownerId: 实际旧, done: false }, select: { id: true, carriedFrom: true, customerId: true, subject: true, projectId: true, afterSaleProjectId: true } })).filter((x) => !留?.计划(x));
  const 待办们 = 留下 ? [] : (await tx.task.findMany({ where: { customerId, ownerId: 实际旧, done: false, AND: 不跟着转的提醒(kind) }, select: { id: true, title: true, carriedFrom: true, customerId: true } })).filter((x) => !留?.待办(x));
  const 计划 = 计划们.map((x) => x.id);
  const 待办 = 待办们.map((x) => x.id);
  // 搬之前各自的标：撤销按它还（不是清成空）
  const 原标: Record<string, string | null> = {};
  for (const x of [...计划们, ...待办们]) 原标[x.id] = x.carriedFrom ?? null;
  // 商机不再跟着转（11-11）：企业版只用项目，商机表由启动清理（lib/enterprise/legacy-cleanup.ts）清空；撤销数据里这一格留着空数组，老撤销条照样认
  const 商机: string[] = [];
  if (计划.length) await tx.followPlan.updateMany({ where: { id: { in: 计划 } }, data: { ownerId: 新 } });
  if (待办.length) await tx.task.updateMany({ where: { id: { in: 待办 } }, data: { ownerId: 新 } });
  // 系统提醒（将回收提醒）不标「接手带来」：不是原负责人答应的活
  if (实际旧 !== 新) await 标接手带来(tx, { 待办: 待办们.filter((t) => !是将回收提醒(t.title)).map((t) => t.id), 计划 }, 实际旧);
  const 转客户 = 企业版() && kind === "assign";
  // 跟着客户转过去的项目，留痕原因都带个开头（超时未跟进自动转靠它认「跟着带过去的」，不起算）：离职交接 / 跟着客户；市场转给销售传 随客户痕
  const 项目痕 = 选项.项目痕 ?? (kind === "deactivate" ? 离职交接痕 : 跟着客户痕);
  // 同事负责、正在待分配的（用户 11-09 定）：先查（原负责人自己的转完也归 新，不能混进来）；转项目 跳过接手人自己占着的，那些只清状态
  // 公海项目另见 带走公海项目（只带接手人本线的）
  const 不带别线 = (w: Prisma.ProjectWhereInput): Prisma.ProjectWhereInput => (别线.都.size ? { AND: [w, ...[...别线.都].map((id) => ({ id: { not: id } }))] } : w);
  const 待分配 = 带项目 && 企业版() && (kind === "assign" || kind === "deactivate")
    ? await tx.project.findMany({ where: 不带别线({ customerId, pooledAt: null, awaitAssignAt: { not: null }, ownerId: { notIn: [实际旧, 旧, ""] } }), select: { id: true, awaitAssignAt: true, ownerId: true } })
    : [];
  // 同事在推的（转客户才带）：先查出各自负责人，事务提交后通知（P-转-19）
  // 12-22 起默认不带：只有市场首次分给销售（全带，照旧）和转让框里上级逐项勾了「随客户转」的那几个（id 列表）才带
  const 要带在推 = 选项.同事在推 === "全带" ? 同事在推的项目(customerId, 实际旧, 新) : Array.isArray(选项.同事在推) && 选项.同事在推.length ? { AND: [同事在推的项目(customerId, 实际旧, 新), { id: { in: [...选项.同事在推] } }] } : null;
  const 在推 = 带项目 && 转客户 && 要带在推 ? await tx.project.findMany({ where: 不带别线(要带在推), select: { id: true, ownerId: true } }) : [];
  // 原负责人自己占着、正在待分配的（P-转-20、X-68 / X-84）：转项目 之前查（转完负责人就是 新 了），跟着下面一起转，转了的清待分配；
  // 不发同事通知（是他自己的），撤销按 清待分配 还。有结局的不碰（撤销核对和 还待分配状态 只认没结局的）
  const 自己待分配 = 带项目 && 企业版() && (kind === "assign" || kind === "deactivate") && 实际旧 && 实际旧 !== 新
    ? await tx.project.findMany({ where: 不带别线({ customerId, pooledAt: null, result: null, awaitAssignAt: { not: null }, ownerId: { in: [实际旧, 旧] } }), select: { id: true, awaitAssignAt: true } })
    : [];
  // 带项目=false：没开项目模式的离职交接只交客户，不改项目（11-03 B7-2）
  const 项目 = 带项目 ? await 转项目(tx, 不带别线(跟着客户转的项目(customerId, [...new Set([实际旧, 旧])])), 新, 操作人, true, 项目痕) : [];
  // 转项目 换负责人时已清待分配（owner-write.ts 换负责人，P-转-21）；这里只记下转了哪几个、原来的时刻，撤销按 清待分配 还
  const 清自己的 = 自己待分配.filter((p) => 项目.includes(p.id));
  const 同事在推 = 在推.length ? await 转项目(tx, { id: { in: 在推.map((p) => p.id) } }, 新, 操作人, true, 项目痕) : [];
  const 留数 = { 留公海: 0, 必按线: true };
  const 公海项目 = 带项目 && 转客户 ? await 带走公海项目(tx, [customerId], 新, 操作人, undefined, 项目痕, undefined, undefined, 留数) : [];
  const 同事待分配 = 待分配.length ? await 转项目(tx, { id: { in: 待分配.map((p) => p.id) } }, 新, 操作人, true, 项目痕) : [];
  if (待分配.length) await tx.project.updateMany({ where: { id: { in: 待分配.map((p) => p.id) } }, data: { awaitAssignAt: null } });
  const 停用 = 带项目 && 企业版() && kind === "deactivate" ? await 停用的同事(tx, [实际旧, 新]) : [];
  const 停用同事 = 停用.length
    ? await 转项目(tx, 不带别线({ customerId, pooledAt: null, result: null, awaitAssignAt: null, ownerId: { in: 停用 } }), 新, 操作人, true, 项目痕)
    : [];
  await 记换负责人(tx, [{ customerId, from: 旧, to: 新 }], 操作人, 选项.记录种类 ?? kind, 选项.留痕);
  return {
    计划, 待办, 原标, 商机, 项目: [...项目, ...同事待分配, ...同事在推, ...停用同事], 公海项目, 留公海: 留数.留公海, 留别线: 别线.留下数, 清待分配: [...待分配, ...清自己的].map((p) => ({ id: p.id, at: p.awaitAssignAt!.toISOString() })),
    // 随客户换了负责人的同事项目（待分配的 + 在推的）：事务提交后通知各自的同事（P-转-19）；接手人自己占着的只清了状态，不算
    同事待分配: [
      ...待分配.filter((p) => p.ownerId !== 新).map((p): 同事待分配条 => ({ id: p.id, 原: p.ownerId, customerId })),
      ...在推.filter((p) => 同事在推.includes(p.id)).map((p): 同事待分配条 => ({ id: p.id, 原: p.ownerId, customerId, 在推: true })),
    ],
  };
}

/**
 * 带走一位 的整批版（只给企业版转客户 kind = assign、不带逐项勾选同事项目、也不是市场转客户的那些客户，带走并记下在事务里 挑好再交进来）：
 * 每段 400 位客户一起读、一起写，结果（每位客户带走了什么）和逐位调 带走一位 一字不差。写的顺序仍是：计划 → 待办 → 标接手带来 → 原负责人的项目 → 线索公海项目 → 同事待分配项目 → 清待分配 → 换负责人记录；
 * 各位客户的数据互不相干，读都先于写（和逐位时每位客户自己的先后一致）。别线项目要判留下的客户（少见）仍逐位建 留下判
 */
async function 带走一批(tx: Prisma.TransactionClient, 换: { customerId: string; 旧: string }[], 新: string, 操作人: string, kind: 换负责人种类, 逐项?: 逐项选项): Promise<Map<string, 这位带走的>> {
  const 出 = new Map<string, 这位带走的>();
  for (const 段 of 分片(换, 400)) {
    const ids = 段.map((x) => x.customerId);
    const 实际旧of = await 公海前负责人们(tx, 段.map((x) => ({ id: x.customerId, 旧: x.旧 })));
    const 主 = (c: string) => 实际旧of.get(c)!;
    const 旧of = new Map(段.map((x) => [x.customerId, x.旧]));
    const 主们 = (c: string) => [...new Set([主(c), 旧of.get(c)!])];
    // 别线项目：接手人线的另一条线上的项目留在原负责人名下（别线项目们 的整批版）
    const 判 = await 别线判(tx, 新);
    const 别线行 = 判 ? await tx.project.findMany({ where: { AND: [{ customerId: { in: ids } }, 判] }, select: { id: true, ownerId: true, result: true, customerId: true } }) : [];
    const 别线都 = new Map<string, Set<string>>();
    const 留下数 = new Map<string, number>();
    for (const p of 别线行) {
      (别线都.get(p.customerId) ?? 别线都.set(p.customerId, new Set()).get(p.customerId)!).add(p.id);
      if (算留别线(p, 主们(p.customerId))) 留下数.set(p.customerId, (留下数.get(p.customerId) ?? 0) + 1);
    }
    const 都 = (c: string) => 别线都.get(c) ?? new Set<string>();
    const 留判 = new Map<string, Awaited<ReturnType<typeof 建留下判>>>();
    for (const c of ids) if (都(c).size) 留判.set(c, await 建留下判(tx, [c], 都(c)));
    const 全主 = [...new Set(ids.flatMap((c) => 主们(c)))];
    // 没做完的计划、待办（原负责人名下；别线项目上的留下）
    const 计划行 = await tx.followPlan.findMany({ where: { customerId: { in: ids }, ownerId: { in: 全主 }, done: false }, select: { id: true, carriedFrom: true, customerId: true, subject: true, projectId: true, afterSaleProjectId: true, ownerId: true } });
    const 待办行 = await tx.task.findMany({ where: { customerId: { in: ids }, ownerId: { in: 全主 }, done: false, AND: 不跟着转的提醒(kind) }, select: { id: true, title: true, carriedFrom: true, customerId: true, ownerId: true } });
    const 计划of = new Map<string, typeof 计划行>(), 待办of = new Map<string, typeof 待办行>();
    for (const x of 计划行) if (x.ownerId === 主(x.customerId) && !留判.get(x.customerId)?.计划(x)) (计划of.get(x.customerId) ?? 计划of.set(x.customerId, []).get(x.customerId)!).push(x);
    for (const x of 待办行) if (x.ownerId === 主(x.customerId) && !留判.get(x.customerId)?.待办(x)) (待办of.get(x.customerId) ?? 待办of.set(x.customerId, []).get(x.customerId)!).push(x);
    // 待分配项目：同事负责的（随客户给接手人并清待分配）、原负责人自己占着的（跟着转后同样清）
    const 待分配行 = await tx.project.findMany({ where: { customerId: { in: ids }, pooledAt: null, awaitAssignAt: { not: null } }, select: { id: true, awaitAssignAt: true, ownerId: true, customerId: true, result: true } });
    const 同事待分配of = new Map<string, typeof 待分配行>(), 自己待分配of = new Map<string, typeof 待分配行>();
    for (const p of 待分配行) {
      const c = p.customerId;
      if (都(c).has(p.id)) continue;
      if (!主们(c).includes(p.ownerId) && p.ownerId !== "") (同事待分配of.get(c) ?? 同事待分配of.set(c, []).get(c)!).push(p);
      if (p.result === null && 主(c) && 主(c) !== 新 && [主(c), 旧of.get(c)!].includes(p.ownerId)) (自己待分配of.get(c) ?? 自己待分配of.set(c, []).get(c)!).push(p);
    }
    // 原负责人自己的项目（线索公海的另走）
    const 项目行 = await tx.project.findMany({ where: { customerId: { in: ids }, pooledAt: null, ownerId: { in: 全主, not: 新 } }, select: 转项目要的列 });
    const 项目of = new Map<string, 转项目行[]>();
    for (const p of 项目行) if (主们(p.customerId).includes(p.ownerId) && !都(p.customerId).has(p.id)) (项目of.get(p.customerId) ?? 项目of.set(p.customerId, []).get(p.customerId)!).push(p);

    // ── 写 ──
    const 计划ids = ids.flatMap((c) => (计划of.get(c) ?? []).map((x) => x.id));
    const 待办ids = ids.flatMap((c) => (待办of.get(c) ?? []).map((x) => x.id));
    for (const 片 of 分片(计划ids, 400)) await tx.followPlan.updateMany({ where: { id: { in: 片 } }, data: { ownerId: 新 } });
    for (const 片 of 分片(待办ids, 400)) await tx.task.updateMany({ where: { id: { in: 片 } }, data: { ownerId: 新 } });
    // 系统提醒（将回收提醒）不标「接手带来」；按原负责人分组各标一次
    const 按主 = new Map<string, { 待办: string[]; 计划: string[] }>();
    for (const c of ids) {
      if (主(c) === 新) continue;
      const g = 按主.get(主(c)) ?? 按主.set(主(c), { 待办: [], 计划: [] }).get(主(c))!;
      g.待办.push(...(待办of.get(c) ?? []).filter((t) => !是将回收提醒(t.title)).map((t) => t.id));
      g.计划.push(...(计划of.get(c) ?? []).map((x) => x.id));
    }
    for (const [人, g] of 按主) {
      for (const 片 of 分片(g.待办, 400)) await 标接手带来(tx, { 待办: 片 }, 人);
      for (const 片 of 分片(g.计划, 400)) await 标接手带来(tx, { 计划: 片 }, 人);
    }
    const 转的 = await 转这些项目(tx, ids.flatMap((c) => 项目of.get(c) ?? []), 新, 操作人, true, 跟着客户痕);
    const 项目of客户 = new Map<string, string[]>();
    const 转了 = new Set(转的);
    for (const c of ids) 项目of客户.set(c, (项目of.get(c) ?? []).filter((p) => 转了.has(p.id)).map((p) => p.id));
    const 留数 = { 留公海: 0, 必按线: true };
    const 归属 = new Map<string, string>();
    await 带走公海项目(tx, ids, 新, 操作人, undefined, 跟着客户痕, undefined, undefined, 留数, 归属);
    const 公海of = new Map<string, string[]>();
    for (const [pid, c] of 归属) (公海of.get(c) ?? 公海of.set(c, []).get(c)!).push(pid);
    const 同事待分配ids = ids.flatMap((c) => (同事待分配of.get(c) ?? []).map((p) => p.id));
    const 同事转了 = new Set<string>();
    for (const 片 of 分片(同事待分配ids, 400)) for (const id of await 转项目(tx, { id: { in: 片 } }, 新, 操作人, true, 跟着客户痕)) 同事转了.add(id);
    const 待分配全ids = 同事待分配ids;
    for (const 片 of 分片(待分配全ids, 400)) await tx.project.updateMany({ where: { id: { in: 片 } }, data: { awaitAssignAt: null } });
    await 记换负责人(tx, 段.map((x) => ({ customerId: x.customerId, from: x.旧, to: 新 })), 操作人, kind, 逐项?.留痕);

    // ── 每位客户带走了什么 ──
    for (const c of ids) {
      const 计划们 = 计划of.get(c) ?? [], 待办们 = 待办of.get(c) ?? [];
      const 原标: Record<string, string | null> = {};
      for (const x of [...计划们, ...待办们]) 原标[x.id] = x.carriedFrom ?? null;
      const 项目 = 项目of客户.get(c) ?? [];
      const 同事们 = 同事待分配of.get(c) ?? [];
      const 清自己的 = (自己待分配of.get(c) ?? []).filter((p) => 项目.includes(p.id));
      const 同事项目 = 同事们.filter((p) => 同事转了.has(p.id)).map((p) => p.id);
      出.set(c, {
        计划: 计划们.map((x) => x.id), 待办: 待办们.map((x) => x.id), 原标, 商机: [],
        项目: [...项目, ...同事项目], 公海项目: 公海of.get(c) ?? [], 留公海: 0, 留别线: 留下数.get(c) ?? 0,
        清待分配: [...同事们, ...清自己的].map((p) => ({ id: p.id, at: p.awaitAssignAt!.toISOString() })),
        同事待分配: 同事们.filter((p) => p.ownerId !== 新).map((p): 同事待分配条 => ({ id: p.id, 原: p.ownerId, customerId: c })),
      });
    }
    // 这一段线索公海里留下没带的项目总数（逐位时各位各记，攒进 里本来就是求和）：记在这一段第一位客户上
    const 首 = 出.get(ids[0]);
    if (首) 首.留公海 = 留数.留公海;
  }
  return 出;
}

/**
 * 同一笔事务里：这几位客户（已经归 新）名下还在线索公海里的项目一起归 新——负责人改成 新、出公海、清下一步，
 * 每个记一行 pool-claim（同单独领项目）。不在公海里的不碰（那些归谁由 带走一位 管）。
 * 带待办：每个项目进公海时关掉的那批待办照勾重新打开（carry-tasks.ts），几条写进各自那行 pool-claim
 */
export async function 带走公海项目(tx: Prisma.TransactionClient, customerIds: string[], 新: string, 操作人: string, 带待办?: boolean, 痕说明: string | null = null, 冷却设置传入?: 冷却设置, 现在: Date = new Date(), 留数?: { 留公海: number; 必按线?: boolean }, 归属?: Map<string, string>): Promise<string[]> {
  // 只认现在真归 新 的客户：领的事务和这里之间又被人改给了别人的不带
  // 带否定条件 Prisma 不会自己拆批，一次分过 999 位客户报 P2029（11-03 B2-3）：500 位一批查
  let 全部们 = await 分段查(customerIds, (段) => tx.project.findMany({ where: { customerId: { in: 段 }, pooledAt: { not: null }, customer: { salesOwnerId: 新 } },
    select: { id: true, ownerId: true, phase: true, node: true, result: true, customerId: true, name: true, pooledAt: true },
  }));
  // 公海按业务线开着（P-公海-21 / P-公海-28）：只带接手人这条线的公海项目，别线的留在公海由对应线单独领；关着 / 接手人没设线 = 读带线 回 null，不筛
  const 带线 = 全部们.length ? await 读带线(tx, 新, 留数?.必按线 === true) : null;
  if (带线) {
    const 本线 = new Set((await 分段查(全部们.map((p) => p.id), (段) => tx.project.findMany({ where: { AND: [{ id: { in: 段 } }, 公海项目带线条件(带线)] }, select: { id: true } }))).map((x) => x.id));
    const 留 = 全部们.filter((p) => !本线.has(p.id));
    if (留.length && 留数) 留数.留公海 += 留.length;
    全部们 = 全部们.filter((p) => 本线.has(p.id));
  }
  // E-926 二：领客户带公海项目——项目名单里领取人还在冷却的，留在公海不带（设置 领客户项目留公海，默认开；X-36 / M-公海-05 例外）。设置由调用方事务前读好传入；没传就用 tx 自己读那一行（不走 getSetting：缓存失效会走全局 prisma，事务占着唯一连接会等到超时），项目名单一次批量读
  let 们 = 全部们;
  if (能力("customer-pool") && 全部们.length) {
    const 设置 = 冷却设置传入 ?? (await 读冷却设置(tx));
    if (设置.领客户项目留公海) {
      const 事件们 = await 项目收回事件们(tx, 全部们.map((p) => p.id));
      们 = 全部们.filter((p) => !领客户项目应留公海(事件们.get(p.id) ?? [], 新, 现在, 设置));
    }
  }
  if (!们.length) return [];
  const ids = 们.map((p) => p.id);
  if (归属) for (const p of 们) 归属.set(p.id, p.customerId); // 整批版（带走一批）要知道每个项目是哪位客户的
  await tx.project.updateMany({ where: { id: { in: ids } }, data: { ...换负责人(新), pooledAt: null, nextStepAt: null, nextStepText: null } });
  await 分到人补底价提醒(tx, ids); // E-797
  // 公海里的项目 ownerId 是空的（企业版进公海清负责人）：从谁 记留痕里的历史负责人
  const 原 = await 历史负责人们(tx, ids);
  const 痕: Map<string, string | null> = new Map();
  for (const p of 们) 痕.set(p.id, 待办痕(带待办, await 换负责人待办(tx, p, 原.get(p.id) ?? null, 新, 带待办)));
  await tx.projectNodeLog.createMany({ data: 们.map((p) => 转让痕(p, 操作人, 原.get(p.id) ?? (p.ownerId || null), 新, "pool-claim", 接上待办痕(痕说明, 痕.get(p.id) ?? null))) });
  // B5：历史负责人没完成的卡点认领行给领走的人（同单独领项目走 记转让）
  for (const p of 们) {
    const 从 = 原.get(p.id) ?? p.ownerId;
    if (从) await 卡点随项目换人(tx, p.id, 从, 新, 操作人, 公海领走接手理由);
  }
  // 出了公海 = 又在推，客户状态按在推项目优先重算（cust-status-auto-db.ts 进出公海重算）
  await 进出公海重算(tx, 们.map((p) => p.customerId));
  return ids;
}


/**
 * 1212A-70b：这位客户名下、不在公海里的项目里，哪些和接手人不同线（项目自己的标签，没标按负责人取法，同 项目属线条件）：转客户时它们留在原负责人名下、不随客户带走。
 * 接手人没设线 = 都不算别线（跨线转让在入口已拒，这里只是保险）。留下数 = 其中本来会被带走的（原负责人自己的、没结局的），说给结果用
 */
async function 别线项目们(tx: Prisma.TransactionClient, customerId: string, 新: string, 旧们: readonly string[]): Promise<{ 都: Set<string>; 留下数: number }> {
  const 判 = await 别线判(tx, 新);
  if (!判) return { 都: new Set(), 留下数: 0 };
  const 们 = await tx.project.findMany({ where: { AND: [{ customerId }, 判] }, select: { id: true, ownerId: true, result: true } });
  return { 都: new Set(们.map((p) => p.id)), 留下数: 们.filter((p) => 算留别线(p, 旧们)).length };
}

/**
 * 「另有 N 个别线项目留在原负责人名下」的数法（1212A-70i，四处共用：发起前提示 / 发起回执、离职带走一批、转让预览、转让带走一位）：
 * 别线项目（别线判：不在公海、没删、项目线和接手人不同）里，只数原负责人自己的、没结局的；同事的、已结束的不算
 */
export const 留别线项目条件 = (原负责人们: readonly string[]): Prisma.ProjectWhereInput => ({ OR: 原负责人们.map((o) => ({ ownerId: o })), result: null }); // 一两个人，不用 in（P2029 守卫）
export const 算留别线 = (p: { ownerId: string; result: string | null }, 原负责人们: readonly string[]): boolean => 原负责人们.includes(p.ownerId) && p.result == null;

/** 「别线项目」的 where（不在公海、没删、项目线和接手人不同）：真转和预览共用一处。接手人没设线 = null */
export async function 别线判(db: Pick<Prisma.TransactionClient, "entMember">, 新: string): Promise<Prisma.ProjectWhereInput | null> {
  const 我 = await db.entMember.findUnique({ where: { userId: 新 }, select: { line: true } });
  if (!我 || (我.line !== "内贸" && 我.line !== "外贸")) return null;
  const 另 = 我.line === "内贸" ? "外贸" : "内贸";
  const 外 = await db.entMember.findMany({ where: { line: "外贸" }, select: { userId: true } });
  return { AND: [{ pooledAt: null, deletedAt: null }, 项目属线条件(另, 外.map((x) => x.userId)) as Prisma.ProjectWhereInput] };
}
