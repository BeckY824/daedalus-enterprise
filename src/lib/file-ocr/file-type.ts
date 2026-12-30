export type 文件类型 = "pdf" | "jpeg" | "png" | "webp";

/** 按文件头认类型（不信文件名和 Content-Type）；认不出返回 null */
export function 认文件类型(b: Uint8Array): 文件类型 | null {
  const 头 = (...x: number[]) => x.every((v, i) => b[i] === v);
  if (b.length < 12) return null;
  if (头(0x25, 0x50, 0x44, 0x46)) return "pdf";
  if (头(0xff, 0xd8, 0xff)) return "jpeg";
  if (头(0x89, 0x50, 0x4e, 0x47)) return "png";
  if (头(0x52, 0x49, 0x46, 0x46) && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "webp";
  return null;
}
