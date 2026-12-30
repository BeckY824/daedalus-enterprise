import { 认录音格式, 格式类型, 是停录因 } from "@/lib/enterprise/recording/rec";
import { 丢段怎么办, 再传没用, type 片队列, type 队列状态 } from "./uploader";
import { 暂存变了事件 } from "./chunk-store";
import { 查服务端状态 } from "./stash-sweep";
// 录音面板（HoldToTalkPanel.tsx）里不依赖组件状态的小工具，拆出来是为了那个文件不超行数基线。
export type 录法式 = "按住" | "点按";
const 式键 = "crec-rec-mode";
export function 读式(): 录法式 {
  try {
    return localStorage.getItem(式键) === "点按" ? "点按" : "按住";
  } catch {
    return "按住";
  }
}
export function 记式(x: 录法式) {
  try {
    localStorage.setItem(式键, x);
  } catch {
    /* 记不住就下次再选 */
  }
}

export const 读秒 = (毫秒: number) => {
  const 秒 = Math.max(0, Math.floor(毫秒 / 1000));
  return 秒 >= 3600 ? `${Math.floor(秒 / 3600)}:${String(Math.floor((秒 % 3600) / 60)).padStart(2, "0")}:${String(秒 % 60).padStart(2, "0")}` : `${Math.floor(秒 / 60)}:${String(秒 % 60).padStart(2, "0")}`;
};
export async function 调(url: string, 体?: unknown, 超时?: number): Promise<{ ok: boolean; 状态: number; 体: Record<string, unknown> }> {
  const 停 = 超时 ? new AbortController() : null;
  const 计时 = 停 ? setTimeout(() => 停.abort(), 超时) : undefined;
  try {
    const r = await fetch(url, { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "content-type": "application/json" }, body: JSON.stringify(体 ?? {}), ...(停 ? { signal: 停.signal } : {}) });
    return { ok: r.ok, 状态: r.status, 体: (await r.json().catch(() => ({}))) as Record<string, unknown> };
  } finally {
    clearTimeout(计时);
  }
}

/** drop / finish 最多等这么久：超时按失败处理（面板锁住，不当成「已取消」） */
export const 收尾超时毫秒 = 20_000;
/** 这一次录音的幂等号：开录时生成，start / resume / 每片 / finish / drop 都带着，服务端凭它认「是不是同一次」 */
export const 新令牌 = (): string => (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`);
/** 出错要收掉这一段：服务端已收到片就「保存已传的」（finish），一片没收到才 drop（F-071：飞书录出错 / 开录抛错不再连带删已传的片） */
export async function 丢或存(id: string, 已传片: number, 令牌: string) {
  return 调(`/api/coach-rec/${id}/${丢段怎么办(已传片)}`, { 令牌 }, 收尾超时毫秒).catch(() => null);
}
export const 话 = (x: { 体: Record<string, unknown> }, 默认: string) => (typeof x.体.error === "string" ? x.体.error : 默认);

/**
 * 这一段传片被拒（任何 4xx，登录过期除外：那个是暂停、自己接着传）时给人看的一句：原因 + 怎么办（T-0871，不许静默丢）。
 * 结束 = 这条在别处已经不在上传中（项目进了公海、另一台设备点了保存或删掉）：没有「接着传」可点，只能另存；
 * 段 > 1 = 前面还有录好的；存不下 = 这台设备存不进暂存，关了窗口就没了，只能先另存
 */
export function 被拒话(s: 队列状态, x: { 段: number; 存不下: boolean; 结束?: boolean }): string {
  // 项目进了公海 / 被删 / 没权限了：先说真原因，再说怎么保住
  if (是停录因(s.错)) return `${s.错}，录音已停下。先点「另存这段录音」存成文件，再关窗口${x.存不下 ? "；这台设备存不下它，关掉就没了" : ""}`;
  const 头 = `录音已停下，这一段没传上去（${s.错}）。`;
  const 前面 = x.段 > 1 ? "；前面录的还在，到草稿条点「保存已传的」就能提交" : "";
  if (x.结束) return `${头}这条录音在别处已经结束，不能再往里传。请先在这里点「另存这段录音」存成文件，再关窗口。${x.存不下 ? "这台设备存不下它，关掉这个窗口就没了" : "这台设备上也留着一份：关掉后要是还看得到这个项目的沟通记录，可以到最上面找；项目进了回收站或你看不到了，就找不到了"}`;
  if (再传没用(s)) return `${头}再传也不会收：先点「另存这段录音」存成文件，再用「传录音文件」单独传一条${前面}`;
  if (x.存不下) return `${头}这台设备存不下它，关掉这个窗口就没了：先点「另存这段录音」；已传上去的到草稿条点「保存已传的」`;
  return `${头}片还留在这台设备上：${s.错码 === 403 || s.错码 === 404 ? "恢复以后" : ""}到草稿条点「接着传」，也可以先点「另存这段录音」${x.段 > 1 ? "；处理完之前这个窗口不能再录" : ""}`;
}

/** 开着面板时页面换了项目、项目进了公海（T-0905）：不能再开始新的一段。不写新项目的名字 */
export const 换了话 = "这个窗口不能再录新的一段了（页面换了项目，或者这个项目现在不能录）。要录的话，关掉后在要录的项目里重新打开";

/** 补段被拒后面板锁着时的那句；因 = 服务端给的原话 */
export const 结束锁话 = (因?: string | null) => `${是停录因(因) ? 因 : "这条录音在别处已经结束"}，不能再往里录：先点「另存这段录音」，再关掉这个窗口`;
/** 网页录停下后一片都没有（麦克风没给声音）：没有可保存的，照「没录下来」收掉，不去 finish——那边只会一直回「还没传任何内容」，录音钮锁死 */
export const 没录到话 = "没录到声音，这段没留：看看麦克风是不是好的，再录一次";
/** 没录下来的那条收掉以后说哪句：开始就被拒的说被拒的原因；没收掉（按钮锁着）的不叫人「再录」 */
export const 没录下话 = (原话: string, x: { 失败话?: string; 没收掉: false | { 因: string } }): string =>
  x.失败话 ?? (x.没收掉 ? `${原话 === 没录到话 ? "没录到声音" : "这段没录下来（飞书录音出错）"}，也没能收掉这一段（${x.没收掉.因}）：到草稿条保存或删掉；这个窗口先不能再录` : 原话);

/** 403 / 404 / 409 时问一句：这条是不是在别处已经结束了（最多等 5 秒，问不到当没结束） */
export async function 别处结束了(id: string, 码: number | null | undefined): Promise<boolean> {
  if (码 !== 403 && 码 !== 404 && 码 !== 409) return false;
  return (await Promise.race([查服务端状态(id), new Promise<"未知">((r) => setTimeout(() => r("未知"), 5_000))])) === "不在上传中";
}
/** 被拒停下以后：整段留进本机（标成待另存），再看这条是不是在别处已经结束了 */
export async function 留住这段(q: 片队列, x: { id: string; 段: number; 片们: readonly Blob[]; 存不下了?: () => boolean }, 错码: number | null | undefined): Promise<{ 存不下: boolean; 结束: boolean; 因: string | null }> {
  const [留成, 结束] = await Promise.all([q.留整段(x.段, x.片们), 别处结束了(x.id, 错码)]);
  window.dispatchEvent(new Event(暂存变了事件));
  return { 存不下: !留成 || (x.存不下了?.() ?? false), 结束: 结束 || 是停录因(q.状态().错), 因: q.状态().错 };
}

/**
 * 保存（finish）被拒：片都传上去了，可这条在别处已经结束（项目进了公海，服务端的文件跟着删），重试没用——整段还在内存里，留进本机、给另存。
 * 服务端说了停录因的（保存时才没权限：录音还在上传中，重试也存不上）一样给另存。头一次保存和「重试保存」都走这里；没结束的、问不到的回 null，照旧可以重试
 */
export async function 存被拒(r: { ok: boolean; 状态: number; 体: Record<string, unknown> } | null, x: { id: string; 段: number; 片们: readonly Blob[]; 队列: 片队列; 存不下了?: () => boolean }): Promise<{ 存不下: boolean; 结束: true; 因: string; 话: string } | null> {
  if (!r || r.ok || !x.片们.length || !(是停录因(r.体.error) || (await 别处结束了(x.id, r.状态)))) return null;
  const 留成 = await x.队列.留整段(x.段, x.片们);
  window.dispatchEvent(new Event(暂存变了事件));
  const 留 = { 存不下: !留成 || (x.存不下了?.() ?? false), 结束: true as const, 因: 话(r, "没存上") };
  return { ...留, 话: 被拒话({ ...x.队列.状态(), 错: 话(r, "没存上"), 错码: r.状态, 错本应用: true }, { 段: x.段, ...留 }) };
}

/** 从第 0 片起连着、一片不缺的段才拼得成能放的文件（中间的片没有文件头，单独存下来放不了） */
export function 能另存的段(片们: readonly { 段: number; 片: number; 数据: Blob }[]): { 段: number; 片们: Blob[] }[] {
  return [...new Set(片们.map((x) => x.段))].sort((a, b) => a - b)
    .map((段) => ({ 段, 们: 片们.filter((x) => x.段 === 段).sort((a, b) => a.片 - b.片) }))
    .filter((x) => x.们.every((y, i) => y.片 === i))
    .map((x) => ({ 段: x.段, 片们: x.们.map((y) => y.数据) }));
}
/** 把一段的片拼成一个文件存到这台设备：扩展名按文件头认，之后能用「传录音文件」传上来 */
export async function 另存一段(x: { 段: number; 片们: readonly Blob[] }): Promise<void> {
  const 格式 = 认录音格式(new Uint8Array(await x.片们[0].slice(0, 16).arrayBuffer()));
  const url = URL.createObjectURL(new Blob([...x.片们], { type: 格式 ? 格式类型[格式] : "application/octet-stream" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `录音-第${x.段}段.${格式 ?? "bin"}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
/** 记沟通时录 / 传录音那一页写明的（T-0519，E-1583 第二节） */
export const 沟通录音须知 = "录音会上传到腾讯云转成文字。请先征得对方同意，对方不同意就不要录、不要传。";
