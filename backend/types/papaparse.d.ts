declare module "papaparse" {
  export type ParseError = { row: number; message: string; code: string };
  export type ParseResult<T> = {
    data: T[];
    errors: ParseError[];
    meta: { fields?: string[] };
  };
  export function parse<T>(
    input: string,
    config: {
      header: true;
      skipEmptyLines: boolean | "greedy";
      transformHeader?: (header: string) => string;
    },
  ): ParseResult<T>;
  const Papa: { parse: typeof parse };
  export default Papa;
}
