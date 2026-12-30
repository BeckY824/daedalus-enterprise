"use client";
/**
 * 财务页「平台批次」页签（T-1056）：按平台、币种的合计，还没进批次的平台单勾选建批次，批次点开看订单和到账。
 * 只给财务、系统管理员（读法别人回 null，什么都不画）。全站只有一个平台时最少 7 下结一批：建批次、建批次、登记到账、登记、确认到账、结清、结清。
 */
import { useViewAs } from "@/components/ViewAsContext";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button, Checkbox, Select } from "antd";
import EmptyBlock from "@/components/EmptyBlock";
import { LinkPending } from "@/components/NavProgress";
import { 金额或空 } from "@/lib/currency";
import { 读平台总账Action, 建批次Action } from "@/packs/finance/ui/projects/id/finance/platform-actions";
import BatchDrawer, { FillBox, 数, type 总账, type 跑 } from "@/packs/finance/ui/invoicing/board/BatchDrawer";

const 合计列 = ["应收", "已收", "待结算", "待结转", "多到待结转"];
/** 进批次后这一单算多少：整单取消的按留下的算 */
const 算多少 = (o: 总账["没进批次"][number]) => (o.已取消 ? o.留下 ?? 0 : o.订单金额 ?? 0);

export default function Batches() {
  const 看 = useViewAs();
  const [账, set账] = useState<总账 | null | undefined>(undefined);
  const [读坏, set读坏] = useState(false);
  const [忙, set忙] = useState(false);
  const 占 = useRef(false);
  const [勾, set勾] = useState<string[]>([]);
  const [开着, set开着] = useState<string | null>(null);
  /** 点「建批次」那一刻定住的单子和勾选：框只看这份，列表刷新不动它 */
  const [建, set建] = useState<{ 单: 总账["没进批次"]; 选: string[]; 币: string } | null>(null);

  const 读 = useCallback(async () => {
    try { set账(await 读平台总账Action()); set读坏(false); } catch { set读坏(true); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 打开页签时读一次
  useEffect(() => { void 读(); }, [读]);

  const 办: 跑 = async (fn) => {
    if (占.current) return { ok: false, error: "上一步还没办完" };
    占.current = true; set忙(true);
    try {
      const r = await fn().catch(() => ({ ok: false, error: "没办成，刷新看看再试" }));
      await 读();
      return r;
    } finally { 占.current = false; set忙(false); }
  };

  if (读坏 && !账) return <EmptyBlock title="没读出来"><Button onClick={() => void 读()}>重试</Button></EmptyBlock>;
  if (!账) return null;

  const 能进 = 账.没进批次.filter((o) => o.订单金额 != null && o.currency);
  const 选中 = 能进.filter((o) => 勾.includes(o.projectId));
  // 一批只能一种币：勾了第一单，别的币种就不能再勾
  const 币 = 选中[0]?.currency ?? null;
  const 可全 = 能进.filter((o) => o.currency === (币 ?? 能进[0]?.currency));
  const 全勾 = !!可全.length && 选中.length === 可全.length;
  // 新的在前，作废的垫底
  const 批们 = [...账.批次].reverse().sort((x, y) => Number(x.status === "已作废") - Number(y.status === "已作废"));
  const 活批 = 账.批次.filter((b) => b.status !== "已作废");
  const 平台们 = [...new Set(活批.filter((b) => b.currency === (建?.币 ?? 币)).map((b) => b.platform))];
  const 当前 = 账.批次.find((b) => b.id === 开着);
  // 全站只有一个平台才默认全勾；两个以上不默认勾，免得混进一批（混错只能整批作废）
  const 开建 = () => {
    const c = 币 ?? 能进[0].currency!;
    const 默认 = new Set(活批.map((b) => b.platform)).size === 1 ? 能进.filter((o) => o.currency === c) : [];
    set建({ 单: 能进, 币: c, 选: (选中.length ? 选中 : 默认).map((o) => o.projectId) });
  };

  return (
    <div className="bt-page" data-testid="finance-batches">
      {账.合计.length > 0 && (
        <div className="bt-scroll">
          <table className="bt-sum">
            <thead><tr><th>平台</th><th>币种</th>{合计列.map((x) => <th key={x}>{x}</th>)}</tr></thead>
            <tbody>
              {账.合计.map((h) => (
                <tr key={`${h.平台 ?? ""}|${h.币种}`}>
                  <td>{h.平台 ?? "未进批次"}</td><td>{h.币种}</td>
                  {[h.应收, h.已收, h.待结算, h.待结转, h.多到待结转].map((n, i) => <td key={i} data-label={合计列[i]}>{金额或空(n, h.币种, true)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {账.没进批次.length > 0 && (
        <section aria-label="还没进批次">
          <div className="bt-h">
            {看 ? <span className="bt-title">还没进批次 {账.没进批次.length}</span> : (
              <>
                <Checkbox checked={全勾} indeterminate={!全勾 && 选中.length > 0} disabled={!能进.length} onChange={() => set勾(全勾 ? [] : 可全.map((o) => o.projectId))}>
                  <span className="bt-title">还没进批次 {账.没进批次.length}</span>
                </Checkbox>
                <Button type="primary" disabled={!能进.length} onClick={开建}>建批次{选中.length ? `（${选中.length}）` : ""}</Button>
              </>
            )}
          </div>
          <div className="bt-list">
            {账.没进批次.map((o) => {
              const 在 = 选中.some((x) => x.projectId === o.projectId);
              const 不能 = o.订单金额 == null || !o.currency || (!!币 && o.currency !== 币);
              return (
                <div key={o.projectId} className={`bt-row${在 ? " is-on" : ""}`}>
                  {!看 && <Checkbox aria-label={`选 ${o.name}`} checked={在} disabled={不能} onChange={(e) => set勾(e.target.checked ? [...选中.map((x) => x.projectId), o.projectId] : 勾.filter((x) => x !== o.projectId))} />}
                  <Link className="bt-one bt-grow" href={`/projects/${o.projectId}`}>{o.name}<LinkPending /></Link>
                  {o.已取消 && <span className="bt-num muted">已取消，留下 {o.currency ? 金额或空(o.留下, o.currency) : "—"}</span>}
                  <span className="bt-num">{o.currency ? 金额或空(o.订单金额, o.currency) : "—"}</span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {!批们.length ? <EmptyBlock title="还没有结算批次" /> : (
        <section aria-label="结算批次">
          <div className="bt-h"><span className="bt-title">结算批次 {批们.length}</span></div>
          <div className="bt-list">
            {批们.map((b) => (
              <button type="button" key={b.id} className={`bt-row bt-batch${开着 === b.id ? " is-on" : ""}${b.status === "已作废" ? " is-void" : ""}`} onClick={() => set开着(b.id)}>
                <span className="bt-one bt-grow">{[b.platform, b.batchNo].filter(Boolean).join(" · ")}</span>
                <span className="bt-num muted">{b.订单.length} 单</span>
                <span className="bt-num">应收 {金额或空(b.应收, b.currency)}</span>
                <span className="bt-num">已收 {金额或空(b.已收, b.currency)}</span>
                <span className="bt-state">{b.status === "待核" && b.待确认 ? "到账待确认" : b.status}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {建 && (() => {
        const 币 = 建.币;
        const 同币 = 建.单.filter((o) => o.currency === 币);
        const 选单 = 同币.filter((o) => 建.选.includes(o.projectId));
        // 按分加，免得小数尾巴
        const 合 = 选单.reduce((n, o) => n + Math.round(算多少(o) * 100), 0) / 100;
        const 币们 = [...new Set(建.单.map((o) => o.currency!))];
        const 改选 = (选: string[]) => set建({ ...建, 选 });
        return (
        <FillBox 标题="建批次" 键="建批" 确定="建批次" 忙={忙} on关={() => set建(null)}
          说明={<>
            {币们.length > 1 && <label className="bt-field"><span>币种</span><Select value={币} options={币们.map((x) => ({ value: x, label: x }))} onChange={(x) => set建({ ...建, 币: x, 选: [] })} /></label>}
            <div className="bt-line">
              <Checkbox checked={选单.length === 同币.length} indeterminate={选单.length > 0 && 选单.length < 同币.length} onChange={() => 改选(选单.length === 同币.length ? [] : 同币.map((o) => o.projectId))}>全选</Checkbox>
              <span className="bt-num">{选单.length} 单，合计 {金额或空(合, 币)}</span>
            </div>
            <Checkbox.Group className="bt-checks" value={建.选} onChange={(x) => 改选(x as string[])} options={同币.map((o) => ({ value: o.projectId, label: `${o.name} ${金额或空(算多少(o), 币)}` }))} />
          </>}
          // 这种币一直只跟一个平台结：直接带上，少打一次字
          初={{ p: 平台们.length === 1 ? 平台们[0] : "", no: "", n: "", 期: "", a: "" }}
          格们={(v) => [
            { 名: "p", 叫: "平台", 型: "搜", 选项: [...new Set(活批.map((b) => b.platform))].map((x) => ({ value: x, label: x })) },
            { 名: "no", 叫: "结算单号" },
            { 名: "n", 叫: "备注" },
            ...(v.p?.trim() && !活批.some((b) => b.platform === v.p.trim() && b.currency === 币 && b.期初 != null)
              ? [
                { 名: "期", 叫: "期初差额", 型: "选" as const, 选项: [{ value: "", label: "没有" }, { value: "少付了", label: "打开前平台少付了，以后会补" }, { value: "多付了", label: "打开前平台多付了，以后会扣" }] },
                ...(v.期 ? [{ 名: "a", 叫: `差多少（${币}）`, 型: "数" as const }] : []),
              ]
              : []),
          ]}
          提交={async (v) => {
            const r = await 办(() => 建批次Action({ platform: v.p, batchNo: v.no, currency: 币, projectIds: 选单.map((o) => o.projectId), note: v.n, 期初: v.期 === "少付了" || v.期 === "多付了" ? { 选: v.期, amount: 数(v.a) } : null }));
            // 建好直接打开这一批，接着登记到账
            if (r.ok) { set勾([]); if (r.id) set开着(r.id); }
            return r;
          }}
        />
        );
      })()}

      {当前 && <BatchDrawer key={当前.id} b={当前} 可加={能进.filter((o) => o.currency === 当前.currency)} 忙={忙} 跑={办} on关={() => set开着(null)} />}
    </div>
  );
}
