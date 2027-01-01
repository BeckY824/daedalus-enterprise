/**
 * 飞书卡片选项目（T-0398，Even 试用前必上）：沟通必须挂项目，客户定下来以后看这位客户能记的在推项目有几个：
 *   一个 = 照旧自动挂，卡上写明记到哪个项目；几个 = 卡上出项目按钮（名字 + 阶段，最多 5 个，顺序沿用 可记沟通项目们 的「最近动过的在前」），
 *   超过 5 个写明「在系统里选」并给链接；一个都没有 = 照 定沟通挂哪个项目 的原话说清，不写、卡留着（建了项目回头还能点）。
 * 项目清单存在卡片态里，回调只带序号；点的时候服务端重核（客户没变、没过期、项目仍属这位客户且我仍能记，最后一步在 saveFollowUp 里再核）。
 * 不看真实今天：现在由调用方传。
 */
import { 读客户, 读项目 } from "@/lib/pack-read";
import type { SessionUser } from "@/lib/auth";
import { 有规矩 } from "@/lib/house-rules";
import { 可记沟通项目们, 定沟通挂哪个项目, 沟通都不能记话 } from "@/lib/project/follow-needs-project";
import { 看不到客户话 } from "@/lib/project-core/follow-needs-project-text";
import { 这人公海记沟通话 } from "@/lib/enterprise/pool-follow-reason";
import { 权限组织 } from "@/lib/enterprise/org";
import { 只读角色, 只读话of, 能给客户建项目 } from "@/lib/enterprise/permissions";
import { 包库, 整库不限范围 } from "@/lib/pack-db";
import { 看全部, 同事的客户, 教练可建项目 } from "@/lib/team-scope";
import { 名字打码器 } from "@/lib/enterprise/name-mask";

const prisma = 包库("飞书");

export const 项目按钮上限 = 5;
/** 项目选择的有效期：出卡后超过它，按钮作废，请到系统里选 */
export const 项目选择有效毫秒 = 24 * 3600_000;
export const 项目选择过期话 = "这张卡上的项目选择已过期，已按现在的项目重出一份清单，请再点一次";
export const 项目选择客户变话 = "这张卡的客户已经换了，原来的项目选择作废，请重新选";
export const 请点项目话 = "这位客户有几个在推项目，请点一个项目按钮";

export type 项目项 = { id: string; 名: string; 辅: string; /** 建项时间（毫秒）：同名同阶段的按钮字用它区分 */ 建?: number };
export type 选项目 = { 客户id: string; 项们: 项目项[]; 更多: number; 出卡于: number; /** 列的是交付结清的项目，点了记售后回访（T-1381） */ 售后?: true };
export type 项目判 =
  | { 种: "单个"; 项目名: string; 项目id?: string; /** 出卡时刻：按钮带它，对不上 = 点的是旧卡（没有 = 改版前发出的老卡，一律按旧卡处理） */ 出卡于?: number }
  | { 种: "多个"; 选: 选项目 }
  | { 种: "不能"; 话: string; /** 没有项目 / 只有丢单项目、我又能给 TA 建：卡上出「去建项目」（T-1381） */ 建客户?: string };

/** 一个能记的项目都没有时那句：客户在公海 = 和客户页同一句（先到客户页领取 / 领不了怎么办，T-0893），否则 定沟通挂哪个项目 的原话。教练、只读管理员说只能看，和保存时同一句。
 * 再按本人范围查一次：看不到这位客户的（进公海后被回避的原负责人点旧卡）只说 看不到客户话，和 挑客户写入 同一句 */
export async function 飞书记不了话(我: { id: string; role?: string }, 客户id: string): Promise<string> {
  const 定 = await 定沟通挂哪个项目(我, 客户id, null);
  if (定.ok) return "";
  const org = await 权限组织();
  if (只读角色(我, org)) return 只读话of(我, org);
  if (!(await 读客户("飞书").customer.findUnique({ where: { id: 客户id }, select: { id: true } }))) return 看不到客户话;
  return (定.没项目 || 定.error === 沟通都不能记话 ? await 这人公海记沟通话(我, 客户id, true) : null) ?? 定.error;
}

/** 这位客户上记沟通挂哪个项目：非企业版 / 取不到 = null（卡上不多说，照旧）。必须在发送人身份下调 */
export async function 判项目(我: SessionUser, 客户id: string, 现在: number): Promise<项目判 | null> {
  if (!有规矩("飞书")) return null;
  const 们 = await 可记沟通项目们(我, 客户id);
  if (们.可记.length === 1) return { 种: "单个", 项目名: (await 名字打码器(我.id)).名(们.可记[0].name, 客户id), 项目id: 们.可记[0].id, 出卡于: 现在 };
  // 一个在推的都记不了、有能记售后回访的交付结清项目：只有 1 个也要人点，不自动挂（T-1381）
  const 售后 = !们.可记.length && 们.售后.length > 0;
  const 列 = 售后 ? 们.售后 : 们.可记;
  if (售后 || 列.length > 1) {
    const 打 = await 名字打码器(我.id);
    return {
      种: "多个",
      选: {
        客户id,
        项们: 列.slice(0, 项目按钮上限).map((p) => ({ id: p.id, 名: 打.名(p.name, 客户id), 辅: p.阶段 ?? "", ...(p.建 ? { 建: p.建 } : {}) })),
        更多: Math.max(0, 列.length - 项目按钮上限),
        出卡于: 现在,
        ...(售后 ? { 售后: true as const } : {}),
      },
    };
  }
  const 话 = await 飞书记不了话(我, 客户id);
  const 没项目 = !们.总数 || (!们.在推数 && !们.公海数);
  return { 种: "不能", 话, ...(没项目 && !们.可记.length && (await 能去建项目(我, 客户id)) ? { 建客户: 客户id } : {}) };
}

/** 看得到、不在公海、能给 TA 建项目（同客户页记沟通卡的判法）。只决定出不出链接，建项目时服务端照旧再判 */
async function 能去建项目(我: SessionUser, 客户id: string): Promise<boolean> {
  const c = await 读客户("飞书").customer.findFirst({ where: { id: 客户id }, select: { pool: { select: { customerId: true } } } });
  if (!c || c.pool) return false;
  const 只读 = (await 同事的客户(整库不限范围("飞书"), 客户id)) && !(await 教练可建项目(整库不限范围("飞书"), 客户id));
  return 能给客户建项目(我, await 权限组织(), 只读);
}

/** 点项目按钮时重核（纯函数，服务端读卡片态里存的清单）：返回项目 id 或一句原因 */
export function 认点的项目(选: 选项目 | undefined, 序号: number | null, 行客户id: string | null, 现在: number): { 项目id: string } | { 错: string; 过期?: true } {
  if (!选) return { 错: 请点项目话 };
  if (选.客户id !== 行客户id) return { 错: 项目选择客户变话 };
  if (现在 - 选.出卡于 > 项目选择有效毫秒 || 现在 < 选.出卡于) return { 错: 项目选择过期话, 过期: true };
  const 项 = 序号 === null ? undefined : 选.项们[序号];
  return 项 ? { 项目id: 项.id } : { 错: 请点项目话 };
}

/**
 * 点写入前重核「卡上写的项目」还对得上：卡片态里存着出卡时的项目（几个 = 清单，一个 = 它的 id），现在重判一遍。
 * 对得上 = 返回项目 id；对不上（项目有增减 / 换了 / 都不能记了）= 返回换成的新判，调用方换成新卡让人再点，不写
 */
export function 项目对得上(存: 项目判 | undefined, 现判: 项目判 | null): { 项目id: string } | { 换: 项目判 | null } {
  if (存?.种 === "单个" && 存.项目id && 现判?.种 === "单个" && 现判.项目id === 存.项目id) return { 项目id: 存.项目id };
  return { 换: 现判 };
}

export const 项目已结束重选话 = "刚才选的项目已经结束，请重新选";
export const 项目进公海重选话 = "刚才选的项目已进公海，不能再记，请重新选";
export const 项目不在名下重选话 = "刚才选的项目已不在这位客户名下，请重新选";
export const 卡已更新话 = "卡已更新，请看最新的卡";
export const 暂时没取到话 = "暂时没取到，请稍后再点";

export type 项目在推态 = "在推" | "结束" | "公海" | "不在" | "没取到";
/**
 * 点的项目现在还在不在推：按项目自己的状态判（有结局 = 结束，含交付结清；有进公海时间 = 公海；不存在 / 不属于这位客户 = 不在），不比对提示文案。
 * 飞书卡和消息页共用。查库出错 = 没取到（调用方不写、请稍后再点）
 */
export async function 查项目在推(项目id: string, 客户id: string): Promise<项目在推态> {
  try {
    const p = await 看全部(() => 读项目("飞书").project.findUnique({ where: { id: 项目id }, select: { customerId: true, pooledAt: true, result: true } }));
    if (!p || p.customerId !== 客户id) return "不在";
    if (p.pooledAt) return "公海";
    if (p.result) return "结束";
    return "在推";
  } catch {
    return "没取到";
  }
}
export function 不在推话(态: Exclude<项目在推态, "在推" | "没取到">): string {
  return 态 === "结束" ? 项目已结束重选话 : 态 === "公海" ? 项目进公海重选话 : 项目不在名下重选话;
}

/** 点的这下带的清单版本和项目标识，和服务端现在的卡片态对不对得上（对不上 = 点的是旧卡，不写） */
export function 点的是现卡(存: 项目判 | undefined, 点: { v: number | null; p: string | null; i: number | null }): boolean {
  if (存?.种 === "单个") return !!存.项目id && 存.出卡于 !== undefined && 点.v === 存.出卡于 && 点.p === 存.项目id;
  if (存?.种 === "多个") {
    const 项 = 点.i === null ? undefined : 存.选.项们[点.i];
    return !!项 && 点.v === 存.选.出卡于 && 点.p === 项.id;
  }
  return true;
}
