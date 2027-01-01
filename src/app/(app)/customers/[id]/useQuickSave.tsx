"use client";

/** 客户页速记框「直接记一笔」（从 RecordView 挪出来）。没联系人的由服务端总闸回话，这里摆选联系人 / 记成项目进程（T-0727） */
import { type Dispatch, type SetStateAction } from "react";
import { useRouter } from "next/navigation";
import FollowContactAsk, { useContactAsk } from "@/components/FollowContactAsk";
import { 提醒未计入 } from "@/components/NotCountedTag";
import { 短沟通话of } from "@/lib/biz-core/tri-state-quota";
import { 自动推进话of } from "@/lib/project-core/auto-advance-text";
import { 已记进程话 } from "@/lib/biz-core/follow-contact-gate-words";
import { 动作出错话 } from "@/lib/stale-deploy";
import { saveFollowUp } from "@/actions/customer-detail-actions";
import { 请画像建议 } from "@/lib/profile-suggest-event";

export function useQuickSave(x: {
  customerId: string;
  memo: string;
  setMemo: (v: string) => void;
  setQuickSaving: (v: boolean) => void;
  set速记话: Dispatch<SetStateAction<{ 话: string; 错?: boolean } | null>>;
  在推项目: { id: string }[] | null;
  存好了: () => void;
}) {
  const router = useRouter();
  const 问 = useContactAsk({ customerId: x.customerId, 忙了: x.setQuickSaving });

  async function quickSave(contactId?: string) {
    const text = x.memo.trim();
    if (!text) return;
    x.setQuickSaving(true);
    let res: Awaited<ReturnType<typeof saveFollowUp>>;
    try {
      res = await saveFollowUp({
        customerId: x.customerId,
        type: "OTHER",
        title: "",
        content: text,
        status: "已完成",
        occurredAt: new Date().toISOString(),
        // 沟通必须挂项目（11-17）：不替人挑，服务端按「能记的在推项目只有一个就挂它，几个要选、没有就拦」定；拦下时原文留在速记框里
        projectId: x.在推项目?.length === 1 ? x.在推项目[0].id : null,
        ...(contactId ? { contactId } : {}),
      });
    } catch (e) {
      // 断网 / 服务端抛错：钮回到能点，字留着
      x.set速记话({ 话: 动作出错话(e, "没保存上，请稍后重试"), 错: true });
      return;
    } finally {
      x.setQuickSaving(false);
    }
    问.收(res, contactId);
    if (!res.ok) return void x.set速记话({ 话: res.error, 错: true });
    请画像建议(res.挂到 ?? "", res.id, true); // 记完补画像（T-1355）：没挂项目时函数自己忽略
    x.存好了();
    x.setMemo("");
    // 记上了：领取了 / 不算有效沟通（客户三态 C12，照常保存不拦）写在速记框下面一行，不弹顶部提示
    const 领了 = "领取了" in res && res.领取了 ? "已领取并记下跟进，这位现在归你跟进" : "";
    const 短 = 短沟通话of(res);
    提醒未计入(res, undefined, text);
    // 顺带把名下项目按必填推了一格：一起说（不悄悄推，11-20）
    const 推 = 自动推进话of(res);
    x.set速记话(领了 || 短 || 推 ? { 话: [领了, 短, 推].filter(Boolean).join("；") } : null);
    router.refresh();
  }

  // 记成项目进程：不算跟完接力里这一位（接力.记完 不在这条路上调）
  const 缺联系人框 = 问.缺 && x.memo.trim() ? (
    <FollowContactAsk
      问={问}
      customerId={x.customerId}
      content={x.memo}
      onPick={quickSave}
      onNoted={() => {
        问.清();
        x.存好了();
        x.setMemo("");
        x.set速记话({ 话: 已记进程话 });
        router.refresh();
      }}
    />
  ) : null;

  return { quickSave: () => quickSave(), 缺联系人框 };
}
