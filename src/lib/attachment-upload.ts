"use client";

/**
 * 把一张图片（企业版项目附件什么文件都行）传成附件（浏览器里用）：先在这台电脑上压、去 EXIF，超了上限当场说，再 POST /api/attachments。
 * 附件区（components/AttachmentsPanel.tsx）和名片建档（首页名片识别，企业版联系人附件）共用这一份，压法、说法一样
 */
import { 规整文件名, 超限说明, 不收说明, 归属键, 首条附件票头, type 附件, type 归属 } from "./attachment-rules";
import { 准备, 预备附件, type 备好的 } from "./attachment-prepare";

// 预备附件 / 备好的 挪到 attachment-prepare.ts（T-0505：粘贴那一格也要用，不拖着整个上传模块）；老的引用路径照旧能用
export { 预备附件, type 备好的 };

export function 归属查询(挂在: 归属): string {
  const [k, v] = 归属键(挂在);
  return `${k}=${encodeURIComponent(v)}`;
}

export async function 传附件(挂在: 归属, f: File, 分类?: string | null, 票?: string | null, 已备?: 备好的): Promise<{ ok: true; 附件?: 附件; 自动推到?: string[] } | { ok: false; error: string }> {
  const 名 = 规整文件名(f.name);
  const 不收 = 不收说明(名, f.type, 挂在, 分类);
  if (不收) return { ok: false, error: 不收 };
  try {
    const 好 = 已备 ?? await 准备(f, 名);
    const 超 = 超限说明(好.名, 好.体.size);
    if (超) return { ok: false, error: 超 };
    const q = new URLSearchParams({ name: 好.名 });
    if (好.w && 好.h) { q.set("w", String(好.w)); q.set("h", String(好.h)); }
    if (分类) q.set("tag", 分类);
    const r = await fetch(`/api/attachments?${归属查询(挂在)}&${q}`, {
      method: "POST",
      body: 好.体,
      headers: { "Content-Type": 好.体.type || "application/octet-stream", ...(票 ? { [首条附件票头]: 票 } : {}) },
    });
    const j = (await r.json().catch(() => ({}))) as { error?: string; 附件?: 附件; 自动推到?: string[] };
    if (!r.ok) return { ok: false, error: j.error ?? `「${名}」没传上去（${r.status}）` };
    return { ok: true, 附件: j.附件, ...(j.自动推到?.length ? { 自动推到: j.自动推到 } : {}) };
  } catch (e) {
    return { ok: false, error: `「${名}」没传上去：${e instanceof Error ? e.message : String(e)}` };
  }
}
