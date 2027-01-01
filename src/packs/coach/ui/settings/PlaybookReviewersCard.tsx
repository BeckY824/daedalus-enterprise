"use client";

/** 设置 →「打法审核人」：选系统管理员之外谁能审打法。开关关着、不是系统管理员时读回 null，整张卡不出现 */
import { CardSave, DirtyMark } from "@/components/settings/SaveBar";
import { useEffect, useState } from "react";
import { Card, Flex, Select } from "antd";
import SaveButton from "@/components/SaveButton";
import { WhyOff } from "@/components/SchemeC";
import { useViewAs } from "@/components/ViewAsContext";
import { 动作出错话 } from "@/lib/stale-deploy";
import { 没改话 } from "@/lib/disabled-why";
import { 读打法审核人, 存打法审核人 } from "./playbook-reviewers-actions";

type 设置 = { 名单: string[]; 账号们: { id: string; name: string }[] };
/** 读回来形状不对按没读到，不把整栏带崩 */
const 好 = (x: unknown): 设置 | null => Array.isArray((x as 设置 | null)?.名单) && Array.isArray((x as 设置).账号们) ? (x as 设置) : null;

export default function PlaybookReviewersCard() {
  const 视图中 = useViewAs();
  const [现, set现] = useState<设置 | null>(null);
  const [草, set草] = useState<string[] | null>(null);
  useEffect(() => {
    let 在 = true;
    void 读打法审核人().then((x) => { if (在) set现(好(x)); }, () => {});
    return () => { 在 = false; };
  }, []);
  if (!现) return null;
  const 名单 = 草 ?? 现.名单;
  const 改了 = [...名单].sort().join() !== [...现.名单].sort().join();
  async function 存(): Promise<{ ok: boolean; error?: string }> {
    try {
      const r = await 存打法审核人(名单, 现!.名单);
      if (!r.ok) return r;
      set现((x) => x && { ...x, 名单: r.名单 });
      set草((x) => (x === 草 ? null : x));
      return { ok: true };
    } catch (出错) {
      return { ok: false, error: 动作出错话(出错, "没改成，请稍后再试") };
    }
  }
  return (
    <Card title="打法审核人" data-testid="playbook-reviewers" data-set-find="打法 审核人 把关人">
      <p className="muted">系统管理员本来就能审；谁都不能审自己写的。</p>
      <Flex vertical gap={12}>
        <Select data-set-id="business.playbook_reviewers" data-testid="playbook-reviewers-select" mode="multiple" allowClear showSearch optionFilterProp="label"
          aria-label="打法审核人" placeholder="没有" className="org-pick" disabled={!!视图中} value={名单} onChange={(v: string[]) => set草(v)}
          options={现.账号们.map((x) => ({ value: x.id, label: x.name }))} />
        <DirtyMark k="playbook-reviewers" n={改了 ? 1 : 0} 动作={{ 名: "打法审核人", 存, 弃: () => set草(null) }} />
        <CardSave><div><WhyOff why={!改了 && 没改话}><SaveButton disabled={!改了 || !!视图中} data-testid="playbook-reviewers-save" 做={存}>保存</SaveButton></WhyOff></div></CardSave>
      </Flex>
    </Card>
  );
}
