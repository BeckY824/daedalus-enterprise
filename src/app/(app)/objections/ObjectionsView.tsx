"use client";

import BackToList from "@/components/BackToList";
import { useViewAs, 看别人时收 } from "@/components/ViewAsContext";
import { startTransition, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Alert, Button, Card, Input, Modal, Segmented, Spin, Tabs, Tag } from "antd";
import EmptyBlock, { FilterEmpty } from "@/components/EmptyBlock";
import { PageHead } from "@/components/ui";
import DatePicker from "@/components/BusinessDatePicker";
import { dayjs } from "@/lib/utils";
import { 事of, 台账满了, 台账条数上限 } from "@/lib/enterprise/objection-core";
import type { 异议行 } from "@/lib/enterprise/objection";
import type { 待裁定行, 特殊裁定行 } from "@/lib/enterprise/objection-judge";
import { 提异议, 裁定异议, 已手工退回 } from "./actions";
import { 地址月份, 换页签地址, 看哪个页签, type 页签键 } from "./tab";
import { 滚到并闪 } from "@/lib/flash";

/**
 * 转让异议（12-22 第 2 阶段，原型 ④）：
 *   A 段 —— 「能提异议的通知」「我提的异议」（我的异议页签）；
 *   B 段 —— 「待我裁定」页签（裁定人看到：异议理由、转让原因、发起人、时间、客户 / 项目；维持 / 撤回两个按钮、无默认，说明必填）、
 *           「待手工退回」页签（只给系统管理员：撤回但不满足自动退回的，手工退回后点「已手工退回」留痕）。
 * 一行：对象名（项目 / 客户）、谁转给谁、还剩几天；名字都可能很长：一行省略号，悬停看全
 */
/** 页签数字：查到上限（200）就写「200+」，不假装只有这么多 */
const 数 = (n: number, 顶 = 200) => (n ? `（${n >= 顶 ? `${顶}+` : n}）` : "");
type 裁定框 = { 行: 待裁定行; 动作: "维持" | "撤回" | "手工" };
/** 合并异议（跨负责人项目合并，kind「项目合并」）：标签、文案里的「转让」都改「合并」；类别筛选只在有合并类行时才摆 */
const 合并 = (类别: string) => 事of(类别) === "合并";
const 标签 = (类别: string) => (合并(类别) ? "合并异议" : 类别);
type 类别筛 = "全部" | "转让" | "合并异议";
/** 通知点来的那一条（?j= / ?o=）：人已经停在本页时，Next 换参数会在画完那一下回顶，晚一帧再滚才不被盖掉 */
const 翻到 = (el: HTMLElement | null) => { if (el) requestAnimationFrame(() => 滚到并闪(el)); };
const 过 = <T extends { 类别: string }>(行们: T[], 筛: 类别筛) => (筛 === "全部" ? 行们 : 行们.filter((r) => (筛 === "合并异议") === 合并(r.类别)));

function ObjectionsView({ 能提, 已提, 打开, 天数, 上限, 待裁, 全部, 待手工, 台账, 月, 月是默认, 管理员, 台账已查, 取数页签, 裁定上限, 打开裁定 }: {
  能提: 异议行[]; 已提: 异议行[]; 打开: string | null; 天数: number; 上限: number;
  待裁: 待裁定行[]; 全部: 待裁定行[]; 待手工: 待裁定行[]; 台账: 特殊裁定行[]; 月: string; 月是默认: boolean; 管理员: boolean; 台账已查: boolean; 取数页签: string | null; 裁定上限: number; 打开裁定: string | null;
}) {
  const 视图中 = useViewAs();
  const router = useRouter();
  // 页签只听地址（T-0930），不另存一份：点页签改地址，通知链接、后退、左栏回来都自然对上
  const 查 = useSearchParams();
  const 有 = { 管理员, 待裁: 待裁.length > 0 };
  const 页签 = 看哪个页签(查, 有);
  const 地址月 = 地址月份(查);
  // 手里的台账是不是地址要看的那个月：刚点开、后退回来（Next 用旧数据）时可能不是，要补取
  const 台账对上 = 台账已查 && (地址月 ? 地址月 === 月 : 月是默认);
  const 缺台账 = 页签 === "special" && !台账对上;
  // 手里这份数据是不是按地址的页签取的：对齐没答完就去了别页，后退回来地址是新的、数据和 Next 的树还是旧的
  const 地址签 = 查.get("tab");
  const 页签歪 = 取数页签 !== 地址签;
  const [点次, set点次] = useState(0);
  const 齐过 = useRef(0);
  const 补过 = useRef<string | null>(null);
  useEffect(() => {
    // 点过页签：跟一次同地址的 replace，让 Next 手里的树和地址对齐；不对齐的话，之后一次 refresh 会让旧地址那一页变空、还跳回顶部。
    // 放在 effect 里：和换页签挤在同一批，页签就要等取数答完才切
    const 要对齐 = 齐过.current !== 点次;
    齐过.current = 点次;
    // 按地址栏现在的取：连点时这一轮渲染可能已经旧了
    const 址 = window.location.search;
    // 对上了就清掉记录；一直对不上时同一地址只补一次，不循环
    if (!缺台账 && !页签歪) 补过.current = null;
    const 要补 = (缺台账 || 页签歪) && new URLSearchParams(址).get("tab") === 地址签 && 补过.current !== 址;
    if (!要对齐 && !要补) return;
    补过.current = 址;
    router.replace(`/objections${址}`, { scroll: false });
  }, [缺台账, 页签歪, 地址签, 地址月, 点次, router]);
  function 换页签(k: 页签键) {
    const 现 = new URLSearchParams(window.location.search);
    if (看哪个页签(现, 有) === k) return;
    // 点次和新地址要同一批生效，对齐才在页签切换之后发；连点回原页签时地址没变，也靠点次重新对齐
    startTransition(() => {
      // 第一个参数给 null：Next 才会把新地址同步进 useSearchParams，并作废还没答完的跳转；不新增后退记录
      window.history.replaceState(null, "", 换页签地址(现, k, 月));
      set点次((n) => n + 1);
    });
  }
  const [选, set选] = useState<异议行 | null>(能提.find((r) => r.id === 打开 && !r.过期) ?? null);
  const [理由, set理由] = useState("");
  const [忙, set忙] = useState(false);
  const [错, set错] = useState<string | null>(null);
  const [裁, set裁] = useState<裁定框 | null>(null);
  const [说明, set说明] = useState("");
  const [裁错, set裁错] = useState<string | null>(null);
  const [裁忙, set裁忙] = useState(false);
  const [筛, set筛] = useState<类别筛>("全部");
  const 有合并 = [...能提, ...已提, ...待裁, ...全部, ...待手工, ...台账].some((r) => 合并(r.类别));
  const 关 = () => { set选(null); set理由(""); set错(null); };
  // 人停在本页时点通知：组件不重挂，这里认「地址指的那一条换了、数据也到了」——弹框照开、被类别筛挡着的放开
  const 指o = 打开 && 查.get("o") === 打开 ? 打开 : null;
  const 指j = 打开裁定 && 查.get("j") === 打开裁定 ? 打开裁定 : null;
  const [见过, set见过] = useState(`${指o}|${指j}`);
  if (见过 !== `${指o}|${指j}`) {
    set见过(`${指o}|${指j}`);
    const 能开 = 能提.find((r) => r.id === 指o && !r.过期);
    if (能开) set选(能开);
    const 目标 = [...能提, ...已提, ...待裁, ...全部, ...待手工].filter((r) => r.id === 指o || r.id === 指j);
    if (目标.length && !过(目标, 筛).length) set筛("全部");
  }
  // 取消时把 ?o= 去掉：再点同一条通知才认得出又指过来了
  const 取消 = () => {
    关();
    const q = new URLSearchParams(window.location.search);
    if (!q.has("o")) return;
    q.delete("o");
    window.history.replaceState(null, "", q.size ? `/objections?${q}` : "/objections");
  };
  const 关裁 = () => { set裁(null); set说明(""); set裁错(null); };
  async function 交() {
    if (!选 || 忙) return;
    if (!理由.trim()) { set错("请写异议理由"); return; }
    set忙(true);
    try {
      const r = await 提异议(选.id, 理由);
      if (!r.ok) { set错(r.error); return; }
      关();
      router.refresh();
    } catch {
      set错("没提交成功，请刷新后再试");
    } finally {
      set忙(false);
    }
  }
  async function 交裁() {
    if (!裁 || 裁忙) return;
    if (!说明.trim()) { set裁错("请写说明（会记进变更历史）"); return; }
    set裁忙(true);
    try {
      const r = 裁.动作 === "手工" ? await 已手工退回(裁.行.id, 说明) : await 裁定异议(裁.行.id, 裁.动作, 说明);
      if (!r.ok) { set裁错(r.error); return; }
      关裁();
      router.refresh();
    } catch {
      set裁错("没提交成功，请刷新后再试");
    } finally {
      set裁忙(false);
    }
  }
  const 裁定行 = (r: 待裁定行, 手工: boolean, 全 = false) => {
    const 名 = `${r.对象}${(r.类别 === "项目" || 合并(r.类别)) && r.客户名 ? `（${r.客户名}）` : ""}`;
    const 事 = 事of(r.类别);
    return (
      <div key={r.id} className="obj-row" data-testid={手工 ? "obj-hand-row" : 全 ? "obj-all-row" : "obj-judge-row"} data-hit={r.id === 打开裁定 ? "1" : undefined} ref={r.id === 打开裁定 ? 翻到 : undefined}>
        <div className="obj-main">
          <span className="obj-ell" title={`${标签(r.类别)}：${名}`}><Tag>{标签(r.类别)}</Tag>{名}</span>
          <span className="obj-ell obj-mut" title={`${r.异议人} 的理由：${r.理由}`}>{r.异议人} 的理由：{r.理由}</span>
          <span className="obj-ell obj-mut" title={r.转让原因}>{事}原因：{r.转让原因 || "（没写）"} · {事 === "合并" ? `${r.发起人} 发起，留下 ${r.接手人} 名下` : `${r.发起人} 转给 ${r.接手人}`} · {r.转让于.slice(0, 10)}</span>
          {全 && <span className="obj-ell obj-mut" title={`现在由 ${r.现裁定人 ?? ""} 裁定`}>{r.本人发起 ? "本人发起、本人裁定（无人回避），由发起人自己裁定：" : r.本人接手 ? "本人接手、本人裁定（无人回避），由接手人自己裁定：" : "裁定人："}{r.现裁定人}</span>}
          {!手工 && !全 && r.本人发起 && <span className="obj-ell obj-mut" data-testid="obj-self-note">本人发起、本人裁定（只有你一位系统管理员，会记进特殊裁定台账）</span>}
          {!手工 && !全 && r.本人接手 && <span className="obj-ell obj-mut" data-testid="obj-self-note">本人接手、本人裁定（只有你一位系统管理员，会记进特殊裁定台账）</span>}
          {!手工 && r.能裁 === false && <span className="obj-ell obj-mut" data-testid="obj-recuse" title={`你是这次的发起人 / ${事 === "合并" ? "留下负责人" : "接手人"} / 异议人，需回避；现由 ${r.现裁定人 ?? ""} 裁定`}>你是这次的发起人 / {事 === "合并" ? "留下负责人" : "接手人"} / 异议人，需回避；现由 {r.现裁定人} 裁定</span>}
          {手工 && <span className="obj-ell obj-mut" title={`${r.裁定人} 裁定撤回：${r.裁定说明}`}>{r.裁定人} 裁定撤回：{r.裁定说明}</span>}
          {手工 && 事 === "合并" && <span className="obj-ell obj-mut" data-testid="obj-hand-merge-note" title="点「撤回合并并结案」：系统会先核能不能撤，撤不了会写明原因（先处理掉再点）">点「撤回合并并结案」：系统会先核能不能撤，撤不了会写明原因（先处理掉再点）</span>}
          {手工 && r.退回说明 && <span className="obj-ell obj-mut" title={r.退回说明}>{r.退回说明}</span>}
        </div>
        {视图中 ? null : 手工
          ? <Button onClick={() => set裁({ 行: r, 动作: "手工" })}>{事 === "合并" ? "撤回合并并结案" : "已手工退回"}</Button>
          : r.能裁 === false ? null
          : (
            <div className="obj-btns">
              <Button onClick={() => set裁({ 行: r, 动作: "维持" })}>维持</Button>
              <Button danger onClick={() => set裁({ 行: r, 动作: "撤回" })}>{事 === "合并" ? "撤回合并" : "撤回"}</Button>
            </div>
          )}
      </div>
    );
  };
  const 已提话 = (r: 异议行) => r.状态 === "待裁定" ? `等 ${r.裁定人 ?? ""}（${r.裁定角色 ?? ""}）裁定`
    : r.状态 === "因撤回终止" ? "这次合并已撤回，这条异议不用再裁"
    : `${r.状态}${r.裁定说明 ? `：${r.裁定说明}` : ""}`;
  /** 有数据、只是被上面的类别筛没了：给「重置筛选」；真没有才写为什么空 */
  const 空了 = (原: unknown[], 话: string, hint?: string) => 原.length ? <FilterEmpty 话={筛 === "全部" ? 话 : `没有符合「${筛}」的记录`} 重置={() => set筛("全部")} /> : <EmptyBlock title={话} hint={hint} />;
  const 我的页 = (
    <>
      <Card title={`能提异议的通知（${天数} 天内）`} className="obj-card wmod" data-testid="obj-open">
        {过(能提, 筛).length ? 过(能提, 筛).map((r) => (
          <div key={r.id} className="obj-row" data-testid="obj-open-row">
            <div className="obj-main">
              <span className="obj-ell" title={`${标签(r.类别)}：${r.对象}`}><Tag>{标签(r.类别)}</Tag>{r.对象}</span>
              <span className="obj-ell obj-mut" title={合并(r.类别) ? `${r.操作人} 把它并入 ${r.新负责人} 的项目` : `${r.操作人} 转给 ${r.新负责人}`}>{合并(r.类别) ? `${r.操作人} 把它并入 ${r.新负责人} 的项目` : `${r.操作人} 转给 ${r.新负责人}`} · {r.过期 ? "已过期" : `还剩 ${r.剩几天} 天`}</span>
            </div>
            {!视图中 && <Button disabled={r.过期} onClick={() => set选(r)}>提异议</Button>}
          </div>
        )) : 空了(能提, 筛 === "合并异议" ? "没有能提异议的合并" : "没有能提异议的转让")}
      </Card>
      {过(已提, 筛).length > 0 && (
        <Card title="我提的异议" className="obj-card wmod" data-testid="obj-sent">
          {过(已提, 筛).map((r) => (
            <div key={r.id} className="obj-row" data-testid="obj-sent-row" data-hit={r.id === 打开 ? "1" : undefined} ref={r.id === 打开 ? 翻到 : undefined}>
              <div className="obj-main">
                <span className="obj-ell" title={`${标签(r.类别)}：${r.对象}`}><Tag>{标签(r.类别)}</Tag>{r.对象}</span>
                <span className="obj-ell obj-mut" title={r.理由}>理由：{r.理由}</span>
                <span className="obj-ell obj-mut" title={已提话(r)}>{已提话(r)}</span>
              </div>
              {r.状态 !== "因撤回终止" && <Tag>{r.状态}</Tag>}
            </div>
          ))}
        </Card>
      )}
    </>
  );
  const 有裁定页 = 有.待裁 || 管理员 || 页签 === "judge";
  return (
    <div className="wmod-page wmod-ctl">
      <PageHead 返回={<BackToList 不看最近 />} title="转让与合并异议" subtitle={`客户转让后，被换掉的客户负责人、被随客户转走项目的同事${有合并 ? "，以及项目被并走的原负责人" : ""}，${天数} 天内可以提异议；由让这次${有合并 ? "转让 / 合并" : "转让"}生效的那位的上一级裁定`} />
      {有合并 && <div className="wmod-gapbar"><Segmented<类别筛> className="obj-kind" aria-label="按类别筛" value={筛} onChange={set筛} options={["全部", "转让", "合并异议"]} /></div>}
      <Tabs
        className="tabs-pill"
        activeKey={页签} onTabClick={(k) => 换页签(k as 页签键)}
        items={[
          { key: "mine", label: "我的异议", children: 我的页 },
          ...(有裁定页 ? [{
            key: "judge", label: `待我裁定${数(过(待裁, 筛).length)}`,
            children: <Card title="待我裁定（你是这条异议的裁定人）" className="obj-card wmod" data-testid="obj-judge">{过(待裁, 筛).length ? 过(待裁, 筛).map((r) => 裁定行(r, false)) : 空了(待裁, "没有等你裁定的异议")}</Card>,
          }] : []),
          ...(管理员 ? [{
            key: "all", label: `全部待裁定${数(过(全部, 筛).length)}`,
            children: <Card title="全部待裁定（系统管理员兜底，谁的都能裁）" className="obj-card wmod" data-testid="obj-all">{过(全部, 筛).length ? 过(全部, 筛).map((r) => 裁定行(r, false, true)) : 空了(全部, "没有待裁定的异议")}</Card>,
          }] : []),
          ...(管理员 ? [{
            key: "hand", label: `待手工退回${数(过(待手工, 筛).length)}`,
            children: <Card title="待手工退回（裁定撤回、但不满足自动退回的条件）" className="obj-card wmod" data-testid="obj-hand">{过(待手工, 筛).length ? 过(待手工, 筛).map((r) => 裁定行(r, true)) : 空了(待手工, "没有等手工退回的")}</Card>,
          }] : []),
          ...(管理员 ? [{
            key: "special", label: `特殊裁定${台账已查 ? 数(过(台账, 筛).length, 台账条数上限) : ""}`,
            children: (
              <Card title="特殊裁定台账" className="obj-card wmod" data-testid="obj-special"
                extra={<DatePicker picker="month" allowClear={false} aria-label="按月筛选" value={dayjs(`${地址月 ?? 月}-01`)} format="YYYY-MM"
                  onChange={(d) => { if (d) router.push(`/objections?tab=special&month=${d.format("YYYY-MM")}`); }} />}>
                <div className="obj-mut" data-testid="obj-special-note">本人发起、本人裁定 / 本人接手、本人裁定的记录，每月看一次；当前只看 {地址月 ?? 月}{月是默认 && !地址月 ? "（没选月份，默认当前月）" : ""}。</div>
                {!缺台账 && 台账满了(台账.length) && <div className="obj-mut" data-testid="obj-special-cap">记录较多，只列最近 {台账条数上限} 条，请按月筛选。</div>}
                {缺台账 ? <div className="obj-mut" data-testid="obj-special-loading"><Spin size="small" /> 正在读取台账…</div> : 过(台账, 筛).length ? 过(台账, 筛).map((r) => {
                  const 标 = r.类型 === "本人发起" ? "本人发起、本人裁定" : "本人接手、本人裁定";
                  const 客 = r.客户名 && r.客户名 !== r.客户编号 ? `${r.客户名}（${r.客户编号}）` : r.客户编号;
                  return (
                    <div key={r.id} className="obj-row" data-testid="obj-special-row">
                      <div className="obj-main">
                        <span className="obj-ell" title={`${客} · ${r.项目}`}>{合并(r.类别) && <Tag>合并异议</Tag>}{客} · {r.项目}</span>
                        <span className="obj-ell obj-mut" title={`${r.裁定于} · ${标}：${r.裁定人}`}>{r.裁定于} · {标}：{r.裁定人}</span>
                        <span className="obj-ell obj-mut" title={`${r.异议人} 的异议理由：${r.异议理由}`}>异议人 {r.异议人}：{r.异议理由}</span>
                        <span className="obj-ell obj-mut" title={r.裁定说明}>裁定说明：{r.裁定说明}</span>
                      </div>
                      <Tag>{r.结果}</Tag>
                    </div>
                  );
                }) : 空了(台账, "这个月没有本人发起 / 本人接手、本人裁定的记录", "换个月份看看")}
              </Card>
            ),
          }] : []),
        ]}
      />
      <Modal open={!!选} title={选 && 合并(选.类别) ? "对合并提异议" : "提异议"} onCancel={取消} onOk={交} okText="提交" cancelText="取消" confirmLoading={忙} destroyOnHidden>
        {选 && (
          <div className="obj-form">
            <div className="obj-ell" title={选.对象}><Tag>{标签(选.类别)}</Tag>{选.对象}</div>
            <div className="obj-mut">{合并(选.类别) ? `${选.操作人} 把它并入 ${选.新负责人} 的项目；裁定前合并照常有效。` : `${选.操作人} 转给 ${选.新负责人}；裁定前照常归新负责人。`}</div>
            <label htmlFor="obj-reason">理由（必填）</label>
            <Input.TextArea id="obj-reason" aria-label="异议理由" value={理由} maxLength={上限} showCount autoSize={{ minRows: 3, maxRows: 6 }} disabled={忙}
              placeholder="例如：这单下周签，客户只认我" onChange={(e) => set理由(e.target.value)} />
            {错 && <div className="obj-err" role="alert">{错}</div>}
          </div>
        )}
      </Modal>
      <Modal
        open={!!裁} title={裁?.动作 === "手工" ? (裁.行 && 合并(裁.行.类别) ? "撤回合并并结案" : "已手工退回") : `裁定：${裁?.动作 ?? ""}`} onCancel={关裁} onOk={交裁} okText={裁?.动作 === "手工" ? (裁.行 && 合并(裁.行.类别) ? "撤回合并并结案" : "确认已退回") : 裁?.动作} cancelText="取消"
        okButtonProps={{ danger: 裁?.动作 === "撤回", disabled: !说明.trim() }} confirmLoading={裁忙} destroyOnHidden>
        {裁 && (
          <div className="obj-form" data-testid="obj-judge-form">
            <div className="obj-ell" title={裁.行.对象}><Tag>{标签(裁.行.类别)}</Tag>{裁.行.对象}</div>
            <div className="obj-full"><b>{裁.行.异议人}</b> 的理由：{裁.行.理由}</div>
            <div className="obj-full obj-mut">{事of(裁.行.类别)}原因：{裁.行.转让原因 || "（没写）"}；{合并(裁.行.类别) ? `${裁.行.发起人} 发起，留下 ${裁.行.接手人} 名下` : `${裁.行.发起人} 转给 ${裁.行.接手人}`}，{裁.行.转让于.slice(0, 10)}</div>
            {裁.动作 !== "手工" && (裁.行.本人发起 || 裁.行.本人接手) && <Alert type="warning" showIcon data-testid="obj-self-banner" message={裁.行.本人发起 ? "本人发起、本人裁定" : "本人接手、本人裁定"} description={`只剩你一位系统管理员，这条由你自己裁；会留痕并记进「特殊裁定」台账。`} />}
            {裁.动作 === "维持" && <div className="obj-mut">维持：原{事of(裁.行.类别)}不动，通知 {裁.行.异议人}、{裁.行.发起人}。</div>}
            {裁.动作 === "撤回" && (
              <div className="obj-mut" data-testid="obj-judge-hint">
                {合并(裁.行.类别) && 裁.行.能自动退
                  ? `撤回：撤回这次合并，「${裁.行.对象}」回到 ${裁.行.异议人} 名下。会通知 ${裁.行.异议人}、${裁.行.接手人}（留下负责人）。`
                  : 裁.行.能自动退
                  ? `撤回：退回 ${裁.行.异议人}，期间 ${裁.行.接手人} 记的跟进留在项目上；已计提的提成不动，未计提的随项目回；待办跟项目走，新线索验证钟从头计时。会通知 ${裁.行.异议人}、${裁.行.接手人}、客户负责人、${裁.行.发起人}。`
                  : `${裁.行.退回说明}。会通知 ${裁.行.异议人}、${裁.行.发起人} 和系统管理员。`}
              </div>
            )}
            <label htmlFor="obj-judge-note">{裁.动作 === "手工" ? "手工退回说明（必填，写进变更历史）" : "裁定说明（必填，写进变更历史）"}</label>
            <Input.TextArea id="obj-judge-note" aria-label="裁定说明" value={说明} maxLength={裁定上限} showCount autoSize={{ minRows: 3, maxRows: 6 }} disabled={裁忙}
              onChange={(e) => set说明(e.target.value)} />
            {裁错 && <div className="obj-err" role="alert">{裁错}</div>}
          </div>
        )}
      </Modal>
    </div>
  );
}

/** 看别人视角时收起写入钮（只读管理员同一套收法） */
export default 看别人时收(ObjectionsView, { 打开: undefined, 打开裁定: undefined });
