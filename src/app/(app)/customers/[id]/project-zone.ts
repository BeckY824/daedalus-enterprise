import type { SessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 在推项目条件 } from "@/lib/project/active";
import { 仅记录用的 } from "@/lib/project/system-created";
import { 我回避的公海项目, 回避豁免 } from "@/lib/project/pool-owner";
import { 能看项目, 权限项目选, 带已加入 } from "@/lib/enterprise/permissions";
import { 企业版 } from "@/lib/enterprise/switch";
import { 权限组织 } from "@/lib/enterprise/org";
import { 取转走回执 } from "@/lib/project/profile-receipts";
import { 读项目详情 } from "../../projects/[id]/load";
import type { 项目区数据 } from "./ProjectZone";
import { 默认页签 } from "@/lib/project/customer-detail-href";
// 页签上写的当前节点（有结局写结局，异常写「异常 · 节点」），和客户列表「当前节点」一列同一句
import { 节点字 } from "@/lib/project/customer-list-projects";
import { 后售项目们 } from "@/lib/project/after-sale";
import { 后售培育名 } from "@/lib/project/stage-dict";

type 列表项目 = { id: string; name: string; phase: string; node: string; result: string | null; pooledAt: Date | null; createdAt?: Date };


/**
 * 客户详情列哪些项目（页签的底）：这位客户名下、过了限定层的，去掉我回避的公海项目（C-01，lib/project/pool-owner.ts；总管理 / 管理员照列，回避豁免）。
 * 页面（page.tsx）和「历史变更」弹窗的项目块（history-data.ts 客户页可看项目）都走这里，再各自过 能看的项目
 */
export async function 客户页项目列表(me: SessionUser, customerId: string) {
  // F-057：回避名单（退过上千个项目的人）不塞进 notIn（过 SQLite 参数上限 P2029）：先取这位客户的项目（量小），在内存里去掉回避的
  const 回避 = new Set((await 回避豁免(me)) ? [] : await 我回避的公海项目(prisma, me.id));
  const 行 = await prisma.project.findMany({
    where: { customerId },
    orderBy: { updatedAt: "desc" },
    select: { id: true, name: true, phase: true, node: true, result: true, pooledAt: true, amount: true, currency: true, updatedAt: true, createdAt: true },
  });
  return 回避.size ? 行.filter((p) => !回避.has(p.id)) : 行;
}

/** 列表里哪些项目我能看（同项目详情页那道 能看项目）：项目区页签、「历史变更」项目块同一把尺 */
export async function 能看的项目(me: SessionUser, ids: readonly string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const org = await 权限组织();
  // 能看项目 要的列同一份（含待分配本线放开那几格，P-转-42）：少带了这里会把项目页刚放行跳过来的那条筛掉
  const 行 = await prisma.project.findMany({ where: { id: { in: [...ids] } }, select: { id: true, ...权限项目选 } });
  return new Set(行.filter((r) => 能看项目(me, 带已加入(r), org)).map((r) => r.id));
}

/**
 * 看不到的同事在推项目个数（P-看-12：只给个数）：这位客户名下、在推（没结束、不在公海）、没删的，去掉我看得到的那几个。
 * 项目区的锁数、「历史变更」弹窗项目块底下那句「还有 N 个同事在推的项目你看不到」都用这一个，两处数一样。
 * 仅记录用的（X-147，还停在潜客培育）不算在推，不数
 */
export function 看不到的在推数(customerId: string, 可看ids: readonly string[]): Promise<number> {
  return 看全部(() => prisma.project.count({ where: { customerId, ...在推项目条件, deletedAt: null, id: { notIn: [...可看ids] }, NOT: 仅记录用的 } }));
}

/**
 * 客户详情的项目区（11-12 客户详情合并第 2 批）：
 *   - 页签 = 这位客户名下我能看的项目（列表已经过限定层、去掉了我回避的公海项目；这里再按 能看项目 挡一遍，同项目详情页）
 *   - 锁数 = 看不到的同事在推项目个数（只给个数，P-看-12）
 *   - 当前 = 选中那个项目的详情数据，和项目详情页同一个取数（projects/[id]/load.ts），权限 props 一个算法
 *   - 不数锁：受限客户详情（restricted.ts，只负责项目的人）连同事在推项目的个数也不给，锁数恒 0
 *   - 不取留痕：客户详情右栏不摆「项目进程变更」卡（挪进「历史变更」弹窗，11-24），当前项目不取那 200 条节点记录（load.ts 读项目详情）
 *   - 不取回执：受限客户详情不出「项目已转走」回执（会带出别的项目名和现负责人名）
 *   - 页签 = 可看去掉读详情时读不了的那几个（过得了能看、读详情被拦的转向类，点了会跳回默认项目，不摆）；「历史变更」弹窗按可看算，极少数情况下比页签多几条（11-24 定，不改现有页签行为）
 */
export async function 读项目区(me: SessionUser, customerId: string, 列表: readonly 列表项目[], 要的: string | null, 选项?: { 不数锁?: boolean; 不取留痕?: boolean; 不取回执?: boolean }): Promise<项目区数据> {
  const 能看 = await 能看的项目(me, 列表.map((p) => p.id));
  const 可看 = 列表.filter((p) => 能看.has(p.id));

  // 先读要的那个；读不到（看不了、不是这位客户的、删了）就换默认的那个，再不行再往下找，不报「没有找到」
  const 顺序 = [
    ...(要的 && 可看.some((p) => p.id === 要的) ? [要的] : []),
    ...(() => { const d = 默认页签(可看); return d && d.id !== 要的 ? [d.id] : []; })(),
    ...可看.map((p) => p.id),
  ];
  // 锁数和下面读当前项目详情并行（审查 #4）；读详情里的负责人候选、组织、组织规则是请求内缓存，和客户页同一份
  const 锁数P = 选项?.不数锁 ? Promise.resolve(0) : 看不到的在推数(customerId, 可看.map((p) => p.id));
  锁数P.catch(() => undefined); // 下面读详情先抛错时别留一个没人接的 rejection；结果照样在后面 await
  let 当前: 项目区数据["当前"] = null;
  const 读不了 = new Set<string>();
  for (const id of [...new Set(顺序)]) {
    const r = await 读项目详情(me, id, { 不取留痕: 选项?.不取留痕 });
    if (r.种 === "有" && r.customerId === customerId) { 当前 = r.props; break; }
    读不了.add(id);
  }
  const 页签们 = 可看.filter((p) => !读不了.has(p.id));
  const 锁数 = await 锁数P;
  // 后售培育（P-界面-63）：页签上的节点字同列表，一次判完这位客户的几个页签（后售项目们；没有停在潜客培育的不查库）
  // 我写入的补画像、项目已转走 / 进公海：写入人进不了项目页，在客户详情项目区给一条只读回执（企业版；出错当没有）
  const [转走回执, 后售们] = await Promise.all([
    企业版() && !选项?.不取回执 ? 取转走回执(me, customerId, new Set(可看.map((p) => p.id))).catch(() => []) : Promise.resolve([]),
    后售项目们(页签们.map((p) => ({ ...p, customerId }))),
  ]);
  return { customerId, 页签们: 页签们.map((p) => ({ id: p.id, name: p.name, 节点: 节点字(后售们.has(p.id) ? { ...p, node: 后售培育名 } : p), 阶段: p.phase, 结局: p.result })), 锁数, 当前, ...(转走回执.length ? { 转走回执 } : {}) };
}
