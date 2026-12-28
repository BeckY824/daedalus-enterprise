/** 本机记「哪个文件 → 哪条录音」：只是续传的便利，读写失败就当没有 */
const 记键 = (projectId: string) => `crec-upload:${projectId}`;
export const 文件指纹 = (f: File) => `${f.name}|${f.size}|${f.lastModified}`;
export function 读记(projectId: string): Record<string, string> {
  try {
    const v = JSON.parse(localStorage.getItem(记键(projectId)) ?? "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}
export function 写记(projectId: string, 指纹: string, id: string | null) {
  try {
    const 记 = 读记(projectId);
    if (id) 记[指纹] = id;
    else delete 记[指纹];
    localStorage.setItem(记键(projectId), JSON.stringify(记));
  } catch {
    /* 存不了就不续传，照样能传 */
  }
}
