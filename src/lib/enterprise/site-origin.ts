/** 站点公开地址（ENT_PUBLIC_URL）→ 源（协议 + 主机 + 端口）；没配、配错（不是 http(s) 地址）返回 null */
export function 站点源(地址: string | null | undefined): string | null {
  if (!地址 || !地址.trim()) return null;
  try {
    const u = new URL(地址.trim());
    return u.protocol === "https:" || u.protocol === "http:" ? u.origin : null;
  } catch {
    return null;
  }
}
