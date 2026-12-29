"use client";

/** 记沟通的「没联系上」（T-1372）：客户页、项目页两个记沟通框共用。摆不摆由服务端给（项目沟通须知.没联系上），这里不猜 */
import { useEffect, useState } from "react";
import { Checkbox, Segmented } from "antd";
import DatePicker from "@/components/BusinessDatePicker";
import { useViewAs } from "@/components/ViewAsContext";
import { businessDayjs } from "@/lib/business-clock";
import type { 没联系上须知 } from "@/lib/enterprise/no-reach-core";
import { 请选接通话 } from "@/lib/enterprise/tri-state-attach-type";

const 默认下一步 = "再联系客户";
/** 在本块里就地写出来的拒绝（页面的保存键上不再浮同一句） */
const 是时间错 = (话: string | null | undefined) => 话 === 请选接通话 || /^(请填再联系的时间|再联系的时间)/.test(话 ?? "");
type 时刻 = ReturnType<typeof businessDayjs>;

export function useNoReach(x: {
  /** 换项目 = 重新勾 */
  键: string | undefined;
  须知?: 没联系上须知 | null;
  /** 页面手上没有须知时（项目页）开框问一次 */
  问?: (() => Promise<unknown>) | null;
  /** 保存被要求二选一、手上却没有须知时再读一次（页面自己读须知的给；走 问 的不用给） */
  重读?: () => void;
  有凭据: boolean;
  /** 带着「通话记录」又没录音：要选接通了 / 没接通 */
  有通话记录: boolean;
  /** 下一步计划那一格：空着就先写上「再联系客户」，取消勾选时没改过就收掉。没有这一格不给 */
  下一步?: { 读: () => string; 写: (v: string) => void };
}) {
  const [问到, set问到] = useState<没联系上须知 | null>(null);
  const [态, set态] = useState<{ 键: string; 时间: 时刻 | null } | null>(null);
  const [错, set错] = useState<string | null>(null);
  const [接通键, set接通键] = useState<string | null>(null);
  const [重问, set重问] = useState(0);
  const { 键, 问 } = x;
  const 要问 = !!问;
  useEffect(() => {
    if (!要问 || !问) return;
    let 废 = false;
    void Promise.resolve(问()).then((r) => { if (!废) set问到((r as { 没联系上?: 没联系上须知 } | null)?.没联系上 ?? null); }).catch(() => {});
    return () => { 废 = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 问 每次渲染是新函数，按项目问一次
  }, [键, 要问, 重问]);
  const 须知 = x.须知 ?? (要问 ? 问到 : null);
  const 勾 = !!须知 && !!态 && 态.键 === 键;
  const 时间 = 勾 ? 态!.时间 : null;
  const 接通 = !勾 && !!须知 && !!键 && 接通键 === 键;
  return {
    须知, 勾, 时间, 错, 有凭据: x.有凭据, 有通话记录: x.有通话记录, 接通,
    /** 二选一：「没接通」就是勾上「没联系上」 */
    选(通了: boolean) {
      this.切(!通了);
      set接通键(通了 ? 键 ?? null : null);
    },
    切(开: boolean) {
      set错(null);
      set接通键(null);
      set态(开 && 须知 && 键 ? { 键, 时间: businessDayjs(须知.默认) } : null);
      const 下 = x.下一步;
      if (下 && 开 && !下.读().trim()) 下.写(默认下一步);
      else if (下 && !开 && 下.读() === 默认下一步) 下.写("");
    },
    改时间(t: 时刻 | null) { set错(null); if (键) set态({ 键, 时间: t }); },
    /** 交给保存动作的字段；没勾、没选 = 什么都不带 */
    入参: (): { 没联系上?: boolean; 再联系时间?: string; 已接通?: boolean } => (勾 ? { 没联系上: true, 再联系时间: 时间?.toISOString() ?? "" } : 接通 && x.有通话记录 ? { 已接通: true } : {}),
    是时间错,
    /** 时间那类拒绝写在时间格下面、没选接通那句写在二选一下面，回 true */
    收错(话: string | null | undefined) {
      // 开框时须知没读到：补读，二选一摆出来；这一次拒绝仍浮在保存键上
      if (话 === 请选接通话 && !须知) { set错(话); set重问((n) => n + 1); x.重读?.(); return false; }
      const 是 = 话 === 请选接通话 ? !!须知 : 勾 && 是时间错(话); set错(是 ? 话! : null); return 是; },
    /** 存上以后要说的那句；附件没传上不许说「先不转走」（现有的附件提示去说） */
    回执(r: unknown, 传上了: boolean): string | null {
      if (!勾) return null;
      const 没顺延 = (r as { 没顺延?: string }).没顺延;
      return 没顺延 ?? (传上了 && 时间 ? `先不转走，到 ${时间.format("MM-DD HH:mm")}` : null);
    },
    清() { set态(null); set错(null); set接通键(null); },
  };
}

export function NoReachField({ 顺 }: { 顺: ReturnType<typeof useNoReach> }) {
  const 视图中 = useViewAs();
  const { 须知, 勾, 时间, 错 } = 顺;
  if (!须知) return null;
  const 用满 = 须知.已用 >= 须知.上限;
  const 最晚 = businessDayjs(须知.最晚);
  return (
    <div data-testid="no-reach">
      {顺.有通话记录 && (
        <div className="nr-row">
          <span>这通电话</span>
          {/* 没选时给 null：不替人选第一项 */}
          <Segmented className="nr-seg" aria-label="这通电话" disabled={视图中 || undefined} value={(勾 ? "没接通" : 顺.接通 ? "接通了" : null) as string} options={["接通了", "没接通"]} onChange={(v) => 顺.选(v === "接通了")} />
          {错 === 请选接通话 && <div className="csq-err nr-fill" role="alert">{错}</div>}
        </div>
      )}
      <Checkbox checked={勾} disabled={视图中 || undefined} onChange={(e) => 顺.切(e.target.checked)} className="nr-check">
        没联系上
      </Checkbox>
      {用满 && <span className="fm-help">已经顺延 {须知.已用} 次，再记也不顺延</span>}
      {勾 && (
        <div className="nr-grid">
          <div>再联系时间</div>
          <DatePicker
            aria-label="再联系时间"
            showTime={{ format: "HH:mm" }}
            format={["YYYY-MM-DD HH:mm", "MM-DD HH:mm"]}
            status={错 && 错 !== 请选接通话 ? "error" : undefined}
            className="nr-pick"
            value={时间}
            disabledDate={(d) => d.isBefore(businessDayjs(), "day") || d.isAfter(最晚, "day")}
            onChange={顺.改时间}
          />
          {错 && 错 !== 请选接通话 && <div className="csq-err" role="alert">{错}</div>}
          {!用满 && <div className="fm-help">附上截图、录音或通话记录，到这个时间前先不转走；最多顺延 {须知.上限} 次，已用 {须知.已用} 次</div>}
          {!用满 && !顺.有凭据 && <div className="fm-help" role="status">还没附凭据，保存后不顺延</div>}
        </div>
      )}
    </div>
  );
}
