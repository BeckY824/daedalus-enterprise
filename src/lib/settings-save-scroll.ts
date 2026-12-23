/**
 * 设置页保存后别跳回页顶（T-0932）。
 * 点栏目只改地址、Next 的树没跟上；这时保存，Next 把带回来的新页当成换了页，滚回顶上。
 * 做法：保存的请求（server action，设置页各卡存法不一，只有这一处共用）发出和答回来时记下滚动位置；
 * 之后没人滚动 / 点击 / 按键、页面却一下子到了顶上，就放回去，一次保存放一次。人动过、换了页、离开设置页都作罢。
 * 守 60 秒：「答回来」只是响应头，新页内容流式跟在后面，收完才换树，慢的时候要好几秒（原来守 6 秒，过期了才跳）。
 * 不去读响应体判断收完没有：那要复制一份流，有碍保存；换树后 Next 还可能再补取一次，也不在这份流里。
 * 几次保存叠着：位置只留最后记的；各次的换树各算一次。
 * 只看请求、不发请求；包 window.fetch 只装一次，不在设置页时原样放行。
 */
export const 守位毫秒 = 60_000;
/** 到顶：Next 是 scrollTop = 0，留几个像素的余量 */
const 顶 = 4;
/** 原本就在顶上附近：跳了也看不出，不管；一点点滑到顶的（惯性、拖滚动条）最后一步也在这以内，不算突然 */
const 近顶 = 40;
export const 人动事件 = ["wheel", "touchmove", "pointerdown", "keydown"] as const;

/** 一次保存：到什么时候为止还可能换树 */
type 单 = { 到: number };
type 守 = { 发: () => 单; 答: (d: 单, 成: boolean) => void; 清: () => void };
let 当前守: 守 | null = null;
let 装了 = false;

function 装(): void {
  if (装了 || typeof window.fetch !== "function") return;
  装了 = true;
  const 原 = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const 发时 = 当前守;
    if (!发时 || init?.method !== "POST" || !new Headers(init.headers).has("next-action")) return 原(input, init);
    const 这单 = 发时.发();
    const p = 原(input, init);
    // 接在 Next 自己的 then 前面：它换树之前位置已经记下
    p.then((r) => 发时.答(这单, r.ok), () => 发时.答(这单, false));
    return p;
  };
}

/** 设置页挂上时调，返回摘掉的函数 */
export function 守保存位置(): () => void {
  let 位: { y: number; 上次: number; 路径: string } | null = null;
  let 单们: 单[] = [];
  const 清 = () => { 位 = null; };
  const 记 = () => {
    const y = window.scrollY;
    if (y > 近顶) 位 = { y, 上次: y, 路径: window.location.pathname };
  };
  const 发 = () => {
    const d = { 到: Date.now() + 守位毫秒 };
    单们.push(d);
    记(); // 上一次保存的换树可能赶在这次答回来之前
    return d;
  };
  const 答 = (d: 单, 成: boolean) => {
    if (当前守 !== 我) return;
    单们 = 单们.filter((x) => x !== d);
    if (!成) return;
    d.到 = Date.now() + 守位毫秒;
    单们.push(d);
    记();
  };
  const 滚了 = () => {
    if (!位) return;
    单们 = 单们.filter((d) => d.到 >= Date.now());
    if (!单们.length || window.location.pathname !== 位.路径) return 清();
    const y = window.scrollY;
    if (y > 顶) { 位.上次 = y; return; }
    const { y: 回, 上次 } = 位;
    if (上次 <= 近顶) return 清();
    单们.shift();
    位.上次 = 回;
    window.scrollTo({ top: 回, behavior: "instant" });
  };
  const 我: 守 = { 发, 答, 清 };
  当前守 = 我;
  装();
  人动事件.forEach((t) => window.addEventListener(t, 清, { capture: true, passive: true }));
  window.addEventListener("scroll", 滚了, { passive: true });
  return () => {
    清();
    if (当前守 === 我) 当前守 = null;
    人动事件.forEach((t) => window.removeEventListener(t, 清, true));
    window.removeEventListener("scroll", 滚了);
  };
}

/** 地址带着去别的栏（后退、页内链接）：这次保存记的位置不算数了 */
export function 不守了(): void {
  当前守?.清();
}
