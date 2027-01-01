/**
 * 老客户再次咨询、客户负责人接不了 → 交他的直属上级手动指定（客户 E-1416 第 04 条，T-0577）。三条路共用这一个收尾：
 * 出口 C 负责人接不了 / 到持有上限（customers/repeat-inquiry-actions.ts）、确认卡和没有确认卡的入口（repeat-inquiry-v1-run.ts 接不了转手动指定）。
 * 只留「未建线索」待补建记录 + 发通知；从不写项目、分配、沟通，不收回公海、不挑人。处理在 repeat-unbuilt.ts，90 分钟再提醒在 repeat-unbuilt-clock.ts
 */
import { prisma, defaultClient } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { 读的我, 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 客户编号显示 } from "@/lib/customer-no";
import { FOLLOW_TYPE_MAP } from "@/lib/constants";
import type { 规整好的沟通 } from "@/lib/project-core/wizard";
import type { 组织 } from "@/lib/project-core/org-core";
import type { 认好的对接人 } from "./dedupe-claim";
import { 没建记台账, type 未建线索记录 } from "./dupe-ledger";
import { 并进未建, 条件写未建, 待补建标 } from "@/lib/biz-core/unbuilt-record";
import { notify } from "./notify";
import { 待补建栏链接 } from "./repeat-unbuilt";
import { 待指定线, 待指定收件人, 负责人到上限话, 出口C没人接话, 待补建没写成话, 待补建没写成交的人话 } from "./repeat-inquiry";

export const 待补建对接人 = (x: 认好的对接人): 未建线索记录["对接人"] =>
  "挂" in x ? { 撞上的联系人: x.挂 } : { 新建: { 名字: x.建.name, 职务: x.建.position } };

/** 这次咨询已经留着一条未处理的（别的号码键、别的入口记的也算）：并进去，不多留、不再通知。没有，或刚被人处理了 = false，照常记 */
async function 已留着(customerId: string, 记录: 未建线索记录): Promise<boolean> {
  const 行们 = await 看全部(() => prisma.entDupeHit.findMany({ where: { userId: 记录.交的人.id, customerId, unbuilt: { contains: 待补建标 } }, select: { id: true, unbuilt: true } }));
  for (const 行 of 行们) {
    const 并 = 并进未建(行.unbuilt, 记录);
    if (并 && (并 === 行.unbuilt || (await 条件写未建(prisma, 行.id, 行.unbuilt!, 并)))) return true;
  }
  return false;
}

/**
 * 整笔没建的收尾（E-1416 第 04 条，T-0577；原 P-转-38 / P-公海-15）：客户负责人接不了（类 没人接）或到持有上限（类 到上限）。
 * 撞号台账这一行记「没人接：原因」（查号码时记的「拦截」那一行 10 分钟内并进去，不计入预警次数），同一次写入存「未建线索」待补建记录
 *（没建记台账；补建 / 不补建见 repeat-unbuilt.ts；同一人 10 分钟内再交 = 追加在同一行，不盖掉前一次）。
 * 待补建没写成（库出错）= 不悄悄丢：操作日志留整份记录，通知改说「找交的人要内容手动建」，回给交的人的话也说一声；
 * 通知客户负责人的直属上级，没有合格的上级 = 系统管理员（待指定收件人；飞书照通知开关推，发起人自己不收）：
 * 带客户编号、渠道，不带客户名、号码、沟通原文（内容点进待补建一栏看）。
 * 回 { ok: true, 没建: true }：这一笔该做的（记台账、发通知）都做了，界面不当失败
 */
export async function 没人接收尾(
  org: 组织, me: { id: string; name: string }, 号: Pick<Parameters<typeof 没建记台账>[2], "值" | "键"> & { 类型: string }, 客户: { id: string; customerNo: number | null },
  没: { 为什么: string; 类: 未建线索记录["类"]; 负责人: string; 负责人名: string }, 渠道: 未建线索记录["渠道"], 好: 规整好的沟通, 对接人: 未建线索记录["对接人"],
  交的时间: Date = new Date(Date.now()),
  /** 系统替录入人转来的才带：原话 = 他录的那段（好.content 后面拼了联系人、入口） */
  自动转?: { 原话: string },
): Promise<{ ok: true; 没建: true; 提示: string }> {
  const 到上限 = 没.类 === "到上限";
  const { 人们, 通知 } = 待指定收件人(org, 没.负责人, me.id);
  const 线 = await 待指定线(org, 没.负责人, 客户.id, me.id);
  const 编号 = 客户编号显示(客户);
  // 待补建记录（P-公海-15 后半）：先记（和撞号台账那一行同一次写入），通知发不出去也留得下来
  const 收件人名 = new Map((await 分段查(人们, (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
  const 记录: 未建线索记录 = {
    状态: "待补建", 类: 没.类, 客户编号: 编号, 渠道, 对接人,
    沟通: { 方式: 好.method || FOLLOW_TYPE_MAP[好.type]?.label || null, 类型: 好.type, 发起方: 好.initiator, 时间: 好.occurredAt.toISOString(), 内容: 好.content },
    没建原因: 没.为什么, 线, 客户负责人: { id: 没.负责人, 名: 没.负责人名 },
    通知了: { 类别: 通知, 人: 人们.map((id) => ({ id, 名: 收件人名.get(id) ?? id })) },
    交的人: { id: me.id, 名: me.name }, 交的时间: 交的时间.toISOString(),
    逐条提醒: true, ...(自动转 ? { 自动转: true as const, 原话: 自动转.原话 } : {}),
  };
  const 话 = 到上限 ? 负责人到上限话(没.负责人名, 通知) : 出口C没人接话(没.为什么, 通知);
  if (await 已留着(客户.id, 记录)) return { ok: true, 没建: true, 提示: 话 };
  const 记上 = !!(await 没建记台账(me.id, await 读的我(defaultClient), 号 as Parameters<typeof 没建记台账>[2], 客户.id, 没.负责人, 记录));
  if (!记上) {
    // 没写成（dupe-ledger 已记服务端错误日志）：操作日志里留一份整的，补建时照它
    await recordAudit({
      user: me, action: "unbuilt_failed", entity: "Customer", entityId: 客户.id,
      summary: `出口 C 没建（${到上限 ? "负责人到持有上限" : "负责人接不了"}）：客户 ${编号} 的待补建记录没写成，${人们.length ? `已在通知里请${通知}找交的人要内容、手动建` : "也没有能通知的人"}`,
      detail: { 出口C: true, 客户: 客户.id, 待补建: 记录 },
    });
  }
  const 后句 = 记上 ? "请在「重复咨询待补建」里选一位接手的销售，或写原因不补建；指定之前不建线索。" : 待补建没写成话(me.name);
  // key 按 客户 + 发起人 + 10 分钟一格（同撞号台账 10 分钟并一行）：同一人隔一两分钟再交一次，不再重复提醒（默认键只挡同一分钟）。
  // 待补建没写成的那次不并：通知是唯一留下来的，照发（key 带这一刻）
  if (人们.length) await notify(人们, {
    kind: "待分配",
    key: `repeat-no-taker:${客户.id}:${me.id}:${记上 ? Math.floor(交的时间.getTime() / 600_000) : `没写成:${交的时间.getTime()}`}`,
    title: `老客户重复咨询，请指定跟进的销售：${编号}`,
    body: `${me.name} 查号码撞上客户 ${编号}（渠道：${渠道.名}）。客户负责人 ${没.负责人名}${到上限 ? "名下线索 / 商机阶段的项目已到持有上限" : "现在接不了新线索"}，这次没建线索。${后句}`,
    // 记上了：点进来就是「挂靠申请」页「重复咨询待补建」那一栏（能补建 / 不补建）；没写成：栏里没有这条，不给链接
    link: 记上 ? 待补建栏链接 : null,
  });
  // 不是失败：台账记了、通知发了（同一人 10 分钟内再交按 key 不再记，照样算通知到了）
  return { ok: true, 没建: true, 提示: 记上 ? 话 : `${话}${待补建没写成交的人话(人们.length > 0)}` };
}
