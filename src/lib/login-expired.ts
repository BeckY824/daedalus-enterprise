/**
 * 出错之后认一次是不是登录失效（T-1082）：问 GET /api/page-version，回 401 才算。
 * 弹窗里有写着的字（多行框、单行框都算）就叫人先复制，没有就叫人重新登录后再点。三处用：confirm-result 的 跑出原因、项目详情的 跑、豁免框。
 */
export const 失效带字话 = "登录已失效，先复制写好的字，再重新登录";
export const 失效话 = "登录已失效，重新登录后再点一次";

/** 现在写着的字：开着弹窗只看弹窗里的。下拉的搜索框、日期框、藏着的旧弹窗、密码框不算 */
export function 写着的字(): string {
  if (typeof document === "undefined") return "";
  const 框们 = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[role="dialog"] :is(textarea, input:not([type]), input[type="text"])');
  return [...框们]
    .filter((x) => !x.readOnly && x.getAttribute("role") !== "combobox" && !x.closest(".ant-picker") && x.getClientRects().length > 0)
    .map((x) => x.value.trim())
    .filter(Boolean)
    .join("\n\n");
}

/** 是登录失效回该写的那句，不是（或问不到）回 null */
export async function 登录失效话(): Promise<string | null> {
  try {
    const r = await fetch("/api/page-version", { cache: "no-store" });
    return r.status === 401 ? (写着的字() ? 失效带字话 : 失效话) : null;
  } catch {
    return null;
  }
}
