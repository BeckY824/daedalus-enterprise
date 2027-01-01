/**
 * 贴的会议纪要原文：造成附件，和沟通记下了、原文没确认存上的「待传」（T-0519）。待传留在这台电脑上（按人分、放 3 天，同录入草稿），
 * 跟着已记下的那条沟通走，一条一格，存上了才拿掉；补传只往那条上挂附件，不再记一条。还没存成沟通的在 use-original.tsx
 */
import { 存草稿, 清草稿, 草稿全名, 读草稿 } from "@/lib/form-draft";
import { 传附件 } from "@/lib/attachment-upload";
import { 会议纪要原文名, 纪要原文分类 } from "@/lib/attachment-rules";
import { 文件类型, 文件类型们 } from "@/lib/enterprise/follow-attach-kind";

type 谁 = string | undefined;
const 文们 = new WeakMap<File, string>();

export function 造原文件(文: string): File {
  const f = new File([文], 会议纪要原文名, { type: "text/plain" });
  文件类型们.set(f, 纪要原文分类); // 只有带这个分类的 txt 才收
  文们.set(f, 文);
  return f;
}
export const 是原文件 = (f: File) => 文件类型(f) === 纪要原文分类;
export const 原文字 = (f: File) => 文们.get(f) ?? "";

export type 待传原文 = { followUpId: string; 文: string };
const 待传头 = (我: 谁, projectId: string) => 草稿全名(我, `沟通纪要待传:${projectId}:`);
export function 读待传(我: 谁, projectId: string): 待传原文[] {
  const 头 = 待传头(我, projectId);
  let 键们: string[] = [];
  try { 键们 = Object.keys(localStorage).filter((k) => k.startsWith(头)).sort(); } catch { /* 隐私模式读不了：当没有 */ }
  return 键们.flatMap((k) => { const 文 = 读草稿(k)?.文; return typeof 文 === "string" ? [{ followUpId: k.slice(头.length), 文 }] : []; });
}
/** 返回真存下了没有（本机存满、隐私模式存不下），话要照实说 */
export function 记待传(我: 谁, projectId: string, x: 待传原文): boolean {
  const 名 = 待传头(我, projectId) + x.followUpId;
  存草稿(名, { 文: x.文 });
  return 读草稿(名)?.文 === x.文;
}
export const 去待传 = (我: 谁, projectId: string, followUpId: string) => 清草稿(待传头(我, projectId) + followUpId);

/** 传原文；重传 = 先查那条沟通有没有（上次可能存上了、只是没收到回话；同时点两次由服务端只留一份）。返回没传上的原因，null = 存上了 */
export async function 传原文(x: 待传原文, 重传: boolean): Promise<string | null> {
  if (重传) {
    try {
      const r = await fetch(`/api/attachments?${new URLSearchParams({ followUpId: x.followUpId, tag: 纪要原文分类 })}`, { cache: "no-store" });
      const j = (await r.json().catch(() => ({}))) as { error?: string; 附件?: unknown[] };
      if (!r.ok) return j.error ?? "没连上服务器，请重试";
      if (j.附件?.length) return null;
    } catch { return "网络断了，请重试"; }
  }
  const r = await 传附件({ followUpId: x.followUpId }, 造原文件(x.文), 纪要原文分类);
  return r.ok ? null : r.error;
}
