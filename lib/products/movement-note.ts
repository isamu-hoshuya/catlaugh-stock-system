const PREFIX = /^(入庫|出庫)(?: — ([\s\S]*))?$/;

/** stock_movements.note に保存する1行 */
export function buildStockMovementNote(
  direction: "in" | "out",
  userMemo: string | null | undefined,
): string {
  const label = direction === "in" ? "入庫" : "出庫";
  const m = userMemo?.trim();
  if (!m) return label;
  return `${label} — ${m}`;
}

/** 保存済みの note から「入庫 — 」「出庫 — 」を除いたメモ部分を取り出す */
export function extractMovementMemo(note: string | null): string {
  if (!note) return "";
  const m = PREFIX.exec(note);
  return m ? (m[2] ?? "") : note;
}
