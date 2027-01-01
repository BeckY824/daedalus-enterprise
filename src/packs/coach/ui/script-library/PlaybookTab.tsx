"use client";

import { useEffect, useRef, useState } from "react";
import { App, Button, Input, Select } from "antd";
import EmptyBlock from "@/components/EmptyBlock";
import SideDrawer from "@/components/kit/SideDrawer";
import { SchemeAct, SchemeBar } from "@/components/SchemeC";
import { useConsequence } from "@/components/ConsequenceDialog";
import { useViewAs } from "@/components/ViewAsContext";
import { 存打法草稿, 送审打法, 撤回打法, 打法打分, 退回打法, 打法退回到某版, 列打法, 选教练打法 } from "@/packs/coach/ui/playbook-actions";
import PlaybookForm, { type 表值 } from "@/packs/coach/ui/script-library/PlaybookForm";

type 条 = Extract<Awaited<ReturnType<typeof 列打法>>, { ok: true }>["打法"][number];
type 果 = { ok: true; 总分?: number | null } | { ok: false; error: string };
type 版 = 条["版本"][number];
type 边 = "把关人" | "Claude";

const 日 = (d: Date | string) => new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", dateStyle: "short" }).format(new Date(d));
const 没成 = "没成功，请稍后再试";

/** 列表和右侧看的是哪一版：最新的还没定就看它，否则看正在用的（退回过旧版时最新一版不是在用的） */
const 看版 = (x: 条) => (x.版本[0].状态 === "生效过" ? (x.版本.find((v) => v.第几版 === x.生效版) ?? x.版本[0]) : x.版本[0]);
const 状态名: Record<string, string> = { 待审: "等审核", 没通过: "没通过", 草稿: "草稿" };
const 状态们 = (x: 条) => {
  const 看 = 看版(x);
  // 打分落在 60 到 90 之间的，库里同样记「没通过」，原因里写的是要改（playbook-score.ts）
  const 新 = 看.状态 === "没通过" && /^总分 [\d.]+，要改/.test(看.退回意见 ?? "") ? "要改" : 状态名[看.状态];
  return [...(x.生效版 !== null ? ["用中的"] : []), ...(新 ? [新] : x.生效版 === null ? ["已作废"] : [])];
};
const 出处 = (x: 条) => (x.层 === "行业" ? "行业打法" : (x.作者 ?? "教练"));

/** 交完说的那句；线和服务端定稿一致（playbook-score.ts）：高于 90 生效，低于 60 没通过 */
const 结果话 = (总分: number | null | undefined) =>
  总分 == null ? "已记下，还差另一边" : `总分 ${总分}，${总分 > 90 ? "已生效" : 总分 < 60 ? "没通过" : "已退回去改"}`;

/** 这一轮两边各打了几分：每边最后一次算数；服务端只给能审的人带打分 */
function 分数栏({ v }: { v: 版 }) {
  const 本轮 = v.打分?.filter((f) => f.本轮) ?? [];
  if (!本轮.length) return null;
  const 把关人 = 本轮.findLast((f) => f.边 === "把关人");
  const claude = 本轮.findLast((f) => f.边 === "Claude");
  return (
    <div className="pb-field" data-testid="pb-scores">
      <b>打分</b>
      {[把关人, claude].map((f) => f && <div key={f.边} className="pb-text">{f.边} {f.分} 分 · {f.打分人 ?? "已离开的人"}{f.意见 ? `：${f.意见}` : ""}</div>)}
      <div className="pb-text">{把关人 && claude ? `总分 ${(把关人.分 + claude.分) / 2}` : 把关人 ? "还差 Claude 的分" : "还差把关人的分"}</div>
    </div>
  );
}

/** 打分；系统管理员另能代录 Claude 那边，能不能打服务端照旧判 */
function Score框({ 是管理员, 先打, 忙, 交 }: { 是管理员: boolean; /** 默认打还差的那一边，免得代录时顶掉把关人的分 */ 先打: 边; 忙: boolean; 交: (边: 边, 分: number, 意见: string) => Promise<果> }) {
  const [打哪边, 设边] = useState<边>(先打);
  const [分, 设分] = useState("");
  const [意见, 设意见] = useState("");
  const 能交 = /^\d{1,3}$/.test(分) && Number(分) <= 100;
  const 交分 = () => void 交(打哪边, Number(分), 意见).then((r) => { if (r.ok) { 设分(""); 设意见(""); if (是管理员) 设边(打哪边 === "把关人" ? "Claude" : "把关人"); } });
  return (
    <div className="pb-score">
      {是管理员 && <Select<边> aria-label="打的是哪一边" value={打哪边} disabled={忙} onChange={设边} options={[{ value: "把关人", label: "把关人" }, { value: "Claude", label: "Claude" }]} />}
      <Input aria-label="分数" placeholder="分数（0 到 100）" inputMode="numeric" value={分} disabled={忙} onChange={(e) => 设分(e.target.value)} />
      <Input.TextArea aria-label="打分意见" placeholder="意见（可不写）" autoSize={{ minRows: 2, maxRows: 6 }} maxLength={200} value={意见} disabled={忙} onChange={(e) => 设意见(e.target.value)} />
      <Button type="primary" loading={忙} disabled={!能交} onClick={交分}>交分</Button>
    </div>
  );
}

/** 话术库「打法」页签（T-0670）：谁能写能审由页面传进来，规矩在服务端动作里 */
export default function PlaybookTab({ 我, 能写行业, 能写教练, 能审, 是管理员, 销售, 跟谁 }: { 我: string; 能写行业: boolean; 能写教练: boolean; 能审: boolean; 是管理员?: boolean; 销售: boolean; 跟谁: string }) {
  const { message } = App.useApp();
  const 视图中 = useViewAs();
  const [行们, 设行们] = useState<条[] | null>(null);
  const [读错, 设读错] = useState("");
  const [跟, 设跟] = useState(跟谁);
  // id null = 新写一条
  const [开, 设开] = useState<{ id: string | null; 改: boolean } | null>(null);
  const [忙, 设忙] = useState(false);
  const 锁 = useRef(false);
  const 改过 = useRef(false);
  const [问后果, 后果框] = useConsequence();

  const 刷 = () =>
    列打法().then(
      (r) => {
        if (!r.ok) return 设读错(r.error);
        设行们(r.打法);
        设读错("");
      },
      () => 设读错("没读出来，请重试"),
    );
  useEffect(() => { void 刷(); }, []);

  /** 一次只发一个；不管成没成都重读列表（别人可能刚改过） */
  const 做 = async (f: () => Promise<果>, 成功话: string | ((总分?: number | null) => string)): Promise<果> => {
    if (锁.current) return { ok: false, error: "正在处理，请稍等" };
    锁.current = true;
    设忙(true);
    try {
      const r = await f().catch((): 果 => ({ ok: false, error: 没成 }));
      if (r.ok) message.success(typeof 成功话 === "string" ? 成功话 : 成功话(r.总分));
      else message.error(r.error);
      await 刷();
      return r;
    } finally {
      锁.current = false;
      设忙(false);
    }
  };

  const 能写 = !视图中 && (能写行业 || 能写教练);
  const 这条 = 开?.id ? 行们?.find((x) => x.id === 开.id) : undefined;
  const 打开 = (id: string | null, 改 = false) => { 改过.current = false; 设开({ id, 改 }); };
  const 关 = () => {
    if (!开?.改 || !改过.current) return 设开(null);
    void 问后果({ 题: "写了还没存，要关吗？", 后果: [{ 标: "之后", 话: "草稿只留在这台电脑上，下次打开这条会带回" }], 是: "关掉", 做: async () => { 设开(null); return { ok: true }; } });
  };

  const 存 = async (值: 表值) => {
    if (锁.current) return "正在处理，请稍等";
    锁.current = true;
    try {
      const r = await 存打法草稿({ ...值, id: 开?.id ?? undefined, 阶段: 这条?.阶段 ?? null });
      if (!r.ok) return r.error;
      message.success("存好了");
      改过.current = false;
      await 刷();
      设开({ id: r.id, 改: false });
      return null;
    } catch {
      return 没成;
    } finally {
      锁.current = false;
    }
  };

  const 退回 = (x: 条) => {
    const v = 看版(x);
    let 意见 = "";
    void 问后果({
      题: "退回这一版？",
      后果: [{ 标: "之后", 话: "作者看得到原因，改完可以再送审" }],
      补充: <Input aria-label="退回原因" placeholder="退回原因（必填）" maxLength={200} onChange={(e) => { 意见 = e.target.value; }} />,
      是: "退回",
      做: async () => (意见.trim() ? 做(() => 退回打法(v.id, v.送审于!, 意见), "已退回") : { ok: false, error: "请写退回原因" }),
    });
  };
  const 退到 = (x: 条, 第几版: number) => void 问后果({
    题: `退回到第 ${第几版} 版？`,
    后果: [{ 标: "之后", 话: `现在用的第 ${x.生效版} 版换成第 ${第几版} 版` }],
    是: "退回到这版",
    做: () => 做(() => 打法退回到某版(x.id, 第几版), "已换回"),
  });

  if (读错) return <div data-testid="pb-tab" className="wmod wmod-pad"><SchemeBar kind="warn" label="读取失败" role="alert" actions={<SchemeAct onClick={() => { 设读错(""); void 刷(); }}>重试</SchemeAct>}>{读错}</SchemeBar></div>;
  if (!行们) return <div data-testid="pb-tab" className="wmod wmod-pad muted">加载中…</div>;

  const 教练们 = new Map(行们.filter((x) => x.层 === "教练" && x.生效版 !== null && x.作者id).map((x) => [x.作者id!, x.作者 ?? "教练"]));
  const 写一条 = 能写 ? <Button type="primary" onClick={() => 打开(null, true)}>写一条</Button> : null;

  let 详情: React.ReactNode = null;
  if (这条) {
    const x = 这条;
    const v = 看版(x);
    const 是我的 = x.层 === "行业" ? 能写行业 : 能写教练 && x.作者id === 我;
    const 审过的 = v.审于 && v.状态 === "生效过" ? v : x.版本.find((b) => b.第几版 === x.生效版);
    const 可退到 = x.版本.filter((b) => b.状态 === "生效过" && b.第几版 !== x.生效版 && !b.自己写的);
    const 格 = (名: string, 值: React.ReactNode) => <div className="pb-field"><b>{名}</b><div className="pb-text">{值 || "没写"}</div></div>;
    详情 = (
      <div data-testid="pb-detail">
        <p className="pb-meta">{出处(x)}{x.业务线 ? ` · ${x.业务线}` : ""} · 第 {v.第几版} 版 · {状态们(x).join("、")}</p>
        {v.状态 === "没通过" && v.退回意见 && <SchemeBar kind="warn" label="退回原因">{v.退回意见}</SchemeBar>}
        {格("什么情况用", x.信号)}
        {格("怎么判断", v.怎么判断)}
        {格("怎么说", v.怎么说)}
        {格("不许说", v.不许说)}
        <p className="pb-meta">
          作者：{x.层 === "行业" ? "行业打法" : (x.作者 ?? "没记下")}
          {x.生效版 !== null && x.生效版 !== v.第几版 ? ` · 正在用第 ${x.生效版} 版` : ""}
          {审过的?.审于 ? ` · 第 ${审过的.第几版} 版由 ${审过的.审人 ?? "已离开的人"} 在 ${日(审过的.审于)} 审过` : ""}
        </p>
        <分数栏 v={v} />
        {!视图中 && 能审 && v.状态 === "待审" && !v.自己写的 && (
          <Score框 key={`${v.id}:${String(v.送审于)}`} 是管理员={!!是管理员} 先打={是管理员 && v.打分?.some((f) => f.本轮 && f.边 === "把关人") ? "Claude" : "把关人"} 忙={忙} 交={(边, 分, 意见) => 做(() => 打法打分(v.id, v.送审于!, 边, 分, 意见), 结果话)} />
        )}
        {!视图中 && (
          <>
            <div className="pb-acts">
              {是我的 && v.状态 !== "待审" && <Button onClick={() => 打开(x.id, true)}>改</Button>}
              {是我的 && v.状态 === "草稿" && <Button type="primary" loading={忙} onClick={() => void 做(() => 送审打法(v.id), "已送审")}>送审</Button>}
              {是我的 && v.状态 === "待审" && <Button loading={忙} onClick={() => void 做(() => 撤回打法(v.id), "已撤回")}>撤回</Button>}
              {能审 && v.状态 === "待审" && !v.自己写的 && (
                <Button disabled={忙} onClick={() => 退回(x)}>退回</Button>
              )}
            </div>
            {能审 && v.状态 === "待审" && v.自己写的 && <p className="pb-meta">自己写的由别人审</p>}
            {能审 && x.生效版 !== null && x.作者id !== 我 && 可退到.length > 0 && (
              <div className="pb-acts"><Select className="pb-back" aria-label="退回到某版" placeholder="退回到某版" value={null} disabled={忙} onChange={(n: number | null) => n && 退到(x, n)} options={可退到.map((b) => ({ value: b.第几版, label: `第 ${b.第几版} 版` }))} /></div>
            )}
          </>
        )}
      </div>
    );
  }

  const 旧版 = 这条 && 看版(这条);
  const 可选层: 表值["层"][] = 这条 ? [这条.层] : [...(能写教练 ? ["教练" as const] : []), ...(能写行业 ? ["行业" as const] : [])];
  const 起始: 表值 = { 层: 可选层[0], 标题: 这条?.标题 ?? "", 业务线: (这条?.业务线 ?? null) as 表值["业务线"], 信号: 这条?.信号 ?? "", 怎么判断: 旧版?.怎么判断 ?? "", 怎么说: 旧版?.怎么说 ?? "", 不许说: 旧版?.不许说 ?? "" };

  return (
    <div data-testid="pb-tab" className="pb-block wmod">
      {后果框}
      <div className="pb-tools">
        {销售 ? (
          <div className="pb-follow">
            <span>你跟哪位教练</span>
            <Select aria-label="你跟哪位教练" value={教练们.has(跟) ? 跟 : ""} disabled={视图中 || 忙}
              options={[{ value: "", label: "只用行业打法" }, ...[...教练们].map(([value, label]) => ({ value, label }))]}
              onChange={(id: string) => void 做(() => 选教练打法(id), "存好了").then((r) => r.ok && 设跟(id))} />
          </div>
        ) : <span />}
        {行们.length > 0 && 写一条}
      </div>
      {行们.length === 0 ? <><EmptyBlock title="还没有打法" />{写一条 && <div className="pb-tools">{写一条}</div>}</> : 行们.map((x) => (
        <button type="button" className="pb-row" key={x.id} data-testid="pb-row" onClick={() => 打开(x.id)}>
          <span className="pb-title">{x.标题}</span>
          <span className="pb-meta">{出处(x)}</span>
          <span className="pb-meta">第 {看版(x).第几版} 版</span>
          {状态们(x).map((s) => <span key={s} className={s === "用中的" ? "pb-tag" : "pb-tag pb-tag-warn"}>{s}</span>)}
        </button>
      ))}
      <SideDrawer 宽={560} 模块 open={!!开 && (开.id === null || !!这条)} onClose={关} rootClassName="pb-drawer" destroyOnHidden title={开?.id === null ? "写一条打法" : 这条?.标题}>
        {开?.改 && 能写 ? <PlaybookForm key={开.id ?? "新"} 草稿键={`打法:${开.id ?? "新"}`} 锁={!!这条 && 这条.生效版 !== null} 可选层={可选层} 起始={起始} 存={存} on改过={(b) => { 改过.current = b; }} /> : 详情}
      </SideDrawer>
    </div>
  );
}
