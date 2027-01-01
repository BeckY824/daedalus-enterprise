/**
 * 记沟通框「同客户上一条」读法（E-843）：客户页 读同客户上一条、项目页 读客户上一条、首页 读项目客户上一条、查重领取复制上一条 共用的闸。
 * 只回布尔「和同客户上一条一字不差」、不回上一条原文（原文受沟通可见收窄约束，不能发前端）。口径见 meaningless-dup.ts 内容是复制上一条。
 *
 * 放行条件 = 和保存同一道写权限（saveFollowUp / 记项目沟通 的挂项目那几道）：只读创建人、没设业务角色、只看某人、市场视角沟通被遮的人，
 * 记不了这位客户的沟通，就不能借这个读法判「上一条是不是这句」（一句句试探 = 探出被遮沟通的内容）。
 * 公海客户同保存：能领公海、且「挂哪个项目」能过（或只差选项目）才放行；标了无效的领不了，但选了项目也存得下，所以同样只差选项目就放行。
 * 说明：上一条按同客户不限作者，市场成员有自己能记的项目时，能得知被遮的那条是否一字不差——和保存后标「复制」漏的是同一位，靠限频兜，不另堵（总控定：提示与保存结果保持一致）。
 * 不放行回 {ok:false}：前端 useSameCustomerCopy 只在 ok===true 时才记结果，和「不是复制」一样不出那句，状态条不冲突
 */
import { prisma, defaultClient } from "@/lib/prisma";
import { 有规矩 } from "@/lib/house-rules";
import { 内容是复制上一条 } from "@/lib/enterprise/meaningless-dup";
import { 只读客户, 改得了客户, 看全部 } from "@/lib/team-scope";
import { 权限组织 } from "@/lib/enterprise/org";
import { 没设业务角色, 只读角色, 只看的人, 能领公海, 能编辑项目 } from "@/lib/enterprise/permissions";
import { 定沟通挂哪个项目, 核沟通项目 } from "@/lib/project/follow-needs-project";
import { 沟通要选项目话 } from "@/lib/project-core/follow-needs-project-text";

export type 上一条结果 = { ok: true; 复制: boolean } | { ok: false; error: string };

export const 复制读法每分钟上限 = 30;
export const 限频话 = "操作太频繁，请稍后再试";
const 窗口毫秒 = 60_000;
const 计数 = new Map<string, { 起: number; 次: number }>();

/** 每人每分钟最多 30 次（进程内计数；四个读法共用）。超了回那句话，没超回 null 并记一次 */
export function 复制读法限频(我: string, 此刻 = Date.now()): string | null {
  const x = 计数.get(我);
  if (!x || 此刻 - x.起 >= 窗口毫秒) {
    if (计数.size > 5000) for (const [k, v] of 计数) if (此刻 - v.起 >= 窗口毫秒) 计数.delete(k);
    计数.set(我, { 起: 此刻, 次: 1 });
    return null;
  }
  if (x.次 >= 复制读法每分钟上限) return 限频话;
  x.次 += 1;
  return null;
}
/** 测试用：清掉计数 */
export function 清复制读法限频() { 计数.clear(); }

type 用户 = Parameters<typeof 定沟通挂哪个项目>[0];

export async function 读客户复制上一条(我: 用户 & { id: string }, customerId: unknown, 内容: unknown, 项目id?: string): Promise<上一条结果> {
  if (typeof customerId !== "string" || !customerId) return { ok: false, error: "要记哪位客户？" };
  if (typeof 内容 !== "string") return { ok: false, error: "没有要比的内容" };
  const 限 = 复制读法限频(我.id);
  if (限) return { ok: false, error: 限 };
  if (!有规矩("导入")) return { ok: true, 复制: false };
  const 取客户 = () => prisma.customer.findUnique({ where: { id: customerId }, select: { id: true, salesOwnerId: true, channelOwnerId: true, pool: { select: { customerId: true } }, poolInvalidAt: true } });
  // 给了项目的（项目页 / 首页卡）权限由下面 核沟通项目 按项目核：项目成员可能看不到客户（限定层），客户按全部取，免得读法说「客户不在了」而保存（记项目沟通）能存
  const c = await (项目id ? 看全部(取客户) : 取客户());
  if (!c) return { ok: false, error: "这位客户已经不在了，刷新看看" };
  const { 挡, 全部 } = await 记不了沟通(我, c, 项目id);
  if (挡) return { ok: false, error: 挡 };
  // 取数范围 = 保存那一笔写标记的范围（记不了沟通 里和保存走同一判断给出）：保存按全部写的，读法也按全部比，不然「读法 复制」和「保存后标记」会分叉
  const 比 = () => 内容是复制上一条(prisma, { customerId, ownerId: 我.id, 内容: 内容.slice(0, 20000) });
  return { ok: true, 复制: await (全部 ? 看全部(比) : 比()) };
}

const 没权限话 = "你没有权限给这个客户记沟通，请找负责人";

/** 这位客户（或这个项目）我能不能新记一条沟通：和保存同一套判断。不能 = 挡 回那一句，能 = 挡 null。
 *  全部 = 保存那一笔写沟通（和 记重复标记）是不是按全部范围写的，读法的取数照这个走（E-843）：
 *  - 给了项目（记项目沟通，lib/project/db.ts 写）：企业版且不是能管这个项目的人（组员、交付结清项目上的客户负责人 / 组员）= 全部；项目负责人 = 限定层
 *  - 客户页（saveFollowUp 的 这一笔）：客户对我是「全」（项目组员）= 全部；普通 / 「加跟进」= 限定层 */
async function 记不了沟通(我: 用户 & { id: string }, c: { id: string; salesOwnerId: string | null; channelOwnerId: string | null; pool: unknown; poolInvalidAt?: Date | null }, 项目id?: string): Promise<{ 挡: string | null; 全部: boolean }> {
  const 挡 = (话: string) => ({ 挡: 话, 全部: false });
  const org = await 权限组织();
  if (没设业务角色(org, 我.id) || 只读角色(我, org) || 只看的人(org, 我.id)) return 挡(没权限话);
  if (项目id) {
    // 项目页 / 首页卡：这个项目我能往里记（在推的记沟通，交付结清的记售后回访），同 核沟通项目
    const 正常 = await 核沟通项目(我, c.id, 项目id, false);
    if (正常 === null || (await 核沟通项目(我, c.id, 项目id, true)) === null) {
      const p = await 看全部(() => prisma.project.findUnique({ where: { id: 项目id }, select: { ownerId: true, pooledAt: true } }));
      return { 挡: null, 全部: !p || !能编辑项目(我, p, org) };
    }
    return 挡(没权限话);
  }
  // 客户页（没给项目）的公海客户：记沟通 = 先领再记，不能领的（市管、渠运、项目组员、只看某人的）保存就拦（同 saveFollowUp）；
  // 给了项目的（项目页 / 首页卡，走 记项目沟通）不看公海，上面已按项目核过
  if (c.pool && !能领公海(我, org)) return 挡(没权限话);
  const 定 = await 定沟通挂哪个项目(我, c.id, null);
  if (c.pool) {
    // 同保存：公海客户没给项目，「挂哪个项目」能过就放行、只差选项目也放行（保存时先领再选）；标了无效的领不了，但选了项目能存（saveFollowUp：只差选项目时回「请选一个关联项目」），同样放行
    if (定.ok) return { 挡: null, 全部: false };
    return 定.error === 沟通要选项目话 ? { 挡: null, 全部: false } : 挡(没权限话);
  }
  const 只读档 = await 只读客户(defaultClient, c);
  // 客户页保存最后要改这位客户的最近跟进，客户不在我的写范围就被限定层拒（市场成员有自己的项目、客户却是别人负责的）：读法同样不放行。
  // 只读档「全」（项目组员）保存按全部写、「加跟进」（团队互看）走裸 SQL，都不经这一道
  if (只读档 === false && !(await 改得了客户(defaultClient, c.id))) return 挡(没权限话);
  const 放行 = { 挡: null, 全部: 只读档 === "全" };
  if (定.ok || 定.error === 沟通要选项目话 || 定.售后?.length) return 放行;
  // 客户对我只读（项目组员那一档）：没有我能记的项目就记不了；自己的 / 同事的客户没项目可以先建项目再记
  if (只读档 === "全") return 挡(没权限话);
  return 定.没项目 ? 放行 : 挡(没权限话);
}
