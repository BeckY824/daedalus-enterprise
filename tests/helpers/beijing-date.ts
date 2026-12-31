/**
 * 测试里造「今天 / 明天 / N 天前」用这个，不要 new Date() 转 ISO 串再截前 10 位：
 * 那样取到的是 UTC 的日子，北京 0:00–8:00（= GMT 16–24 点）时比业务的「今天」早一天，断言「今天 / 未来」的用例就红。
 * 这里和业务代码走同一个业务钟（lib/business-clock），业务按哪天算、测试就按哪天造。
 * tests/utc-date-cap.test.ts 守着：tests/ 里 UTC 取日的写法只减不增。
 */
import { businessDayjs, businessValueOf } from "@/lib/business-clock";
import { 是国家放假日 } from "@/lib/enterprise/cn-workday";

/** 业务今天往后数 n 天（负数往前），YYYY-MM-DD */
export function 北京日期(偏移天数 = 0): string {
  return businessDayjs().add(偏移天数, "day").format("YYYY-MM-DD");
}

/** 某个时刻落在业务日历的哪一天，YYYY-MM-DD */
export function 北京日(时刻: Date | number): string {
  return businessDayjs(时刻).format("YYYY-MM-DD");
}

/**
 * 固定时刻（北京时间）："YYYY-MM-DD"、"YYYY-MM-DD HH:mm"、"YYYY-MM-DDTHH:mm[:ss]"。
 * 用数字毫秒构造，不走 new Date(串)：给「注入的固定时钟 / 现在入参」用，和真实今天无关。
 */
export function 北京时刻(串: string): Date {
  const [日, 时分 = "00:00"] = 串.replace("T", " ").split(" ");
  const [时, 分 = 0, 秒 = 0] = 时分.split(":").map(Number);
  const 毫秒 = businessValueOf(日) + 时 * 3_600_000 + 分 * 60_000 + 秒 * 1000;
  if (!Number.isFinite(毫秒)) throw new Error(`北京时刻 解析不出来：${JSON.stringify(串)}`);
  return new Date(毫秒);
}

/** 从 day 往前找一个周五，前后（往前 10 天、往后 10 天）都没有国家放假：汇率用例的锚点，放假表怎么录都不影响结果 */
export function 无节假日的周五(day: string): string {
  const 加 = (d: string, n: number): string => 北京日(北京时刻(d).getTime() + n * 86_400_000);
  const 可用 = (d: string): boolean =>
    new Date(`${d}T00:00:00Z`).getUTCDay() === 5 && Array.from({ length: 21 }, (_, i) => 加(d, i - 10)).every((x) => !是国家放假日(x));
  let d = day;
  while (!可用(d)) d = 加(d, -1);
  return d;
}
