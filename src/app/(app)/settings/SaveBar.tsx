"use client";
/**
 * 设置页「有 N 处没保存」浮条（U362）：接了浮条的卡不再各带保存钮，改动在这里一起存 / 放弃。
 * 一处 = 一张卡登记的一项（useDirtyMark 带了动作的）；逐张存，没存上的草稿留着、仍计数。
 */
import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "antd";
import SaveButton from "@/components/SaveButton";
import { 跑出原因 } from "@/lib/confirm-result";
import { 订阅没存, 可存数, 单独数, 单独键们, 待存动作, 浮条键们, 取动作, useDirtyMark, type 草稿动作 } from "@/lib/settings-dirty";

/** 页上有没有浮条：有，卡自己的保存钮就不摆 */
export const 浮条在 = createContext(false);

export function CardSave({ children }: { children: React.ReactNode }) {
  return useContext(浮条在) ? null : <>{children}</>;
}

/** 亮一下：去掉再加回去，连按两次也能重放；到点摘掉。减弱动态时样式里不放动画（settings.css） */
const 亮着: WeakMap<HTMLElement, number> = new WeakMap();
export function 闪(el: HTMLElement, 类: string, 毫秒: number) {
  window.clearTimeout(亮着.get(el));
  el.classList.remove(类);
  void el.offsetWidth;
  el.classList.add(类);
  亮着.set(el, window.setTimeout(() => el.classList.remove(类), 毫秒));
}

/** 有早退的卡用它登记（hooks 不能写在早退后面）：摆在卡的 JSX 里 */
export function DirtyMark({ k, n, 动作 }: { k: string; n: number; 动作: 草稿动作 | "单独" }) {
  useDirtyMark(k, n, 动作);
  // 看不见的锚点：没存上时靠它找到是哪张卡
  return <span hidden data-dirty-at={k} />;
}

/** 滚到第一张要单独保存的卡：卡上标了 data-own-save 的认它，没标的认登记时焦点所在的卡 */
function 去单独卡() {
  for (const k of 单独键们()) {
    const 卡 = document.querySelector<HTMLElement>(`[data-own-save="${k}"]`) ?? document.querySelector<HTMLElement>(`[data-dirty-key="${k}"]`); // 分两次找：外层大容器也可能带着同一个 key 且排在前面
    if (!卡) continue;
    卡.scrollIntoView({ block: "center", behavior: "smooth" });
    闪(卡, "set-hit", 1500);
    return;
  }
}

/** 没存上的那张卡：先认卡里的锚点和动手时标的卡，都没有按卡标题找 */
function 找卡(k: string, 名: string) {
  const 锚 = document.querySelector<HTMLElement>(`[data-dirty-at="${k}"]`) ?? document.querySelector<HTMLElement>(`[data-dirty-key="${k}"]`);
  return 锚
    ? (锚.closest<HTMLElement>(".ant-card, [data-set-sec]") ?? 锚.parentElement)
    : Array.from(document.querySelectorAll<HTMLElement>(".ant-card-head-title, h3, h4")).find((e) => e.textContent?.includes(名))?.closest<HTMLElement>(".ant-card, [data-set-sec]");
}

function 去卡(k: string, 名: string) {
  const 卡 = 找卡(k, 名);
  if (!卡) return;
  卡.scrollIntoView({ block: "center", behavior: "smooth" });
  闪(卡, "set-hit", 1500);
}

/** 没存上的一处。丢了 = 存完时它已经不算没保存、卡里也没写原因：浮条得一直说着，不然哪儿都看不到 */
type 没成项 = { k: string; 名: string; 因: string; 卡里有?: boolean; 丢了?: boolean };

export default function SaveBar() {
  const n = useSyncExternalStore(订阅没存, 可存数, () => 0);
  const 单 = useSyncExternalStore(订阅没存, 单独数, () => 0);
  const [存着, set存着] = useState(false);
  /* 全存上了 n 立刻归零：让「已保存」放完再收 */
  const [留, set留] = useState(false);
  const [败, set败] = useState<没成项[]>([]);
  useEffect(() => {
    if (!留) return;
    const t = setTimeout(() => set留(false), 1400);
    return () => clearTimeout(t);
  }, [留]);
  /* 存完一张等这一轮渲染完（各卡的新动作挂上了），再取下一张 */
  const [拍, set拍] = useState(0);
  const 等着 = useRef<(() => void) | null>(null);
  useEffect(() => {
    等着.current?.();
    等着.current = null;
  }, [拍]);
  const 渲完 = () => new Promise<void>((ok) => { 等着.current = ok; set拍((x) => x + 1); });
  /* 浮条钉在屏幕下方会盖住页尾：正文末尾垫一块，高度 = 浮条顶到屏幕底（换行、失败清单撑高了跟着量） */
  const [条, set条] = useState<HTMLDivElement | null>(null);
  const [垫, set垫] = useState(0);
  useEffect(() => {
    if (!条) return;
    const 量 = () => set垫(Math.ceil(window.innerHeight - 条.getBoundingClientRect().top));
    const 看 = new ResizeObserver(量); // 挂上就会叫一次
    看.observe(条);
    window.addEventListener("resize", 量);
    return () => { 看.disconnect(); window.removeEventListener("resize", 量); };
  }, [条]);
  const 还没成 = 败.filter((x) => x.丢了 || 浮条键们().includes(x.k));
  const 有丢了 = 还没成.some((x) => x.丢了);
  if (!n && !单 && !存着 && !留 && !有丢了) return null;
  const 只有单独 = !n && !!单 && !存着 && !留 && !有丢了;

  async function 全存() {
    set存着(true);
    set败([]);
    const 没成: 没成项[] = [];
    // 一张一张来：几张卡存的是同一份组织规则，同时发后到的会盖掉先到的
    for (const k of 浮条键们()) {
      const 动 = 取动作(k);
      if (!动) continue;
      const 因 = await 跑出原因(动.存);
      await 渲完();
      // 卡里已经写着这句的，浮条不再抄一遍（只留卡内那一处）
      if (因) 没成.push({ k, 名: 动.名, 因, 卡里有: !!找卡(k, 动.名)?.textContent?.includes(因) });
    }
    set存着(false);
    // 全跑完再看：途中改回原样的、别处刷新把草稿顶掉的，卡都不算没保存了
    for (const x of 没成) x.丢了 = !x.卡里有 && !浮条键们().includes(x.k);
    set败(没成);
    if (没成.length) return { ok: false, error: `有 ${没成.length} 张卡没存上` };
    set留(true);
  }

  const 要列 = 还没成.filter((x) => !x.卡里有);
  const 卡里的 = 还没成.filter((x) => x.卡里有);

  return (<>
    <div className="set-savebar-room" ref={(el) => { el?.style.setProperty("height", `${垫}px`); }} aria-hidden />
    <div ref={set条} className="set-savebar" role="region" aria-label="没保存的改动" data-testid="set-savebar">
      {要列.length > 0 && <ul className="set-savebar-fail" data-testid="set-savebar-fail">
        {要列.map((x) => <li key={x.k}><Button data-set-id="business.act.savebar" type="link" danger onClick={() => { 去卡(x.k, x.名); if (x.丢了) set败((v) => v.filter((y) => y !== x)); }}>{x.名}：{x.因}</Button></li>)}
      </ul>}
      {!只有单独 && !(有丢了 && !n) && <span role="status">{n ? `有 ${n} 处没保存` : "都存好了"}</span>}
      {卡里的.length > 0 && <span role="alert"><Button data-set-id="business.act.savebar" type="link" danger className="set-savebar-own" onClick={() => 去卡(卡里的[0].k, 卡里的[0].名)} data-testid="set-savebar-see">{还没成.length > 1 ? `${还没成.length} 张没存上，去看` : "没存上，去看"}</Button></span>}
      {!!单 && <Button data-set-id="business.act.savebar" type="link" className="set-savebar-own" onClick={去单独卡} data-testid="set-savebar-own">{n ? "另" : ""}有 {单} 处要在卡上单独保存</Button>}
      {!只有单独 && <>
        <Button data-set-id="business.act.savebar" disabled={存着 || (!n && !有丢了)} onClick={() => { set败([]); 待存动作().forEach((a) => a.弃()); }} data-testid="set-savebar-drop">放弃</Button>
        <SaveButton disabled={!n && !留} 未存={n > 0} 做={全存} 原因在别处={() => true} data-testid="set-savebar-save">保存</SaveButton>
      </>}
    </div>
  </>);
}
