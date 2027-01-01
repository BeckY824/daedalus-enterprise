"use server";
/**
 * 打法的动作（T-0670）。每个动作先判开关、包装没装、身份、是否在切换视图；版本和审核的规矩在 packs/coach/lib/playbook-db.ts。
 */
import { 包停了, 包没装, 停用话 } from "@/lib/packs-off";
import { requireUser } from "@/lib/auth";
import { 正在切换视图 } from "@/lib/enterprise/view-as";
import { 写账号偏好 } from "@/lib/user-pref-db";
import { 打法开着, 能写教练打法, 能写行业打法, 能审打法, 跟谁键 } from "@/packs/coach/lib/playbook-gate";
import * as 库 from "@/packs/coach/lib/playbook-db";
import { 打分 } from "@/packs/coach/lib/playbook-score";

type 败 = { ok: false; error: string };
type 人 = Awaited<ReturnType<typeof requireUser>>;

const 拒 = (error: string): 败 => ({ ok: false, error });
const 没开话 = "这个版本没有开通打法";
const 视图话 = "正在切换视图，只能看不能改";

async function 进门(写: boolean): Promise<{ me: 人 } | 败> {
  if (包没装("教练")) return 拒(没开话);
  if (写 && 包停了("教练")) return 拒(停用话("教练"));
  const me = await requireUser();
  if (!打法开着()) return 拒(没开话);
  if (写 && (await 正在切换视图())) return 拒(视图话);
  return { me };
}

const 能写 = (me: 人, 层: 库.存打法层) => (层 === "行业" ? 能写行业打法(me) : 能写教练打法(me));
const 时刻 = (s: unknown) => new Date(typeof s === "string" || typeof s === "number" || s instanceof Date ? s : NaN);
const 字 = (s: unknown) => (typeof s === "string" ? s : "");

export async function 存打法草稿(入: 库.草稿入) {
  if (包没装("教练")) return 拒(没开话);
  const 门 = await 进门(true);
  if (!("me" in 门)) return 门;
  const id = 字(入?.id) || undefined;
  // 改已有的按库里那条的层判，不信传来的层
  const 层 = id ? await 库.查层({ id }) : 入?.层 === "行业" || 入?.层 === "教练" ? 入.层 : null;
  if (!层) return 拒("这条打法不存在或已删除");
  if (!(await 能写(门.me, 层))) return 拒("你不能写这一层的打法");
  return 库.存草稿(门.me, {
    id, 层, 标题: 字(入.标题), 业务线: 入.业务线 === "内贸" || 入.业务线 === "外贸" ? 入.业务线 : null, 阶段: 字(入.阶段) || null,
    信号: 字(入.信号), 怎么判断: 字(入.怎么判断), 怎么说: 字(入.怎么说), 不许说: 字(入.不许说),
  }, new Date());
}

async function 作者进门(versionId: string): Promise<{ me: 人 } | 败> {
  const 门 = await 进门(true);
  if (!("me" in 门)) return 门;
  const 层 = await 库.查层({ versionId: 字(versionId) });
  if (!层) return 拒("没有这一版");
  return (await 能写(门.me, 层)) ? 门 : 拒("你不能写这一层的打法");
}

export async function 送审打法(versionId: string) {
  if (包没装("教练")) return 拒(没开话);
  const 门 = await 作者进门(versionId);
  return "me" in 门 ? 库.送审(门.me, versionId, new Date()) : 门;
}

export async function 撤回打法(versionId: string) {
  if (包没装("教练")) return 拒(没开话);
  const 门 = await 作者进门(versionId);
  return "me" in 门 ? 库.撤回(门.me, versionId) : 门;
}

async function 审人进门(): Promise<{ me: 人 } | 败> {
  const 门 = await 进门(true);
  if (!("me" in 门)) return 门;
  return (await 能审打法(门.me)) ? 门 : 拒("你不能审打法");
}

export async function 审过打法(versionId: string, 送审于: string | Date, 附言?: string) {
  if (包没装("教练")) return 拒(没开话);
  const 门 = await 审人进门();
  return "me" in 门 ? 库.审过(门.me, { versionId: 字(versionId), 送审于: 时刻(送审于), 能审: true, 附言 }, new Date()) : 门;
}

export async function 退回打法(versionId: string, 送审于: string | Date, 意见: string) {
  if (包没装("教练")) return 拒(没开话);
  const 门 = await 审人进门();
  return "me" in 门 ? 库.退回修改(门.me, { versionId: 字(versionId), 送审于: 时刻(送审于), 能审: true, 意见: 字(意见) }, new Date()) : 门;
}

/** 把关打分：谁能打哪一边在 playbook-score.ts 里判 */
export async function 打法打分(versionId: string, 送审于: string | Date, 边: 库.打分边, 分: number, 意见?: string) {
  if (包没装("教练")) return 拒(没开话);
  const 门 = await 进门(true);
  return "me" in 门 ? 打分(门.me, { versionId: 字(versionId), 送审于: 时刻(送审于), 边, 分, 意见: 字(意见) }, new Date()) : 门;
}
export async function 打法退回到某版(id: string, 第几版: number) {
  if (包没装("教练")) return 拒(没开话);
  const 门 = await 审人进门();
  return "me" in 门 ? 库.退回到某一版(门.me, { id: 字(id), 第几版: Number(第几版) || 0, 能审: true }, new Date()) : 门;
}

export async function 列打法() {
  if (包没装("教练")) return 拒(没开话);
  const 门 = await 进门(false);
  if (!("me" in 门)) return 门;
  const { me } = 门;
  const [能写行业, 能写教练, 能审] = await Promise.all([能写行业打法(me), 能写教练打法(me), 能审打法(me)]);
  return { ok: true as const, 打法: await 库.列({ id: me.id, 能写行业, 能写教练, 能审 }) };
}

/** 自己跟哪位教练；空 = 只用行业 */
export async function 选教练打法(教练id: string): Promise<{ ok: true } | 败> {
  if (包没装("教练")) return 拒(没开话);
  const 门 = await 进门(true);
  if (!("me" in 门)) return 门;
  const id = 字(教练id);
  if (id && !(await 库.取生效的({ 层: "教练", 作者: id })).length) return 拒("这位教练还没有审过的打法");
  await 写账号偏好(门.me.id, 跟谁键, id);
  return { ok: true };
}
