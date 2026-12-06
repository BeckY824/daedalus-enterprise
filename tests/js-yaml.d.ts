// js-yaml 4 不带类型、仓库也没装 @types/js-yaml：只声明守卫测试用到的 load
declare module "js-yaml" {
  export function load(input: string): unknown;
  const yaml: { load(input: string): unknown };
  export default yaml;
}
