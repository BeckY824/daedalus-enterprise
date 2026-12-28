import dayjs from "dayjs";

const 北京第几天 = (t: dayjs.Dayjs) => Math.floor((t.valueOf() + 8 * 3_600_000) / 86_400_000);

/**
 * 记沟通的时间落在将来（T-1410）：早上粘昨晚的聊天，里面只有「22:12」没有日期，模型会按今天写，点确认报「不能在未来」。
 * 只挪「和现在同一个北京日、又晚于现在」的；明写了明天或更远的不猜，原样交给确认时那道拦。
 */
export function 沟通不在将来(at: string, 现在 = dayjs()): string {
  const t = dayjs(at);
  if (!at || !t.isValid() || t.diff(现在) <= 60_000 || 北京第几天(t) !== 北京第几天(现在)) return at;
  return t.subtract(1, "day").toISOString();
}
