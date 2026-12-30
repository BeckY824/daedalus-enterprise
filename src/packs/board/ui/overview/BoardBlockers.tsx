"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Button, Drawer, Segmented } from "antd";
import { CloseOutlined, DownOutlined, FilterOutlined, CheckOutlined, RightOutlined, UpOutlined } from "@/components/icons";
import { 卡点类型们, 影响等级们, type 卡点状态 } from "@/lib/project/blocker-rules";
import type { 看板筛选, 看板统计 } from "@/lib/project/blocker";
import { BlockerList, BlockerTable, type 卡点卡 } from "@/app/(app)/projects/BlockerPanel";
import { useListKeep } from "@/lib/list-keep";
import FilterSelect from "@/components/FilterSelect";
import { 千分 } from "@/packs/board/ui/overview/data-fmt";

/**
 * 复盘页「卡点」页签（11-01 定稿 B15）：三栏看板（待接受 / 处理中 / 已解决）+ 筛选 + 统计。
 * 谁看得到按卡点的角色开关（服务端 卡点看板）：「可看全部」的角色多一个「只看自己」开关。
 * 筛选全在地址栏（bm 我的认领 / bo 只看自己 / br 原因 / bt 类型 / bi 影响 / bp 项目），换了 replace、不进历史。
 * 卡片和项目详情同一个 BlockerList：认领、我已完成就在这里点。
 * 按原因统计里，没挂原因的老卡点放「未分类（老数据）」一格（B9），下拉也能筛。
 * 宽度不够（1024 + AI 栏常驻）三栏改成上下排，长项目名、长原因名在卡片里折行
 *
 * 设计语言 R-A（11-22，落地计划-三页设计）：拆成四块，各做一件事——
 *   ① 筛选条（卡外）：范围「全部｜只看自己｜我认领的」一个分段（地址栏 bo / bm 照旧）+ 四个下拉（写选中值「全部原因」，不靠占位字）+ 有筛才出「重置」；
 *      1366 一行，1024 固定两行，手机宽（T-1097）：范围 + 筛选钮 + 重置一排，四个下拉收进底部抽屉，已选的在下面列成小块、点一下去掉。不用 CustomFilters（P-界面-12 只给四个列表）
 *   ② 概况卡：未解决 / 已解决、按影响、按阻碍原因三格，横条行「名称｜条｜数」对齐；原因行可点 = 筛；待审核挂小橙标，系统管理员多「去审核 ›」
 *   ③ 三栏：每栏一张卡，卡头圆点 + 「待接受（13）」；空栏收成窄栏，有内容的栏分剩下的宽、栏里卡片自动排多列
 *   ④ 卡片：BlockerList 在分栏（不重复状态）
 */
type 栏们 = Record<卡点状态, 卡点卡[]>;
type Props = {
  开: boolean;
  全部: boolean;
  栏: 栏们;
  已解决共: number;
  统计: 看板统计;
  项目们: { id: string; name: string }[];
  原因们: { id: string; name: string; status: string }[];
  筛: 看板筛选;
  /** 能管卡点设置（系统管理员）：原因统计里有「待审核」时多一个「去审核 ›」 */
  能管?: boolean;
};

const 栏序: 卡点状态[] = ["待接受", "处理中", "已解决"];
const 键 = { 我的认领: "bm", 只看自己: "bo", 原因: "br", 类型: "bt", 影响: "bi", 项目: "bp" } as const;

type 范围 = "all" | "own" | "mine";
const 栏圆点: Record<卡点状态, string> = { 待接受: "rblk-dot-wait", 处理中: "rblk-dot-doing", 已解决: "rblk-dot-done" };
const 栏空话: Record<卡点状态, string> = { 待接受: "还没有待接受的卡点", 处理中: "还没有处理中的卡点", 已解决: "还没有解决的卡点" };
/** 按原因先列这么多行，其余收在「其余 N 个」 */
const 原因先列 = 5;
/** 待接受栏首屏列这么多条，其余收在「展开其余 N 条 ›」（UI-1208f D2） */
export const 待接受首屏 = 8;
const 栏空提示: Record<卡点状态, string> = { 待接受: "", 处理中: "在待接受栏点「认领」后会流转到这里", 已解决: "" };
const 栏空图标: Record<卡点状态, React.ReactNode> = { 待接受: "○", 处理中: "○", 已解决: <CheckOutlined aria-hidden /> };

/** 横条行：名称｜条｜数。比例 = 数 / 底（底 0 时条为空），条宽用 rbk-w 档位类给（5% 一档），不写行内样式 */
function BarRow({ 名, 数, 底, 标, 选中, 点, 说 }: { 名: string; 数: number; 底: number; 标?: React.ReactNode; 选中?: boolean; 点?: () => void; 说?: string }) {
  const 比 = 底 > 0 ? Math.min(1, 数 / 底) : 0;
  const 里 = (
    <>
      <span className="rbk-bar-k"><span className="rbk-bar-name">{名}</span>{标}</span>
      <span className="rbk-bar-track" aria-hidden><i className={`rbk-w${Math.round(比 * 20) * 5}`} /></span>
      <b className="rbk-bar-v">{千分(数)}</b>
    </>
  );
  return 点 ? (
    <button type="button" className={`rbk-bar-row is-btn${选中 ? " is-on" : ""}`} aria-pressed={!!选中} title={说} onClick={点}>{里}</button>
  ) : (
    <div className="rbk-bar-row">{里}</div>
  );
}

export default function BoardBlockers({ 开, 全部, 栏, 已解决共, 统计, 项目们, 原因们, 筛, 能管 }: Props) {
  const router = useRouter();
  const sp = useSearchParams();
  const [换着, start] = useTransition();
  const [筛开, set筛开] = useState(false);
  const [原因全开, set原因全开] = useListKeep("list-keep:overview:blk-reasons", false);
  const [待接受全开, set待接受全开] = useListKeep("list-keep:overview:blk-wait", false);
  /** 上一次改过、还没回来的查询串：连着选两项时从它往上加，不从还没变的当前地址起算 */
  const 在路上 = useRef("");
  const 起点 = () => new URLSearchParams(换着 ? 在路上.current : sp.toString());
  const 去 = (q: URLSearchParams) => {
    const t = q.toString();
    在路上.current = t;
    start(() => router.replace(`/overview${t ? `?${t}` : ""}`, { scroll: false }));
  };
  // 看板 | 列表：地址栏 bv=list（刷新、深链保留），默认看板
  const 列表视图 = sp.get("bv") === "list";
  const 换视图 = (v: string) => {
    const q = 起点();
    if (v === "list") q.set("bv", "list");
    else q.delete("bv");
    去(q);
  };

  /** 一次改几个键（换范围要同时清掉另一个） */
  const 改多 = (kv: Partial<Record<keyof typeof 键, string | boolean | undefined>>) => {
    const q = 起点();
    for (const [k, v] of Object.entries(kv)) {
      const n = 键[k as keyof typeof 键];
      if (v === true) q.set(n, "1");
      else if (typeof v === "string" && v) q.set(n, v);
      else q.delete(n);
    }
    q.delete("p");
    去(q);
  };

  if (!开) {
    return (
      <section className="rbk-card rbk-empty" aria-label="卡点">
        <b className="rbk-empty-t">还没有开卡点</b>
        <span className="rbk-empty-s">你的业务角色没开卡点，找总管理员在 设置 → 项目模式 → 卡点 打开</span>
      </section>
    );
  }

  // 两个都带（老链接）落「我认领的」：认领人本来就在「只看自己」的范围里（blocker.ts 文件头），不丢组合
  const 范围值: 范围 = 筛.我的认领 ? "mine" : 筛.只看自己 && 全部 ? "own" : "all";
  const 范围项 = [
    { value: "all", label: "全部" },
    ...(全部 ? [{ value: "own", label: "只看自己" }] : []),
    { value: "mine", label: "我认领的" },
  ];
  const 下拉数 = [筛.原因, 筛.类型, 筛.影响, 筛.项目].filter(Boolean).length;
  const 有筛 = !!(下拉数 || 范围值 !== "all");
  const 重置 = () => 改多({ 我的认领: undefined, 只看自己: undefined, 原因: undefined, 类型: undefined, 影响: undefined, 项目: undefined });
  const 共 = 统计.未解决 + 统计.已解决;
  const 一条没有 = 共 === 0 && 栏.待接受.length + 栏.处理中.length + 栏.已解决.length === 0;
  const 有待审核 = 统计.按原因.some((r) => r.状态 === "待审核");
  const 原因行们 = 原因全开 ? 统计.按原因 : 统计.按原因.slice(0, 原因先列);
  const 其余 = 统计.按原因.length - 原因先列;

  // 四个下拉：电脑上摆在筛选行里，手机上（≤767）收进底部抽屉；已选的在抽屉外面列成可去掉的小块
  const 下拉项 = [
    { 名: "阻碍原因", k: "原因" as const, 值: 筛.原因, 宽随: false, options: [{ value: "", label: "全部原因" }, ...原因们.map((r) => ({ value: r.id, label: r.status === "启用" || r.status === "未分类" ? r.name : `${r.name}（${r.status}）` }))] },
    { 名: "卡点类型", k: "类型" as const, 值: 筛.类型, 宽随: true, options: [{ value: "", label: "全部类型" }, ...卡点类型们.filter((t) => t !== "暂无卡点").map((t) => ({ value: t, label: t }))] },
    { 名: "卡点影响", k: "影响" as const, 值: 筛.影响, 宽随: true, options: [{ value: "", label: "全部影响" }, ...影响等级们.map((t) => ({ value: t, label: t }))] },
    { 名: "项目", k: "项目" as const, 值: 筛.项目, 宽随: false, options: [{ value: "", label: "全部项目" }, ...项目们.map((p) => ({ value: p.id, label: p.name }))] },
  ];
  const 下拉们 = 下拉项.map((x) => (
    <FilterSelect
      key={x.k} aria-label={x.名} className="rbk-sel fp-sel" popupMatchSelectWidth={x.宽随}
      value={x.值 ?? ""}
      onChange={(v: string) => 改多({ [x.k]: v || undefined })}
      options={x.options}
    />
  ));
  const 已选 = 下拉项.filter((x) => x.值);

  return (
    <div className={`rbk${换着 ? " is-pending" : ""}`} aria-busy={换着 || undefined}>
      <div className="rbk-bar wmod wmod-bar">
      <div className="rbk-filter" role="group" aria-label="卡点筛选">
        <Segmented
          className="rbk-scope"
          aria-label="看哪些卡点"
          value={范围值}
          onChange={(v) => 改多({ 只看自己: v === "own" || undefined, 我的认领: v === "mine" || undefined })}
          options={范围项}
        />
        <div className="rbk-sels">{下拉们}</div>
        <Button className="rbk-pick" icon={<FilterOutlined />} aria-haspopup="dialog" onClick={() => set筛开(true)}>{下拉数 ? `筛选 ${下拉数}` : "筛选"}</Button>
        {已选.length > 0 && (
          <div className="rbk-chips" aria-label="已选条件">
            {已选.map((x) => {
              const 字 = x.options.find((o) => o.value === x.值)?.label ?? x.值;
              return (
                <Button key={x.k} className="rbk-chip" aria-label={`去掉${x.名}：${字}`} onClick={() => 改多({ [x.k]: undefined })}>
                  <span className="rbk-chip-t">{字}</span><CloseOutlined aria-hidden />
                </Button>
              );
            })}
          </div>
        )}
        {有筛 && <Button type="text" className="rbk-reset" onClick={重置}>重置</Button>}
      </div>
      {!(一条没有 && !有筛) && (
          <div className="rbk-viewbar">
            <Segmented
              className="rbk-view"
              aria-label="卡点视图"
              value={列表视图 ? "list" : "board"}
              onChange={(v) => 换视图(String(v))}
              options={[{ value: "board", label: "看板" }, { value: "list", label: "列表" }]}
            />
          </div>
      )}
      </div>

      <Drawer
        open={筛开} placement="bottom" height="auto" title="筛选" rootClassName="rbk-sheet" onClose={() => set筛开(false)} destroyOnHidden
        focusable={{ trap: false }} // 下拉的搜索框弹在抽屉外面，抽屉锁焦点会把它抢回来、下拉一闪就关
        footer={<div className="rbk-sheet-foot"><Button disabled={!下拉数} onClick={() => 改多({ 原因: undefined, 类型: undefined, 影响: undefined, 项目: undefined })}>清除</Button><Button type="primary" onClick={() => set筛开(false)}>完成</Button></div>}
      >
        <div className="rbk-sheet-body">{下拉们}</div>
      </Drawer>

      {一条没有 && !有筛 ? (
        <section className="rbk-card rbk-empty" aria-label="卡点">
          <b className="rbk-empty-t">还没有卡点</b>
          <span className="rbk-empty-s">项目上记沟通时标了卡点，会出现在这里</span>
        </section>
      ) : (
        <>
          <section className="rbk-card rbk-sum" aria-label="卡点概况">
            <div className="rbk-card-h">
              <h3 className="rbk-card-t">卡点概况</h3>
              <span className="rbk-card-note">按当前筛选</span>
            </div>
            <div className="rbk-sum-body">
              <div className="rbk-cell rbk-cell-n">
                <div className="rbk-num"><b>{千分(统计.未解决)}</b><span>未解决</span></div>
                <div className="rbk-num"><b>{千分(统计.已解决)}</b><span>已解决</span></div>
              </div>
              <div className="rbk-cell" aria-label="按影响">
                <div className="rbk-cell-h">按影响</div>
                {统计.按影响.map((x) => <BarRow key={x.名} 名={x.名} 数={x.数} 底={共} />)}
              </div>
              <div className="rbk-cell" aria-label="按阻碍原因">
                <div className="rbk-cell-h">
                  按阻碍原因（未解决）
                  {能管 && 有待审核 && <Link href="/settings?tab=project#project.reason.rename" className="rbk-audit">去审核 <RightOutlined aria-hidden /></Link>}
                </div>
                {统计.按原因.length ? (
                  <>
                    {原因行们.map((r) => (
                      <BarRow
                        key={r.id}
                        名={r.名}
                        数={r.数}
                        底={共}
                        选中={筛.原因 === r.id}
                        点={() => 改多({ 原因: 筛.原因 === r.id ? undefined : r.id })}
                        说={r.状态 === "待审核" ? "前台新加的原因，等总管理员在设置里审核；点一下筛出来" : r.状态 === "未分类" ? "改版前的老卡点，没归到阻碍原因；点一下筛出来" : "点一下只看这个原因，再点取消"}
                        标={r.状态 === "待审核" ? <span className="rbk-flag is-warn">待审核</span> : r.状态 === "停用" ? <span className="rbk-flag">停用</span> : undefined}
                      />
                    ))}
                    {其余 > 0 && (
                      <button type="button" className="rbk-more-rows" onClick={() => set原因全开(!原因全开)}>
                        {原因全开 ? "收起" : `其余 ${千分(其余)} 个`}
                      </button>
                    )}
                  </>
                ) : (
                  <span className="rbk-cell-none">未解决的卡点里还没有按原因的数</span>
                )}
              </div>
            </div>
          </section>

          {列表视图 ? (
            <section className="rbk-card rbk-list-card" aria-label="卡点列表">
              <BlockerTable 们={栏序.flatMap((s) => 栏[s])} />
            </section>
          ) : 有筛 && 栏序.every((s) => !栏[s].length) ? (
            // 有筛选、三栏都空：整体收成一句 + 重置（不三栏各写一遍）
            <section className="rbk-card rbk-empty rbk-filter-none" aria-label="卡点">
              <span className="rbk-empty-s">没有对得上筛选的卡点</span>
              <Button className="rbk-none-reset" onClick={重置}>重置</Button>
            </section>
          ) : (
          <div className="rbk-cols">
            {栏序.map((s) => {
              const 全们 = 栏[s];
              const 折 = s === "待接受" && !待接受全开 && 全们.length > 待接受首屏;
              const 们 = 折 ? 全们.slice(0, 待接受首屏) : 全们;
              const n = s === "已解决" ? 已解决共 : 全们.length;
              const 计 = s === "已解决" && 已解决共 > 全们.length ? `最近 ${千分(全们.length)} / 共 ${千分(已解决共)}` : 千分(n);
              return (
                <section key={s} className={`rbk-card rbk-col${全们.length ? "" : " is-empty"}`} aria-label={`${s}的卡点`}>
                  <div className="rbk-card-h">
                    <h3 className="rbk-card-t"><i className={`rblk-dot ${栏圆点[s]}`} aria-hidden />{s}<span className="rbk-count">（{计}）</span></h3>
                  </div>
                  {全们.length ? (
                    <div className="rbk-col-list">
                      <BlockerList 们={们} 带项目 在分栏 />
                      {s === "待接受" && 全们.length > 待接受首屏 && (
                        <button type="button" className="rbk-more-rows rbk-col-more" aria-expanded={待接受全开} onClick={() => set待接受全开(!待接受全开)}>
                          {待接受全开 ? <>收起 <UpOutlined aria-hidden /></> : <>展开其余 {千分(全们.length - 待接受首屏)} 条 <DownOutlined aria-hidden /></>}
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="rbk-col-none">
                      <i className="rbk-col-none-ic" aria-hidden>{栏空图标[s]}</i>
                      <span>{有筛 ? "没有对得上筛选的卡点" : 栏空话[s]}</span>
                      {!有筛 && 栏空提示[s] && <small>{栏空提示[s]}</small>}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
          )}
        </>
      )}
    </div>
  );
}
