"use client";
/**
 * 转让框（原型 cu.transfer「改后」）：原来是三层——选人下拉 → 「会一起转走的项目」框 → 「转让原因」框，合成一个：
 *   选人（默认为空，自己选；人多可搜）→ 一起转走的项目（换人现取）→ 什么时候生效 → 转让原因（可不选）。
 * 负责人本人转自己的 = 申请移交（P-转-16 / P-转-01 ①）：写进框里——「X 确认后生效，确认前仍在你名下；7 天不确认自动作废」，
 * 确认键叫「转给 X」；上级、条线总管理、系统管理员直接转（服务端 转让走交接 说了算，这里只是提前说）。
 * 转这件事在框里做：没成（权限被挡、交接中……）原因写在框里、框不关，可以改人再点；成了才关。
 * 样式沿用后果框（.csq-*），框外加 .cu-tr-*。
 * 市场成员批量转让（客户 11-17，同客户详情的单个转让框）：勾的里有「暂不分配」的客户（服务端预看，判定同单个那份）才摆「指定分配 / 自动分配」，默认指定。
 *   自动 = 不选人，服务端一位一位按新线索的自动分配挑销售（按客户区域定内贸 / 外贸、本月分得最少的优先，前面刚分出去的算进去）；
 *   勾到的不是暂不分配的那几位不自动分、框里先说清楚为什么，留在原处（可以改用指定分配）。分完框里原地列出分给了谁、几位没分成及原因
 */
import ReasonWrite from "@/components/ReasonWrite";
import { useFormDraft } from "@/components/FormDraft";
import { 手填原因缺话, 规整手填原因, type 原因门槛 } from "@/lib/enterprise/reason-text";
import { 标收回 } from "@/lib/enterprise/pool-back-say";
import { 指定选项 } from "@/lib/enterprise/designate-options";
import { useEffect, useRef, useState } from "react";
import { useScrollErr } from "@/lib/use-scroll-err";
import { Button, Input, Modal, Select } from "antd";
import { 其他项, 其他补充上限, 合其他 } from "@/lib/enterprise/dict-kinds";
import { hasVisibleText } from "@/lib/form-validation";
import { 原因缺话 } from "@/components/ReasonChips";
import { WhyOff } from "@/components/SchemeC";
import { LineFixForm, LineFixKinds, useLineFixFor } from "@/components/LineFixPick";
import { 转让缺话 } from "@/lib/disabled-why";
import { 转走项目说法, type 转走项目预览 } from "@/lib/carry-over";
import { 跑出原因, type 做的结果 } from "@/lib/confirm-result";
import { 去掉其余字 } from "@/lib/enterprise/cooldown-blocked-words";
import 失效复制钮 from "@/components/LoginExpiredCopy";
import { 移交作废天数 } from "@/lib/enterprise/handover-expire-days";
import { 同事项目列表, 转走项目列表 } from "./useCarryConfirm";
import { 逐项选块, 说明框, 默认选, 随转的, 含勾选, type 逐项选择 } from "./TransferItemized";
import { 自动分配说明, 自动分配生效话 } from "@/lib/enterprise/cust-auto-assign-words";
import { 动作出错话 } from "@/lib/stale-deploy";
import { 按方向挑, 指定方向话, type 指定候选表 } from "@/lib/enterprise/assign-direction-pick-core";
import type { 线 } from "@/lib/enterprise/lead-assign";
import { 方向限制, type 标签分布 } from "@/lib/enterprise/direction-label";
import { 真回车 } from "@/lib/enter-key";
import { useCrossLine, type 跨线预看函数 } from "./useCrossLine";
import type { 线确认 } from "@/lib/enterprise/cross-line-confirm";

export type 人 = { value: string; label: string };
/** 批量自动分配预看：勾的里能自动分的有几位、不能的是谁为什么 */
export type 自动预看 = { 可: number; 不可: { name: string; error: string }[];
  /** 摆了「指定 / 自动」时选指定，接手人下拉只列这些人（参与状态正常，审核 11-18 追加；服务端 市场分配指定挡 同口径）；没给 = 不筛 */
  可指定?: string[];
  暂停可指定?: string[];
  /** 指定分配也先定方向（P-转-26，11-18）：勾的里有市场成员要按方向指定的才给；默认线 null = 这几位默认不一样 / 判不出，要人选 */
  定向?: { 候选表: 指定候选表; 暂停候选表?: 指定候选表; 默认线: 线 | null } };
/** 批量自动分配的结果：分给了谁、哪几位没分成为什么 */
export type 自动结果 = { ok: false; error: string } | { ok: true; 分成: { name: string; 接手人: string }[]; 没成: { name: string; error: string }[] };
type 方式 = "指定" | "自动";
/** 按某一格归拢成行：「接手人：客户A、客户B」「客户A、客户B：原因」，同一句不重复刷屏 */
function 归拢<T>(们: readonly T[], 键: (x: T) => string, 名: (x: T) => string, 拼: (键: string, 名们: string) => string): string[] {
  const m = new Map<string, string[]>();
  for (const x of 们) m.set(键(x), [...(m.get(键(x)) ?? []), 名(x)]);
  return [...m].map(([k, ns]) => 拼(k, ns.join("、")));
}
export default function TransferDialog({
  open,
  onClose,
  题,
  人们 = [],
  固定人,
  取转走,
  申请,
  原因选项 = [],
  门槛,
  草稿键,
  自己,
  是字,
  做,
  自动,
  批量,
  位数,
  取同线可选,
  标签分布,
  取离职数,
  分错客户,
  跨线,
}: {
  open: boolean;
  onClose: (成了: boolean) => void;
  /** 标题：「把 3 位客户转给」「把客户转让给「X」」 */
  题: string;
  /** 可选的接手人；给了 固定人 就不摆选人 */
  人们?: 人[];
  固定人?: 人;
  /** 换人就现取「会一起转走的项目」；不给 = 不说 */
  取转走?: (人id: string, 换线?: { 确认?: boolean; 随转?: string[] }) => Promise<转走项目预览 | null | undefined>;
  /** T-1752：给了 = 接手人别线时框里做「业务线确认」 */
  跨线?: { 客户: string[]; 预看: 跨线预看函数 };
  /**
   * 转给这位要不要接手人确认（申请移交）。不给 = 看 取转走 回来的「要确认」（服务端同一个判定）；
   * 两边都说不清 = 生效那条写中性说法，不写错
   */
  申请?: boolean;
  /** 字典「转让原因」；空 = 不问 */
  原因选项?: readonly string[];
  /** 原因填写开着（T-1041）：原因直接写（必填），带门槛；没给 = 照旧点选 */
  门槛?: 原因门槛;
  草稿键?: string;
  /** 我是谁：转给自己不问原因 */
  自己?: string;
  /** 确认键的字；不给 = 「转给 X」 */
  是字?: string;
  做: (人id: string, 原因: string | null, 方向?: 线, 逐项?: { 说明?: string; 随转?: string[]; 确认?: 线确认[] }, 去掉?: string[]) => 做的结果 | Promise<做的结果>;
  /** 这次一起转几位。给了、且 做 回 挡住（被公海转回冷却整批拦下的那几位）= 框里给「去掉这 N 位，转其余 M 位」（T-1217） */
  位数?: number;
  /**
   * 市场成员批量转让才给（页面判了是市场成员、规则开着）：打开时 预看 一次，勾的里有能自动分的才摆「指定分配 / 自动分配」；
   * 预看回 null（不是市场成员、出错）= 不摆，框和原来一样
   */
  /** 一次转多位客户：框里说一句同事项目都保留（12-22） */
  批量?: boolean;
  /** 1212A-70c：打开时取一次「选中的客户同线能接的人」（服务端算）；两条线混选 = 一个人都不列、写话让分开转；没给 = 不筛 */
  取同线可选?: () => Promise<{ 可选: string[] | null; 话: string | null; 放回过?: Record<string, string> } | null>;
  /** 1212A-70ui：选中的客户自己标的业务线各几位（没标的不计）。手选方向和标签相反的那条线不能选；两条线混着 = 两条都不能选、写清各几位；没给 = 不限 */
  标签分布?: 标签分布;
  /** T-1277：打开时问一次选中的里几位正在离职交接中；0 / 取不到 = 不说 */
  取离职数?: () => Promise<number>;
  /** 只选了一位时给：能报「分错业务线」就多那一项（T-0435） */
  分错客户?: string | null;
  自动?: { 预看: () => Promise<自动预看 | null>; 做: (原因: string | null) => Promise<自动结果> };
}) {
  const 默认 = () => 固定人?.value;
  const [谁, set谁] = useState<string | undefined>(默认);
  const [选, set选] = useState<string | null>(null);
  const [写, set写] = useState("");
  const [忙, set忙] = useState(false);
  const [错, set错] = useState("");
  const 错条 = useScrollErr(错);
  /** 上一次被整批拦下的那几位（含之前已经去掉的） */
  const [挡, set挡] = useState<string[]>([]);
  const [转走, set转走] = useState<{ 谁: string; 说法: ReturnType<typeof 转走项目说法>; 要确认?: boolean; 原?: 转走项目预览 | null; 没取到?: boolean } | null>(null);
  /** 12-22 逐项选（只选了一位客户时服务端才列同事项目）+ 上级直接转必填的原因和选人前那格是同一个 写（T-1102：换框字不丢） */
  const [逐项, set逐项] = useState<逐项选择>({});
  const [法, set法] = useState<方式>("指定");
  /** 指定分配的方向（P-转-26）：人改了才有；没改 = 预看给的默认线 */
  const [向, set向] = useState<线 | null>(null);
  /** 自动分配预看：null = 还没回 / 不给自动 */
  const [预看, set预看] = useState<自动预看 | null>(null);
  /** 自动分配分完（至少分出去一位）：框里原地列结果，只剩「知道了」 */
  /** 刚打开、人还没动过键盘 / 鼠标：antd 的焦点锁把焦点拉进第一个控件（转给谁的下拉），蓝边 + 蓝晕就出来了——这段时间不画（T-0257）；人一动手就恢复 */
  const [刚开, set刚开] = useState(true);
  const [分完, set分完] = useState<Extract<自动结果, { ok: true }> | null>(null);
  const 写框 = useRef<HTMLInputElement>(null);
  /** 同线可选：undefined = 还没回；null = 不筛 / 取不到（不拦，服务端转时照样拒跨线） */
  const [同线, set同线] = useState<{ 可选: string[] | null; 话: string | null; 放回过?: Record<string, string> } | null | undefined>(undefined);

  const [离职数, set离职数] = useState(0);
  const [报了, set报了] = useState<string | null>(null);

  // 每次打开从头来（同后果框）：渲染时比上一次的 open
  const [上次开, set上次开] = useState(open);
  if (open !== 上次开) {
    set上次开(open);
    if (open) {
      set谁(默认());
      set选(null);
      set写("");
      set错("");
      set挡([]);
      set忙(false);
      set转走(null);
      set逐项({});
      set法("指定");
      set向(null);
      set预看(null);
      set分完(null);
      set刚开(true);
      set同线(undefined);
      set离职数(0);
      set报了(null);
    }
  }
  const 错线 = useLineFixFor(open, 分错客户);
  async function 报错线() {
    const 话 = await 错线.交();
    if (话) set报了(话);
  }

  useEffect(() => {
    if (!open || !刚开) return;
    const 动手 = () => set刚开(false);
    window.addEventListener("keydown", 动手, true);
    window.addEventListener("pointerdown", 动手, true);
    return () => { window.removeEventListener("keydown", 动手, true); window.removeEventListener("pointerdown", 动手, true); };
  }, [open, 刚开]);

  const 有固定人 = !!固定人;
  useEffect(() => {
    if (!open || !自动) return;
    let 还在 = true;
    // 取不到不摆选择：照原来指定分配
    自动.预看().then(
      (x) => {
        if (!还在) return;
        set预看(x);
        // 已选的人不在默认方向能接的人里：清掉，别带着一个会被拒的人
        const 定 = x?.定向;
        if (定 && !有固定人) set谁((w) => (w && 按方向挑(定.候选表, 定.默认线).includes(w) ? w : undefined));
      },
      () => 还在 && set预看(null),
    );
    return () => {
      还在 = false;
    };
  }, [open, 自动, 有固定人]);
  useEffect(() => {
    if (!open || !取同线可选) return;
    let 还在 = true;
    取同线可选().then((x) => 还在 && set同线(x), () => 还在 && set同线(null));
    return () => {
      还在 = false;
    };
  }, [open, 取同线可选]);
  useEffect(() => {
    if (!open || !取离职数) return;
    let 还在 = true;
    取离职数().then((n) => 还在 && set离职数(n), () => {});
    return () => {
      还在 = false;
    };
  }, [open, 取离职数]);
  /** 摆不摆「指定分配 / 自动分配」：勾的里至少一位能自动分 */
  const 有自动 = !!自动 && !!预看 && 预看.可 > 0;
  const 自动中 = 有自动 && 法 === "自动";
  /** 市场分配（摆了「指定 / 自动」）选指定：只列能被指定的；普通批量转让照旧 */
  const 列的人 = 有自动 ? 指定选项(人们, 预看?.可指定, null, 谁, 预看?.暂停可指定) : 人们;
  /** 指定也定方向（P-转-26）：预看给了定向才摆方向格，下拉只列这个方向能接的人；没定（默认不一样 / 判不出）= 两条线都列，服务端每位按各自默认核 */
  const 定向 = !自动中 && !固定人 ? 预看?.定向 : undefined;
  const 限 = 方向限制(标签分布 ?? { 内贸: 0, 外贸: 0 });
  const 指定线 = 定向 ? 限.唯一线 ?? 向 ?? 定向.默认线 : null;
  const 可挑 = 定向 ? new Set([...按方向挑(定向.候选表, 指定线), ...(定向.暂停候选表 ? 按方向挑(定向.暂停候选表, 指定线) : [])]) : null;
  const 线内 = 同线?.可选 ? new Set(同线.可选) : null;
  const 列的人们 = (可挑 ? 列的人.filter((p) => 可挑.has(p.value)) : 列的人).filter((p) => !线内 || 线内.has(p.value));
  /** 筛完没人的原因（两条线混选 / 这条线没人）；取回来之前不说 */
  const 没人话 = !列的人们.length && 同线 ? 同线.话 : null;

  useEffect(() => {
    if (!open || !谁 || !取转走) return;
    let 还在 = true;
    取转走(谁).then(
      (p) => { if (!还在) return; set转走({ 谁, 说法: 转走项目说法(p), 要确认: p?.要确认, 原: p }); set逐项(默认选(p)); },
      // 取不到不拦着：转本身照样会带走项目，这里只是提前说
      () => 还在 && set转走({ 谁, 说法: null, 没取到: true }),
    );
    return () => {
      还在 = false;
    };
  }, [open, 谁, 取转走]);

  const 跨 = useCrossLine({ 开: open, 预看: 跨线?.预看, 接手人: 自动中 ? undefined : 谁, 客户: 跨线?.客户 ?? [], 随转: 随转的(逐项), 忙 });
  /** 确认齐了按换线后的规则重取一起转走的项目：只换显示，不重置随转勾选（否则重取 → 清空 → 重看来回打） */
  const [换后, set换后] = useState<{ 谁: string; 原: 转走项目预览 } | null>(null);
  const 转随 = JSON.stringify(随转的(逐项));
  useEffect(() => {
    if (!open || !谁 || !取转走 || !跨.齐) return;
    let 还在 = true;
    取转走(谁, { 确认: true, 随转: JSON.parse(转随) as string[] }).then((x) => { if (还在 && x) set换后({ 谁, 原: x }); }, () => {});
    return () => {
      还在 = false;
    };
  }, [open, 谁, 取转走, 跨.齐, 转随]);

  const 名 = 固定人?.label ?? 人们.find((p) => p.value === 谁)?.label ?? "";
  const 要原因 = (!!门槛 || 原因选项.length > 0) && (自动中 || 谁 !== 自己);
  /** 两种原因框共用这一份草稿（键按客户，本人账号在 useFormDraft 里分）：和详情页 TransferBox 同一份 */
  const 稿 = useFormDraft({ 键: 草稿键 ?? null, 开: open, 值: { 写 }, 带回: (v) => set写(v.写 ?? "") });
  const 补 = 写.slice(0, 其他补充上限);
  const 交的原因 = () => (门槛 ? 规整手填原因(写) || null : 合其他(选, 补));
  // 预览取失败 / 没取到：不知道是不是上级直转，原因框照样摆出来、先要填（上级身份服务端必填；负责人本人转时服务端不看这句），不等服务端回「请写原因」
  const 没取到 = !!取转走 && !!转走 && 转走.谁 === 谁 && !!转走.没取到;
  const 要说明 = !自动中 && !!谁 && !!转走 && 转走.谁 === 谁 && (!!转走.原?.要说明 || 没取到);
  const 手填缺 = 门槛 && (要原因 || 要说明) ? 手填原因缺话(写, 门槛, "转让") : null;
  const 说明预览: 转走项目预览 | null | undefined = 没取到 ? { 项目数: 0, 项目: [], 要说明: true } : 转走?.原;
  const 原因齐 = 门槛 ? !手填缺 : !要原因 || 选 !== 其他项 || hasVisibleText(写);
  const 转走好了 = !取转走 || (转走 && 转走.谁 === 谁);
  /** 勾了随客户转的同事项目算进「会一起转走的 N 个项目」 */
  const 显原 = 跨.齐 && 换后 && 换后.谁 === 谁 ? 换后.原 : 转走?.原;
  const 转走说法 = 显原 ? 转走项目说法(含勾选(显原, 逐项)) : 转走?.说法;
  /** 接手人选好了、服务端预览没回来：原因区只显示加载态（预览说了算是单选还是必填输入框），已选 / 已填的内容留着 */
  const 等预览 = !自动中 && !!谁 && !!取转走 && !转走好了;
  const 能转 = (自动中 || !!谁) && !(定向 && 限.混话) && !等预览 && 原因齐 && !忙 && (!要说明 || hasVisibleText(写)) && !跨.缺话;
  /** 确认键为什么灰（T-0456）：和 能转 同一组条件 */
  const 灰因 = 忙 || 能转 ? null : 转让缺话({ 要选人: !自动中 && !谁, 混线话: 定向 && 限.混话, 等预览, 原因缺: 原因齐 ? null : 手填缺 ?? 原因缺话({ 选项: 原因选项, 叫: "转让原因" }, 选, 写), 要说明, 说明: 写 }) ?? 跨.缺话;
  /** true 要确认 / false 直接生效 / undefined 说不清（还在取、取不到） */
  const 是申请: boolean | undefined = !谁 ? undefined : 申请 ?? (转走好了 ? 转走?.要确认 : undefined);

  async function 自动分() {
    if (!能转 || !自动) return;
    set忙(true);
    set错("");
    let r: 自动结果;
    try {
      r = await 自动.做(要原因 ? 交的原因() : null);
    } catch (出错) {
      r = { ok: false, error: 动作出错话(出错, "没分成，请稍后再试") };
    }
    set忙(false);
    if (!r.ok) return set错(r.error);
    // 一位都没分出去：什么都没动，原因写在框里、框不关，可以改用指定分配
    if (!r.分成.length) return set错(`一位都没分出去：${r.没成.map((x) => `${x.name}：${x.error}`).join("；") || "没有能自动分的客户"}`);
    稿.存好了();
    set分完(r);
  }

  async function 转(去掉?: string[]) {
    if (自动中) return 自动分();
    if (!能转 || !谁) return;
    set忙(true);
    set错("");
    let 拦下: string[] = [];
    const 确认 = 去掉 ? 跨.剔(去掉) : 跨.确认;
    const 因 = await 跑出原因(async () => {
      const r = await 做(谁, 要原因 && !要说明 ? 交的原因() : null, 定向 ? 向 ?? 限.唯一线 ?? undefined : undefined, 要说明 || 确认.length ? { ...(要说明 ? { 说明: 写.trim(), 随转: 随转的(逐项) } : {}), ...(确认.length ? { 确认 } : {}) } : undefined, 去掉);
      拦下 = (r && "挡住" in r && r.挡住) || [];
      return r;
    });
    set挡(拦下.length ? [...(去掉 ?? []), ...拦下] : []);
    set忙(false);
    if (因) {
      // 冷却整批拦下的不重看：已选的还有效，「去掉这 N 位」接着用；别的拒法重看一次（线可能刚被改过）
      if (!拦下.length) 跨.重查();
      return set错(因);
    }
    稿.存好了(); // 转成了才删草稿；被挡回来原因还在
    onClose(true);
  }
  const 忙着 = 忙 || 错线.忙;
  const 取消 = () => {
    if (!忙着) onClose(!!分完 || !!报了);
  };

  return (
    <Modal
      open={open}
      onCancel={取消}
      title={题}
      width={480}
      maskClosable={!忙着}
      keyboard={!忙着}
      closable={false}
      destroyOnHidden
      className={`csq cu-tr${刚开 ? " cu-tr-fresh" : ""}`}
      footer={
        <div className="csq-foot">
          {分完 || 报了 ? (
            <Button type="primary" onClick={() => onClose(true)}>
              知道了
            </Button>
          ) : (
            <>
              <Button onClick={取消} disabled={忙着}>
                取消
              </Button>
              {错线.中 ? <Button type="primary" loading={错线.忙} disabled={!错线.理由.trim()} onClick={() => void 报错线()}>{错线.忙 ? "提交中" : "提交确认"}</Button> : <WhyOff why={灰因} placement="topRight"><Button type="primary" loading={忙} disabled={!能转 && !忙} onClick={() => void 转()}>
                {自动中 ? `自动分配 ${预看!.可} 位` : 是字 ?? (名 ? `转给${名}` : "转让")}
              </Button></WhyOff>}
            </>
          )}
        </div>
      }
    >
      {报了 ? <div role="status" className="cu-tr-done">{报了}</div> : 分完 ? (
        <div role="status" className="cu-tr-done">
          <ul className="csq-list">
            <li className="csq-row">
              <span className="csq-tag">已分配</span>
              <span className="csq-t">
                已自动分配 {分完.分成.length} 位
                <名单 行={归拢(分完.分成, (x) => x.接手人, (x) => x.name, (人, 名们) => `${人}：${名们}`)} />
              </span>
            </li>
            {分完.没成.length > 0 && (
              <li className="csq-row">
                <span className="csq-tag" data-level="警">
                  没分成
                </span>
                <span className="csq-t">
                  {分完.没成.length} 位没分成，还在原负责人名下
                  <名单 行={归拢(分完.没成, (x) => x.error, (x) => x.name, (因, 名们) => `${名们}：${因}`)} />
                </span>
              </li>
            )}
          </ul>
        </div>
      ) : (
        <>
          <LineFixKinds 态={错线} 停={忙着} />
          {错线.中 ? <LineFixForm 态={错线} 停={错线.忙} /> : <>
          {离职数 > 0 && (
            <div className="cu-tr-who" data-testid="transfer-offboard"><span className="muted">其中 {离职数} 位正在离职交接中</span></div>
          )}
          {有自动 && (
            <div className="cu-tr-way csq-chips" role="radiogroup" aria-label="分配方式">
              {(["指定", "自动"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={法 === m}
                  className="csq-chip"
                  disabled={忙}
                  onClick={() => {
                    set法(m); set挡([]);
                    set错("");
                  }}
                >
                  {m}分配
                </button>
              ))}
            </div>
          )}
          {自动中 && 预看 && (
            <ul className="csq-list" data-testid="transfer-auto">
              <li className="csq-row">
                <span className="csq-tag">转给</span>
                <span className="csq-t" data-testid="transfer-auto-note">
                  {自动分配说明}；{预看.可} 位一位一位挑，前面刚分出去的算进本月数，不会都给同一个人
                </span>
              </li>
              {预看.不可.length > 0 && (
                <li className="csq-row">
                  <span className="csq-tag" data-level="警">
                    不自动分
                  </span>
                  <span className="csq-t" data-testid="transfer-auto-skip">
                    {预看.不可.length} 位不会自动分，留在原处（要转请用指定分配）
                    <名单 行={归拢(预看.不可, (x) => x.error, (x) => x.name, (因, 名们) => `${名们}：${因}`)} />
                  </span>
                </li>
              )}
              <li className="csq-row">
                <span className="csq-tag" data-level="警">
                  生效
                </span>
                <span className="csq-t">{自动分配生效话}</span>
              </li>
            </ul>
          )}
          {定向 && (
            <div className="cu-tr-who" data-testid="transfer-direction-row">
              <Select
                className="dir-select-w120"
                aria-label="分配方向"
                data-testid="transfer-direction"
                placeholder="内贸 / 外贸"
                value={指定线 ?? undefined}
                disabled={忙}
                options={(["内贸", "外贸"] as const).map((v) => ({ value: v, label: v, disabled: !!限.拦[v] }))}
                onChange={(v: 线) => {
                  set向(v);
                  set错("");
                  if (谁 && !按方向挑(定向.候选表, v).includes(谁)) set谁(undefined);
                }}
              />
              <span className="cu-tr-hint" data-testid="transfer-direction-why">
                {向 && 向 !== 定向.默认线 ? `你改成了${向}；` : 定向.默认线 ? `默认按客户区域 / 电话 / 你的事业部定${定向.默认线}；` : "这几位默认方向不一样或判不出，按各自默认核；"}
                {指定方向话(指定线)}
              </span>
            </div>
          )}
          {定向 && (限.混话 || 限.唯一线) && (
            <ul className="csq-list" data-testid="transfer-direction-label">
              <li className="csq-row">
                <span className="csq-tag" data-level="警">方向</span>
                <span className="csq-t">{限.混话 ?? `${限.拦[限.唯一线 === "内贸" ? "外贸" : "内贸"]}，${限.唯一线 === "内贸" ? "外贸" : "内贸"}不能选`}</span>
              </li>
            </ul>
          )}
          {!固定人 && !自动中 && !!没人话 && (
            <div className="cu-tr-who" data-testid="transfer-no-candidate"><span className="muted">{没人话}</span></div>
          )}
          {!固定人 && !自动中 && !没人话 && (
            <div className="cu-tr-who">
              <Select
                showSearch
                optionFilterProp="label"
                aria-label="转给谁"
                placeholder="选接手人"
                value={谁}
                disabled={忙}
                options={标收回(列的人们, 同线?.放回过, !批量)}
                onChange={(v) => {
                  set谁(v);
                  if (跨线) set逐项({});
                  set错("");
                }}
              />
            </div>
          )}
          {谁 && !自动中 && (
            <ul className="csq-list">
              {取转走 && !转走好了 && (
                <li className="csq-row">
                  <span className="csq-tag">一起转走</span>
                  <span className="csq-t cu-tr-skel" aria-busy>
                    正在数名下的项目
                  </span>
                </li>
              )}
              {转走好了 && 转走说法 && (
                <li className="csq-row">
                  <span className="csq-tag" data-level="警">
                    一起转走
                  </span>
                  <span className="csq-t">
                    {转走说法.标题}
                    <转走项目列表 说法={转走说法} />
                    {转走说法.同事 && <div className="cu-carry-more">{转走说法.同事}</div>}
                    <同事项目列表 说法={转走说法} />
                  </span>
                </li>
              )}
              <li className="csq-row">
                <span className="csq-tag" data-level={是申请 ? "警" : "常"}>
                  生效
                </span>
                <span className="csq-t">
                  {是申请 === true
                    ? `要「${名}」点接受：接手人确认后生效，确认前仍在你名下；${移交作废天数} 天内不确认自动作废，归属不变`
                    : 是申请 === false
                      ? `马上转到「${名}」名下，名下联系人、项目一起转过去`
                      // 判定没取到：不猜，两种都说
                      : `以接手人确认为准，或直接生效：负责人本人转出的要「${名}」确认后才生效（${移交作废天数} 天内不确认作废），上级、管理员转的直接生效`}
                </span>
              </li>
            </ul>
          )}
          {跨.块}
          {要说明 && 批量 && <div className="cd-transfer-mut" role="note">一次转多位客户时，同事在推的项目都保留原负责人；要一起转请一位一位转</div>}
          {要说明 && <逐项选块 预览={转走?.原} 选={逐项} 改={set逐项} 忙={忙} />}
          {(要说明 || (!!门槛 && (谁 || 自动中) && 要原因) || 选 === 其他项) && 稿.提示}
          {要说明 && <说明框 缺={手填缺} 预览={说明预览} 值={写} 改={(v) => { set写(v); set错(""); }} 忙={忙} onEnter={() => void 转()} />}
          {等预览 && 要原因 && !门槛 && (
            <div className="csq-why" data-testid="transfer-why-pending">
              <span className="cu-tr-skel" aria-busy>正在确认转让原因怎么填</span>
            </div>
          )}
          {门槛 && (谁 || 自动中) && 要原因 && !要说明 && (
            <ReasonWrite 写={写} disabled={忙} on写={(v) => { set写(v); set错(""); }}
              填写={{ 叫: "转让原因（必填）", 门槛, 来源: "转让", 提示: `写清为什么转，至少 ${门槛.字} 个字`, 草稿键: null /* 草稿由本框的 useFormDraft 留（稿），这里不另存 */ }} />
          )}
          {!门槛 && (谁 || 自动中) && 要原因 && !要说明 && !等预览 && (
            <div className="csq-why" role="radiogroup" aria-label="转让原因">
              <div className="csq-why-h">转让原因（可不选）</div>
              <div className="csq-chips">
                {原因选项.map((o) => (
                  <button
                    key={o}
                    type="button"
                    role="radio"
                    aria-checked={选 === o}
                    className="csq-chip"
                    disabled={忙}
                    onClick={() => {
                      // 可不选：再点一下取消
                      set选(选 === o ? null : o);
                      if (o === 其他项 && 选 !== o) requestAnimationFrame(() => 写框.current?.focus());
                    }}
                  >
                    {o}
                  </button>
                ))}
              </div>
              {选 === 其他项 && (
                <Input
                  ref={(r) => {
                    写框.current = r?.input ?? null;
                  }}
                  className="csq-other"
                  maxLength={其他补充上限}
                  showCount
                  disabled={忙}
                  placeholder="具体是什么（必填）"
                  aria-label="转让原因：其他的具体内容"
                  value={补}
                  onChange={(e) => set写(e.target.value)}
                  onPressEnter={(e) => 真回车(e) && void 转()}
                />
              )}
            </div>
          )}
          {错 && (
            <div ref={错条} className="csq-err" role="alert">
              {错}<失效复制钮 话={错} />
              {挡.length > 0 && !!位数 && 位数 > 挡.length && (
                <div><Button size="small" loading={忙} disabled={!能转 && !忙} onClick={() => void 转(挡)}>{去掉其余字(挡.length, `${位数 - 挡.length} 位`, "转")}</Button></div>
              )}
            </div>
          )}
          </>}
        </>
      )}
    </Modal>
  );
}

/** 「不会自动分」「分给了谁」「没分成」那几行：全列出来，折行不截断；多了框里限高滚动 */
function 名单({ 行 }: { 行: string[] }) {
  if (!行.length) return null;
  return (
    <ul className="cu-tr-names">
      {行.map((l, i) => (
        <li key={i}>{l}</li>
      ))}
    </ul>
  );
}
