/**
 * 出错之后认一次是不是登录失效（T-1082）：问 GET /api/page-version，回 401 才算。
 * 弹窗里有写着的字（多行框、单行框都算）就叫人先复制，没有就叫人重新登录后再点。三处用：confirm-result 的 跑出原因、项目详情的 跑、豁免框。
 */
export const 失效带字话 = "登录已失效，先复制写好的字，再重新登录";
export const 失效话 = "登录已失效，重新登录后再点一次";

/**
 * 每个框头一回拿到焦点时的字：和它一样 = 人没动过（预填的不叫人复制）。不用 defaultValue 比：受控框的 defaultValue 跟着 value 变。
 * 进框在动手之前，记得到原值；从没进过的框就是没动过
 */
const 进框时 = new WeakMap<EventTarget, string>();
/** 改过后离开框时写着的字：换一种记法会重挂输入框、把字原样带过去，新框没进过也要认得。密码框不记 */
const 改过的字 = new Set<string>();
if (typeof document !== "undefined") {
  document.addEventListener("focusin", (e) => {
    const x = e.target;
    if ((x instanceof HTMLInputElement || x instanceof HTMLTextAreaElement) && !进框时.has(x)) 进框时.set(x, x.value);
  }, true);
  document.addEventListener("focusout", (e) => {
    const x = e.target;
    if ((x instanceof HTMLInputElement || x instanceof HTMLTextAreaElement) && x.type !== "password" && x.value && 进框时.has(x) && 进框时.get(x) !== x.value) 改过的字.add(x.value);
  }, true);
}

/** 现在写着的字（只算改过的框）：开着弹窗只看弹窗里的。下拉的搜索框、日期框、藏着的旧弹窗、密码框不算 */
export function 写着的字(): string {
  if (typeof document === "undefined") return "";
  const 框们 = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[role="dialog"] :is(textarea, input:not([type]), input:is([type="text"], [type="tel"], [type="number"], [type="email"]))');
  return [...框们]
    .filter((x) => !x.readOnly && x.getAttribute("role") !== "combobox" && !x.closest(".ant-picker") && x.getClientRects().length > 0 && (进框时.has(x) && 进框时.get(x) !== x.value || 改过的字.has(x.value)))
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
