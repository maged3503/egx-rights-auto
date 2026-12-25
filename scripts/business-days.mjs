export function cairoDate(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function previousBusinessDay(isoDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(isoDate))) {
    throw new Error(`Invalid ISO date: ${isoDate}`);
  }
  const date = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== isoDate) {
    throw new Error(`Invalid calendar date: ${isoDate}`);
  }
  do {
    date.setUTCDate(date.getUTCDate() - 1);
  } while (date.getUTCDay() === 5 || date.getUTCDay() === 6);
  return date.toISOString().slice(0, 10);
}
