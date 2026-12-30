/** 上一答出过建议卡时，带给下一问的记号（T-0728）：只放张数，不放客户名。放在那一答开头，服务端只留开头几百字 */
const 头 = "（这一答出过建议卡：";

export function 卡片记号(结果们: readonly ("done" | "denied" | undefined)[]): string {
  if (!结果们.length) return "";
  const 数 = (x?: "done" | "denied") => 结果们.filter((r) => r === x).length;
  const [没点, 写了, 忽略] = [数(undefined), 数("done"), 数("denied")];
  const 段 = [
    ...(没点 ? [`${没点} 张没点确认，还没写进去，在上面卡片点确认才会记`] : []),
    ...(写了 ? [`${写了} 张已写入`] : []),
    ...(忽略 ? [`${忽略} 张已忽略，没记`] : []),
  ];
  return `${头}${段.join("；")}）`;
}

/** 那一答还有卡在等人点：这时回答里提「卡片」「点确认」不是假话 */
export const 有没点的卡 = (a: string | undefined) => !!a && new RegExp(`${头}\\d+ 张没点确认`).test(a);
