"use client";
/**
 * 后果框：写清后果的二次确认（原型 g.confirm2「改后」），替代 antd modal.confirm 的那种「确定 / 取消」。
 *
 * 哪些事用它，看机制总表 P-界面-40 的「后果确认框」那一类（退回公海、标无效、删客户、删回款、转让、批量分配……）。
 * 一行后果说得完的用就地确认（InlineConfirm），能一次做完的不问（P-界面-40 末句）。
 *
 * 长相：
 *   标题写「动作 + 那条东西」：「把「华东展具」退回公海」，不写「确定吗？」
 *   后果**分条**，每条一个小标签打头（领不回 / 一起退 / 之后），红 = 回不来，橙 = 连带，灰 = 之后会怎样
 *   要原因的（P-界面-42）：字典常用项是可点的小块，点「其他」原地变输入框、必填；没选好确认键点不了
 *   要手填原因的（T-1041）：传 填写 代替 原因，一格文字，差几个字边写边说；字数不够确认键点不了
 *   要勾「我知道…」的（比如删客户连签约一起删）：勾上之前确认键点不了
 *   确认键写那件事本身（「退回公海」），危险的事是红的实心键；取消在左
 * 确认之后：键里转圈、不收第二下；没成就把原因写在框里（不弹顶部提示、不关框），可以再点；成了才关。
 * 要给撤销的（退回公海 6 秒内可撤）由调用方在 做 成功之后 showUndo——撤销条会跟着跳到下一页。
 *
 * 两种用法：
 *   <ConsequenceDialog open={…} onClose={…} 题=… 后果={[…]} 是="退回公海" 做={…} />
 *   const [问后果, 后果框] = useConsequence();  …  {后果框}  …  const 成了 = await 问后果({ 题, 后果, 是, 做 })
 * 第二种和 antd 的 modal.confirm 一样顺手，但框是我们自己画的。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Checkbox, Modal, Input } from "antd";
import { WhyOff } from "@/components/SchemeC";
import ReasonChips, { 原因成句, 原因缺话, 原因选齐, type 原因设定 } from "@/components/ReasonChips";
import ReasonWrite, { 填写缺话, type 填写设定 } from "@/components/ReasonWrite";
import { 规整手填原因 } from "@/lib/enterprise/reason-text";
import { 跑出原因, type 做的结果 } from "@/lib/confirm-result";
import 失效复制钮 from "@/components/LoginExpiredCopy";
import { 凭证无效话, 要附件佐证 } from "@/lib/enterprise/invalid-attach-texts";
import InvalidProofUpload, { 丢弃凭证, useBoxGen, type 已传凭证 } from "@/components/InvalidProofUpload";

export type 后果条 = {
  /** 打头的小标签，两三个字：领不回 / 一起退 / 之后 / 全部删掉 / 不动 */
  标: string;
  /** 那一条后果，一句话 */
  话: React.ReactNode;
  /** 危 = 回不来（红），警 = 连带的（橙），常 = 之后会怎样 / 不受影响（灰）。默认 常 */
  级?: "危" | "警" | "常";
};

export type 后果框参数 = {
  /** 标题：动作 + 那条东西，「把「华东展具」退回公海」 */
  题: React.ReactNode;
  /** 分条的后果 */
  后果: 后果条[];
  /** 后果下面再补一段（比如金额明细）；能拆成条的先拆成条 */
  补充?: React.ReactNode;
  /** 确认键上的字：那件事本身，「退回公海」「删除」「转让」 */
  是: string;
  /** 取消键上的字，默认「取消」；确认键字里也带「取消」时换一个（如「保留标记」），免得两键撞名 */
  否?: string;
  /** 默认停在取消键上（取消是主色、打开就聚焦，确认键是普通键）：要人先回去改的事用 */
  默认否?: boolean;
  /** 危险的事（默认）：确认键是红的实心键；false = 主色 */
  危?: boolean;
  /** 要原因：字典常用项（设置里的字典）。选「其他」要再写，提交给 做 的是「其他：xxx」（同 DictSelect） */
  原因?: 原因设定;
  /** 要手填原因（T-1041）：和 原因 二选一，两个都给时用 填写。提交给 做 的第一个参数是规整好的那句 */
  填写?: 填写设定;
  /**
   * 选中「当原因是」那一项时，原因框下出现「上传客户终止凭证」（E-637）；传好的凭证 id 作为 做 的第二个参数。
   * 查询 = 「customerId=…」（公海）或「projectId=…」（项目），给 POST /api/invalid-proof。没给 = 不出现
   */
  凭证?: { 当原因是: string; 查询: string };
  /** 原因之外再必选一项（退回公海前的线索判断，T-0853）：选好的作为 做 的第三个参数。不给 = 不出现 */
  再选?: 原因设定;
  /** 要先勾上才让确认：「我知道签约也会删掉」 */
  须知?: string;
  /** 必写的一句短话（T-1853，驳回理由）：空着确认键灰、说 缺话；去首尾空白后作为 做 的第一个参数。不和 原因 / 填写 同用 */
  一句?: { 占位: string; 缺话: string; 上限: number };
  /** 确认之后做的事。回 { ok:false, error } 或抛错 = 没成：原因写在框里，框不关 */
  做: (原因?: string, 凭证id?: string, 再选的?: string) => 做的结果 | Promise<做的结果>;
  /** 框宽，默认 440 */
  宽?: number;
};

export default function ConsequenceDialog({
  open,
  否,
  onClose,
  题,
  后果,
  补充,
  是,
  危 = true,
  默认否,
  原因: 点选原因,
  填写,
  凭证,
  再选,
  须知,
  一句,
  做,
  宽 = 440,
}: 后果框参数 & {
  open: boolean;
  /** 取消、点遮罩、Esc、做成了之后都调它；做成了时 成了 = true */
  onClose: (成了: boolean) => void;
}) {
  const 原因 = 填写 ? undefined : 点选原因;
  const [选, set选] = useState<string | null>(open ? 原因?.默认选 ?? null : null);
  const [写, set写] = useState("");
  const 收草稿 = useRef<(() => void) | null>(null);
  const [再选了, set再选了] = useState<string | null>(null);
  const [勾, set勾] = useState(false);
  const [传的, set传的] = useState<已传凭证 | null>(null);
  const 框代 = useBoxGen(open);
  const [忙, set忙] = useState(false);
  const [错, set错] = useState("");

  // 每次打开都从头来：上一次选的原因、勾、错误不带过来。渲染时比上一次的 open，不用 effect
  const [上次开, set上次开] = useState(open);
  if (open !== 上次开) {
    set上次开(open);
    if (open) {
      set选(原因?.默认选 ?? null);
      set写("");
      set再选了(null);
      set勾(false);
      set传的(null);
      set错("");
      set忙(false);
    }
  }

  const 一句缺 = 一句 && !写.trim() ? 一句.缺话 : null;
  const 原因值 = 一句 ? 写.trim() : 填写 ? 规整手填原因(写) : 原因 ? 原因成句(原因, 选, 写) : undefined;
  const 填写缺 = 填写 ? 填写缺话(写, 填写) : null;
  const 原因齐 = 填写 ? !填写缺 : !原因 || 原因选齐(原因, 选, 写);
  const 要凭证 = !!凭证 && (选 === 凭证.当原因是 || 要附件佐证(原因值)); // 选「其他」手打同一个意思也要传（T-0878，服务端同一处判）
  const 能确认 = 原因齐 && !一句缺 && (!再选 || !!再选了) && (!须知 || 勾) && !忙;
  /** 确认键为什么灰（T-0456）：和 能确认 同一组条件，正在提交不算 */
  const 灰因 = 忙 ? null : 一句缺 || 填写缺 || (原因 && 原因缺话(原因, 选, 写)) || (再选 && 原因缺话(再选, 再选了, "")) || (须知 && !勾 ? (typeof 须知 === "string" ? `先勾上「${须知}」` : "先勾上框里那句确认") : null);

  async function 确认() {
    if (!能确认) return;
    set忙(true);
    set错("");
    const 因 = await 跑出原因(() => 再选 ? 做(原因值 ?? undefined, 要凭证 ? 传的?.id : undefined, 再选了 ?? undefined) : 要凭证 && 传的 ? 做(原因值 ?? undefined, 传的.id) : 做(原因值 ?? undefined));
    set忙(false);
    if (因) {
      set错(因);
      // 服务端说凭证已失效（被占用 / 被清掉）：清掉本地凭证状态，要重新上传才能再提交
      if (因 === 凭证无效话) { 丢弃凭证(传的); set传的(null); }
    } else { 收草稿.current?.(); onClose(true); }
  }

  const 取消 = () => {
    if (忙) return;
    // 关框不提交：传了没用的凭证丢掉
    丢弃凭证(传的);
    set传的(null);
    onClose(false);
  };

  return (
    <Modal
      open={open}
      onCancel={取消}
      title={题}
      width={宽}
      mask={{ closable: !忙 }}
      keyboard={!忙}
      closable={false}
      destroyOnHidden
      className={填写 ? "csq csq-write" : "csq"}
      footer={
        <div className="csq-foot">
          <Button onClick={取消} disabled={忙} type={默认否 ? "primary" : undefined} autoFocus={默认否}>
            {否 ?? "取消"}
          </Button>
          <WhyOff why={灰因} placement="topRight"><Button
            type={默认否 ? "default" : "primary"}
            danger={危}
            loading={忙}
            disabled={!能确认 && !忙}
            onClick={() => void 确认()}
          >
            {是}
          </Button></WhyOff>
        </div>
      }
    >
      <ul className="csq-list">
        {后果.map((x, i) => (
          <li key={i} className="csq-row">
            <span className="csq-tag" data-level={x.级 ?? "常"}>
              {x.标}
            </span>
            <span className="csq-t">{x.话}</span>
          </li>
        ))}
      </ul>
      {补充 && <div className="csq-more">{补充}</div>}
      {一句 && <div className="csq-more"><Input placeholder={一句.占位} aria-label={一句.占位} aria-required maxLength={一句.上限} disabled={忙} value={写} onChange={(e) => { set写(e.target.value); set错(""); }} /></div>}
      {原因 && (
        <ReasonChips
          原因={原因}
          选={选}
          写={写}
          disabled={忙}
          on选={(o) => {
            // 换了别的原因：传好的凭证用不上，丢掉
            if (传的 && o !== 凭证?.当原因是) { 丢弃凭证(传的); set传的(null); }
            set选(o);
            set错("");
          }}
          on写={set写}
          on回车={() => void 确认()}
        />
      )}
      {填写 && <ReasonWrite 收草稿={收草稿} 填写={填写} 写={写} disabled={忙} on写={(s) => { set写(s); set错(""); }} />}
      {要凭证 && 凭证 && <InvalidProofUpload 查询={凭证.查询} 框代={框代} 值={传的} on改={set传的} disabled={忙} />}
      {再选 && <ReasonChips 原因={再选} 选={再选了} 写="" disabled={忙} on选={(o) => { set再选了(o); set错(""); }} on写={() => {}} on回车={() => void 确认()} />}
      {须知 && (
        <Checkbox className="csq-ack" checked={勾} disabled={忙} onChange={(e) => set勾(e.target.checked)}>
          {须知}
        </Checkbox>
      )}
      {错 && (
        <div className="csq-err" role="alert">
          {错}<失效复制钮 话={错} />
        </div>
      )}
    </Modal>
  );
}

/**
 * 命令式用法：const [问后果, 后果框] = useConsequence();
 * 把 后果框 放进组件的 JSX 里（哪都行），然后 await 问后果({...})：成了 true，取消 false。
 * 同一时刻只有一个框；上一个还开着又问了一次，上一个按取消结束。
 * 组件卸了：开着的按取消结束，之后再问直接回 false（框画不出来，不能让 await 一直挂着）。
 */
export function useConsequence(): [(p: 后果框参数) => Promise<boolean>, React.ReactNode] {
  const [参, set参] = useState<后果框参数 | null>(null);
  const [开, set开] = useState(false);
  const 等 = useRef<((v: boolean) => void) | null>(null);

  const 卸了 = useRef(false);

  const 问 = useCallback((p: 后果框参数) => {
    if (卸了.current) return Promise.resolve(false);
    等.current?.(false);
    return new Promise<boolean>((resolve) => {
      等.current = resolve;
      set参(p);
      set开(true);
    });
  }, []);

  // 组件卸了还没答：按取消结束，免得 await 一直挂着
  useEffect(() => {
    卸了.current = false; // 开发模式副作用跑两遍，挂回来要置回
    return () => { 卸了.current = true; 等.current?.(false); };
  }, []);

  const 节点 = 参 ? (
    <ConsequenceDialog
      {...参}
      open={开}
      onClose={(成了) => {
        set开(false);
        const r = 等.current;
        等.current = null;
        r?.(成了);
      }}
    />
  ) : null;
  return [问, 节点];
}
