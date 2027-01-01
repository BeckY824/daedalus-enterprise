"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { Modal } from "antd";
import { useFormDraft } from "@/components/FormDraft";
import type { 已传凭证 } from "@/components/InvalidProofUpload";
import { 凭证无效话, 要附件佐证 } from "@/lib/biz-core/invalid-attach-texts";
import { useReasonGate } from "@/components/ReasonWriteGate";
import { 动作出错话 } from "@/lib/stale-deploy";
import { 线索代判Action } from "@/actions/project-verify-actions";
import { ProxyJudgeButtons, 代判无效标题, 无效原因写好, type 代判资格 } from "./ProxyJudgeParts";

export type 代判区 = 代判资格 & { 原因选项: string[]; 原因字数上限: number | null; 能传凭证: boolean };

type 无效框件 = typeof import("./ProxyInvalidBody");
const 没判成 = "没判成，请稍后再试";

/** 「待复核的线索」里代判的那一行（T-0899）：代判人多半打不开项目，在这里直接判；判成了交给外面收起这一行 */
export default function ProxyJudgeRow({ projectId, 代判, on判成 }: { projectId: string; 代判: 代判区; on判成: () => void }) {
  const [忙, set忙] = useState(false);
  const 门槛 = useReasonGate();
  const [错, set错] = useState<string | null>(null);
  const [开, set开] = useState(false);
  // 判无效的框（下拉、凭证上传）点了才载，不进首页、客户页首屏包；没载成写在行下面，再点一次就重载
  const [件, set件] = useState<无效框件 | null>(null);
  const [原因, set原因] = useState<string | null>(null);
  const [凭证, set凭证] = useState<已传凭证 | null>(null);
  // 同 InvalidProofUpload 的 useBoxGen；这里不从那边引值，不把上传控件带进首屏包
  const 框代 = useRef(0);
  useLayoutEffect(() => () => { 框代.current++; }, [开]);
  const [说明, set说明] = useState("");
  // 键和项目页那个框同一个：在那边打了没交的，这里也带得回
  const 稿 = useFormDraft({
    键: 开 ? `线索验证:${projectId}:代判无效` : null, 开, 值: { 无效原因: 原因, 说明 },
    带回: (x) => { if (x.无效原因 !== undefined) set原因(x.无效原因); if (x.说明 !== undefined) set说明(x.说明); },
    算填过: (x) => !!(x.说明?.trim() || x.无效原因?.trim()),
  });
  const 交 = async (选: Parameters<typeof 线索代判Action>[2]) => {
    set忙(true);
    set错(null);
    try {
      const r = await 线索代判Action(projectId, 代判.步, 选);
      if (!r.ok) {
        const 话 = r.error ?? 没判成;
        if (话 === 凭证无效话) { 件?.丢弃凭证(凭证); set凭证(null); }
        return void set错(话);
      }
      if (开) 稿.存好了();
      set开(false);
      on判成();
    } catch (e) {
      set错(动作出错话(e, 没判成));
    } finally {
      set忙(false);
    }
  };
  const 开无效 = async () => {
    set错(null);
    if (!件) {
      set忙(true);
      try {
        const m = await import("./ProxyInvalidBody");
        set件(m);
      } catch (e) {
        return void set错(动作出错话(e, "没打开，请刷新页面再试"));
      } finally {
        set忙(false);
      }
    }
    set原因(null); set凭证(null); set说明(""); set开(true);
  };
  return (
    <div className="verify-proxy">
      <ProxyJudgeButtons 代判={代判} 忙={忙} on判={(选) => void 交(选)} on无效={() => void 开无效()} />
      {错 && !开 && <div role="alert" className="cd-task-err">{错}</div>}
      <Modal
        open={开}
        title={代判无效标题(代判.步)}
        okText="确定"
        okButtonProps={{ danger: true, loading: 忙, disabled: !无效原因写好(原因, 代判.原因选项, 门槛) }}
        onCancel={() => { 稿.丢掉(); 件?.丢弃凭证(凭证); set凭证(null); set错(null); set开(false); }}
        onOk={() => void 交({ 有效: false, invalidReason: 原因, ...((代判.原因选项.length > 0 || !!门槛) && 要附件佐证(原因) && 凭证 ? { 凭证: 凭证.id } : {}), 说明 })}
      >
        {稿.提示}
        {件 && <件.ProxyInvalidBody
          框代={框代}
          projectId={projectId} 称={代判.称} 选项={代判.原因选项} 原因字数上限={代判.原因字数上限} 忙={忙}
          原因={原因} set原因={set原因} 凭证={凭证} set凭证={set凭证} 说明={说明} set说明={set说明}
          传不了={代判.能传凭证 ? undefined : "这个原因要有客户终止的佐证。凭证只有能改这个项目的人能传，你这里传不了：负责人最近一条沟通带了附件就能直接判；没带的，请负责人补一条带附件的沟通再判，或换一个符合实际的原因。"}
        />}
        {错 && <div role="alert" className="csq-err">{错}</div>}
      </Modal>
    </div>
  );
}
