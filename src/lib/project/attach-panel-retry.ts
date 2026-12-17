/**
 * 项目附件某一格里粘贴 / 拖放 / 点选（AttachmentsPanel）失败后再传同一个文件：先查上次有没有其实已经传上（T-0505）。
 * 只对挂在项目上的格生效（调用方先判）；这一格里没失败过的文件、故意传两份一样的，照旧都存。
 * 查法和「上传附件」那边一样（lib/project/attach-retry.ts）：按内容认，没有 crypto.subtle 或老附件没记 sha256 退回名字 + 大小，查不了不盲目再传
 */
import { 预备附件, type 备好的 } from "../attachment-prepare";
import { 算指纹, 同一份, 读项目格 } from "./attach-retry";

/** 这一格里刚失败过的一个文件：真正要上传的那份（图片是重画以后的）和它的内容指纹 */
export type 失败记 = { 好: 备好的; 指纹: string | null };

const 同一个 = (a: 失败记, 好: 备好的, 指纹: string | null) =>
  a.指纹 && 指纹 ? a.指纹 === 指纹 : a.好.名 === 好.名 && a.好.体.size === 好.体.size;

/** 失败了就记下（同一个文件已经记过不重复记）；准备不了（读不出来）就不记 */
export async function 记下失败(失败们: 失败记[], f: File, 已备?: 备好的): Promise<失败记 | undefined> {
  try {
    const 好 = 已备 ?? await 预备附件(f);
    const 指纹 = await 算指纹(好.体);
    const 已有 = 失败们.find((a) => 同一个(a, 好, 指纹));
    if (已有) return 已有;
    const 新: 失败记 = { 好, 指纹 };
    失败们.push(新);
    return 新;
  } catch { /* 记不下就当没失败过，照旧传 */ return undefined; }
}

export type 面板查结果 = { 结果: "没失败过" | "没有" | "已在" | "查不了"; 好?: 备好的; 记?: 失败记 };

/** 这一格没失败过这个文件 → 没失败过（不发请求）；失败过 → 查这一格列表：在就「已在」，查不了「查不了」，没有「没有」 */
export async function 面板重试前查(x: { projectId: string; 分类: string | null; f: File; 失败们: 失败记[] }): Promise<面板查结果> {
  if (!x.失败们.length) return { 结果: "没失败过" };
  let 好: 备好的;
  try { 好 = await 预备附件(x.f); } catch { return { 结果: "没失败过" }; }
  const 指纹 = await 算指纹(好.体);
  const 记 = x.失败们.find((a) => 同一个(a, 好, 指纹));
  if (!记) return { 结果: "没失败过", 好 };
  const 列 = await 读项目格(x.projectId, x.分类);
  if (!列) return { 结果: "查不了", 记 };
  // 内容一样就是同一份：粘贴的截图名字每次不同，不能再要求名字一样
  const 在 = 列.some((a) => (记.指纹 && 指纹 && a.sha256 ? !a.已退回 && a.sha256 === 指纹 : 同一份(a, 好.名, 好.体.size, 指纹)));
  return { 结果: 在 ? "已在" : "没有", 好, 记 };
}
