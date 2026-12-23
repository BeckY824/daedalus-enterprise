"use client";
/** 「项目退回公海」框里的线索判断（T-0895）和限额预告（E-612）。判断：线索阶段、开关「退回前判断」开着才出，三项必选一项；选「无效」不放回，转去现有的判无效 */
import ReasonChips from "@/components/ReasonChips";
import { 无效项 } from "@/lib/enterprise/return-judge-core";

export type 单条判断 = { 选项: string[]; 选: string | null };
/** 预告回来的选项；没有 = 不用问 */
export const 收判断选项 = (选项: string[] | undefined): 单条判断 | null => (选项?.length ? { 选项, 选: null } : null);
export const 是判无效 = (判: 单条判断 | null): boolean => 判?.选 === 无效项;
/** 不用问，或者选好了（选「无效」的还得自己能判） */
export const 能退回了 = (判: 单条判断 | null, 判不了: string | undefined): boolean => !判 || (!!判.选 && !(是判无效(判) && 判不了));

export default function ReturnJudgeField({ 判, 忙, 判不了, on选, 预告话 }: { 判: 单条判断 | null; 忙: boolean; /** 这个人现在判不了无效的原因 */ 判不了: string | undefined; on选: (判: 单条判断) => void; 预告话: string | null }) {
  return (
    <>
      {判 && <ReasonChips 原因={{ 选项: 判.选项, 叫: "线索判断（必选）" }} 选={判.选} 写="" disabled={忙} on选={(选) => on选({ ...判, 选 })} on写={() => {}} />}
      {判 && (
        <div className="csq-why-h">
          {!是判无效(判) ? "选的判断记在这条线索的验证记录里，线索停在哪一步不变" : 判不了 ? `你判不了无效：${判不了}。可以改选别的，或请负责人判` : "选「无效」不退回公海：下一步写无效原因，按判无效处理"}
        </div>
      )}
      {预告话 && <div className="ls-release-warn">{预告话}</div>}
    </>
  );
}
