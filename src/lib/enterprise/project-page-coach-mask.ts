/**
 * 项目页手写文字给教练（含兼教练）打码（T-1496）：沟通正文和附件名、留痕理由、异常原因、线索验证、卡点。
 * 判法同备注那格（教练文字打码）：自己名下、下属、进了组的给全；自己写的沟通给全；别的客户挂过来的沟通按那位客户判。
 * 只改给人看的，库里仍是原文；沟通就地改交回来的由 沟通公海码换回 换回原文。
 */
import type { 线索验证 } from "@/lib/project-core/lead-verify-shapes";
import { 名字打码器, 教练文字打码 } from "@/lib/biz-core/name-mask";
import { 公海附件名 } from "@/lib/biz-core/pool-attach-name";
import { 卡点逐格打, 验证逐格打 } from "@/lib/biz-core/pool-mask-restore";
import { 正文号打码 } from "@/lib/biz-core/talk-mask";

type 沟通 = { id: string; ownerId?: string; content: string; 附件?: { name: string }[] };
type 页 = { exceptionReason: string | null; logs: { reason: string | null }[]; 线索验证?: 线索验证 | null; followUps: 沟通[] };
type 卡点段 = { 们: Parameters<typeof 卡点逐格打>[0][] } | null;
type 打字 = <T extends string | null>(字: T, 客户id: string) => T;

/** 沟通客户：沟通编号 → 它记在哪位客户名下 */
export async function 项目页教练打码<P extends 页, K extends 卡点段>(原: { p: P; 卡点: K }, 看的人: string, 客户id: string, 沟通客户: ReadonlyMap<string, string>): Promise<{ p: P; 卡点: K }> {
  const 换 = (打: 打字, 藏: (客户id: string) => boolean): { p: P; 卡点: K } => {
    const { p, 卡点 } = 原, 本 = <T extends string | null>(s: T): T => 打(s, 客户id);
    return {
      p: {
        ...p, exceptionReason: 本(p.exceptionReason), logs: p.logs.map((l) => ({ ...l, reason: 本(l.reason) })),
        ...(p.线索验证 ? { 线索验证: 验证逐格打(p.线索验证, 本) } : {}),
        followUps: p.followUps.map((f) => {
          const 客 = 沟通客户.get(f.id) ?? 客户id;
          if (f.ownerId === 看的人 || !藏(客)) return f;
          return { ...f, content: 打(f.content, 客), ...(f.附件 ? { 附件: f.附件.map((a) => ({ ...a, name: 正文号打码(公海附件名(a.name, true)) })) } : {}) };
        }),
      },
      卡点: 卡点 && 藏(客户id) ? { ...卡点, 们: 卡点.们.map((k) => 卡点逐格打(k, 本)) } : 卡点,
    };
  };
  // 一个号都没有就不去认人，不查库
  const 全打 = 换((s) => (s && 正文号打码(s)) as typeof s, () => true);
  if (JSON.stringify(全打) === JSON.stringify(原)) return 原;
  const 打 = await 名字打码器(看的人);
  return 打.是教练 ? 换((s, 客) => 教练文字打码(打, s, 客), (客) => 打.打(客)) : 原;
}
