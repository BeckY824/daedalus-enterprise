"use client";
/** T-1214 槽：查号认出（或刚领到手）的自己名下客户。资料只读摆出；默认给 TA 加一个项目（走向导的 给老客户建）；「只记到现有项目」= 挑一个项目，记下面那条沟通 */
import { useImperativeHandle, useRef, type Ref } from "react";
import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import { Button, Select } from "antd";
import NumberVerdict from "../NumberVerdict";
import { 传沟通附件 } from "@/components/FollowAttachments";
import { 动作出错话 } from "@/lib/stale-deploy";
import { dayjs } from "@/lib/utils";
import { 企业级别说明, type 企业客户级别 } from "@/lib/enterprise/customer-v2";
import type { 新项目分配数据 } from "../../../customers/[id]/project-actions";
import type { 表单态, 槽句柄, 提交结果 } from "../new-form-state";

export default function OwnCustomer({ ref, 态, 客户id, 资料, 项目id, set选的, 只记现有, set只记现有, 建项目, 内容, 附件们, 记沟通, set交中, 记好了, 办了 }: {
  ref?: Ref<槽句柄>;
  态: 表单态;
  客户id: string;
  资料: 新项目分配数据["资料"];
  /** 记到哪个项目（向导拿着：回复时间那格下面要写这个项目原来的） */
  项目id: string | undefined;
  set选的: (id: string) => void;
  只记现有: boolean;
  set只记现有: (v: boolean) => void;
  /** 加项目：走向导现有的 给老客户建（缺字段、同名项目、服务端拒绝都由它就地写） */
  建项目: () => void;
  内容: string;
  附件们: File[];
  /** 把表单里这条沟通记到选中的项目上 */
  记沟通: (projectId: string) => Promise<{ ok: boolean; error?: string; followUpId?: string | null }>;
  set交中: (v: boolean) => void;
  记好了: (projectId: string, 话: string | null) => void;
  办了: (r: 提交结果) => void;
}) {
  const 项目们 = 资料?.项目们 ?? [];
  const 在记 = useRef(false);

  const 记 = async () => {
    if (在记.current) return;
    const 没成 = (话: string) => 办了({ 办: "没成", 话 });
    if (!项目id) return 没成("还没选记到哪个项目");
    if (!内容.trim() && !附件们.length) return 没成("请填写这次沟通的内容");
    在记.current = true;
    set交中(true);
    try {
      const r = await 记沟通(项目id);
      if (!r.ok) return 没成(r.error ?? "沟通没记上，填的还在");
      let 话: string | null = null;
      if (附件们.length) {
        const 错 = r.followUpId ? await 传沟通附件(r.followUpId, 附件们) : ["没拿到这条沟通"];
        if (错.length) 话 = `沟通记上了，${错.length} 个截图 / 附件没传上（${错[0]}），到这条沟通上补传`;
      }
      记好了(项目id, 话);
    } catch (出错) {
      没成(动作出错话(出错, "没记上，字还在，再点一次"));
    } finally {
      在记.current = false;
      set交中(false);
    }
  };
  useImperativeHandle(ref, () => ({ 提交: () => (只记现有 ? void 记() : 建项目()) }));

  const 级别 = 资料?.级别 as 企业客户级别 | null | undefined;
  const 近 = 资料?.最近沟通;
  return (
    <NumberVerdict testid="wizard-own-number" 色={态.色} 话={态.判定话}
      下方={<>
        {资料 ? (
          <div className="cr-note" data-testid="wizard-own-info">
            <div>级别：{级别 ? 企业级别说明[级别] : "未定"}　主要联系人：{资料.联系人 ?? "未设"}　<Link href={`/customers/${encodeURIComponent(客户id)}`} target="_blank">打开客户页<LinkPending /></Link></div>
            <div>{近 ? `最近一次沟通（${dayjs(近.时间).format("YYYY-MM-DD")}）：${近.内容}` : "还没有沟通记录"}</div>
          </div>
        ) : null}
        {只记现有 ? <Select className="cr-full" aria-label="记到哪个项目" placeholder="请选记到哪个项目" value={项目id} onChange={set选的} options={项目们.map((x) => ({ value: x.id, label: x.name }))} /> : null}
      </>}>
      {只记现有 || 项目们.length ? <Button size="small" type="link" onClick={() => set只记现有(!只记现有)}>{只记现有 ? "改为加新项目" : "只记到现有项目"}</Button> : null}
    </NumberVerdict>
  );
}
