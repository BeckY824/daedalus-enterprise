"use client";

/**
 * 上传前先在这台电脑上准备好「真正要存的那份」（浏览器里用）：图片压 / 重画、去 EXIF；其余文件原样。
 * 上传（attachment-upload.ts 传附件）、重试前按内容查重（lib/project/attach-retry.ts）共用这一份，不重画第二遍
 */
import { 图片长边, 可以压, 要重画, 换成jpg, 规整文件名 } from "./attachment-rules";

export type 备好的 = { 体: Blob; 名: string; w?: number; h?: number };

/** 先算出「实际要存的」名和体（图片会重画、可能换扩展名）；重试查重和真正上传共用这一份，不重画第二遍 */
export async function 预备附件(f: File): Promise<备好的> {
  return 准备(f, 规整文件名(f.name));
}

/**
 * 能压的图片长边超过 图片长边 就在这台电脑上缩：JPEG / WebP / BMP 出 JPEG（白底，0.85），PNG 还是 PNG（可能是带透明的图标）。
 * JPEG / WebP / BMP 不超也重画一遍，去掉 EXIF（拍摄地点、相机型号）；按 EXIF 里的方向先转正，竖拍的不会躺倒。
 * GIF、别的文件原样；读不出来的图也原样传
 */
export async function 准备(f: File, 名: string): Promise<{ 体: Blob; 名: string; w?: number; h?: number }> {
  if (!可以压(f.type) || typeof createImageBitmap !== "function") return { 体: f, 名 };
  let 图: ImageBitmap;
  try { 图 = await createImageBitmap(f, { imageOrientation: "from-image" }); } catch { return { 体: f, 名 }; }
  try {
    if (!要重画(f.type, 图.width, 图.height)) return { 体: f, 名, w: 图.width, h: 图.height };
    const 比 = Math.min(1, 图片长边 / Math.max(图.width, 图.height));
    const w = Math.round(图.width * 比);
    const h = Math.round(图.height * 比);
    const 画布 = document.createElement("canvas");
    画布.width = w;
    画布.height = h;
    const g = 画布.getContext("2d");
    if (!g) return { 体: f, 名, w: 图.width, h: 图.height };
    const png = f.type === "image/png";
    // JPEG 没有透明，透明处垫白（和界面主题无关，所以不走 token）
    if (!png) { g.fillStyle = "white"; g.fillRect(0, 0, w, h); }
    g.imageSmoothingQuality = "high";
    g.drawImage(图, 0, 0, w, h);
    const 体 = await new Promise<Blob | null>((ok) => 画布.toBlob(ok, png ? "image/png" : "image/jpeg", 0.85));
    if (!体) return { 体: f, 名, w: 图.width, h: 图.height };
    return { 体, 名: png || f.type === "image/jpeg" ? 名 : 换成jpg(名), w, h };
  } finally {
    图.close();
  }
}
