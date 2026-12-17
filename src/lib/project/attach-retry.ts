/**
 * 项目附件重试前「上次是不是其实已经传上了」的查法（T-0505；浏览器里用，不碰库）。
 * 「上传附件」（ProjectAttachUpload）和各格的粘贴 / 拖放 / 点选（AttachmentsPanel）共用这一份：
 *   - 按内容认：对真正要上传的那份算 sha256，和服务端列表里的 sha256 比；同名同大小、内容不同的两份都要存
 *   - 网页不是 https 打开时浏览器没有 crypto.subtle，或老附件库里没记 sha256：退回名字 + 大小，不报错
 *   - 查不了（断网、服务器报错）不是「没有」：调用方不再传，让人检查网络后再试
 *   - 被退回的回款凭证不算「已经在了」
 */
import { 类型转分类, 是基础类型, 要选回款, type 附件类型 } from "./attach-kind-rules";

/** 服务端列表里的一项：项目附件、回款凭证列表都带 sha256（老附件可能是 null） */
export type 对比项 = { name: string; size: number; sha256?: string | null; 已退回?: boolean };
/** 这一行传到过的地方：类型，回款凭证还要记是哪一笔回款 */
export type 试过 = { 类型: 附件类型; 回款: string | null };

export const 查不了话 = "没查到上次有没有传上，请检查网络后再点重试";
/** 粘贴、拖放那一格没有「重试」按钮，叫人再传一次 */
export const 格里查不了话 = "没查到上次有没有传上，请检查网络后再传一次";
export const 在别处话 = (类型: string) => `已经在「${类型}」里了；要换类型，请先到那一格删掉，再重新传`;

/** 内容指纹：没有 crypto.subtle（网页不是 https）或算不出来 → null，调用方退回名字 + 大小 */
export async function 算指纹(体: Blob): Promise<string | null> {
  try {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return null;
    const 摘 = new Uint8Array(await subtle.digest("SHA-256", await 体.arrayBuffer()));
    return Array.from(摘, (b) => b.toString(16).padStart(2, "0")).join("");
  } catch { return null; }
}

/** 服务端这一项就是要传的这一份吗：两边都有指纹按名字 + 指纹，否则按名字 + 大小 */
export function 同一份(项: 对比项, 名: string, 大小: number, 指纹: string | null): boolean {
  if (项.已退回 || 项.name !== 名) return false;
  return 指纹 && 项.sha256 ? 项.sha256 === 指纹 : 项.size === 大小;
}

/** 读项目某一格的附件列表；读不了（断网、服务器报错、回的不是 JSON）回 null，不当成「没有」；接口回了 200 但没有列表字段按「这一格没有」算（T-0498 旧用例的假接口就这样回） */
export async function 读项目格(projectId: string, 分类: string | null): Promise<对比项[] | null> {
  try {
    const res = await fetch(`/api/attachments?projectId=${encodeURIComponent(projectId)}${分类 ? `&tag=${encodeURIComponent(分类)}` : ""}`, { cache: "no-store" });
    if (!res.ok) return null;
    const j = (await res.json()) as { 附件?: 对比项[] };
    return Array.isArray(j.附件) ? j.附件 : [];
  } catch { return null; }
}

export type 查结果 = { 结果: "没有" } | { 结果: "已在当前" } | { 结果: "在别处"; 类型: 附件类型 } | { 结果: "查不了" };

/**
 * 重试前把这一行传过的每个地方（加上现在选的）都查一遍。
 * 现在选的那一格找到了 = 已经传成；只在别的类型里找到 = 不再传、让人自己去删；一个都没找到但有地方查不了 = 不盲目再传
 */
export async function 重试前查(x: {
  projectId: string; 名: string; 体: Blob; 本次: 试过; 试过们: 试过[];
  列凭证: (paymentId: string) => Promise<对比项[] | null>;
}): Promise<查结果> {
  const 地方们: 试过[] = [];
  for (const t of [x.本次, ...x.试过们]) {
    if (t.类型 === "发票") continue; // 发票排进发票卡录入，不在附件格里，没处可查
    if (!地方们.some((y) => y.类型 === t.类型 && y.回款 === t.回款)) 地方们.push(t);
  }
  const 指纹 = await 算指纹(x.体);
  let 在别处: 附件类型 | null = null;
  let 查不了 = false;
  for (const t of 地方们) {
    const 列 = 是基础类型(t.类型) ? await 读项目格(x.projectId, 类型转分类(t.类型)) : 要选回款(t.类型) && t.回款 ? await x.列凭证(t.回款) : null;
    if (!列) { 查不了 = true; continue; }
    if (!列.some((a) => 同一份(a, x.名, x.体.size, 指纹))) continue;
    if (t.类型 === x.本次.类型 && t.回款 === x.本次.回款) return { 结果: "已在当前" };
    在别处 ??= t.类型;
  }
  if (在别处) return { 结果: "在别处", 类型: 在别处 };
  return { 结果: 查不了 ? "查不了" : "没有" };
}
