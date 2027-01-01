"use client";
/** 沟通录音（T-0519 单 3）在两个「新建沟通」表单里共用的状态 */
import { useEffect, useRef, useState } from "react";
import { App } from "antd";
import { useMe } from "@/lib/me-client";
import { 传沟通附件 } from "@/components/FollowAttachments";
import { 传原文, 是原文件, 原文字, 记待传 } from "./pending-original";
import { 原文功能已关话 } from "@/lib/attachment-rules";
import { 包停了 } from "@/lib/packs-off";
import { useOriginal, type 附件格 } from "./use-original";

/** 表单草稿里记的选中录音 */
export type 选的录音 = { projectId: string; id: string };
/** 从草稿带回来的那条：id = 要核的编号（要点已经在带回的字里，不再填）；没带上 = 核过，已经用不了 */
export type 带回录音 = { id: string | null; 没带上: boolean; 没了: () => void };

/**
 * 选中的录音跟着项目走：换了项目就不算选中。贴的原文跟着这一条沟通走（use-original.ts）。
 * 入口 = 哪张表（同它的草稿键）；有框 = 这张表单摆录音框（改老记录、记任务的不摆，清不到别处贴的原文）
 */
export function useFollowRec(projectId: string | null | undefined, { 初, 有框 = true, 开 = true, 入口, 附件 }: { 初?: string | null; 有框?: boolean; 开?: boolean; 入口: string; 附件: 附件格 }) {
  const 我 = useMe();
  const { modal } = App.useApp();
  const 纪要 = useOriginal(projectId, { 开, 入口, 附件 });
  const [选, set选] = useState<(选的录音 & { 草稿?: boolean }) | null>(初 && projectId ? { projectId, id: 初 } : null);
  const [没带上, set没带上] = useState(false);
  // 停着教练（T-1813）：录音块不摆了，带回来的编号也不交，否则整条沟通被拒存
  const id = !包停了("教练") && 选 && 选.projectId === projectId ? 选.id : undefined;
  // 弹窗开的动画走完了没有：选着录音关掉再开，录音那块会自己先填一次，不算人动手——算了草稿就不带回，人写的下一步会丢（T-0519）
  const 开完 = useRef(false);
  /** 沟通存好、人点放弃、清空表单草稿：这一条、这次露过的原文一起清。只是关掉不调 */
  const 清原文 = () => { if (有框) 纪要.清露过(); };
  const 说功能关了 = (留住: boolean) => modal.warning({ title: 原文功能已关话, content: `沟通已记下。贴的会议纪要原文没有存成附件，${留住 ? "还留在这台电脑上，3 天内功能打开后，在这里新建沟通还能看到。" : "这台电脑也存不下，这份原文没有了。"}`, okText: "知道了" });
  /** 存好了清原文；开关关了、原文没挂上的说一声，本机那份留着 */
  const 存好清 = () => {
    if (有框) void 纪要.存好了().then((关了) => { if (关了) 说功能关了(true); });
  };
  /** 草稿带回 / 清空时放回：已经另选了一条（通知点进来的）不换掉 */
  const 带回 = (x: unknown) => {
    const 稿 = x && typeof x === "object" ? (x as Partial<选的录音> & { 挂原文?: unknown }) : null;
    set没带上(false);
    纪要.带回(稿?.挂原文);
    if (typeof 稿?.id === "string" && typeof 稿.projectId === "string") {
      const 新 = { projectId: 稿.projectId, id: 稿.id, 草稿: true };
      set选((现) => (现 && 现.id !== 新.id ? 现 : 新));
    } else set选((现) => (现 && 现.id === 初 ? 现 : null));
  };
  /**
   * 沟通存好以后传附件：原文先记成「待传」再传，存上才拿掉；没存上当场问一次，能只补传原文（不再记一条沟通）。
   * 返回别的附件没传上的那几句；补上了 = 后来补传成了，叫页面刷新；原文没成 = 原文这次没存上，调用方先别刷新（断着网一刷，框和手里的文件一起没了）
   */
  const 传 = async (followUpId: string, 们: File[], 补上了: () => void, 没成?: File[], 原文没成?: () => void): Promise<string[]> => {
    const 原 = 们.find(是原文件), 项目 = projectId, 号 = 纪要.号;
    if (!原 || !项目) return 传沟通附件(followUpId, 们, null, 没成);
    if (await 纪要.关着()) return 传沟通附件(followUpId, 们.filter((f) => f !== 原), null, 没成);
    const x = { followUpId, 文: 原文字(原) };
    const 留住 = 记待传(我?.id, 项目, x);
    // 原文已转到待传：这一条的草稿不用再看露没露过，留着会混进下一条沟通（中途换过项目也是这一份）
    纪要.了结(号);
    const 错 = await 传沟通附件(followUpId, 们.filter((f) => f !== 原), null, 没成);
    const 因 = await 传原文(x, false);
    if (!因) { 纪要.去待传(项目, followUpId); return 错; }
    if (因 === 原文功能已关话) { 说功能关了(留住); return 错; }
    原文没成?.();
    const 说 = (为什么: string) => `沟通已记下，会议纪要原文没存上：${为什么}。再传一次只补原文，不会多记一条沟通。${留住 ? "原文还留在这台电脑上，先不传的话，3 天内在这个项目新建沟通时还能补传。" : "这台电脑存不下这份原文，先不传的话就没有了。"}`;
    const 框 = modal.confirm({
      title: "会议纪要原文没存上", content: 说(因), okText: "再传一次", cancelText: "先不传",
      onCancel: () => { if (navigator.onLine && !没成?.length) 补上了(); }, // 上面没刷的这时补刷；还有别的附件没传上的不刷，交给那条提示
      onOk: (关) => {
        框.update({ okButtonProps: { loading: true } });
        void 传原文(x, true).then((又) => {
          if (又 === 原文功能已关话) { 关(); 说功能关了(留住); return; }
          if (又) { 框.update({ content: 说(又), okButtonProps: { loading: false } }); return; }
          纪要.去待传(项目, followUpId);
          关();
          补上了();
        });
      },
    });
    return 错;
  };
  return { 纪要, 清原文, 存好清, id, 传, 带回, 稿: 选 || 纪要.挂着 ? { ...(选 ? { projectId: 选.projectId, id: 选.id } : {}), ...(纪要.挂着 ? { 挂原文: 纪要.号 } : {}) } : null,
    带: { id: id && 选?.草稿 ? id : null, 没带上, 没了: () => { set选(null); set没带上(true); } } satisfies 带回录音,
    选: (新: string | null) => { set没带上(false); set选(新 && projectId ? { projectId, id: 新 } : null); }, 记开完: (开了: boolean) => { 开完.current = 开了; }, 开完了: () => 开完.current };
}

/** 摆出来过就一直算 */
function useShownOnce(现在: boolean) {
  const [过, set过] = useState(现在);
  if (现在 && !过) set过(true);
  return 过 || 现在;
}
/**
 * 项目弹窗里录音那一块：摆 = 摆出来过就只藏不卸（卸了重挂会把旧纪要再填一遍），露 = 现在看得见。
 * 手动模式也露着的：选着录音（看得到会带哪条）、上次的录音用不了、有上次没存上的原文（补完那句话别跟着收起）
 */
export function useRecShown(是AI: boolean, 初: string | null | undefined, 录音: ReturnType<typeof useFollowRec>) {
  const 有过待传 = useShownOnce(录音.纪要.待传们.length > 0);
  const 露 = 是AI || !!录音.id || 录音.带.没带上 || 录音.纪要.没留住 || 有过待传;
  return { 露, 摆: useShownOnce(露 || !!初) };
}

/** 整理好的填进沟通内容：空的直接填，写过的接在后面，已经有了不重复 */
export const 并内容 = (原: string, 新: string) => (!新 || 原.includes(新) ? 原 : 原.trim() ? `${原.trimEnd()}\n${新}` : 新);
/** 纪要里明说了的下一步；没说 = 空 */
export const 纪要下一步 = (文: string) => /^下一步：(.+)$/m.exec(文)?.[1].trim() ?? "";

/**
 * 「整理好了」通知 ?frec=<编号>：能填就开弹窗，不能填说一句；认完把参数去掉。
 * 参 = 页面 useSearchParams 里的 frec：已经停在这个项目页时点通知，页面不重挂，靠它变了再认一次
 */
export function useFrec(projectId: string, 参: string | null, 开: () => void) {
  const { modal } = App.useApp();
  const [号, set号] = useState<string | null>(null);
  const 开r = useRef(开);
  useEffect(() => { 开r.current = 开; });
  useEffect(() => {
    const 来 = new URL(window.location.href).searchParams.get("frec");
    if (!来) return;
    let 作废 = false;
    // 第一个参数必须是 null：原样传 history.state，Next 不同步路由，useSearchParams 还留着 frec，再点同一条就不认（同 GiveUpBanner）
    const 去参 = () => { const u = new URL(window.location.href); u.searchParams.delete("frec"); window.history.replaceState(null, "", u.pathname + u.search + u.hash); };
    fetch(`/api/coach-rec/follow?${new URLSearchParams({ projectId, frec: 来 })}`, { cache: "no-store" })
      .then(async (r) => { if (!r.ok) throw new Error(); return ((await r.json()) as { 话: string | null }).话; })
      .catch(() => "没读到这条录音，请刷新重试").then((话) => {
      if (作废) return;
      去参();
      if (话) { modal.info({ title: "打不开这条录音", content: 话, okText: "知道了" }); return; }
      set号(来);
      开r.current();
    });
    return () => { 作废 = true; };
  }, [projectId, 参, modal]);
  return { 号, 清: () => set号(null) };
}
