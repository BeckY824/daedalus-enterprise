import { 回收暂停问题 } from "@/lib/enterprise/recycle-cap";
import type { 接收方式 } from "@/lib/receive-way";
import { 权限组织 } from "@/lib/biz-core/org";
import { 负责人候选 } from "@/lib/biz-core/owner-candidates";
import { 不能当负责人话, 公海分不给话, type 谁 } from "@/lib/biz-core/permissions";

/** 公海「分配给…」、离职交接接手人的下拉：负责人候选里能当负责人的，不限业务线（P-转-08，覆盖 11-03 B2-7）。不是企业版 = 负责人候选 */
export async function 公海分配候选(me: 谁, 选项?: { 含暂停?: boolean; 置灰?: boolean }) {
  const [们, org] = await Promise.all([负责人候选(), 权限组织()]);
  if (!org) return 们;
  // 1215A-06c：首页「名下 N 人超持有上限」要数暂停的人（他们名下照样持有客户），不滤暂停，和 06 之前一样
  if (选项?.含暂停) return 们.filter((u) => 公海分不给话(me, org, u.id) === null);
  // 下拉置灰（T-0384）：暂停的人照样列出、带上原因由下拉置灰，不再藏起来；服务端闸不变
  if (选项?.置灰) {
    const { 暂停置灰话们 } = await import("@/lib/enterprise/leave-manual-assign");
    const 话 = await 暂停置灰话们();
    return 们.filter((u) => 公海分不给话(me, org, u.id) === null).map((u) => (话[u.id] ? { ...u, 暂停话: 话[u.id] } : u));
  }
  // 1215A-06b：被管理员暂停 / 禁止（含回收满）的人不进下拉，和服务端 公海分不给 同一判断
  const { 管理员暂停们 } = await import("@/lib/enterprise/receive-pause");
  const 停 = await 管理员暂停们();
  return 们.filter((u) => 公海分不给话(me, org, u.id) === null && !停.has(u.id));
}

/**
 * 按名字在候选名单里找人。AI 建议卡里的负责人是**名字**，落库要 id。
 *
 * 走的是和下拉一模一样的名单——否则会出现「下拉里能选到我，AI 却说没有叫我这个名字的在职销售」：
 * 单人工作区（桌面端、新注册的托管版工作区）里那个人是管理员，严格口径把他排除在外，
 * 于是首页让 AI 记一笔带负责人的东西就一直失败。
 *
 * 返回命中的全部人，重名怎么报错由调用方决定——绝不替人猜。
 */
export async function 按名字找负责人(名字: string) {
  const n = 名字.trim();
  return (await 负责人候选()).filter((u) => u.name === n);
}

/**
 * 一个人的工作区：负责人这件事不必问。
 *
 * 桌面端就是一人公司，或者一个销售自己记账——库里只有他一个人。
 * 让他从一个只有自己的下拉里选一次自己，是在问一个只有一个答案的问题；
 * 更糟的是它还是必填的，等于每建一条记录都要多点两下。
 *
 * 返回候选名单里**唯一**那个人的 id；有第二个人就返回 null——
 * 那时候归属是真问题，必须让人自己选，不能替他挑一个。
 */
export async function 唯一负责人(): Promise<string | null> {
  const 候选 = await 负责人候选();
  return 候选.length === 1 ? 候选[0].id : null;
}

/**
 * 服务端指派负责人时的同一道闸（11-03 完成度 D3-9 / C3-1）：企业版没设业务角色、只读管理员不能当负责人。
 * 返回拒绝的话；能当或不是企业版 = null。在职另由各入口查
 */
export async function 不能当负责人(userId: string): Promise<string | null> {
  const org = await 权限组织();
  return org ? 不能当负责人话(org, userId) : null;
}
/** 接收（转让、改负责人、公海分配、交接接手）这道闸 = 能当负责人 + 回收次数没满（E-926）；新建自己名下的不走这个 */
export async function 不能接收(userId: string, 方式: 接收方式 = "被动", 不看手拨 = false): Promise<string | null> {
  return (await 不能当负责人(userId)) ?? (await 回收暂停问题(userId, undefined, 方式, 不看手拨)); // 不看手拨：1215A-06c 系统管理员手工退回给异议人时放行
}
/** 公海分配（客户、项目）服务端那道：同 公海分配候选，分不过去的那一句；能分 = null */
export async function 公海分不给(me: 谁, userId: string): Promise<string | null> {
  const org = await 权限组织();
  return (org ? 公海分不给话(me, org, userId) : null) ?? (await 回收暂停问题(userId, undefined, me.id === userId ? "主动" : "被动"));
}
