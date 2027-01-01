"use server";
/**
 * T-1752 跨线预看（只读）：转让框提交前问一次，哪几位要确认业务线、能不能由这个人发起。
 * 判断和真转同一套（cross-line-transfer.ts）；只管跨线这一关，转让权限、接手人能不能接收等仍由真转拦。
 * 编号都是浏览器传来的：客户、项目、随转项目只留自己看得到的，看不到的当没传。
 */
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 权限组织 } from "@/lib/enterprise/org";
import { 客户显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 公海名打码 } from "@/lib/enterprise/phone-mask";
import { 名字打码器 } from "@/lib/enterprise/name-mask";
import { 批量超量话, 批量转让一次最多, 算跨线, 组装跨线, 读跨线行, type 跨线位 } from "@/lib/enterprise/cross-line-confirm";
import { 转客户范围 } from "@/lib/enterprise/carry-over-batch";
import { 判转客户, 能发起跨线, 能申请跨线, 请上级转话 } from "@/lib/enterprise/cross-line-transfer";
import { 原负责人在市场手里 } from "@/lib/enterprise/market-transfer";
import { 项目跨线问题 } from "@/lib/enterprise/owner-same-line";

const 最多 = 200;
const 超了话 = `一次最多转 ${最多} 位，请分批转`;
const 串们 = (x: unknown): string[] => (Array.isArray(x) ? [...new Set(x.filter((v): v is string => typeof v === "string" && !!v))] : []);

export type 预看位 = Omit<跨线位, "对象"> & { 客户名: string; /** 本人看不到、会一起转的项目数（只给个数） */ 看不到?: number; 对象: (跨线位["对象"][number] & { 名: string })[] };
type 结果 = { 位们: 预看位[]; 能发起: boolean; 拒: string | null };

/** 给了 客户 = 转客户（随转 = 勾了随客户转的项目）；否则按 项目 单转。批量 = 项目列表勾选转让：一个个转，这里只列真要确认、也轮得到这个人确认的，别的留给真转逐个拒 */
export async function 跨线预看(接手人: string, 选: { 客户?: string[]; 项目?: string[]; 随转?: string[]; 批量?: boolean }): Promise<结果> {
  const me = await requireUser();
  const 空: 结果 = { 位们: [], 能发起: true, 拒: null };
  const org = await 权限组织(); // 非企业版 = null
  if (!org || typeof 接手人 !== "string" || !接手人) return 空;
  const 客户 = 串们(选?.客户), 项目 = 串们(选?.项目);
  // 不带 看全部 查 = 只留看得到的
  const 看得到项目 = async (ids: string[]) => 分段查(ids, (段) => prisma.project.findMany({ where: { id: { in: 段 }, deletedAt: null }, select: { id: true, ownerId: true, pooledAt: true, result: true } }));

  let 位们: 跨线位[] = [];
  let 拒: string | null = null;
  const 藏 = new Map<string, number>(); // 客户 → 看不到的项目数
  if (客户.length) {
    // 已归接手人的、公海里的不算换人
    const 换 = await 分段查(客户, (段) => prisma.customer.findMany({ where: { id: { in: 段 }, deletedAt: null, pool: null, salesOwnerId: { not: 接手人 } }, select: { id: true, salesOwnerId: true } }));
    if (!换.length) return 空;
    const 随转 = (await 看得到项目(串们(选?.随转).slice(0, 2000))).map((p) => p.id);
    位们 = await 算跨线(接手人, await 转客户范围(prisma, 换, 接手人, 随转), prisma, org);
    const 判 = await 判转客户(prisma, org, me.id, 接手人, 换, 位们, true);
    拒 = 判.拒 ?? null;
    if (判.市场整批) 位们 = 位们.map((x) => ({ ...x, 需确认: false, 拒话: null }));
    // 拼请求来问的：发起不了跨线的人，客户下自己看不到的项目一概不带（编号、名字、业务线都不带）；能发起的照旧全列，真转会带走
    const 主 = new Map(换.map((c) => [c.id, c.salesOwnerId]));
    const 能全看 = (x: 跨线位) => 能发起跨线(org, me.id, 主.get(x.客户id) ?? me.id);
    const 可见 = new Set((await 看得到项目(位们.filter((x) => !能全看(x)).flatMap((x) => x.对象.filter((o) => o.种 === "项目").map((o) => o.id)))).map((p) => p.id));
    for (const x of 位们) if (x.需确认 && 主.get(x.客户id) === me.id && !能全看(x)) 藏.set(x.客户id, x.对象.filter((o) => o.种 === "项目" && !可见.has(o.id)).length);
    位们 = 位们.map((x) => (能全看(x) ? x : { ...x, 四样: { ...x.四样, 项目标签: [] }, 对象: x.对象.filter((o) => o.种 !== "项目" || 可见.has(o.id)) }));
  } else if (选.批量) {
    if (项目.length > 批量转让一次最多) return { 位们: [], 能发起: false, 拒: 批量超量话(项目.length) };
    // 已结束的、原负责人在市场手里的、自己发起不了跨线的不列：列了也转不了或不用确认
    const 换 = (await 看得到项目(项目)).filter((p) => !p.pooledAt && !p.result && p.ownerId !== 接手人 && !原负责人在市场手里(org, p.ownerId) && 能申请跨线(org, me.id, p.ownerId));
    // 一个个算：同一客户下别的项目不能把不跨线的这个带进来（真转是单个判的，多带一条会拒）
    const 行 = await 读跨线行({ 项目: 换.map((p) => p.id) });
    const 要 = 换.map((p) => p.id).filter((id) => 组装跨线(接手人, { 项目: [id] }, 行, org).some((x) => x.需确认));
    位们 = 组装跨线(接手人, { 项目: 要 }, 行, org);
  } else {
    // 公海里的项目走分配 / 领取，不归这里
    const 换 = (await 看得到项目(项目)).filter((p) => !p.pooledAt && p.ownerId !== 接手人);
    const 市场的 = 换.filter((p) => 原负责人在市场手里(org, p.ownerId)).map((p) => p.id);
    const 别的 = 换.filter((p) => !原负责人在市场手里(org, p.ownerId)).map((p) => p.id);
    const 走确认 = await 算跨线(接手人, { 项目: 别的 }, prisma, org);
    if (走确认.some((x) => x.需确认 && x.对象.some((o) => !能申请跨线(org, me.id, o.原负责人)))) 拒 = 请上级转话;
    // 原负责人在市场手里：不走确认，照旧守卫
    拒 ??= await 项目跨线问题(接手人, 市场的, prisma, org);
    位们 = [...走确认, ...(await 算跨线(接手人, { 项目: 市场的 }, prisma, org)).map((x) => ({ ...x, 需确认: false, 拒话: null }))];
  }
  // 同线的大批照常能转；超量且有要确认的，一屏点不完
  if ((客户.length > 最多 || 项目.length > 最多) && 位们.some((x) => x.需确认)) return { 位们: [], 能发起: false, 拒: 超了话 };
  拒 ??= 位们.find((x) => x.拒话)?.拒话 ?? null;

  const 打 = await 名字打码器();
  const 行 = await 看全部(() => 分段查([...new Set(位们.map((x) => x.客户id))], (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { ...显名列, pool: { select: { customerId: true } } } })));
  const 名 = new Map(行.map((c) => [c.id, 打.名(公海名打码(客户显名(c), !!c.pool), c.id)]));
  const 项目ids = 位们.flatMap((x) => x.对象.filter((o) => o.种 === "项目").map((o) => o.id));
  const 项目行 = await 看全部(() => 分段查(项目ids, (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true, customerId: true } })));
  const 项目名 = new Map(项目行.map((p) => [p.id, 打.名(p.name, p.customerId)]));
  return {
    位们: 位们.map((x) => {
      const 客户名 = 名.get(x.客户id) ?? "";
      return { ...x, 客户名, ...(藏.get(x.客户id) ? { 看不到: 藏.get(x.客户id) } : {}), 对象: x.对象.map((o) => ({ ...o, 名: o.种 === "客户" ? 客户名 : 项目名.get(o.id) ?? "" })) };
    }),
    能发起: 拒 === null,
    拒,
  };
}
