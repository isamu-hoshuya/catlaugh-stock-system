/**
 * 単価入力（税抜・円）の解析。小数可（例: 24.3, 13.79）。
 * - 空欄 → { value: null }
 * - 不正 → { error }
 * 全角数字・カンマ・「¥」「円」は許容して除去する。
 */
export function parseUnitPriceInput(
  raw: string,
): { value: number | null } | { error: string } {
  const normalized = raw
    .replace(/[０-９．]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[,，¥￥円\s]/g, "");
  if (normalized === "") return { value: null };
  if (!/^\d+(\.\d+)?$/.test(normalized)) {
    return { error: "単価は 0 以上の数値で入力してください（例: 24.3）。" };
  }
  const n = Number(normalized);
  if (!Number.isFinite(n) || n < 0) {
    return { error: "単価は 0 以上の数値で入力してください（例: 24.3）。" };
  }
  return { value: n };
}

/** サーバー側の検証用（数値として受け取った単価） */
export function isValidUnitPrice(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n) && n >= 0;
}
