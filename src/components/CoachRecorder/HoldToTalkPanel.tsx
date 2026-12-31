"use client";
/**
 * 录音点评 · 录音面板（11-22，录音点评 PR3，方案 §4.6–4.8 + 11-22 安卓实测后的调整）：「按住说话」「点按录音」并排两种，记住上次选的。
 *
 * 按住说话（短的口头点评，一条几段合计 ≤10 分钟）：按住按钮（或焦点在录音按钮 / 面板本身时按住空格；焦点在别的按钮、输入框上不拦，PR3 审查）开始，松手结束 → 待提交；
 *   按着往上滑 ≥60px（鼠标拖出按钮）/ 按 Esc = 待取消，松手丢掉；不到 1 秒丢掉（「说话时间太短」）；9:30 起「还能说 30 秒」，10:00 自动当松手。
 *   飞书里优先飞书原生录（feishu-recorder.ts，准备不好退网页录）；第一次用（麦克风还没问过）这一次只拿授权不录。
 * 点按录音（线下陪练这类长录音，一条最长 2 小时）：点一下开始、再点一下停，单独「取消」（先问一句再丢，Esc 不管用，PR3 审查）；一律网页录；手机上开录前提示别锁屏、申请屏幕常亮；录着离开页面先问。
 * 补段沿用第一段的录法（看 sourceKind：飞书原生录的只能接着飞书录、只能按住，录法切换锁住；网页录的在飞书里也走网页录，
 *   按住 / 点按都是网页录、格式一样，不锁——第一段点按录了 30 分钟的，补段照样能点按，PR3 二审）。换了设备、浏览器格式不一样照样收（T-0871）。
 * 传片被拒（没权限、超大小、认不出格式……）：录着就当场停下，说原因和怎么办；片留在本机和服务端，不自动丢，另给「另存这段录音」（T-0871）。
 * 「准备中」（引飞书 SDK、问麦克风权限）面板关了：中止，不再开麦克风（PR3 审查）。
 * 打断（来电、锁屏、切后台、话筒被占用、录音器出错、触摸被系统收走）→ 当作松手：已录的进待提交，卡上写「录音在 0:42 被打断（…），已录部分已保存」，
 *   可以「再按住补一段」（同一条录音的下一段，服务端拼）。
 * 边录边传：15 秒一片（uploader.ts 片队列，断网攒着重试）；网络跟不上录音时提示「网络较慢……先别关页面」。
 * 两条录法都用不了（飞书里拿不到麦克风、浏览器太老）：给「传录音文件」和「复制链接」到浏览器打开。
 * 电脑：弹框；手机（≤767）：底部升起，左右贴边、上边两角圆（同名单抽屉 .pane-sheet），内容左右各留 16、不横滚（11-26）。按钮关掉长按菜单、选中文字、触摸滚动（.ptt-btn）。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Drawer, Modal, Segmented } from "antd";
import { useNarrow } from "@/lib/roster";
import type { 录音给界面 } from "@/lib/enterprise/recording/rec-db";
import { 复制文字 } from "@/lib/clipboard";
import { useRecPanelKeep, type 录音面板参 } from "./panel-store";
import { 按住上限毫秒, 点按上限毫秒, 最短录音毫秒, 录音每片毫秒, 片上限字节, type 打断原因 } from "@/lib/enterprise/recording/rec";
import { 建浏览器片存储 } from "./chunk-store";
import { 建进度记号, type 进度记号 } from "./rec-progress";
import { 占录音锁 } from "./rec-lock";
import { 建片队列, 慢话, 再传没用, type 片队列, type 队列状态 } from "./uploader";
import { 能网页录, 麦克风权限, 开麦, 开麦错话, 开录, 网页录每秒字节, type 网页录音 } from "./web-recorder";
import { 在飞书里, 准备飞书录音, 飞书录每秒字节, type 飞书录音器 } from "./feishu-recorder";
import { 沟通录音须知, 读式, 记式, 读秒, 调, 收尾超时毫秒, 新令牌, 丢或存, 话, 被拒话, 结束锁话, 没录到话, 没录下话, 换了话, 留住这段, 存被拒, 另存一段, type 录法式 } from "./panel-util";
export { 读秒 };
export type { 录法式 };
const 上滑取消距离 = 60;
const 倒数毫秒 = 30_000;

type 一次 = {
  录法: "网页" | "飞书";
  web?: 网页录音;
  fs?: 飞书录音器;
  队列: 片队列;
  令牌: string;
  每秒字节: number;
  编号: Promise<string | null>;
  段: number;
  /** 这一段交出来的全部片（传上去的也留着引用）：被拒时拼成文件给人另存 */
  片们: Blob[];
  起: number;
  结束中: boolean;
  /** 开始 / 接着录接口没成：丢掉这段时给这句，不说「已取消」 */
  失败话?: string;
  /** 这一段的片有没有存不进本机暂存（没有 IndexedDB、没登录账号、写入失败）：补段被网关拒、留片时，提示按它分两种说法 */
  存不下了?: () => boolean;
  /** 这次录音的 Web Lock：跟着这一次走，收尾真正结束（传完、finish / drop 回来或失败）才放；锁比收尾晚到手时看「完了」直接放掉 */
  放锁?: () => void;
  完了?: boolean;
  /** 网页录的「录到哪了」记号（rec-progress.ts）：收尾时停心跳；正常结束写「完」、不要了清掉 */
  记?: 进度记号;
};
/** 这一次彻底结束：放掉它的锁；之后才到手的锁（等锁慢于收尾 / 面板已关）到手即放 */
const 放这次锁 = (x: 一次) => { x.完了 = true; const f = x.放锁; x.放锁 = undefined; f?.(); };

export function HoldToTalkPanel({ projectId, 项目名, 续, 关, 改传文件, 账号, 换了项目, 该停, 报留着, 用途 }: 录音面板参 & { /** 沟通 = 记沟通时录（T-0519）：只有点按；不带 = 录音点评 */ 用途?: "沟通" }) {
  const router = useRouter();
  // 手机按 767 断点直接读（11-26）：Grid.useBreakpoint 头一次渲染还是空的（md 未知），手机上会先挂一下 480 宽的弹框再换成底部面板
  const 手机 = useNarrow("(max-width: 767px)");
  const [选式, set式] = useState<录法式>(() => (用途 ? "点按" : typeof window === "undefined" ? "按住" : 读式()));
  const [录, set录] = useState<录音给界面 | null>(续 ?? null);
  const [阶, set阶] = useState<"空" | "准备" | "录" | "收">("空");
  const [已, set已] = useState(0);
  const [取消中, set取消中] = useState(false);
  const [音量, set音量] = useState(0);
  const [提示, set提示] = useState<{ 话: string; 坏?: boolean } | null>(null);
  const [队, set队] = useState<队列状态 | null>(null);
  const [存不下, set存不下] = useState(false);
  /** 传片被拒的那一段（整段都在内存里）：给「另存这段录音」，到关面板为止 */
  const [可存, set可存] = useState<{ 段: number; 片们: Blob[] } | null>(null);
  /** 补段传片被拒、片留着（本机或服务端还有这一段没交完的片）：面板里不许再录同一段，只指向草稿条；存不下 = 这段的片没能存进本机，没用 = 再传也不会收，结束 = 这条在别处已经结束 */
  const [留片, set留片] = useState<{ 存不下: boolean; 没用: boolean; 结束?: boolean; 因?: string | null } | null>(null);
  const [问删, set问删] = useState(false);
  /** 取消 / 丢段时 drop 没成（网络断、超时、服务器不认）：服务端这一段可能还在上传中，面板锁住，不说「已取消」 */
  const [丢失败, set丢失败] = useState(false);
  const [忙, set忙] = useState(false);
  /** 传完（finish）没成：留着这一条的参数，面板给「重试保存」（重试同一 finish，不重新上传）；次 = 那一次录音（连着片），重试时才发现这条已经结束的好给另存 */
  const [存失败, set存失败] = useState<{ id: string; 体: unknown; 合计: number; 打断?: 打断原因; 式: 录法式; 上限: number; 次: 一次 } | null>(null);
  const 这次 = useRef<一次 | null>(null);
  const 按着 = useRef(false);
  /** 按下的是哪根手指；按钮刚处理过的那个事件；跨过 767 后从哪算上滑 */
  const 指 = useRef<{ 号: number; 钮收到?: Event; 跨后?: { y: number; 原取消: boolean } }>({ 号: -1 });
  const 取消着 = useRef(false);
  useEffect(() => { 取消着.current = 取消中; }, [取消中]);
  /** start / resume 因网络没回应（请求可能已到服务端）时留着的号：下一次按下沿用，服务端答了（成功或明确拒）才换新号。录的是哪条也记着，换条不沿用 */
  const 留号 = useRef<{ 条: string | null; 令牌: string } | null>(null);
  const 按钮 = useRef<HTMLButtonElement>(null);
  const 面板 = useRef<HTMLDivElement>(null);
  /** 面板关了（点 ×、Esc、换页）：准备中的这次中止，不再开麦克风 */
  const 关了 = useRef(false);
  /** 这次是空格按下开始的：松空格才收尾（焦点挪走了也照样收） */
  const 空格按着 = useRef(false);
  const [问丢段, set问丢段] = useState(false);
  /** 音量条（不写行内样式：按音量改 transform） */
  const 音量条 = useRef<HTMLSpanElement>(null);
  const 常亮 = useRef<{ release: () => Promise<void> } | null>(null);
  const 能录 = 能网页录() || 在飞书里();

  // 补段：沿用第一段的录法（飞书原生录 / 网页录），录法切换锁住；飞书原生录只有按住说话
  const 定的来源 = 录 && 录.段数 >= 1 && 录.sourceKind !== "上传" ? 录.sourceKind : null;
  const 锁式 = 定的来源 === "飞书原生录";
  const 式: 录法式 = 锁式 ? "按住" : 选式;
  // 已经录了多少（补段时前面几段的；服务端算的时长，读不出按 0）
  const 前面 = 录?.时长毫秒 ?? 0;
  const 上限 = 式 === "按住" ? 按住上限毫秒 : 点按上限毫秒;
  const 还能 = 上限 - 前面;

  // 统一一条规则：这一段本机或服务端还有没交完的片时，面板里不许再录（resume 会写同一段号、取消 / 太短会 drop 掉它）
  const 锁话 = 存失败
    ? "这一段已经传到服务器，但还没保存成功：先点「重试保存」，保存好才能再录"
    : 丢失败
      ? "刚才取消这一段时没能通知服务器，这一段可能还留在草稿条里：先到草稿条保存或删掉，再回来录"
    : 留片
      ? 留片.结束 ? 结束锁话(留片.因) : 留片.没用 ? "上一段没传上去，还没处理：先到草稿条点「保存已传的」（前面录的留下）或删掉，再回来录" : (留片.存不下
        ? "这一段录音没传完，这台设备存不下它的片（浏览器不支持或空间不够），草稿条里可能没有「接着传」：到草稿条点「保存已传的」留下已传的部分，没传上的这一段要另录"
        : "这一段录音还有片没传完，片还留在这台设备上：先到草稿条点「接着传」，传完才能再录")
      : null;
  const 锁 = 锁话 !== null;
  const 换话 = 换了项目 ? 换了话 : null, 堵字 = 锁 ? "上传中，暂不能录" : 换话 ? "不能再录" : null; // 面板认定打开时的那个项目（T-0905）：页面换了项目、进了公海，不再开始新的一段；录好的照样能交、能另存

  // 飞书里先把原生录音准备好（按下时少等一会儿）；准备不好按下时退网页录
  useEffect(() => { if (式 === "按住" && 在飞书里() && 定的来源 !== "网页录") void 准备飞书录音(); }, [式, 定的来源]);

  const 存好 = useCallback((新: 录音给界面, 合计: number, 打断: 打断原因 | undefined, 式: 录法式, 上限: number) => {
    set存失败(null);
    set录(新);
    set提示(打断 ? { 话: `录音在 ${读秒(合计)} 被打断（${打断}），已录部分已保存，可以再${式 === "按住" ? "按住" : "点"}补一段` } : 合计 >= 上限 - 500 ? { 话: `单次最长 ${上限 / 60_000} 分钟，已到上限` } : null);
    router.refresh();
  }, [router]);
  /** 保存被拒而这条在别处已经结束：换成「另存这段录音」；不是这种情况回 false */
  const 转另存 = useCallback(async (r: Awaited<ReturnType<typeof 调>> | null, x: 一次, id: string) => {
    const 留 = await 存被拒(r, { ...x, id });
    if (!留) return false;
    set阶("空"); set队(null); set存失败(null); set可存({ 段: x.段, 片们: x.片们 }); set提示({ 话: 留.话, 坏: true });
    if (x.段 > 1) set留片({ ...留, 没用: false });
    router.refresh();
    return true;
  }, [router]);
  const 重试保存 = async () => {
    const f = 存失败;
    if (!f) return;
    set忙(true);
    const r = await 调(`/api/coach-rec/${f.id}/finish`, f.体, 收尾超时毫秒).catch(() => null);
    if (await 转另存(r, f.次, f.id).finally(() => set忙(false))) return;
    if (!r?.ok) return set提示({ 话: r ? 话(r, "没存上，请重试") : "网络断了，没存上，可以再点「重试保存」", 坏: true });
    存好(r.体.录音 as 录音给界面, f.合计, f.打断, f.式, f.上限);
  };

  const 收尾内 = useCallback(async (x: 一次, 怎么: "松手" | "取消" | { 打断: 打断原因 }) => {
    x.结束中 = true;
    x.记?.停();
    set问丢段(false);
    const 时长 = Date.now() - x.起;
    void 常亮.current?.release().catch(() => {});
    常亮.current = null;
    set取消中(false);
    set音量(0);
    const 丢 = 怎么 === "取消" || (时长 < 最短录音毫秒 && !x.队列.状态().错);
    if (丢) {
      x.web?.取消();
      x.fs?.取消();
      x.记?.清();
      x.队列.停();
      这次.current = null;
      set阶("收");
      const id = await x.编号;
      let 没丢成 = false;
      if (id) {
        const r = await 调(`/api/coach-rec/${id}/drop`, { 令牌: x.令牌 }, 收尾超时毫秒).catch(() => null);
        if (r?.ok) set录((r.体.录音 as 录音给界面 | null) ?? null);
        else { 没丢成 = true; set丢失败(true); }
      }
      set阶("空");
      set提示(没丢成
        ? { 话: "没能取消成功（网络或服务器没回应），这一段可能已经传上去了：到草稿条保存或删掉；这个窗口先不能再录", 坏: true }
        : x.失败话 ? { 话: x.失败话, 坏: true } : { 话: 怎么 === "取消" ? "已取消，这段没留" : "说话时间太短，这段没留" });
      router.refresh();
      return;
    }
    const 打断 = typeof 怎么 === "object" ? 怎么.打断 : undefined;
    set阶("收");
    try {
      if (x.web) { await x.web.停(); if (!x.片们.length) { x.web.取消(); x.记?.清(); throw new Error(没录到话); } x.记?.记完(); } // 等满 3 秒没停下、还是一片没有也照这条收（T-1022）：去 finish 只会一直被拒、录音钮锁死；取消() 之后晚到的片不再收
      if (x.fs) {
        const 段 = await x.fs.停();
        for (let i = 0; i * 片上限字节 < 段.数据.byteLength; i++) {
          const b = new Blob([段.数据.slice(i * 片上限字节, (i + 1) * 片上限字节)]);
          x.片们.push(b);
          x.队列.放(x.段, i, b);
        }
      }
    } catch (e) {
      // 网页录一片都没有（没录到话）；或飞书原生录中途坏了：这一页之后改走网页录（feishu-recorder 记着）；前面是飞书录的补段不能换网页录
      x.队列.停();
      这次.current = null;
      const 原话 = e instanceof Error && e.message === 没录到话 ? 没录到话 : 定的来源 === "飞书原生录" ? "这段没录下来（飞书录音出错）。这条前面是飞书录的，补的也得飞书录：先提交这条，要补的另录一条" : "这段没录下来（飞书录音出错），再按住一次会改用网页录";
      // finish / drop 回来之前阶段留在「收」（录音钮禁用）：这之前再录会 resume 同一条、写同一段号，和它抢；话也等回来再说
      try {
        const id = await x.编号;
        const r = id ? await 丢或存(id, x.队列.状态().已传片, x.令牌) : null, 没收掉 = !!id && !r?.ok && { 因: r ? 话(r, "服务器没收") : "网络或服务器没回应" };
        if (r?.ok && r.体.录音) set录(r.体.录音 as 录音给界面);
        if (没收掉) set丢失败(true);
        set提示({ 话: 没录下话(原话, { 失败话: x.失败话, 没收掉 }), 坏: true });
        if (id) router.refresh();
      } finally {
        set阶("空");
      }
      return;
    }
    const id = await x.编号;
    if (!id) { x.队列.停(); 这次.current = null; set阶("空"); set提示({ 话: x.失败话 ?? "没开始录，请重试", 坏: true }); return; }
    // 等片传完：网络断了一直重试（界面写「联网后自动补传」），服务器明说不行的停下
    for (;;) {
      if (await x.队列.等传完(60_000)) break;
      const s = x.队列.状态();
      if (s.错 || s.停了) break;
    }
    const 末 = x.队列.状态();
    这次.current = null;
    if (末.错) {
      // 传片被拒（T-0871）：不 drop、不清暂存——drop 会把已传上去的片删掉，回到待提交后本机的片也会被当成没主的清掉。
      // 停在上传中，留给草稿条「接着传 / 保存已传的 / 删掉」（满 6 天会提醒）；补段的这个窗口先不让再录（会写同一段号）
      const 留 = await 留住这段(x.队列, { ...x, id }, 末.错码);
      set阶("空");
      if (x.片们.length) set可存({ 段: x.段, 片们: x.片们 });
      if (x.段 > 1) set留片({ ...留, 没用: 再传没用(末) });
      set提示({ 话: 被拒话(末, { 段: x.段, ...留 }), 坏: true });
      router.refresh();
      return;
    }
    const 秒 = Math.round((前面 + 时长) / 1000);
    const 体 = { ...(打断 ? { 打断: { 秒, 原因: 打断 } } : {}), 令牌: x.令牌 };
    const r = await 调(`/api/coach-rec/${id}/finish`, 体, 收尾超时毫秒).catch(() => null);
    if (await 转另存(r, x, id)) return;
    set阶("空"); set队(null);
    const 合计 = 前面 + 时长;
    if (!r?.ok) {
      // 没存上：片都在服务器上，面板给「重试保存」；也刷新让草稿条出现
      set存失败({ id, 体, 合计, 打断, 式, 上限, 次: x });
      set提示({ 话: r ? 话(r, "没存上，请重试") : "网络断了，没存上，可以点「重试保存」", 坏: true });
      return router.refresh();
    }
    存好(r.体.录音 as 录音给界面, 合计, 打断, 式, 上限);
  }, [前面, 上限, 式, 定的来源, router, 存好, 转另存]);

  const 收尾 = useCallback(async (怎么: "松手" | "取消" | { 打断: 打断原因 }) => {
    const x = 这次.current;
    if (!x || x.结束中) return;
    try {
      await 收尾内(x, 怎么);
    } finally {
      放这次锁(x); // 不论哪条路径结束（含抛错）：收尾真正做完才放锁，别的窗口这之前一直认得出「正在录」
    }
  }, [收尾内]);

  /** 最新的收尾：面板关了、录着传片被拒时用 */
  const 收尾钩 = useRef(收尾);
  useEffect(() => { 收尾钩.current = 收尾; }, [收尾]);

  const 开始 = useCallback(async () => {
    if (阶 !== "空" || 这次.current) return;
    if (锁话 ?? 换话) return set提示({ 话: (锁话 ?? 换话)!, 坏: true });
    set提示(null);
    if (还能 <= 最短录音毫秒) return set提示({ 话: 式 === "按住" && 定的来源 === "网页录" && 前面 < 点按上限毫秒 ? `这条已经超过 ${上限 / 60_000} 分钟，改用「点按录音」接着录，或者先提交` : `这条已经录满 ${上限 / 60_000} 分钟，提交以后另录一条`, 坏: true });
    if (录 && !录.能补) return set提示({ 话: "这条已经交了，另起一条录", 坏: true });
    set阶("准备");
    set取消中(false); // 上一段打断后还在传时手指又滑出过按钮，别带到这一段
    取消着.current = false;
    // 选录法：补段沿用第一段的；新的一条：按住说话在飞书里先原生（这一页原生录坏过的直接网页录），不行退网页录；点按录音一律网页录
    const 要飞书 = 定的来源 ? 定的来源 === "飞书原生录" : 式 === "按住" && 在飞书里();
    const fs = 要飞书 ? await 准备飞书录音() : null;
    if (关了.current) return;
    if (定的来源 === "飞书原生录" && !fs) { set阶("空"); return set提示({ 话: "这条前面是飞书录的，补的也得飞书录，可飞书录音这会儿用不了：先提交这条，要补的另录一条", 坏: true }); }
    let 流: MediaStream | null = null;
    if (!fs) {
      if (!能网页录()) { set阶("空"); return set提示({ 话: "这里录不了音：可以改用「传录音文件」，或者复制链接到浏览器里打开", 坏: true }); }
      const 权限 = 式 === "按住" ? await 麦克风权限() : "不知道";
      if (关了.current) return;
      try {
        流 = await 开麦();
      } catch (e) {
        if (关了.current) return;
        set阶("空");
        return set提示({ 话: 开麦错话(e).话, 坏: true });
      }
      if (关了.current) { for (const t of 流.getTracks()) t.stop(); return; }
      // 第一次用（刚弹过授权）或者授权时已经松手了：这一次只拿授权，不录
      if (式 === "按住" && (权限 === "prompt" || !按着.current)) {
        for (const t of 流.getTracks()) t.stop();
        set阶("空");
        return set提示({ 话: "已允许使用麦克风，请重新按住说话" });
      }
    }
    if (式 === "按住" && !按着.current) { for (const t of 流?.getTracks() ?? []) t.stop(); set阶("空"); return; }
    const 段 = (录?.段数 ?? 0) + 1;
    const 每秒字节 = fs ? 飞书录每秒字节 : 网页录每秒字节;
    set存不下(false); // 新的一段开始：上一段的「存不下」提示复位，这一段再存不下才再出
    const 暂存库 = 账号 ? 建浏览器片存储() : null;
    if (账号 && !暂存库) set存不下(true); // 隐私模式 / 旧浏览器：根本没有 IndexedDB
    let 本段存不下 = !账号 || !暂存库; // 没有账号 / 没有 IndexedDB：这一段的片根本进不了本机暂存
    const 条 = 录?.id ?? null;
    const 令牌 = 留号.current && 留号.current.条 === 条 ? 留号.current.令牌 : 新令牌(); // 这一次录音的幂等号（上次 start / resume 没回应的，沿用同一个）
    留号.current = null;
    const 队列 = 建片队列({ 令牌, 每秒字节, 变了: (s) => { set队(s); if (s.错 && !关了.current) void 收尾钩.current("松手"); }, 账号, 项目: projectId, 存储: 暂存库, 存不下: () => { 本段存不下 = true; set存不下(true); } });
    let 本次: 一次 | null = null; // 编号回来后给占锁认「是哪一次」
    const 编号 = (async () => {
      const r = 录
        ? await 调(`/api/coach-rec/${录.id}/resume`, { 令牌 }).catch(() => null)
        : await 调("/api/coach-rec/start", { 用途, projectId, sourceKind: fs ? "飞书原生录" : "网页录", 令牌 }).catch(() => null);
      if (!r) 留号.current = { 条, 令牌 }; // 网络没回应（不是服务端拒）：这个号可能已被服务端记下，下一次按下沿用
      if (!r?.ok) {
        const 这 = 本次 as 一次 | null; // 不用 这次.current：先停下的（没录到声音）那里已经清空，真原因会丢
        if (这) 这.失败话 = r ? 话(r, "没开始录，请重试") : "网络断了，没开始录，请重试";
        void 收尾("取消");
        return null;
      }
      const x = r.体.录音 as 录音给界面;
      队列.给编号(x.id);
      // 占住这条录音的 Web Lock：另一个窗口点「接着传 / 保存已传的」时认得出这里正在录
      void 占录音锁(x.id).then((放) => {
        const 本 = 本次;
        if (!本 || 本.完了) { 放(); return; } // 等锁的时候这一次已经收尾完了 / 面板已关：到手即放，不留着
        本.放锁 = 放;
      });
      return x.id;
    })();
    const x: 一次 = { 录法: fs ? "飞书" : "网页", 队列, 令牌, 每秒字节, 编号, 段, 片们: [], 起: Date.now(), 结束中: false, 存不下了: () => 本段存不下 };
    这次.current = x;
    本次 = x;
    try {
      if (fs) fs.开始({ 音量: set音量, 断了: (原因) => void 收尾({ 打断: 原因 }) });
      else {
        const 记 = 建进度记号({ 账号, 段, 起: x.起, 每片毫秒: 录音每片毫秒, 编号 });
        x.web = 开录(流!, { 每片毫秒: 录音每片毫秒, 片到了: (b, i) => { x.片们.push(b); 队列.放(段, i, b); 记.片交了(i); }, 音量: set音量, 断了: (原因) => void 收尾({ 打断: 原因 }) });
        x.记 = 记.开();
      }
      x.fs = fs ?? undefined;
    } catch {
      for (const t of 流?.getTracks() ?? []) t.stop();
      这次.current = null;
      set阶("收"); // drop / finish 回来之前不回「空」：这之前再录会 resume 同一条，和它抢同一段号
      // 锁放在 finish / drop 那段 then 的最后（finally）：这之前别的窗口一直认得出「这条还在处理」；编号没拿到（开始接口失败）也走 finally
      void 编号.then(async (id) => {
        try {
          if (!id) return;
          const r = await 丢或存(id, 队列.状态().已传片, 令牌);
          if (r?.ok && r.体.录音) set录(r.体.录音 as 录音给界面);
          else if (!r?.ok) set丢失败(true);
          router.refresh();
        } finally {
          set阶("空");
          放这次锁(x);
        }
      });
      return set提示({ 话: "录音开不起来，可以改用「传录音文件」", 坏: true });
    }
    x.起 = Date.now();
    set已(0);
    set阶("录");
    try { navigator.vibrate?.(20); } catch { /* 不支持就不振 */ }
    if (式 === "点按") {
      try {
        常亮.current = await (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request("screen") ?? null;
      } catch {
        常亮.current = null; // 拿不到不报错
      }
    }
  }, [阶, 还能, 上限, 前面, 录, 式, 定的来源, projectId, 收尾, 账号, router, 锁话, 换话]);

  useEffect(() => { 音量条.current?.style.setProperty("transform", `scaleX(${Math.max(0.05, 音量)})`); });

  // 计时、倒数、到上限自动当松手
  useEffect(() => {
    if (阶 !== "录") return;
    const t = setInterval(() => {
      const x = 这次.current;
      if (!x) return;
      const 过 = Date.now() - x.起;
      set已(过);
      if (过 >= 还能) void 收尾("松手");
    }, 200);
    return () => clearInterval(t);
  }, [阶, 还能, 收尾]);

  // 打断：页面转后台（锁屏、切 App、来电界面盖上来）当作松手；录着（按住、点按都一样）离开页面先问
  useEffect(() => {
    if (阶 !== "录") return;
    const 藏 = () => { if (document.visibilityState === "hidden") void 收尾({ 打断: "锁屏或切到后台" }); };
    const 走 = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    document.addEventListener("visibilitychange", 藏);
    window.addEventListener("beforeunload", 走);
    return () => { document.removeEventListener("visibilitychange", 藏); window.removeEventListener("beforeunload", 走); };
  }, [阶, 收尾]);

  // 录完在等片传完（收）时刷新 / 关页也会丢内存里没传的片：同样挂 beforeunload
  useEffect(() => {
    if (阶 !== "收") return;
    const 走 = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", 走);
    return () => window.removeEventListener("beforeunload", 走);
  }, [阶]);

  // 按住空格 = 按住按钮：只在焦点在录音按钮上、或者面板本身（面板、弹框框体、没有别的焦点）时；焦点在别的按钮、输入框、选项上不拦（PR3 审查）。
  // 按住说话录着按 Esc = 取消；点按录音 Esc 不管用（取消要点「取消」再确认）
  useEffect(() => {
    const 控件 = "button, a[href], input, select, textarea, [contenteditable], [role=button], [role=radio], [role=tab], [role=menuitem], [role=option], [role=checkbox], [role=switch]";
    const 归面板 = (t: EventTarget | null) => {
      const 板 = 面板.current;
      if (!板 || !(t instanceof Element)) return false;
      if (t === 按钮.current) return true;
      if (t.closest(控件)) return false;
      return t === 板 || t.contains(板) || 板.contains(t) || !!t.closest(".ptt-modal, .ptt-sheet");
    };
    const 下 = (e: KeyboardEvent) => {
      if (e.key === "Escape" && 这次.current && 式 === "按住") { e.preventDefault(); e.stopPropagation(); void 收尾("取消"); return; }
      if (式 !== "按住" || e.code !== "Space" || e.repeat || !归面板(e.target)) return;
      e.preventDefault();
      空格按着.current = true;
      按着.current = true;
      void 开始();
    };
    const 上 = (e: KeyboardEvent) => {
      if (式 !== "按住" || e.code !== "Space" || !空格按着.current) return;
      e.preventDefault();
      空格按着.current = false;
      按着.current = false;
      if (这次.current) void 收尾("松手");
    };
    window.addEventListener("keydown", 下, true);
    window.addEventListener("keyup", 上, true);
    return () => { window.removeEventListener("keydown", 下, true); window.removeEventListener("keyup", 上, true); };
  }, [式, 开始, 收尾]);

  // 按着时窗口跨过 767：弹框换成抽屉，按钮重建，松手到不了新按钮（T-1805）。整页上再听一次，只认按下的那根手指；按钮自己收到的不重复。
  // 跨过去后手指多半不在新按钮上，不能按「出没出按钮」算：跨之前就要取消的仍取消，跨之后再往上滑够 60px 也取消
  useEffect(() => {
    if (式 !== "按住") return;
    const 是它 = (e: PointerEvent) => 按着.current && !空格按着.current && e.pointerId === 指.current.号 && e !== 指.current.钮收到;
    const 要取消 = (e: PointerEvent) => {
      指.current.跨后 ??= { y: e.clientY, 原取消: 取消着.current };
      return 指.current.跨后.原取消 || 指.current.跨后.y - e.clientY >= 上滑取消距离;
    };
    const 动 = (e: PointerEvent) => { if (这次.current && 是它(e)) set取消中(要取消(e)); };
    const 松 = (e: PointerEvent) => {
      if (!是它(e)) return;
      const 丢 = e.type === "pointerup" && 要取消(e);
      按着.current = false;
      if (这次.current) void 收尾(丢 ? "取消" : "松手");
    };
    const 换坐标 = () => { 指.current.跨后 = undefined; }; // 尺寸一变，旧起点作废（横竖屏来回转），下一个事件重新记
    window.addEventListener("resize", 换坐标);
    window.addEventListener("pointermove", 动);
    window.addEventListener("pointerup", 松);
    window.addEventListener("pointercancel", 松);
    return () => { window.removeEventListener("resize", 换坐标); window.removeEventListener("pointermove", 动); window.removeEventListener("pointerup", 松); window.removeEventListener("pointercancel", 松); };
  }, [式, 收尾]);

  useRecPanelKeep({ 留着: 阶 !== "空" || !!可存 || !!留片 || !!存失败 || 丢失败 || !!提示?.坏, 报留着, 停: !!该停 && 阶 === "录", 收: () => void 收尾("松手") });
  // 面板关了（点 ×、换了登录人）还在录：当作松手存下（只在真关掉时跑）
  useEffect(() => {
    关了.current = false;
    return () => {
      关了.current = true;
      if (这次.current) void 收尾钩.current("松手");
    };
  }, []);
  // 打开时焦点放到面板上（按空格就能录）
  useEffect(() => { const t = setTimeout(() => { if (!面板.current?.contains(document.activeElement)) 面板.current?.focus({ preventScroll: true }); }, 0); return () => clearTimeout(t); }, []);

  const 按下 = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (式 !== "按住" || e.button !== 0) return;
    e.preventDefault();
    // 已经有一根按着在录：别的手指不换号、不重来（只看「按着」不行，来电打断后它可能还是真）
    if (按着.current && (这次.current || 阶 === "准备") && e.pointerId !== 指.current.号) return;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* 拿不到捕获也照样能用 */ }
    按着.current = true;
    指.current = { 号: e.pointerId };
    void 开始();
  };
  const 移 = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerId !== 指.current.号) return;
    指.current.钮收到 = e.nativeEvent;
    if (式 !== "按住" || !这次.current) return;
    const r = e.currentTarget.getBoundingClientRect();
    const 出去 = e.pointerType === "mouse" ? e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom : r.top - e.clientY >= 上滑取消距离;
    set取消中(出去);
  };
  const 抬 = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (式 !== "按住" || e.pointerId !== 指.current.号) return;
    按着.current = false;
    if (!这次.current) return;
    const r = e.currentTarget.getBoundingClientRect();
    const 出去 = e.pointerType === "mouse" ? e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom : r.top - e.clientY >= 上滑取消距离;
    void 收尾(出去 || 取消中 ? "取消" : "松手");
  };
  const 被收走 = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (式 !== "按住" || e.pointerId !== 指.current.号) return;
    按着.current = false;
    if (这次.current) void 收尾({ 打断: "锁屏或切到后台" });
  };
  const 点 = () => {
    if (式 !== "点按") return;
    if (阶 === "录") void 收尾("松手");
    else if (阶 === "空") void 开始();
  };

  const 删 = async () => {
    if (!录) return;
    set忙(true);
    const r = await 调(`/api/coach-rec/${录.id}/abandon`).catch(() => null);
    set忙(false);
    if (!r?.ok) return set提示({ 话: r ? 话(r, "没删掉，请重试") : "网络断了，请重试", 坏: true });
    set录(null);
    set问删(false);
    set提示({ 话: "已删掉" });
    router.refresh();
  };
  const 交 = async () => {
    if (!录) return;
    set忙(true);
    const r = await 调(`/api/coach-rec/${录.id}/submit`).catch(() => null);
    set忙(false);
    if (!r?.ok) return set提示({ 话: r ? 话(r, "没交上，请重试") : "网络断了，请重试", 坏: true });
    router.refresh();
    关();
  };

  const 录着 = 阶 === "录";
  const 补 = !!录 && 录.能补;
  const 按钮字 = 式 === "按住"
    ? 录着 ? (取消中 ? "松手 取消" : "松开 结束") : 阶 === "准备" ? "准备中…" : 阶 === "收" ? "正在保存…" : 堵字 ?? (补 ? "按住 再补一段" : "按住 说话")
    : 录着 ? "点击 停止" : 阶 === "准备" ? "准备中…" : 阶 === "收" ? "正在保存…" : 堵字 ?? (补 ? "点击 接着录一段" : "点击 开始录音");
  const 剩 = 还能 - 已;
  const 慢 = 队 ? 慢话(队, 这次.current?.每秒字节 ?? 网页录每秒字节) : null;
  const 体 = (
    <div className="ptt-panel" data-testid="ptt-panel" ref={面板} tabIndex={-1}>
      <div className="crec-notice" data-testid="ptt-upload-notice">{用途 ? 沟通录音须知 : <>录音会上传做转写。请先告知在场的人正在录音。录音挂在项目「{项目名}」上；原声只有你和项目负责人能听。</>}</div>
      {!用途 && <Segmented block value={式} disabled={阶 !== "空" || 锁式} onChange={(v) => { set式(v as 录法式); 记式(v as 录法式); set提示(锁话 ? { 话: 锁话, 坏: true } : null); }}
        options={[{ label: "按住说话", value: "按住" }, { label: "点按录音", value: "点按" }]} data-testid="ptt-mode" />}
      <div className="crec-hint">{用途 ? `点一下开始，再点一下结束，一条最长 ${点按上限毫秒 / 3_600_000} 小时。` : 式 === "按住" ? `按住说话，松手结束；往上滑（或按 Esc）取消。一条最长 ${按住上限毫秒 / 60_000} 分钟，适合短点评。` : `点一下开始、再点一下停，适合陪练这类长录音，一条最长 ${点按上限毫秒 / 3_600_000} 小时。`}</div>
      {/* 按着的时候按钮上面的东西不能变高变矮（按钮一挪，指针就「出了按钮」= 取消）：待提交块录着也留着（只收起按钮），计时条占一格固定高的位置，提示写在按钮下面 */}
      {录 && (
        <div className="crec-pending" data-testid="ptt-pending" data-status={录.status}>
          <div className="crec-pending-h">
            <span className="crec-file-name">已录 {录.段数} 段{录.时长毫秒 ? ` · ${读秒(录.时长毫秒)}` : ""}</span>
            <span className="crec-hint">{录.status === "待提交" ? "待提交" : 录.status}</span>
          </div>
          {(录.打断们 ?? []).map((d, i) => <div key={i} className="crec-hint" data-testid="ptt-interrupted">录音在 {读秒(d.秒 * 1000)} 被打断（{d.原因}），已录部分已保存</div>)}
          {录.能听 && Array.from({ length: Math.max(1, 录.段数) }, (_, i) => (
            <div key={i} className="crec-seg">{录.段数 > 1 && <span className="crec-hint">第 {i + 1} 段</span>}<audio className="crec-audio" controls preload="none" src={`/api/coach-rec/${录.id}/audio${录.段数 > 1 ? `?seg=${i + 1}` : ""}`} aria-label={录.段数 > 1 ? `回放第 ${i + 1} 段` : "回放录音"} /></div>
          ))}
          {录.status === "待提交" && 阶 === "空" && !锁 && (
            <div className="crec-acts">
              <Button size="small" danger type="text" disabled={忙} onClick={() => set问删(true)} data-testid="ptt-delete">删掉</Button>
              <Button size="small" type="primary" loading={忙} onClick={() => void 交()} data-testid="ptt-submit">提交整理</Button>
            </div>
          )}
          {问删 && 阶 === "空" && !锁 && (
            <div className="pd-del-band" role="group" aria-label="放弃这段录音？">
              <span className="pd-del-band-t">放弃这段录音？{录.时长毫秒 ? `已录 ${读秒(录.时长毫秒)}，` : ""}删了不能恢复</span>
              <span className="pd-del-band-a">
                <Button size="small" onClick={() => set问删(false)} disabled={忙}>取消</Button>
                <Button size="small" type="primary" danger loading={忙} onClick={() => void 删()} data-testid="ptt-delete-ok">放弃</Button>
              </span>
            </div>
          )}
        </div>
      )}
      {能录 && (
        <div className="ptt-slot">
          {录着 && (
            <div className={`ptt-float${取消中 ? " ptt-cancel" : ""}`} role="status" aria-live="polite" data-testid="ptt-float">
              <span className="ptt-dot" aria-hidden />
              <span className="ptt-time" data-testid="ptt-time">{读秒(前面 + 已)}</span>
              <span className="ptt-level" aria-hidden><span ref={音量条} /></span>
              <span className="ptt-float-t">{取消中 ? "松手取消" : 剩 <= 倒数毫秒 ? `还能说 ${Math.max(0, Math.ceil(剩 / 1000))} 秒` : 式 === "按住" ? "上滑取消" : `已录 ${Math.floor((前面 + 已) / 1000)} 秒`}</span>
            </div>
          )}
        </div>
      )}
      {!能录 ? (
        <div className="ptt-fallback" data-testid="ptt-fallback">
          <div className="crec-warn">这里录不了音：可以改用「传录音文件」，或者复制链接到手机浏览器里打开再录。</div>
          <span className="crec-acts">
            {改传文件 && <Button onClick={改传文件}>传录音文件</Button>}
            <Button onClick={() => { void 复制文字(location.href).then((成) => set提示(成 ? { 话: "链接已复制" } : { 话: "复制不了，请长按地址栏复制", 坏: true })); }}>复制链接</Button>
          </span>
        </div>
      ) : (
        <div className="ptt-row">
          <button ref={按钮} type="button" className={`ptt-btn${录着 ? " ptt-on" : ""}${取消中 ? " ptt-cancel" : ""}`} data-testid="ptt-btn"
            disabled={阶 === "收" || 锁 || (!!换话 && 阶 === "空") || (阶 === "准备" && 式 === "点按")}
            aria-label={式 === "点按" ? (录着 ? "停止录音" : "开始录音") : 按钮字} aria-pressed={录着}
            onPointerDown={按下} onPointerMove={移} onPointerUp={抬} onPointerCancel={被收走} onLostPointerCapture={(e) => { if (式 === "按住" && 按着.current && 这次.current) 被收走(e); }}
            onClick={点} onContextMenu={(e) => e.preventDefault()}>
            {按钮字}
          </button>
          {式 === "点按" && 录着 && <Button className="ptt-cancel-btn" onClick={() => set问丢段(true)} disabled={问丢段} data-testid="ptt-cancel">取消</Button>}
        </div>
      )}
      {式 === "点按" && 录着 && 问丢段 && (
        <div className="pd-del-band" role="group" aria-label="丢掉正在录的这段？" data-testid="ptt-cancel-ask">
          <span className="pd-del-band-t">丢掉正在录的这段？已录 {读秒(已)}，丢了不能恢复{录?.段数 ? "（前面录好的段留着）" : ""}</span>
          <span className="pd-del-band-a">
            <Button size="small" onClick={() => set问丢段(false)} data-testid="ptt-cancel-no">接着录</Button>
            <Button size="small" type="primary" danger onClick={() => void 收尾("取消")} data-testid="ptt-cancel-ok">丢掉</Button>
          </span>
        </div>
      )}
      {存失败 && 阶 === "空" && <div className="crec-acts"><Button size="small" type="primary" loading={忙} onClick={() => void 重试保存()} data-testid="ptt-retry-finish">重试保存</Button></div>}
      {可存 && 阶 === "空" && <div className="crec-acts"><Button size="small" onClick={() => void 另存一段(可存)} data-testid="ptt-save-file">另存这段录音</Button></div>}
      {提示 && <div role={提示.坏 ? "alert" : "status"} className={提示.坏 ? "crec-warn" : "crec-hint"} data-testid="ptt-tip">{提示.话}</div>}
      {换话 && 阶 === "空" && 提示?.话 !== 换话 && <div role="status" className="crec-warn" data-testid="ptt-moved">{换话}</div>}
      {存不下 && <div role="status" className="crec-hint" data-testid="ptt-nostash">这台设备存不下暂存（浏览器不支持或空间不够），当前这段录音不受影响，传完前别关页</div>}
      {慢 && <div role="status" className="crec-warn" data-testid="ptt-slow">{慢}</div>}
      {式 === "点按" && 手机 && <div className="crec-hint" data-testid="ptt-keep-awake">录音时请保持屏幕亮着、不要切到别的 App；来电会打断录音</div>}
    </div>
  );
  const 关面板 = () => { 关了.current = true; if (阶 === "录" && 式 === "点按") void 收尾("松手"); 关(); };
  return 手机 ? (
    <Drawer open placement="bottom" height="auto" title={用途 ? "录沟通" : "录音点评"} onClose={关面板} rootClassName="ptt-sheet" keyboard={!录着} destroyOnHidden>{体}</Drawer>
  ) : (
    <Modal open title={用途 ? "录沟通" : "录音点评"} onCancel={关面板} footer={null} width={480} keyboard={!录着} maskClosable={false} destroyOnHidden className="ptt-modal">{体}</Modal>
  );
}
