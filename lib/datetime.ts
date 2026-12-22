/** 東京日付の今日を YYYY-MM-DD */
export function todayIsoDateInTokyo(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** 直近に終わった決算日（10月末決算）を YYYY-MM-DD */
export function lastFiscalYearEnd(todayIso: string = todayIsoDateInTokyo()): string {
  const year = Number(todayIso.slice(0, 4));
  const thisYearEnd = `${year}-10-31`;
  return todayIso > thisYearEnd ? thisYearEnd : `${year - 1}-10-31`;
}
