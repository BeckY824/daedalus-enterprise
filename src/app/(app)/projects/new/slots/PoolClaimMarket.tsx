"use client";
/**
 * T-1214 槽：公海市场领取；别人名下市场重复咨询。不弹框：渠道、触点、附件、沟通、联系人姓名取本表单，
 * 这里只补这条路自己的几样（对接人、分给谁、说明），摆在号码判定行下面（下面 = 那块位置）。
 * 公海：行里点「按规则分配」选中，保存键「分配并保存」一次交；重复咨询：行里那颗键一次交。
 * 能不能领、给不给看、写什么全在服务端（pool-actions 查重领取、repeat-inquiry-actions），这里只交参数
 */
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { createPortal } from "react-dom";
import { Button, Input, Select, Spin } from "antd";
import { InfoTip, WhyOff } from "@/components/SchemeC";
import { useSameCustomerCopy } from "@/components/useSameCustomerCopy";
import { useAutoAssignOff } from "@/lib/auto-assign-client";
import { 动作出错话 } from "@/lib/stale-deploy";
import {
  认带进来的, 领后传附件, 按规则分配提示, 指定分配提示,
  指定领取说明, 指定领取新建说明, 查重领取说明, 查重领取新建说明, 出口C说明,
} from "@/components/customer/dedupe-claim-shared";
import { 查重领取, 查重领取框数据, 查重领取复制上一条, type 查重领取框 } from "../../../customers/pool-actions"; import { type 查重领取沟通 } from "@/lib/enterprise/dedupe-claim-talk";
import { 出口C建线索, 出口C框数据, type 出口C框 } from "@/actions/repeat-inquiry-actions";
import type { 查号码结果 } from "@/actions/number-actions";
import type { 提交结果, 槽句柄 } from "../new-form-state";
import type { 记哪几样 } from "./market-unrecorded";
import { useBusiness } from "@/lib/business-client";

const 撞上的 = "hit";
const 新的人 = "new";
const 没名字 = "（没填姓名）";

export default function PoolClaimMarket({ ref, 查, 类型, 渠道, 触点, 附件们, 沟通, 联系人名, 下面, 忙, 报缺, 报复制, 办了, 算没记 }: {
  ref?: Ref<槽句柄>;
  查: Extract<查号码结果, { ok: true }>;
  类型: string;
  /** 本表单已填的渠道、触点、附件、首条沟通、联系人姓名 */
  渠道: string | null;
  触点: string | null;
  附件们: File[];
  沟通: 查重领取沟通;
  联系人名: string;
  下面: HTMLElement | null;
  /** 交着：表单的键转圈、号码格锁住 */
  忙: (v: boolean) => void;
  /** 「分配并保存」为什么还按不了；null = 能按 */
  报缺: (话: string | null) => void;
  /** 沟通内容和这位公海客户上一条一字不差（E-843） */
  报复制: (v: boolean) => void;
  /** 提交回调，带上这次记了哪几样 */
  办了: (r: 提交结果, 记: 记哪几样) => void;
  /** 表单里填了、这次不会记的格子名 */
  算没记: (记: 记哪几样) => string[];
}) {
  const 公海 = 查.状态 === "公海待捞" && !!查.市场可领;
  const 重复 = 查.状态 === "重复" && !!查.出口C;
  const 客户id = 查.撞?.id ?? null;
  const 关着 = useAutoAssignOff();
  const { customer: 叫法 } = useBusiness();
  const [选了, set选了] = useState(false);
  const [框, set框] = useState<查重领取框 | null>(null);
  const [C框, setC框] = useState<出口C框 | null>(null);
  const [带, set带] = useState<string>(新的人);
  const [职务, set职务] = useState("");
  const [给谁, set给谁] = useState<string | null>(null);
  const [交着, set交着] = useState(false);
  const [传着, set传着] = useState(false);
  /** 连点只认第一下：state 要等重绘，这里当场挡 */
  const 在交 = useRef(false);
  const 要框 = 公海 && 选了;
  useEffect(() => {
    if (!要框) return;
    let 在 = true;
    查重领取框数据(类型, 查.值, null)
      .then((r) => {
        if (!在) return;
        set框(r);
        if (r.ok && r.默认对接人 && r.联系人们.some((c) => c.id === r.默认对接人)) set带(r.默认对接人);
      })
      .catch((e) => 在 && set框({ ok: false, error: 动作出错话(e, "没打开，请稍后再试") }));
    return () => { 在 = false; set框(null); set带(新的人); set给谁(null); };
  }, [要框, 类型, 查.值]);
  useEffect(() => {
    if (!重复) return;
    let 在 = true;
    出口C框数据(类型, 查.值)
      .then((r) => {
        if (!在) return;
        setC框(r);
        if (r.ok && r.有撞上的联系人) set带(撞上的);
      })
      .catch((e) => 在 && setC框({ ok: false, error: 动作出错话(e, "没打开，请稍后再试") }));
    return () => { 在 = false; };
  }, [重复, 类型, 查.值]);

  const 指定态 = 框?.ok ? !!框.指定 : 关着;
  const 指定 = 框?.ok ? 框.指定 : undefined;
  const 新建 = !!框?.ok && 框.新建线索项目;
  const 选新的人 = 带 === 新的人;
  // 框还没取回来时按现行口径（新建线索项目）算
  const 记新项目 = 重复 || !框?.ok || 框.新建线索项目;
  const 记: 记哪几样 = { 渠道: 记新项目, 对接人名: 记新项目 && 选新的人, 附件: 公海 };
  const 没记 = 公海 || 重复 ? 算没记(记) : [];
  const 复制 = useSameCustomerCopy((_k, 内容) => 查重领取复制上一条(类型, 查.值, 内容, null), `${类型}:${查.值}`, 沟通.content, 要框 && !!框?.ok);
  useEffect(() => { 报复制(复制); return () => 报复制(false); }, [复制, 报复制]);

  const 领渠道 = 框?.ok ? 认带进来的({ id: 渠道 }, 框.渠道们) : null;
  const 领缺 = !公海 ? null
    : !选了 ? `先点上面的「${指定态 ? "领取并指定分配" : "按规则分配"}」`
    : !框 ? "还在取渠道和联系人"
    : !框.ok ? 框.error
    : 指定 && !指定.选项.some((o) => !o.disabled) ? 指定.说明
    : 指定 && !给谁 ? "请选分给哪位销售"
    : 新建 && !领渠道 ? "请选这次的渠道"
    : 新建 && 选新的人 && !联系人名.trim() ? "请填写新对接人的名字"
    : !沟通.content.trim() ? "请填写沟通内容：领取时必须写一条沟通记录" : null;
  useEffect(() => { 报缺(领缺); return () => 报缺(null); }, [领缺, 报缺]);

  const C渠道 = C框?.ok ? 认带进来的({ id: 渠道 }, C框.渠道们) : null;
  const C缺 = !C框 ? "还在取渠道"
    : !C框.ok ? C框.error
    : !C渠道 ? "请选这次的渠道"
    : 选新的人 && !联系人名.trim() ? "请填写新对接人的名字"
    : !沟通.content.trim() ? "请填写这次的沟通内容" : null;
  const 负责人 = C框?.ok ? C框.负责人名 : 查.出口C?.负责人名 ?? "";
  // 以服务端取框时重判的为准（键摆出来之后负责人可能刚被暂停 / 恢复）
  const 交销售 = C框?.ok ? C框.交销售 : !!查.出口C?.交销售;
  // 红字、灰字只说这颗键；点撞号卡「是」带什么写在卡上
  const C键字 = C框?.ok && C框.沉睡预告 ? "提交并重新分配" : C框?.ok && C框.没人接 ? "提交并通知" : 交销售 ? "请上级指定销售" : `在${负责人}名下新建线索`;

  async function 交(做: () => Promise<提交结果>, 兜底: string) {
    if (在交.current) return;
    在交.current = true;
    set交着(true);
    忙(true);
    办了({ 办: "没成", 话: "" }, 记);
    try {
      办了(await 做(), 记);
    } catch (e) {
      办了({ 办: "没成", 话: 动作出错话(e, 兜底) }, 记);
    } finally {
      在交.current = false;
      set交着(false);
      set传着(false);
      忙(false);
    }
  }
  const 领 = () => 交(async () => {
    const 对接人 = 选新的人 ? { 原id: null, 名字: 联系人名, 职务: 职务 || null } : { 原id: 带 };
    const r = await 查重领取(类型, 查.值, 沟通, 客户id, 新建 ? { 渠道: 领渠道, 对接人 } : undefined, 附件们.length ? true : undefined, ...(指定 ? [给谁] : []));
    if (!r.ok) return { 办: "没成", 话: r.error };
    // 记成进程的没有沟通可挂，提示里已说附件没保存
    if (!附件们.length || "记成进程" in r) return { 办: "完了", 话: r.提示 };
    set传着(true);
    // 领已经成了：传附件出什么错都不能当成没领
    const 没传上 = await 领后传附件(附件们, r.首条附件票, r.接手人).catch(() => `领好了，截图 / 录音没传上，请让负责人 ${r.接手人} 在这条沟通上补传`);
    return { 办: "完了", 话: 没传上 ? `${r.提示}；${没传上}` : `${r.提示}；${附件们.length} 个截图 / 录音已挂上` };
  }, "没领成，请稍后再试");
  const 建 = () => 交(async () => {
    const r = await 出口C建线索(类型, 查.值, 沟通, { 渠道: C渠道, 对接人: 选新的人 ? { 名字: 联系人名, 职务: 职务 || null } : { 撞上的: true }, 负责人名: 负责人 });
    // 没建（没人接、通知已发）也算交上去了
    return r.ok ? { 办: "完了", 话: r.提示 } : { 办: "没成", 话: r.error };
  }, "没建成，请稍后再试");
  useImperativeHandle(ref, () => ({ 提交: () => (公海 && !领缺 ? 领() : undefined) }));

  const 新人职务 = 选新的人 && (
    <div className="cr-field">
      <span>新对接人职务</span>
      <Input aria-label="对接人职务" placeholder="选填" value={职务} maxLength={100} disabled={交着} onChange={(e) => set职务(e.target.value)} />
    </div>
  );
  const 对接人格 = (选项: { value: string; label: string }[]) => (
    <div className="cr-field">
      <span><span className="dc-claim-req">* </span>对接人</span>
      <Select aria-label="对接人" className="dc-claim-full" value={带} disabled={交着} options={[...选项, { value: 新的人, label: "新的人" }]} onChange={(v: string) => { set带(v); set职务(""); }} />
    </div>
  );

  return (
    <>
      {公海 && (
        <>
          <Button size="small" className="cr-choice" data-testid="dedupe-claim" aria-pressed={选了} disabled={交着} onClick={() => set选了(!选了)}>
            {指定态 ? "领取并指定分配" : "按规则分配"}
          </Button>
        </>
      )}
      {重复 && (
        <WhyOff why={C缺} placement="topRight">
          <Button size="small" data-testid="repeat-inquiry" disabled={!!C缺} loading={交着} onClick={() => void 建()}>
            {C键字}
          </Button>
        </WhyOff>
      )}
      {下面 && (公海 || 重复) && createPortal(
        <div className="dc-claim-body" data-testid="market-recorded">
          {公海 && <span data-testid="dedupe-claim-tip">{指定态 ? 指定分配提示 : 按规则分配提示}</span>}
          <span className="muted">{重复 ? `点「${C键字}」` : "这次"}只记渠道、对接人、这条沟通；项目、下一步等其余格子不写入
            {要框 && 框?.ok && <InfoTip text={指定 ? (新建 ? 指定领取新建说明 : 指定领取说明) : 新建 ? 查重领取新建说明 : 查重领取说明} />}
            {重复 && !(C框?.ok && C框.沉睡预告) && <InfoTip testid="repeat-inquiry-explain" text={出口C说明(负责人, 交销售)} />}
          </span>
          {没记.length > 0 && <span className="cu-said cu-said-err" data-testid="market-unrecorded">{重复 ? `点「${C键字}」不会带上已填的 ${没记.join("、")}` : `已填的 ${没记.join("、")} 不会记到这位${叫法}上`}</span>}
        </div>, 下面)}
      {下面 && 要框 && createPortal(
        <div className="dc-claim-body" data-testid="dedupe-claim-form">
          {!框 && <Spin size="small" />}
          {框 && !框.ok && <span role="alert" className="cu-said cu-said-err">{框.error}</span>}
          {框?.ok && (
            <>
              {新建 && 触点 && <span className="cu-said cu-said-err" data-testid="dedupe-claim-touchpoint">这次是渠道触点（{触点}）来的：项目上记不了触点，先找销售管理分配，别在这里领</span>}
              <div className="dc-claim-grid">
                {指定 && (
                  <div className="cr-field dc-claim-wide">
                    <span><span className="dc-claim-req">* </span>分给谁</span>
                    <Select aria-label="分给谁" className="dc-claim-full" showSearch optionFilterProp="label" placeholder="选一位销售" value={给谁 ?? undefined} options={指定.选项} disabled={交着} onChange={(v: string) => set给谁(v)} />
                    <span className="muted" data-testid="dedupe-claim-designate-hint">{指定.说明}</span>
                  </div>
                )}
                {新建 && (
                  <>
                    {对接人格(框.联系人们.map((c) => ({ value: c.id, label: c.position ? `${c.name || 没名字}（${c.position}）` : c.name || 没名字 })))}
                    {新人职务}
                    <span className="muted dc-claim-wide" data-testid="dedupe-claim-contact-hint">
                      {选新的人 ? "会用下面填的联系人姓名，在这位客户下新建一位联系人（不设主联系人），只挂在新建的线索项目上" : "挂客户原有的这位联系人，对方原来的名字、职务、号码都不改"}
                    </span>
                  </>
                )}
              </div>
              {传着 && <span role="status" className="cu-said">领好了，正在传 {附件们.length} 个截图 / 录音…</span>}
            </>
          )}
        </div>, 下面)}
      {下面 && 重复 && createPortal(
        <div className="dc-claim-body" data-testid="repeat-inquiry-form">
          {交销售 && <div className="dc-claim-who">客户负责人：{负责人}（接不了，由上级指定）</div>}
          {触点 && <span className="cu-said cu-said-err" data-testid="repeat-inquiry-touchpoint">这次是渠道触点（{触点}）来的：项目上记不了触点，先找销售管理，别在这里建</span>}
          {!C框 && <Spin size="small" />}
          {C框 && !C框.ok && <span role="alert" className="cu-said cu-said-err">{C框.error}</span>}
          {C框?.ok && C框.没人接 && <span role="alert" className="cu-said cu-said-err" data-testid="repeat-inquiry-no-taker">{C框.没人接}</span>}
          {C框?.ok && C框.沉睡预告 && <span role="status" className="cu-said" data-testid="repeat-inquiry-sleep-notice">{C框.沉睡预告}</span>}
          {C框?.ok && (
            <>
              <div className="dc-claim-grid">
                {对接人格(C框.有撞上的联系人 ? [{ value: 撞上的, label: "号码对应的联系人" }] : [])}
                {新人职务}
                <span className="muted dc-claim-wide" data-testid="repeat-inquiry-contact-hint">
                  {选新的人 ? "会用下面填的联系人姓名，在这位客户下新建一位联系人（不设主联系人），只挂在新建的线索上" : "挂这个号码对应的那位联系人，对方原来的信息都不改"}
                </span>
              </div>
              {C框.没人接 && <span className="muted" data-testid="repeat-inquiry-content-hint">这段会给直属上级 / 系统管理员看，别写客户名和联系方式</span>}
              {附件们.length > 0 && <span className="cu-said cu-said-err" data-testid="repeat-inquiry-no-attach">截图 / 附件这条路带不上，建好后到项目里补传</span>}
            </>
          )}
        </div>, 下面)}
    </>
  );
}
