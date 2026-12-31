/** 录音面板里「一次录音」的数据和收尾放锁（从 HoldToTalkPanel.tsx 拆出，只搬不改） */
import type { 网页录音 } from "./web-recorder";
import type { 飞书录音器 } from "./feishu-recorder";
import type { 片队列 } from "./uploader";
import type { 进度记号 } from "./rec-progress";
import { 结束锁话 } from "./panel-util";

export const 上滑取消距离 = 60;
export const 倒数毫秒 = 30_000;

export type 一次 = {
  录法: "网页" | "飞书";
  web?: 网页录音;
  fs?: 飞书录音器;
  队列: 片队列;
  令牌: string;
  每秒字节: number;
  编号: Promise<string | null>;
  段: number;
  /** 这一段交出来的全部片（传上去的也留着引用）：被拒时拼成文件给人另存 */
  片们: Blob[];
  起: number;
  结束中: boolean;
  /** 开始 / 接着录接口没成：丢掉这段时给这句，不说「已取消」 */
  失败话?: string;
  /** 这一段的片有没有存不进本机暂存（没有 IndexedDB、没登录账号、写入失败）：补段被网关拒、留片时，提示按它分两种说法 */
  存不下了?: () => boolean;
  /** 这次录音的 Web Lock：跟着这一次走，收尾真正结束（传完、finish / drop 回来或失败）才放；锁比收尾晚到手时看「完了」直接放掉 */
  放锁?: () => void;
  完了?: boolean;
  /** 网页录的「录到哪了」记号（rec-progress.ts）：收尾时停心跳；正常结束写「完」、不要了清掉 */
  记?: 进度记号;
};
/** 这一次彻底结束：放掉它的锁；之后才到手的锁（等锁慢于收尾 / 面板已关）到手即放 */
export const 放这次锁 = (x: 一次) => { x.完了 = true; const f = x.放锁; x.放锁 = undefined; f?.(); };

/** 补段传片被拒、片留着：存不下 = 没能存进本机，没用 = 再传也不会收，结束 = 这条在别处已经结束 */
export type 留片式 = { 存不下: boolean; 没用: boolean; 结束?: boolean; 因?: string | null };

/** 这一段本机或服务端还有没交完的片时，为什么不许再录；能录是 null */
export function 算锁话(存失败: boolean, 丢失败: boolean, 留片: 留片式 | null): string | null {
  return 存失败
    ? "这一段已经传到服务器，但还没保存成功：先点「重试保存」，保存好才能再录"
    : 丢失败
      ? "刚才取消这一段时没能通知服务器，这一段可能还留在草稿条里：先到草稿条保存或删掉，再回来录"
    : 留片
      ? 留片.结束 ? 结束锁话(留片.因) : 留片.没用 ? "上一段没传上去，还没处理：先到草稿条点「保存已传的」（前面录的留下）或删掉，再回来录" : (留片.存不下
        ? "这一段录音没传完，这台设备存不下它的片（浏览器不支持或空间不够），草稿条里可能没有「接着传」：到草稿条点「保存已传的」留下已传的部分，没传上的这一段要另录"
        : "这一段录音还有片没传完，片还留在这台设备上：先到草稿条点「接着传」，传完才能再录")
      : null;
}
