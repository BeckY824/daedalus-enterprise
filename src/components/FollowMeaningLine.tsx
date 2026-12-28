"use client";

import { useSyncExternalStore } from "react";
import { SchemeBar } from "@/components/SchemeC";
import { hasVisibleText } from "@/lib/form-validation";
import { 不算沟通的类型, 醒目无效话, 沟通意义提示, 判沟通无意义, 默认占位词, 首条状态of, 短句待看话, 没联系上短句话, type 沟通附件 } from "@/lib/enterprise/tri-state-quota";

/**
 * 记沟通的内容框下面那一行（F-052）：边写边判，判为无意义（一期：不足 4 个字）时说「这样写会被判为无意义，不能保存：不足 4 个字，还差 N 个字」；
 * 组织开关「无意义沟通不能保存」关着时说「……，不算有效沟通」；只有占位词、只贴链接的不拦，只说不算有效沟通。
 * 判据只在 tri-state-quota.ts 判沟通无意义（**第二期换成按意义判**），服务端 沟通无意义挡 再判一遍、以它为准。
 * 空内容、算有效、跟进任务 / 提醒、同号留痕不出；改已有的内容没动也不说，**但任务 / 提醒改成沟通类型的除外**（服务端当新记一条沟通、内容没动也判，见 内容没动不说）。一行，放不下「…」，悬停全站 TruncTip 浮出全文。
 *
 * 不 import 服务端动作：首页 AI 卡（ProposalCard）从 沟通可选项目 带回判定后 记下判定；别的框用 useFollowJudge 取。
 */
/** 敷衍词 = 后台敷衍短句词表（②，服务端一起传来）；③ 24 小时内重复上一条客户端不判（只有服务端查得到上一条），保存后服务端回「短沟通」再醒目提示 */
export type 判定须知 = { 拦: boolean; 占位词: readonly string[]; 敷衍词?: readonly string[]; 门槛?: { 字: number; 词: number }; 整词已启用?: boolean; /** AI 已配置：软无效说「保存后由 AI 复核」 */ AI已配置?: boolean; /** 短句先存下、交 AI 看意思（T-1384） */ 短句送AI?: boolean; /** 开关启用时刻 */ 短句起?: string };

/**
 * 改已有的一条：内容没动（去首尾空白比）时那一行不说——服务端只在内容改了时拦。例外：原来是任务 / 提醒、现在改成沟通类型，
 * 服务端当新记一条沟通，内容没动也判（actions.ts 内容动了），所以这时照样要说，免得点保存才被拦
 */
export function 内容没动不说(p: { 新内容: string | null | undefined; 旧内容: string | null | undefined; 旧类型: string | null | undefined; 新类型: string | null | undefined }): boolean {
  if ((p.新内容 ?? "").trim() !== (p.旧内容 ?? "").trim()) return false;
  const 旧不算 = !!p.旧类型 && 不算沟通的类型.includes(p.旧类型);
  const 新不算 = !!p.新类型 && 不算沟通的类型.includes(p.新类型);
  return !(旧不算 && !新不算);
}

/** 还没取到时的样子：开关默认开、默认占位词（服务端照样会判） */
export const 默认判定: 判定须知 = { 拦: true, 占位词: 默认占位词 };

let 已知: 判定须知 | null = null;
const 听的 = new Set<() => void>();

/** 规整服务端回来的（UI 测试桩回 {ok:true} 这类也接得住）：不像样的当没取到 */
export function 规整判定(v: unknown): 判定须知 | null {
  if (!v || typeof v !== "object") return null;
  const o = v as { 拦?: unknown; 占位词?: unknown; 敷衍词?: unknown; 门槛?: unknown; 整词已启用?: unknown; AI已配置?: unknown; 短句送AI?: unknown; 短句起?: unknown };
  const 门 = o.门槛 as { 字?: unknown; 词?: unknown } | null | undefined;
  if (typeof o.拦 !== "boolean") return null;
  const 串们 = (a: unknown): string[] | undefined => (Array.isArray(a) ? a.filter((x): x is string => typeof x === "string") : undefined);
  return { 拦: o.拦, 占位词: 串们(o.占位词) ?? 默认占位词, ...(串们(o.敷衍词) ? { 敷衍词: 串们(o.敷衍词) } : {}), ...(门 && typeof 门.字 === "number" && typeof 门.词 === "number" ? { 门槛: { 字: 门.字, 词: 门.词 } } : {}), ...(o.整词已启用 === true ? { 整词已启用: true } : {}), ...(o.短句送AI === true ? { 短句送AI: true } : {}), ...(typeof o.短句起 === "string" ? { 短句起: o.短句起 } : {}), ...(o.AI已配置 === true ? { AI已配置: true } : {}) };
}

/** 一页共用一份：哪张框先取到就记下，别的框跟着用 */
export function 记下判定(v: unknown) {
  const x = 规整判定(v);
  if (!x) return;
  已知 = x;
  for (const f of 听的) f();
}

export function useKnownJudge(): 判定须知 {
  return useSyncExternalStore(
    (f) => { 听的.add(f); return () => { 听的.delete(f); }; },
    () => 已知 ?? 默认判定,
    () => 默认判定,
  );
}

/** 改已有的一条：开关启用以前写的不送 AI，和服务端 沟通无意义挡 同一把尺 */
const 按写入 = (判定: 判定须知, 写入?: string | null): 判定须知 =>
  写入 && 判定.短句起 && new Date(写入).getTime() < new Date(判定.短句起).getTime() ? { ...判定, 短句送AI: false } : 判定;

type 行参数 = {
  /** 改已有的一条传它的写入时间；新记的不传 */
  写入?: string | null;
  内容: string | null | undefined;
  类型: string | null | undefined;
  标题?: string | null;
  /** 勾了「没联系上」且这次会按它记 */
  没联系上?: boolean;
};

/** 那一行的字（空内容、算有效、不是沟通 = null）：要放进 antd Form.Item extra 的先算字，null 就不给 extra（不留空行） */
export function 意义话of(p: 行参数 & { 附件?: 沟通附件 }, 原判定: 判定须知): string | null {
  const 判定 = 按写入(原判定, p.写入);
  return 沟通意义提示(p.内容, p.类型, { 附件: p.附件, 标题: p.标题, 占位词: 判定.占位词, 敷衍词: 判定.敷衍词, 门槛: 判定.门槛, 整词已启用: 判定.整词已启用, 短句送AI: 判定.短句送AI, 拦: 判定.拦, 没联系上: p.没联系上 });
}

/** 记沟通框里的提示条要看得全：换行（sc-bar-multi），手机 390 宽不裁、不撑宽 */
function 换行条({ children }: { children: React.ReactNode }) {
  return <div className="sc-bar-multi">{children}</div>;
}

/**
 * 那一行的样子：拦的（不能保存）还是灰字一行；不拦、能存但不算有效沟通的换成 antd Alert warning（P-沟通-16：不能只是角落一行灰字），
 * 带用户原话「这条不算有效沟通，也不会重置超时计时」。testid 不变（follow-meaning），保存后的 message.warning 另有（NotCountedTag 提醒未计入）
 */
export function MeaningNote({ 话 }: { 话: string }) {
  if (话 === 短句待看话 || 话 === 没联系上短句话) return <div className="follow-meaning" role="note" data-testid="follow-meaning">{话}</div>;
  if (!话.includes("不能保存")) {
    return <换行条><SchemeBar kind="warn" label="无效沟通" testid="follow-meaning">{`${话.replace(/，不算有效沟通$/, "")}。${醒目无效话}`}</SchemeBar></换行条>;
  }
  return <div className="follow-meaning" role="note" data-testid="follow-meaning">{话}</div>;
}

/**
 * 实时状态条（E-843 / E-848，「说结果」）：和服务端保存后固化用同一个 首条状态of；只服务「算不算首条有效沟通」，不打质量分。
 * 只带了截图、没写字也要说（图片只当截图，要配够字数，说还差 N 个字）。不是沟通类型、什么都没写也没带附件 = 不出。
 * 记沟通的入口服务端会拦的（项目页、客户页）：拦的那句（MeaningNote）照出，状态条挂在它下面并存，testid 不同
 */
export function 首条状态条要出(内容: string | null | undefined, 类型: string | null | undefined, 附件?: 沟通附件): boolean {
  if (类型 && 不算沟通的类型.includes(类型)) return false;
  return hasVisibleText(内容) || !!(附件?.录音通话 || 附件?.聊天记录文件 || 附件?.图片);
}
/** 服务端会拦、而且拦的原因和状态条说的是同一个原因：只出状态条一句（标签已写「不能保存」，正文不再重复），不出两条相近的话 */
export function 拦与状态同因(内容: string | null | undefined, 类型: string | null | undefined, 判定: 判定须知, 附件?: 沟通附件, 标题?: string | null, 复制?: boolean): boolean {
  if (!判定.拦 || !首条状态条要出(内容, 类型, 附件)) return false;
  const 拦 = 判沟通无意义(内容, 类型, { 附件, 标题, 占位词: 判定.占位词, 敷衍词: 判定.敷衍词, 门槛: 判定.门槛, 整词已启用: 判定.整词已启用, 短句送AI: 判定.短句送AI });
  if (!拦.无意义 || !拦.种 || !hasVisibleText(内容)) return false;
  const 状 = 首条状态of(内容, 类型, { 占位词: 判定.占位词, 敷衍词: 判定.敷衍词, 门槛: 判定.门槛, 整词已启用: 判定.整词已启用, 短句送AI: 判定.短句送AI, AI已配置: 判定.AI已配置, 附件, 重复上一条: 复制 });
  return !状.算 && 状.种 === 拦.种;
}
/**
 * 复制 = 这条和同客户上一条一字不差：停顿后问服务端布尔（useSameCustomerCopy，同保存时 记重复标记 的口径，不发上一条原文）；状态条说出和保存后固化（记重复标记 → 首条状态of）同一句。
 * 没问到 / 不是复制 = 不传，和以前一样
 */
export function 首条状态条({ 内容, 类型, 判定, 附件, 并存, 同因拦, 复制 }: { 内容: string | null | undefined; 类型: string | null | undefined; 判定: 判定须知; 附件?: 沟通附件; 并存?: boolean; 同因拦?: boolean; 复制?: boolean }) {
  if (!首条状态条要出(内容, 类型, 附件)) return null;
  const 状 = 首条状态of(内容, 类型, { 占位词: 判定.占位词, 敷衍词: 判定.敷衍词, 门槛: 判定.门槛, 整词已启用: 判定.整词已启用, 短句送AI: 判定.短句送AI, AI已配置: 判定.AI已配置, 附件, 重复上一条: 复制 });
  if (同因拦 && !状.算) return <换行条><SchemeBar kind="err" label="不能保存" role="alert" testid="follow-meaning">{状.话}</SchemeBar></换行条>;
  if (状.待看) return <div className="follow-meaning" role="note" data-testid={并存 ? "follow-first-status" : "follow-meaning"}>{状.话}</div>;
  if (状.算) return <div className="follow-meaning" role="note" data-testid={并存 ? "follow-first-status" : "follow-meaning-valid"}>{状.话}</div>;
  return <换行条><SchemeBar kind="warn" label="无效沟通" testid={并存 ? "follow-first-status" : "follow-meaning"}>{状.话}</SchemeBar></换行条>;
}

export default function FollowMeaningLine({ 判定, 只提示, 说结果, 附件, 复制, ...p }: 行参数 & {
  /** 和同客户上一条一字不差（服务端布尔，见 useSameCustomerCopy）：状态条说「复制，不算」，同保存后固化 */
  复制?: boolean;
  /** 这条带的附件（E-848，挑好的文件按 附件of 折出来）：录音 / 通话记录 / 转发的聊天记录文件直接算有效 */
  附件?: 沟通附件;
  /** 不传用一页共用的那份 */
  判定?: 判定须知;
  /** 这个入口服务端不拦（建档向导、线索转项目、查重领取、重复咨询）：开关开着也只说「不算有效沟通」，不说「不能保存」 */
  只提示?: boolean;
  /** 建档向导首条（E-843）：这条算不算有效当场说清——算有效：灰字一行；不算：原因 + 后果（按无效走 30 / 60 / 90 计时）。服务端会拦的入口：拦的那句 + 状态条并存 */
  说结果?: boolean;
}) {
  const 共用 = useKnownJudge();
  const 用 = 按写入(判定 ?? 共用, p.写入);
  const 话 = 意义话of({ ...p, 附件 }, 只提示 ? { ...用, 拦: false } : 用);
  if (话 === 没联系上短句话) return <MeaningNote 话={话} />;
  if (说结果) {
    const 拦了 = !只提示 && 用.拦 && 判沟通无意义(p.内容, p.类型, { 附件, 标题: p.标题, 占位词: 用.占位词, 敷衍词: 用.敷衍词, 门槛: 用.门槛, 整词已启用: 用.整词已启用, 短句送AI: 用.短句送AI }).无意义;
    const 拦话 = 拦了 && 话 ? 话 : null;
    if (拦话 && 拦与状态同因(p.内容, p.类型, 用, 附件, p.标题, 复制)) return <首条状态条 内容={p.内容} 类型={p.类型} 判定={用} 附件={附件} 同因拦 复制={复制} />;
    if (拦话) return <><MeaningNote 话={拦话} /><首条状态条 内容={p.内容} 类型={p.类型} 判定={用} 附件={附件} 并存 复制={复制} /></>;
    return <首条状态条 内容={p.内容} 类型={p.类型} 判定={用} 附件={附件} 复制={复制} />;
  }
  return 话 ? <MeaningNote 话={话} /> : null;
}
