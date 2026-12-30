"use client";

import { App, Button } from "antd";
import { InboxOutlined } from "@/components/icons";
import { useRouter } from "next/navigation";
import { 问后果 } from "@/components/dialog-host";
import { useReasonGate, 手写设定 } from "@/components/ReasonWriteGate";
import { 预告话 } from "@/lib/enterprise/release-cap-words";
import { 批量退回题, 批量退回确认门槛 } from "@/lib/batch-release-words";
import { 批量项目退回预告, 批量放回项目公海 } from "./bulk-release-actions";

/** 项目列表勾选后的「退回公海」（T-1760，只退勾的项目）。勾里一个都退不了就不摆（P-公海-05） */
export function useBulkRelease() {
  const router = useRouter();
  const { message } = App.useApp();
  const 门槛 = useReasonGate();
  async function 退(ids: string[], 能退数: number, 清空: () => void) {
    const 预 = await 批量项目退回预告(ids).catch(() => null);
    // 预告没取到就没有原因可选，往下走会卡在服务端的必选原因上：写明并给重试
    if (!预) {
      const 重试 = await 问后果({
        题: 批量退回题(能退数, `把 ${能退数} 个项目退回公海`).replace("家客户", "个项目"),
        后果: [{ 标: "没取到", 级: "警", 话: "退回原因没取到，现在还退不了。请检查网络后点「重试」" }],
        是: "重试",
        危: false,
        做: () => {},
      });
      if (重试) await 退(ids, 能退数, 清空);
      return;
    }
    const 选项 = 预.原因选项;
    let 话 = "";
    const 成了 = await 问后果({
      题: 批量退回题(能退数, `把 ${能退数} 个项目退回公海`).replace("家客户", "个项目"),
      后果: [
        ...(能退数 > 批量退回确认门槛 ? [{ 标: "个数", 级: "危" as const, 话: `这次一共 ${能退数} 个，请确认没有多选` }] : []),
        ...(能退数 < ids.length ? [{ 标: "跳过", 级: "警" as const, 话: `勾的 ${ids.length} 个里有 ${ids.length - 能退数} 个退不了，会跳过` }] : []),
        ...(预.会挂起 > 0 ? [{ 标: "待审批", 级: "警" as const, 话: 预告话(预.已用, 预.会挂起, 预.审批人, 预.归) }] : []),
        { 标: "只退项目", 话: "只退勾的这几个项目，客户和别的项目不动" },
        { 标: "领不回", 级: "危", 话: "退回去以后别人能从公海领取，原负责人不能再领回来" },
      ],
      是: "退回公海",
      原因: 选项.length ? { 选项, 叫: "退回原因" } : undefined,
      填写: 门槛 ? 手写设定(门槛, "项目退公海", "退回原因", null) : undefined,
      ...(预.线索判断 ? { 再选: { 选项: 预.线索判断, 叫: "线索判断（必选）" } } : {}),
      做: async (因, _凭证, 判断) => {
        const r = await 批量放回项目公海(ids, 因 ?? null, 判断);
        if (!r.ok) return r;
        const 没 = r.没成.reduce((n, x) => n + x.个数, 0);
        // 一个都没动：原因写在框里、框不关
        if (!r.退了 && !r.挂审批) return { ok: false as const, error: r.没成.map((x) => `${x.个数} 个：${x.原因}`).join("；") };
        话 = [`已退回公海 ${r.退了} 个`, r.挂审批 ? `${r.挂审批} 个超过今天限额，已提交直属上级审批` : "", 没 ? `跳过 ${没} 个（${r.没成.map((x) => `${x.个数} 个：${x.原因}`).join("；")}）` : ""].filter(Boolean).join("；");
      },
    });
    if (!成了) return;
    清空();
    router.refresh();
    if (话) void message.info(话, 6);
  }
  return function 批量退回按钮(ids: string[], 清空: () => void, 选中行: { 能退回?: true }[]) {
    // 别页勾的看不到能不能退，先算能退，服务端逐个判
    const 能退数 = ids.length - 选中行.filter((r) => !r.能退回).length;
    return 能退数 ? <Button size="small" icon={<InboxOutlined />} onClick={() => void 退(ids, 能退数, 清空)}>退回公海</Button> : null;
  };
}
