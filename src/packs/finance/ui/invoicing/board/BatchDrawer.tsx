"use client";
/** 平台批次的一批（T-1056）：订单、优惠、开票、到账和这一批能办的步骤。钱都是服务端算好的数，这里不加减；谁能办由服务端判，拒了原样显示 */
import { useViewAs } from "@/components/ViewAsContext";
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { AutoComplete, Button, Checkbox, Dropdown, Input, Modal, Select } from "antd";
import SideDrawer from "@/components/kit/SideDrawer";
import { 金额, 金额或空 } from "@/lib/currency";
import { beijingDay } from "@/lib/business-clock";
import { useFormDraft } from "@/components/FormDraft";
import { 清草稿, 草稿全名, 读一份 } from "@/lib/form-draft";
import { useMe } from "@/lib/me-client";
import { LinkPending } from "@/components/NavProgress";
import AttachmentsPanel from "@/components/AttachmentsPanel";
import type { 读平台总账Action } from "@/packs/finance/ui/projects/id/finance/platform-actions";
import * as 动 from "@/packs/finance/ui/projects/id/finance/platform-actions";

export type 总账 = NonNullable<Awaited<ReturnType<typeof 读平台总账Action>>>;
export type 批 = 总账["批次"][number];
export type 回 = { ok: boolean; error?: string; id?: string };
/** 一次只办一条，办完（成没成都）重读 */
export type 跑 = (fn: () => Promise<回>) => Promise<回>;

/* ───────── 填写框 ───────── */

type 值 = Record<string, string>;
export type 格 = { 名: string; 叫: string; 型?: "数" | "日" | "长" | "选" | "搜"; 选项?: { value: string; label: string }[] };

/** 写原因、填金额、确认一下都走它：拒了的话显示在框里、填过的不清，草稿存在本机 */
export function FillBox({ 标题, 键, 初, 格们 = () => [], 说明, 确定 = "确定", 危险, 忙, 提交, on关, 另, 再问 }: {
  标题: string; 键: string; 初?: 值; 格们?: (v: 值) => 格[]; 说明?: ReactNode; 确定?: string; 危险?: boolean; 忙: boolean;
  提交: (v: 值) => Promise<回>; on关: () => void; 另?: ReactNode;
  /** 回了话的值要点两次「确定」才交 */
  再问?: (v: 值) => string | null;
}) {
  const [v, set] = useState<值>(初 ?? {});
  const [错, set错] = useState<string | null>(null);
  const 稿 = useFormDraft({ 键: `平台批次:${键}`, 值: v, 带回: (x) => set((旧) => ({ ...旧, ...(x as 值) })) });
  const [问, set问] = useState<string | null>(null);
  const 改 = (名: string, x: string) => { set((旧) => ({ ...旧, [名]: x })); set错(null); set问(null); };
  const 办 = async () => {
    const 要问 = 再问?.(v);
    if (要问 && !问) { set错(null); set问(要问); return; }
    const r = await 提交(v);
    if (!r.ok) { set错(r.error ?? "没办成"); return; }
    稿.存好了(); on关();
  };
  return (
    <Modal open title={标题} okText={确定} cancelText="取消" okButtonProps={{ danger: 危险 }} confirmLoading={忙} onOk={办} onCancel={() => { 稿.丢掉(); on关(); }} destroyOnHidden>
      <form className="bt-form" onSubmit={(e) => { e.preventDefault(); if (!忙) void 办(); }}>
        {稿.提示}
        {说明}
        {格们(v).map((g) => (
          <label key={g.名} className="bt-field">
            <span>{g.叫}</span>
            {g.型 === "长" ? <Input.TextArea rows={3} value={v[g.名] ?? ""} onChange={(e) => 改(g.名, e.target.value)} />
              : g.型 === "选" ? <Select value={v[g.名] ?? ""} options={g.选项} onChange={(x) => 改(g.名, x)} />
              : g.型 === "搜" ? <AutoComplete value={v[g.名] ?? ""} options={g.选项} onChange={(x) => 改(g.名, String(x ?? ""))} />
              : <Input type={g.型 === "日" ? "date" : "text"} inputMode={g.型 === "数" ? "decimal" : undefined} value={v[g.名] ?? ""} onChange={(e) => 改(g.名, e.target.value)} />}
          </label>
        ))}
        {问 && <div role="status">{问}</div>}
        {错 && <div className="bt-err" role="alert">{错}</div>}
        {另}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

/** 框里的数：空和认不出的给 NaN，让服务端说话，不悄悄当 0 */
export const 数 = (s: string | undefined) => (s?.trim() ? Number(s.replace(/[,，\s]/g, "")) : NaN);

/* ───────── 抽屉 ───────── */

type 框 =
  | { 类: "结清" | "作废批" | "加单" }
  // 打开框时看到的开票数定住
  | { 类: "开票"; 看到: number | null }
  // 打开框时看到的优惠和备注定住：提交时带上，别人改过就被服务端拒
  | { 类: "优惠"; 额: number; 备注: string }
  // 笔数在打开框时定住，不跟着刷新变；旧稿 = 笔数变之前填过、没交成的
  | { 类: "到账"; 笔数: number; 默认: number; 旧稿: boolean }
  | { 类: "作废到账"; 账: 批["到账"][number] }
  | { 类: "留下" | "清留下"; 单: 批["订单"][number] };

export default function BatchDrawer({ b, 可加, 忙, 跑, on关 }: { b: 批; 可加: 总账["没进批次"]; 忙: boolean; 跑: 跑; on关: () => void }) {
  const [框, set框] = useState<框 | null>(null);
  const [错, set错] = useState<{ 处: string; 话: string } | null>(null);
  const [选, set选] = useState<string[]>([]);
  const 钱 = (n: number | null) => 金额或空(n, b.currency);
  const 开 = (x: 框) => { set错(null); set框(x); };
  const 我 = useMe();
  const 看 = useViewAs();
  // 草稿键带笔数：多过一笔，那份草稿里的钱可能已经登上了，删掉不带回
  const 到账键 = (笔数: number) => `到账:${b.id}:${笔数}`;
  const 开到账 = () => {
    let 旧稿 = false;
    for (let k = 0; k < b.到账.length; k++) {
      const 全名 = 草稿全名(我?.id, `平台批次:${到账键(k)}`);
      if (读一份(全名)) { 旧稿 = true; 清草稿(全名); }
    }
    开({ 类: "到账", 笔数: b.到账.length, 默认: b.还没登记的, 旧稿 });
  };
  const 留下键 = (o: 批["订单"][number]) => `留下:${o.projectId}:${o.留下}`;
  const 直接 = async (处: string, fn: () => Promise<回>) => {
    set错(null);
    const r = await 跑(fn);
    if (!r.ok) set错({ 处, 话: r.error ?? "没办成" });
  };
  const 错话 = (处: string) => 错?.处 === 处 && <div className="bt-err" role="alert">{错.话}</div>;
  const 废 = b.status === "已作废", 收 = 废 || 看, 待核 = !看 && b.status === "待核";
  const 有确认到账 = b.到账.some((r) => r.已确认 && !r.已作废);
  const 概 = [["应收", 钱(b.应收)], ["已收", 钱(b.已收)], ["待确认", b.待确认 ? 钱(b.待确认) : "—"], ["待结算", 钱(b.待结算)], ["多到待结转", b.多到待结转 ? 钱(b.多到待结转) : "—"], ["差额", 钱(b.差额)], ["累计结转", 钱(b.累计)], ...(b.期初 != null ? [[b.期初 > 0 ? "期初平台少付" : "期初平台多付", 钱(Math.abs(b.期初))]] : [])];
  const 框头 = { 忙, on关: () => set框(null) };
  // 两个数都是服务端算好的；结清后这个差额进同平台下一批
  const 结差 = b.待结算 ? `还差 ${钱(b.待结算)}，转到同平台下一批` : b.多到待结转 ? `多到 ${钱(b.多到待结转)}，转到同平台下一批` : "正好结平";

  // 只提醒不拦；已取消单的退货不进应收，不算
  const 未确认 = [b.优惠 && !b.优惠已确认 ? "1 笔优惠" : "", ((n) => (n ? `${n} 笔退货` : ""))(b.订单.filter((o) => !o.已取消 && o.退货 != null && !o.退货已确认).length)].filter(Boolean).join("、");

  return (
    <SideDrawer open 宽={560} onClose={on关} title={<span className="bt-one">{[b.platform, b.batchNo, b.currency, b.status].filter(Boolean).join(" · ")}</span>}>
      <div className="bt-drawer" data-testid="batch-drawer">
        <section className="wmod kit-mod">
        <dl className="bt-nums">{概.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        {b.note && <div className="bt-one muted">{b.note}</div>}
        {废 && b.voidReason && <div className="bt-one muted">作废原因：{b.voidReason}</div>}
        </section>

        <section className="wmod kit-mod">
          <div className="bt-h"><h3>订单 {b.订单.length}</h3>{待核 && <Button size="small" onClick={() => { set选([]); 开({ 类: "加单" }); }}>加订单</Button>}</div>
          {b.订单.map((o) => (
            <div key={o.projectId} className="bt-line">
              <Link className="bt-one bt-grow" href={`/projects/${o.projectId}`}>{o.name}{o.已删 ? "（已删）" : ""}<LinkPending /></Link>
              <span className="bt-num">{钱(o.订单金额)}</span>
              {o.已取消 && <span className="bt-num muted">{o.留下 == null ? "已取消，没约定留下金额" : o.留下 === 0 ? "已取消，约定一分不留" : `已取消，留下 ${钱(o.留下)}`}</span>}
              <span className="bt-num muted">{o.退货 != null ? `退 ${钱(o.退货)}${o.退货已确认 ? "" : " 待确认"}` : ""}</span>
              {!收 && o.退货 != null && !o.退货已确认 && <Button size="small" disabled={忙} onClick={() => 直接("订单", () => 动.确认退货Action(b.id, o.projectId, o.退货!))}>确认退货</Button>}
              {!看 && o.能改留下 && (
                <Dropdown trigger={["click"]} menu={{ items: [{ key: "keep", label: "改取消后留下金额" }], onClick: () => 开({ 类: "留下", 单: o }) }}>
                  <Button size="small" type="text" aria-label="更多">…</Button>
                </Dropdown>
              )}
            </div>
          ))}
          {错话("订单")}
        </section>

        <section className="wmod kit-mod">
          <div className="bt-line bt-say">
            <span className="bt-grow bt-one">开票 <span className="bt-keep">{钱(b.开票)}</span>{b.开票差 ? <>（和订单差 <span className="bt-keep">{钱(b.开票差)}</span>）</> : ""}</span>
            {!收 && <Button size="small" onClick={() => 开({ 类: "开票", 看到: b.开票 })}>记开票金额</Button>}
          </div>
          <div className="bt-line bt-say">
            <span className="bt-grow bt-one">优惠 {b.优惠 ? <><span className="bt-keep">{钱(b.优惠)}</span>{b.优惠已确认 ? "" : " 待确认"}</> : "—"}{b.优惠备注 ? <span className="muted"> · {b.优惠备注}</span> : null}</span>
            {!收 && !!b.优惠 && !b.优惠已确认 && <Button size="small" disabled={忙} onClick={() => 直接("优惠", () => 动.确认优惠Action(b.id, b.优惠))}>确认优惠</Button>}
            {!收 && <Button size="small" onClick={() => 开({ 类: "优惠", 额: b.优惠, 备注: b.优惠备注 ?? "" })}>记优惠</Button>}
          </div>
          {错话("优惠")}
        </section>

        <section className="wmod kit-mod">
          <div className="bt-h"><h3>到账</h3>{待核 && <Button size="small" type={有确认到账 ? "default" : "primary"} onClick={开到账}>登记到账</Button>}</div>
          {!b.到账.length && <div className="muted">—</div>}
          {b.到账.map((r) => (
            <div key={r.id} className={`bt-receipt${r.已作废 ? " is-void" : ""}`}>
              <div className="bt-line">
                <span className="bt-num">{r.paidAt}</span>
                <span className="bt-num">{金额(r.amount, r.currency)}</span>
                <span className="bt-grow bt-one muted">{[r.receiptNo, r.note, r.已作废 ? `已作废：${r.voidReason ?? ""}` : r.已确认 ? "已确认" : "待确认"].filter(Boolean).join(" · ")}</span>
                {!收 && !r.已作废 && <span className="bt-acts">
                  {!r.已确认 && 待核 && <Button size="small" type="primary" disabled={忙} onClick={() => 直接("到账", () => 动.确认到账Action(r.id))}>确认到账</Button>}
                  <Button size="small" type="link" danger onClick={() => 开({ 类: "作废到账", 账: r })}>作废</Button>
                </span>}
              </div>
              <AttachmentsPanel 归属={{ settleReceiptId: r.id }} 紧凑 只读={收 || r.已作废} 能删={r.能删凭证} 不删={!r.能删凭证} />
            </div>
          ))}
          {错话("到账")}
        </section>

        <section className="wmod kit-mod" aria-label="附件">
          <div className="bt-h"><h3>附件</h3></div>
          <AttachmentsPanel 归属={{ settleId: b.id }} 紧凑 只读={收} 能删={!收} />
        </section>

        {!收 && (
          <div className="bt-foot kit-foot">
            {b.能作废 && <Button danger onClick={() => 开({ 类: "作废批" })}>作废批次</Button>}
            {待核 && 有确认到账 && <Button type="primary" onClick={() => 开({ 类: "结清" })}>按实际到账结清</Button>}
          </div>
        )}
      </div>

      {框?.类 === "开票" && <FillBox {...框头} 标题="记开票金额" 键={`开票:${b.id}:${框.看到}`} 初={{ a: 框.看到 == null ? "" : String(框.看到) }} 格们={() => [{ 名: "a", 叫: `开票金额（${b.currency}，还没开就空着）`, 型: "数" }]}
        提交={(v) => 跑(() => 动.填开票Action(b.id, v.a?.trim() ? 数(v.a) : null, 框.看到))} />}
      {/* 草稿键带看到的数和备注：库里换过了就不带旧草稿 */}
      {框?.类 === "优惠" && <FillBox {...框头} 标题="记优惠" 键={`优惠:${b.id}:${框.额}:${框.备注}`} 初={{ a: 框.额 ? String(框.额) : "", n: 框.备注 }} 格们={() => [{ 名: "a", 叫: `优惠金额（${b.currency}，没有填 0）`, 型: "数" }, { 名: "n", 叫: "备注" }]}
        提交={async (v) => {
          // 只传动过的那格
          const 额动 = (v.a ?? "").trim() !== (框.额 ? String(框.额) : "") && 数(v.a) !== 框.额, 注动 = (v.n ?? "").trim() !== 框.备注.trim();
          if (!额动 && !注动) return { ok: true };
          return 跑(() => 动.填优惠Action(b.id, { ...(额动 ? { amount: 数(v.a), 看到优惠: 框.额 } : {}), ...(注动 ? { note: v.n ?? "", 看到备注: 框.备注 } : {}) }));
        }} />}
      {框?.类 === "到账" && <FillBox {...框头} 标题="登记到账" 键={到账键(框.笔数)} 确定="登记" 说明={框.旧稿 ? <div role="status">刚才可能已经登上，先看下面的记录</div> : null} 初={{ a: 框.默认 > 0 ? String(框.默认) : "", d: beijingDay(new Date()), no: "", n: "" }}
        格们={() => [{ 名: "a", 叫: `到账金额（${b.currency}）`, 型: "数" }, { 名: "d", 叫: "到账日期", 型: "日" }, { 名: "no", 叫: "回单流水号" }, { 名: "n", 叫: "备注" }]}
        提交={(v) => 跑(() => 动.登记到账Action(b.id, { amount: 数(v.a), currency: b.currency, paidAt: v.d ?? "", receiptNo: v.no, note: v.n, 看到笔数: 框.笔数 }))} />}
      {框?.类 === "结清" && <FillBox {...框头} 标题="按实际到账结清" 键={`结清:${b.id}`} 确定="结清"
        说明={<><div>订单 {b.订单.length} 个，应收 {钱(b.应收)}，已收 {钱(b.已收)}，{结差}。</div>{未确认 && <div role="status">还有 {未确认}没确认，结清后再确认会改应收</div>}</>}
        提交={() => 跑(() => 动.结清批次Action(b.id, { 单数: b.订单.length, 应收: b.应收, 已收: b.已收 }))} />}
      {框?.类 === "作废批" && <FillBox {...框头} 标题="作废批次" 键={`作废批:${b.id}`} 确定="作废" 危险
        说明={<div>订单 {b.订单.length} 个，应收 {钱(b.应收)}，开票 {钱(b.开票)}。</div>}
        格们={() => [{ 名: "r", 叫: "为什么作废", 型: "长" }]} 提交={(v) => 跑(() => 动.作废批次Action(b.id, v.r ?? ""))} />}
      {框?.类 === "作废到账" && <FillBox {...框头} 标题="作废到账" 键={`作废到账:${框.账.id}`} 确定="作废" 危险
        说明={<div>{框.账.paidAt} 到账 {金额(框.账.amount, 框.账.currency)}</div>}
        格们={() => [{ 名: "r", 叫: "为什么作废", 型: "长" }]} 提交={(v) => 跑(() => 动.作废到账Action(框.账.id, v.r ?? ""))} />}
      {框?.类 === "留下" && <FillBox {...框头} 标题="改取消后留下金额" 键={留下键(框.单)} 初={{ a: 框.单.留下 != null ? String(框.单.留下) : "" }}
        说明={<div className="bt-one">{框.单.name}，订单金额 {钱(框.单.订单金额)}，现在{框.单.留下 == null ? "没约定留下金额" : 框.单.留下 === 0 ? "约定一分不留" : `留下 ${钱(框.单.留下)}`}</div>}
        格们={() => [{ 名: "a", 叫: `留下金额（${b.currency}）`, 型: "数" }]}
        再问={(v) => (数(v.a) === 0 ? "这单一分不留，再点一次「确定」" : null)}
        另={框.单.留下 != null ? <Button htmlType="button" type="link" danger className="bt-clear" onClick={() => 开({ 类: "清留下", 单: 框.单 })}>清掉</Button> : null}
        // 空着不当「清掉」：清成没有要点上面那颗再确认
        提交={async (v) => (v.a?.trim() ? 跑(() => 动.改平台单留下金额Action(框.单.projectId, { keep: 数(v.a), ...(数(v.a) === 0 ? { 清掉: true } : {}), currency: b.currency, 看到留下: 框.单.留下 })) : { ok: false, error: 框.单.留下 != null ? "填一下留下多少；要清成没有点「清掉」" : "填一下留下多少" })} />}
      {框?.类 === "清留下" && <FillBox {...框头} 标题="清掉留下金额" 键={`清留下:${框.单.projectId}`} 确定="清掉" 危险
        说明={<div>{框.单.name} 现在留下 {钱(框.单.留下)}，清掉后这一单不再收钱。</div>}
        提交={async () => {
          const r = await 跑(() => 动.改平台单留下金额Action(框.单.projectId, { keep: null, 清掉: true, currency: b.currency, 看到留下: 框.单.留下 }));
          // 改留下框里填到一半的那份草稿一起清
          if (r.ok) 清草稿(草稿全名(我?.id, `平台批次:${留下键(框.单)}`));
          return r;
        }} />}
      {框?.类 === "加单" && <FillBox {...框头} 标题="加订单" 键={`加单:${b.id}`} 确定="加进这一批"
        说明={可加.length ? <Checkbox.Group className="bt-checks" value={选} onChange={(x) => set选(x as string[])} options={可加.map((o) => ({ value: o.projectId, label: `${o.name} ${金额或空(o.订单金额, o.currency ?? b.currency)}` }))} /> : <div className="muted">没有可加的 {b.currency} 订单</div>}
        提交={() => 跑(() => 动.加订单Action(b.id, 选))} />}
    </SideDrawer>
  );
}
