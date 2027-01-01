"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Select } from "antd";
import { useViewAs } from "@/components/ViewAsContext";
import { 动作出错话 } from "@/lib/stale-deploy";
import type { 放权选项 } from "@/lib/project/ai-level-pick";
import { 改放权档Action } from "../ai-level-actions";

const 说明 = "每步都问＝不自动写，出建议卡让你点；常规自动＝记沟通、填字段自动写，推进阶段只问一句";

/** T-0662：项目画像卡里那一行放权档。选了就存；没存上退回原值，写服务端那句 */
export default function AiLevelPick({ projectId, 放权 }: { projectId: string; 放权: 放权选项 }) {
  const router = useRouter();
  const 视图中 = useViewAs(); // 看别人视角时只显示当前档，不摆选择框
  const [档, set档] = useState(放权.档);
  const [忙, set忙] = useState(false);
  const [话, set话] = useState<{ 错: boolean; 字: string } | null>(null);
  // 服务端刷新后跟着新值走，和画像卡同一写法
  const [上次, set上次] = useState(放权.档);
  if (放权.档 !== 上次) {
    set上次(放权.档);
    set档(放权.档);
  }
  const 改 = async (新: typeof 档) => {
    const 原 = 档;
    set档(新);
    set忙(true);
    set话(null);
    try {
      const r = await 改放权档Action(projectId, 新);
      if (r.ok) {
        set话({ 错: false, 字: "已存" });
        router.refresh();
      } else {
        set档(原);
        set话({ 错: true, 字: r.error });
      }
    } catch (出错) {
      set档(原);
      set话({ 错: true, 字: 动作出错话(出错, "没存上，请稍后再试") });
    } finally {
      set忙(false);
    }
  };
  return (
    <div data-testid="ai-level">
      <div className="proj-profile">
        <div className="proj-profile-row">
          <span className="proj-profile-key">X³ 自动到哪一步</span>
          {放权.能改 && !视图中 ? (
            <Select aria-label="X³ 自动到哪一步" value={档} disabled={忙} options={放权.档们.map((x) => ({ value: x, label: x }))} onChange={改} />
          ) : (
            <span>{档}</span>
          )}
        </div>
      </div>
      <div className="muted">{说明}</div>
      {话 && (话.错 ? <div role="alert" className="cd-task-err">{话.字}</div> : <div role="status" className="cd-transfer-sent">{话.字}</div>)}
    </div>
  );
}
