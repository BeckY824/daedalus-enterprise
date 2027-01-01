"use client";
/**
 * 消息中心（12-26）：左边分类栏（手机是页头下一条可横滑的胶囊），右边清单。
 * 「要处理」= 服务端现况判成要办的行（lib/enterprise/notice-live.ts），这里不猜；在「全部」里置顶成一组。
 * 清单按 今天 / 本周 / 更早 分段（北京时间，周一起算），每段可收起，收没收起记在本机（按人）
 * 别处读了、办了：收到数据失效事件、窗口切回来时静默重拉已展开的几页，分类、展开、滚动位置不动
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { App, Button, Skeleton } from "antd";
import { AccountBookOutlined, BarsOutlined, ClockCircleOutlined, DownOutlined, ExclamationCircleOutlined, MailOutlined, MergeOutlined, RightOutlined, SettingOutlined, SwapOutlined, TeamOutlined, UserAddOutlined } from "@/components/icons";
import { PageHead } from "@/components/ui";
import { TaskList } from "@/components/kit";
import { useViewAs } from "@/components/ViewAsContext";
import { useNavGo } from "@/lib/nav-pending";
import { 报链接 } from "@/lib/link-focus";
import { 数据失效事件 } from "@/lib/page-fresh";
import { businessDayjs } from "@/lib/business-clock";
import { useLocalPref } from "@/lib/local-pref";
import { 带人, 进来的前一页 } from "@/lib/list-return";
import { 记未读 } from "@/lib/notice-store";
import { 还留要办, useMessagesPlace, type 消息行 } from "@/components/messages-place";
import { 不算提交 } from "@/lib/stale-submit";
import { useConsequence } from "@/components/ConsequenceDialog";
import { 月日 } from "@/lib/utils";
import { 多久以前, 通知分组 } from "@/components/NoticeBell";
import GiveUpDialog from "@/app/(app)/projects/[id]/GiveUpDialog";
import { 豁免成了话, type 豁免次 } from "@/lib/enterprise/lead-giveup-core";
import { 去放弃参数 } from "@/lib/biz-core/giveup-link";
import { 其他项, 默认驳回理由 } from "@/lib/biz-core/dict-kinds";
import { 消息类别们, 是跟进提醒, 通知类别, type 消息看, type 消息类别 } from "@/lib/enterprise/notice-category";
import type { 通知行 } from "@/lib/enterprise/notify";
import { 读消息页, 标已读, 全部标已读, 驳回恢复申请, 不再提醒点评进展, type 消息页数据 } from "@/actions/notice-actions";

const 图标表: Record<消息类别, ReactNode> = {
  线索分配: <UserAddOutlined />,
  跟进提醒: <ClockCircleOutlined />,
  回公海: <SwapOutlined />,
  协作交接: <TeamOutlined />,
  重复与合并: <MergeOutlined />,
  财务提成: <AccountBookOutlined />,
  系统: <SettingOutlined />,
};

/** 分类栏每项前面的图标 */
const 栏图标: Record<消息看, ReactNode> = { 要处理: <ExclamationCircleOutlined />, 未读: <MailOutlined />, 全部: <BarsOutlined />, ...图标表 };

/** 正文最多两行；真放不下才给「展开全文」 */
function M正文({ 字, 开, 切 }: { 字: string; 开: boolean; 切: () => void }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [截, set截] = useState(false);
  useLayoutEffect(() => {
    const e = ref.current;
    if (!e || 开) return;
    const 量 = () => set截(e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1);
    量();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(量);
    ro?.observe(e);
    return () => ro?.disconnect();
  }, [字, 开]);
  return (
    <>
      <span ref={ref} className={开 ? "msg-body full" : "msg-body"}>{字.trim()}</span>
      {(开 || 截) && (
        <button type="button" className="msg-more" aria-expanded={开} onClick={切}>{开 ? "收起" : "展开全文"}</button>
      )}
    </>
  );
}

const 全部未读 = (r: 消息页数据) => r.数.reduce((n, x) => n + x.未读, 0);
const 页已新事件 = () => new CustomEvent(数据失效事件, { detail: { 页已新: true } });

const 换 = (原: ReadonlySet<string>, k: string) => {
  const 新 = new Set(原);
  if (!新.delete(k)) 新.add(k);
  return 新;
};

const 时段们 = ["今天", "本周", "更早"] as const;
type 段名 = "要办" | (typeof 时段们)[number];
const 没收过: Partial<Record<段名, boolean>> = {};

/** 按北京时间的日子分：今天 / 本周（周一起算）/ 更早 */
function 分时段(行们: 通知行[]) {
  const 今 = businessDayjs();
  const 今天 = 今.format("YYYY-MM-DD");
  const 周一 = 今.subtract((今.day() + 6) % 7, "day").format("YYYY-MM-DD");
  const 段of = (r: 通知行) => {
    const 日 = businessDayjs(r.createdAt).format("YYYY-MM-DD");
    return 日 >= 今天 ? "今天" : 日 >= 周一 ? "本周" : "更早";
  };
  return 时段们.map((段) => ({ 段, 行: 行们.filter((r) => 段of(r) === 段) }));
}

export default function MessagesView({ 首 }: { 首: 消息页数据 }) {
  const router = useRouter();
  const 去页 = useNavGo();
  const 视图中 = useViewAs();
  const [数据, set数据] = useState(首);
  const [看, set看] = useState<消息看>(首.看);
  const [读着, set读着] = useState(false);
  /** 换类那一下没读出来：清单区不能摆着上一类的东西 */
  const [读败, set读败] = useState(false);
  const 换类中 = useRef(false);
  const { message } = App.useApp();
  const [加载中, set加载中] = useState(false);
  const [忙, set忙] = useState(false);
  const [展开的, set展开的] = useState<ReadonlySet<string>>(() => new Set());
  const [合并开, set合并开] = useState<ReadonlySet<string>>(() => new Set());
  /** 在本页办完的：通知 id → 结果话 */
  const [结果, set结果] = useState<Readonly<Record<string, { 话: string; testid: string }>>>({});
  const [静音败, set静音败] = useState<ReadonlySet<string>>(new Set());
  /** 收没收起：true = 开着。没点过的按默认（更早收起，里面有要处理的就开着） */
  const [段开, 存段开] = useLocalPref(带人("crm:msg-folds"), 没收过);
  /** 这一次临时撑开（不记）：返回时要回到的那条、「再看」翻出来的那一段 */
  const [撑开, set撑开] = useState<{ 行?: string; 段?: 段名 }>({});
  const 根 = useRef<HTMLDivElement>(null);
  const 现看 = useRef(首.看);
  const 页数 = useRef(1);
  /** 晚回来的旧请求不许盖掉新的 */
  const 序 = useRef(0);
  const 写网址 = (c: 消息看) => {
    // 请求没回来就去了别页的，不改别页的地址栏
    if (window.location.pathname !== "/messages") return;
    window.history.replaceState(window.history.state, "", `/messages?c=${encodeURIComponent(c)}`);
  };
  /** 一次读完摆上去时顺手做的：铃铛红数跟着变，换类的提示收掉 */
  const 读到了 = (r: 消息页数据) => {
    换类中.current = false;
    set读败(false);
    set读着(false);
    记未读(全部未读(r));
  };
  const 没读到 = () => {
    set读着(false);
    if (换类中.current) set读败(true);
  };
  const 回默认 = async () => {
    const 号 = ++序.current;
    页数.current = 1;
    set展开的(new Set());
    set合并开(new Set());
    set结果({});
    set撑开({});
    const r = await 不算提交(读消息页, {}).catch(() => null);
    if (号 !== 序.current) return;
    if (!r) return 没读到();
    现看.current = r.看;
    set看(r.看);
    set数据(r.没判成 ? 合位置(r) : r);
    读到了(r);
    写网址(r.看);
  };
  const { 进来, 合: 合位置, 记着的, 拉到了, 换类 } = useMessagesPlace({ 根, 看, 数据, 展开的, 合并开, 结果, 页数, 回默认: () => void 回默认() });

  const 拉 = useCallback(async () => {
    const 号 = ++序.current;
    try {
      let 几页: number, r: 消息页数据;
      // 拉的路上又点了「再看」：这份页数少了，摆上去会把刚翻出来的行收走，按新页数重拉
      do {
        几页 = 页数.current;
        r = await 不算提交(读消息页, { 看: 现看.current, 页数: 几页, 记着: 记着的() });
        if (号 !== 序.current) return;
      } while (几页 !== 页数.current);
      set数据(合位置(r));
      读到了(r);
      拉到了();
    } catch {
      if (号 === 序.current) 没读到();
    }
    // 读到了 / 没读到 只碰 setter 和 ref
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [合位置, 记着的, 拉到了]);

  // 进来：网址补上 ?c=（返回时还在这一类）；上次看过这一类就把展开、页数、位置摆回去（components/messages-place.ts）；再静默拉一次最新的
  useEffect(() => {
    // 新点开的链接以网址里的类为准。后退、刷新进来的认记着的：页面后台刷新过，地址栏会被写回进页时的类
    const 写的 = 进来的前一页("/messages").刷新或后退 ? null : new URLSearchParams(window.location.search).get("c");
    const 网址类 = (["要处理", "未读", "全部", ...消息类别们] as const).find((x) => x === 写的) ?? null;
    const v = 进来(网址类);
    const c = (网址类 ?? v?.看 ?? 首.看) as 消息看;
    写网址(c);
    现看.current = c;
    if (v) {
      页数.current = v.页数;
      // 记着的样子在浏览器存储里，服务端渲染时读不到，挂上之后才能摆回去
      // eslint-disable-next-line react-hooks/set-state-in-effect
      set展开的(new Set(v.展开));
      set合并开(new Set(v.合并开));
      set结果(v.结果);
      set撑开({ 行: v.锚[0]?.id });
      if (c === 首.看) set数据(合位置(首));
    }
    if (c !== 首.看) {
      set看(c);
      set数据({ ...首, 看: c, 行们: v?.行们 ?? [], 要办: v?.要办.filter((x) => 还留要办(首.现况, x)) ?? 首.要办, 还有: false });
      // 上次换到这一类还没读回来就走了：先摆占位，别闪「还没有消息」；这次还读不出来就给重试
      if (c !== "要处理" && !v?.行们.length) {
        换类中.current = true;
        set读着(true);
      }
    }
    void 拉();
    const 回来 = () => {
      if (document.visibilityState === "visible") void 拉();
    };
    window.addEventListener(数据失效事件, 回来);
    window.addEventListener("focus", 回来);
    document.addEventListener("visibilitychange", 回来);
    return () => {
      window.removeEventListener(数据失效事件, 回来);
      window.removeEventListener("focus", 回来);
      document.removeEventListener("visibilitychange", 回来);
    };
    // 只在进来时做一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const 选 = (c: 消息看) => {
    if (c === 看) return;
    现看.current = c;
    页数.current = 1;
    换类();
    换类中.current = true;
    set看(c);
    set读败(false);
    set读着(true);
    set展开的(new Set());
    set合并开(new Set());
    set撑开({});
    写网址(c);
    void 拉();
  };

  // 手机胶囊条：选中的滑进可见处
  useEffect(() => {
    根.current?.querySelector<HTMLElement>(".msg-cats [aria-current]")?.scrollIntoView?.({ inline: "nearest", block: "nearest" });
  }, [看]);

  const 再看 = async () => {
    const 末 = 数据.行们.at(-1);
    if (!末) return;
    set加载中(true);
    const 号 = 序.current;
    // 页数先加：路上正好有一次静默重拉，它会按新页数再拉，这一下不白点
    页数.current += 1;
    // 翻出来的多半在「更早」里，收着就看不见
    set撑开({ 段: "更早" });
    try {
      const r = await 不算提交(读消息页, { 看: 现看.current, 之后: 末.id });
      if (号 !== 序.current) return;
      set数据((原) => ({
        ...r,
        ...(r.没判成 ? { 要办: 原.要办 } : {}),
        行们: [...原.行们, ...r.行们.filter((x) => !原.行们.some((y) => y.id === x.id))],
        现况: { ...原.现况, ...r.现况 },
      }));
    } catch {
      if (号 === 序.current) 页数.current -= 1;
      message.error("没读出来，请再点一次");
    } finally {
      set加载中(false);
    }
  };

  /** 点开一条：这一类的未读当场减一（分类按类别算，减同类里任一个还有未读的 kind 就行） */
  const 改读 = (r: 通知行) =>
    set数据((原) => {
      const i = 原.数.findIndex((n) => n.未读 > 0 && 通知类别(n.kind) === 通知类别(r.kind));
      const 读 = (x: 通知行) => (x.id === r.id ? { ...x, read: true } : x);
      return { ...原, 行们: 原.行们.map(读), 要办: 原.要办.map(读), 数: 原.数.map((n, j) => (j === i ? { ...n, 未读: n.未读 - 1 } : n)) };
    });

  const 标 = (r: 通知行) => {
    if (r.read || 视图中) return;
    改读(r);
    不算提交(标已读, r.id).then(记未读).catch(() => {});
  };

  const 点 = (r: 通知行) => {
    标(r);
    if (!r.link) return;
    // 带 ?giveup=1 的（11-21）：点这一条只去看，不弹放弃框
    const 到 = 去放弃参数(r.link);
    去页.push(到);
    报链接(到);
  };

  /** 本页办完一件：首页提醒条、待办抽屉、左栏红数一起换 */
  // 数据失效事件由服务端动作那条路统一发（lib/page-fresh.ts）；豁免那个动作有意不 revalidate，在「成」里另发
  const 办完 = () => router.refresh();
  const 记结果 = (中: (r: 通知行) => boolean, 话: string, testid: string) => {
    const 们 = [...数据.要办, ...数据.行们].filter(中);
    set结果((原) => ({ ...原, ...Object.fromEntries(们.map((r) => [r.id, { 话, testid }])) }));
  };

  const [放的, set放的] = useState<{ 通知: string; 项目: string; 去: string | null; 次?: 豁免次 } | null>(null);
  const 点放弃 = (r: 通知行) => {
    if (!r.放弃项目) return;
    标(r);
    set放的({ 通知: r.id, 项目: r.放弃项目, 去: r.link ? 去放弃参数(r.link) : null, 次: r.豁免次 });
  };
  const [问后果, 后果框] = useConsequence();
  const 点驳回 = async (r: 通知行) => {
    const 客 = r.驳回客户;
    if (!客) return;
    const 成了 = await 问后果({
      题: "驳回这条恢复申请",
      后果: [
        { 标: "通知", 话: "申请人会收到一条「未恢复」通知，带上理由和你的名字；已停用的收不到", 级: "警" },
        { 标: "之后", 话: "客户仍是无效；有恢复权限的人照旧可在原入口恢复" },
      ],
      是: "驳回申请",
      危: false,
      原因: { 叫: "驳回理由", 选项: [默认驳回理由, 其他项], 默认选: 默认驳回理由 },
      做: async (理由) => {
        const x = await 驳回恢复申请(客, 理由 ?? "", r.id);
        return x.ok ? { ok: true } : { ok: false, error: x.error };
      },
    });
    if (!成了) return;
    // 驳回按客户办结：点的那一刻列表里这位客户的申请条都算驳回了（T-0856）
    记结果((x) => x.id === r.id || x.驳回客户 === 客, "已驳回，申请人已收到通知", "notice-reject-done");
    办完();
  };
  const 点静音 = async (r: 通知行) => {
    const 项 = r.静音项目;
    if (!项) return;
    const x = await 不再提醒点评进展(项).catch(() => null);
    if (!x?.ok) {
      set静音败((原) => new Set(原).add(项));
      return;
    }
    set静音败((原) => { const n = new Set(原); n.delete(项); return n; });
    记结果((y) => y.静音项目 === 项, "已设置，这个项目的点评进展不再提醒你（再点评它会恢复）", "notice-mute-done");
    办完();
  };

  const 全读 = async () => {
    set忙(true);
    try {
      await 全部标已读();
      记未读(0);
      set数据((原) => ({
        ...原,
        行们: 原.行们.map((x) => ({ ...x, read: true })),
        要办: 原.要办.map((x) => ({ ...x, read: true })),
        数: 原.数.map((n) => ({ ...n, 未读: 0 })),
      }));
    } catch {
      message.error("没标上，请稍后再试");
    } finally {
      set忙(false);
    }
  };

  const 未读 = 数据.数.reduce((n, x) => n + x.未读, 0);
  const 类数 = new Map<消息类别, { 总: number; 未读: number }>();
  for (const x of 数据.数) {
    const c = 通知类别(x.kind);
    const 原 = 类数.get(c) ?? { 总: 0, 未读: 0 };
    类数.set(c, { 总: 原.总 + x.总, 未读: 原.未读 + x.未读 });
  }
  // 要处理的条数：本页办掉的当场减；回来时留在原位的已办行不算
  const 要办数 = 数据.要办.filter((r) => !结果[r.id] && 数据.现况[r.id]?.态 !== "已办").length;

  const 画行 = (r: 消息行) => {
    const 况 = 数据.现况[r.id];
    // 已办的不管读没读都按已读样子
    const 读了 = r.read || 况?.态 === "已办";
    const 成 = 结果[r.id];
    const 能动 = !视图中 && !成 && 况?.态 === "要办";
    const 静音好 = r.静音项目 && r.已静音;
    // 「不再提醒」不算要办（notice-category.ts 静音不算要办），只看的行上照样摆
    const 能静音 = !视图中 && !成 && !!r.静音项目 && !r.已静音;
    // 办结话写在原来行内钮的位置，这一行不变高、下面不跳
    const 完 = 成 ?? (况?.态 === "已办" && 况.话 && (r.放弃项目 || r.驳回客户 || r.原有钮) ? { 话: 况.话, testid: "notice-done" }
      : 静音好 ? { 话: "已设置，这个项目的点评进展不再提醒你（再点评它会恢复）", testid: "notice-mute-done" } : null);
    const 有钮 = 能静音 || (能动 && !!(r.放弃项目 || r.驳回客户));
    const 静音败了 = 能静音 && 静音败.has(r.静音项目!);
    return (
      <li key={r.id} className={`kit-row msg-row${读了 ? "" : " unread"}`} data-nid={r.id}>
        <span className="kit-row-ic" aria-hidden="true">{图标表[通知类别(r.kind)]}</span>
        <div className="kit-row-main">
          <button type="button" className="msg-hit" aria-label={`${读了 ? "" : "未读，"}${r.title}`} onClick={() => 点(r)}>
            <span className="msg-title">{r.title}</span>
            <span className="msg-dot" aria-hidden="true" />
          </button>
          {完 ? (
            <div className="msg-act msg-acted">
              <div className="msg-done" role="status" data-testid={完.testid}>{完.话}</div>
            </div>
          ) : 有钮 ? (
            <div className="msg-act">
              {能动 && r.放弃项目 ? <Button danger onClick={() => 点放弃(r)} data-testid="notice-giveup">豁免</Button> : null}
              {能动 && r.驳回客户 ? <Button onClick={() => void 点驳回(r)} data-testid="notice-reject-restore">驳回</Button> : null}
              {能静音 ? <Button type="link" className="msg-mute" onClick={() => void 点静音(r)} data-testid="notice-mute-project">不再提醒这个项目</Button> : null}
            </div>
          ) : null}
          <span className="msg-when">{况?.话 && !完 ? <span className="msg-said">{况.话}</span> : null}{多久以前(r.createdAt)}</span>
          {r.body || 静音败了 ? (
            <div className="msg-text">
              {r.body ? <M正文 字={r.body} 开={展开的.has(r.id)} 切={() => set展开的((原) => 换(原, r.id))} /> : null}
              {静音败了 ? <div className="msg-done" role="alert" data-testid="notice-mute-failed">没设置成功，请稍后再试</div> : null}
            </div>
          ) : null}
        </div>
      </li>
    );
  };

  /** 一个日期组：同一天的跟进到期 / 逾期多于 1 条收成一行（只在「全部」「未读」里收） */
  const 画组 = (行们: 通知行[]) => {
    const 收 = 看 === "全部" || 看 === "未读";
    const 日of = (r: 通知行) => businessDayjs(r.createdAt).format("YYYY-MM-DD");
    const 天 = new Map<string, 通知行[]>();
    if (收) for (const r of 行们) if (是跟进提醒(r.kind)) 天.set(日of(r), [...(天.get(日of(r)) ?? []), r]);
    return 行们.map((r) => {
      const 组 = 是跟进提醒(r.kind) ? 天.get(日of(r)) : undefined;
      if (!组 || 组.length < 2) return 画行(r);
      if (组[0].id !== r.id) return null;
      const 日 = 日of(r);
      const 开 = 合并开.has(日);
      const 哪天 = 通知分组(r.createdAt) === "更早" ? 月日(r.createdAt) : 通知分组(r.createdAt);
      return [
        <li key={`sum-${日}`} className={`kit-row msg-row msg-sum${组.some((x) => !x.read) ? " unread" : ""}`}>
          <span className="kit-row-ic" aria-hidden="true">{图标表.跟进提醒}</span>
          <div className="kit-row-main">
            <button type="button" className="msg-hit" aria-expanded={开} onClick={() => set合并开((原) => 换(原, 日))}>
              <span className="msg-title">{哪天}有 {组.length} 条跟进提醒</span>
              <span className="msg-dot" aria-hidden="true" />
            </button>
            <span className="msg-when">{开 ? "收起" : "展开"}</span>
          </div>
        </li>,
        ...(开 ? 组.map(画行) : []),
      ];
    });
  };

  const 要办ids = new Set(数据.要办.map((r) => r.id));
  const 置顶 = 看 === "要处理" || 看 === "全部" ? 数据.要办 : [];
  const 下面 = 看 === "要处理" ? [] : 看 === "全部" ? 数据.行们.filter((r) => !要办ids.has(r.id)) : 数据.行们;
  const 空 = 置顶.length === 0 && 下面.length === 0;

  /** 一段一张白卡：段头（名字、条数、箭头）+ 行 */
  const 画段 = (段: 段名, 名: string, 行: 通知行[], 画: ReactNode, 还有 = false, testid?: string) => {
    const 默认开 = 段 !== "更早" || 行.some((r: 消息行) => 数据.现况[r.id]?.态 === "要办" || 结果[r.id] || r.原有钮);
    const 开 = 撑开.段 === 段 || 行.some((r) => r.id === 撑开.行) || (段开[段] ?? 默认开);
    return (
      <section key={段} className="msg-seg" data-testid={testid}>
        <h3>
          <button type="button" className="msg-seg-h" aria-expanded={开} onClick={() => { set撑开({}); 存段开({ ...段开, [段]: !开 }); }}>
            <span className="msg-seg-t">{名}</span>
            <span className="msg-seg-n">{行.length}{还有 ? "+" : ""}</span>
            {开 ? <DownOutlined aria-hidden /> : <RightOutlined aria-hidden />}
          </button>
        </h3>
        {开 && <TaskList label={名}>{画}</TaskList>}
      </section>
    );
  };

  const 钮 = (c: 消息看, n: number, 红 = false) => (
    <button key={c} type="button" className={`set-nav-i${看 === c ? " on" : ""}`} aria-current={看 === c ? "page" : undefined} onClick={() => 选(c)}>
      {栏图标[c]}
      <span>{c}</span>
      {n > 0 ? <span className={红 ? "rail-count msg-n is-danger" : "msg-n"}>{n > 99 ? "99+" : n}</span> : null}
    </button>
  );

  return (
    <div className="msg-page" ref={根}>
      {/* 版式和首页同一套：左边「对话」栏那样的一张卡放分类，右边一张白纸放清单 */}
      <div className="msg-side">
        <PageHead title="消息" titleAside={未读 > 0 ? <span className="msg-unread">{未读} 条未读</span> : undefined} />
        <nav className="msg-cats set-nav" aria-label="消息分类">
          <div className="set-nav-g">
            {钮("要处理", 要办数, true)}
            {钮("未读", 未读)}
            {钮("全部", 0)}
          </div>
          <div className="set-nav-g">
            <div className="rail-fav-h">按类型</div>
            {消息类别们.filter((c) => (类数.get(c)?.总 ?? 0) > 0 || 看 === c).map((c) => 钮(c, 类数.get(c)?.未读 ?? 0))}
          </div>
        </nav>
      </div>
      <div className="msg-paper wmod">
        <div className="msg-bar">
          <h2>{看}</h2>
          {视图中 ? null : <Button type="link" disabled={未读 === 0 || 忙} loading={忙} onClick={() => void 全读()}>全部已读</Button>}
        </div>
        <div className="msg-list">
          {读着 ? (
            <Skeleton active paragraph={{ rows: 6 }} />
          ) : 读败 ? (
            <p className="msg-empty muted" role="alert">
              没读出来
              <Button type="link" onClick={() => { set读败(false); set读着(true); void 拉(); }}>重试</Button>
            </p>
          ) : 空 ? (
            <p className="msg-empty muted">{看 === "要处理" ? "没有要处理的消息" : 看 === "未读" ? "没有未读消息" : "还没有消息"}</p>
          ) : (
            <>
              {看 === "全部" && 置顶.length > 0 && 画段("要办", "要你处理", 置顶, 置顶.map(画行), false, "msg-todo")}
              {看 === "要处理" && 分时段(置顶).map(({ 段, 行 }) => (行.length ? 画段(段, 段, 行, 行.map(画行), false, "msg-todo") : null))}
              {分时段(下面).map(({ 段, 行 }) => (行.length ? 画段(段, 段, 行, 画组(行), 段 === "更早" && 数据.还有) : null))}
              {看 !== "要处理" && 数据.还有 && (
                <Button className="msg-next" size="large" type="link" loading={加载中} onClick={() => void 再看()}>再看 30 条</Button>
              )}
            </>
          )}
        </div>
      </div>
      {后果框}
      {放的 && (
        <GiveUpDialog
          key={放的.通知}
          projectId={放的.项目} 开 次={放的.次} 关={() => set放的(null)}
          打开判无效={() => 去页.push(放的.去 ?? `/projects/${encodeURIComponent(放的.项目)}`)}
          成={(接手人, 客户) => {
            记结果((r) => r.放弃项目 === 放的.项目, 豁免成了话(接手人, 客户.退待分配), "notice-giveup-done");
            set放的(null);
            办完();
            window.dispatchEvent(页已新事件());
          }}
        />
      )}
    </div>
  );
}
