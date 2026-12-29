/** 底座给复盘页用的「主题」一档（解耦，T-1706）：看板包不直接引教练包，从这里走 */
import { 教练主题口 } from "@/packs/coach-topics";

export const 复盘主题of = (...参: Parameters<typeof 教练主题口.复盘主题of>): ReturnType<typeof 教练主题口.复盘主题of> => 教练主题口.复盘主题of(...参);
