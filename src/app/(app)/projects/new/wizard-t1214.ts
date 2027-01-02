/**
 * T-1214：新建表单里和「认出 / 领取老客户」有关的几个纯函数和一次写入（从 ProjectWizard 分出来）
 */
import type { RefObject } from "react";
import type { 稿 } from "./ProjectWizard";
import * as 项目动作 from "@/actions/project-actions";
import { 编辑项目 } from "@/actions/project-edit-actions";
import { 项目沟通须知 } from "@/actions/project-followup-actions";
import { 记项目沟通一次 } from "@/actions/customer-project-actions";
import { 北京墙钟转时刻, 指定回复文字 } from "@/lib/project-core/time-fields";
import type { 老带值 } from "@/lib/enterprise/wizard-draft-type";

/** 提交号：同一张表单重试一直用它（存在草稿里，关了再开也认得）。不用 randomUUID：http 局域网部署没有 */
export const 新提交号 = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

/** 上次其实建成了、这回是另一条：换个号。ref 当场换掉，紧接着的保存就用新号（不等重画） */
export function 换提交号(dRef: RefObject<稿>, 静改: (变: (o: 稿) => 稿) => void) {
  const 提交号 = 新提交号();
  dRef.current = { ...dRef.current, 提交号 };
  静改((o) => ({ ...o, 提交号 }));
}

export type { 老带值 };

/** 认出老客户后要替人带的几格。按当前稿判，不按发起时的旧稿：等查号的这阵人可能已经选了 */
export function 认出要带(现: 稿["项目"], r: { 客户业务线: string | null; 只能自己负责?: string } | null, 企业: { 分配方式们: { i: number }[] } | null, 我id?: string): { 项目: Partial<稿["项目"]>; 带: 老带值 | null } {
  const 项目: Partial<稿["项目"]> = {}, 带: 老带值 = {};
  if (r?.客户业务线 && !现.业务线手选 && 现.业务线 !== r.客户业务线) { 带.业务线 = [现.业务线, r.客户业务线]; 项目.业务线 = r.客户业务线; }
  // 兼教练在同事的客户下建项目：分配方式只剩个人自持 / 暂不分配，当前选的不在里面就换成能用的（负责人也回本人）
  if (r?.只能自己负责 && 企业) {
    const 能用 = [4, 3].find((i) => 企业.分配方式们.some((x) => x.i === i));
    if (能用 !== undefined && 现.分配方式 !== 3 && 现.分配方式 !== 4) {
      带.分配方式 = [现.分配方式, 能用]; 项目.分配方式 = 能用;
      if (我id) { 带.ownerId = [现.ownerId, 我id]; 项目.ownerId = 我id; }
    }
  }
  return { 项目, 带: Object.keys(带).length ? 带 : null };
}

export function 还原老带(o: 稿): 稿 {
  const 带 = o.老带;
  if (!带) return o;
  const 项目 = { ...o.项目 };
  if (带.业务线 && !项目.业务线手选 && 项目.业务线 === 带.业务线[1]) 项目.业务线 = 带.业务线[0];
  if (带.分配方式 && 项目.分配方式 === 带.分配方式[1]) 项目.分配方式 = 带.分配方式[0];
  if (带.ownerId && 项目.ownerId === 带.ownerId[1]) 项目.ownerId = 带.ownerId[0];
  return { ...o, 项目, 老带: undefined };
}

/** 撤掉带进来的姓名职位、换回本人点之前填的；带进来以后人改过的那格不动 */
export function 还原换带(o: 稿): 稿 {
  if (!o.换带) return o;
  const { 带, 原 } = o.换带, 人 = o.联系人;
  return { ...o, 换带: undefined, 联系人: { ...人, name: 人.name === 带.name ? 原.name : 人.name, position: 人.position === 带.position ? 原.position : 人.position } };
}

/** 「只记到现有项目」时人自己填、这次记不了的：替人带上的（项目名、业务线、分配方式）不算；下一步会记；指定回复时间另写 */
export function 只记沟通时手填的(o: 稿, 起稿: 稿, 带的项目名: string): 稿 {
  const 还 = 还原老带(o);
  const 项目 = { ...还.项目, name: 还.项目.name === 带的项目名 ? "" : 还.项目.name, 指定回复开始: null, 指定回复结束: null };
  const 跟进 = 还.跟进.下一步?.trim() ? { ...还.跟进, 下一步: 起稿.跟进.下一步, 下一步时间: 起稿.跟进.下一步时间 } : 还.跟进;
  return { ...还, 项目, 跟进 };
}

/** 草稿里连项目那几格一起留：手填的；指定回复时间没写上的带回来 */
export function 剩下的项目(手填: 稿, 原: 稿, 留回复: boolean): Pick<稿, "项目" | "跟进"> {
  const { 指定回复开始, 指定回复结束 } = 原.项目;
  return { 项目: 留回复 ? { ...手填.项目, 指定回复开始, 指定回复结束 } : 手填.项目, 跟进: 手填.跟进 };
}

/** 销售领取 / 老客户办完，草稿里只留没记的那几格（客户资料、联系人、号码、客户负责人；只记到现有项目的再加项目那几格） */
export function 剩下的稿(稿面: 稿, 起稿: 稿, 客户名记了: boolean, 项目格?: Pick<稿, "项目" | "跟进">): 稿 {
  return {
    ...起稿,
    ...(项目格 ? { 项目: 项目格.项目, 跟进: { ...起稿.跟进, 节点: 项目格.跟进.节点, 下一步时间: 项目格.跟进.下一步时间 } } : {}), 号码类型: 稿面.号码类型, phone: "",
    客户: 客户名记了 ? { ...稿面.客户, name: "" } : 稿面.客户,
    联系人: 还原换带(稿面).联系人, 带过: 稿面.带过, 更多号码: 稿面.更多号码, 客户负责人: 稿面.客户负责人,
  };
}

/** 项目原来的指定回复时间（北京墙钟「YYYY-MM-DD HH:mm」，同一格式直接比先后） */
export type 回复原值 = { id: string; 回复开始?: string | null; 回复结束?: string | null };
type 回复格子 = Pick<稿["项目"], "指定回复开始" | "指定回复结束">;

/** 记到哪个项目：只有一个就直接是它；两个以上等人选 */
export const 记到哪个 = <T extends { id: string }>(项目们: T[], 选的?: string): T | undefined => 项目们.find((x) => x.id === 选的) ?? (项目们.length === 1 ? 项目们[0] : undefined);

/** 填了哪格交哪格，没填的不交（照项目原来的）；原来那格和新填的前后矛盾才交 null 清掉。两格都没填 = null，不写 */
export function 回复怎么写(原: 回复原值 | undefined, 新: 回复格子): 回复格子 | null {
  const 开始 = 新.指定回复开始 || null, 结束 = 新.指定回复结束 || null;
  if (!开始 && !结束) return null;
  return {
    ...(开始 ? { 指定回复开始: 开始 } : 原?.回复开始 && 原.回复开始 > 结束! ? { 指定回复开始: null } : {}),
    ...(结束 ? { 指定回复结束: 结束 } : 原?.回复结束 && 原.回复结束 < 开始! ? { 指定回复结束: null } : {}),
  };
}

/** 回复时间那一格下面常显的话：项目原来有时间、这次又填了才出 */
export function 回复换话(原: 回复原值 | undefined, 新: 回复格子): string | undefined {
  const 写 = 回复怎么写(原, 新);
  if (!写 || !(原?.回复开始 || 原?.回复结束)) return undefined;
  const 尾 = 写.指定回复开始 === null ? "；原来的开始晚于新的结束，会清空"
    : 写.指定回复结束 === null ? "；原来的结束早于新的开始，会清空"
      : 写.指定回复开始 === undefined && 原.回复开始 ? "；没填的开始照原来的"
        : 写.指定回复结束 === undefined && 原.回复结束 ? "；没填的结束照原来的" : "";
  return `这个项目原来是 ${指定回复文字(北京墙钟转时刻(原.回复开始), 北京墙钟转时刻(原.回复结束)).replace(/ (?=\d\d:)/g, "\u00a0")}，存了会换成新的${尾}`;
}

/** 「只记到现有项目」：阶段、要不要下一步按选中项目的记沟通须知（同记沟通框），带提交号写 */
export async function 记到现有项目(号: string, projectId: string, 跟进: 稿["跟进"], 附件摘要: Parameters<typeof 记项目沟通一次>[4], 客户id: string, 回复?: 回复格子, 原回复?: 回复原值, /** 「接通了 / 没接通」选的（T-1383） */ 接通?: { 没联系上?: boolean; 再联系时间?: string; 已接通?: boolean }, /** 选中项目那一刻的下一步（T-1472），不能用下面现取的 */ 下一步版?: string): Promise<(Awaited<ReturnType<typeof 记项目沟通一次>> | { ok: false; error: string }) & { 回复没记?: string }> {
  const 须 = await 项目沟通须知(projectId);
  if (!须.ok) return { ok: false as const, error: 须.error };
  if (!须.能记) return { ok: false as const, error: "这个项目现在记不了沟通，换一个项目" };
  const 下一步 = 跟进.下一步?.trim() || null;
  if (须.要下一步 && (!下一步 || !跟进.下一步时间)) return { ok: false as const, error: "请填写下一步计划和下一步时间" };
  const r = await 记项目沟通一次(号, projectId, {
    type: 跟进.type, method: 跟进.method, content: 跟进.content, occurredAt: 跟进.occurredAt,
    阶段: 须.phase, 下一步, 下一步时间: 下一步 ? 跟进.下一步时间 ?? null : null,
    ...接通, ...(下一步版 ? { 下一步版 } : {}),
  }, undefined, 附件摘要, 客户id);
  const 写 = 回复 ? 回复怎么写(原回复, 回复) : null;
  if (!r.ok || !写) return r;
  // 沟通已经记上了：回复时间写不上只回原因，不能把整次说成没成
  try {
    const 改 = await 编辑项目(projectId, 写);
    return 改.ok ? r : { ...r, 回复没记: 改.error ?? "没存上" };
  } catch {
    return { ...r, 回复没记: "没存上" };
  }
}
