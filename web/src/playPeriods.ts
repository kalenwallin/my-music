type Counts = Record<string, number>;
type History = Record<string, Counts>;

export function playPeriods(history: History = {}, today: Date) {
  const year = today.getFullYear();
  const years = new Set<string>();
  for (const [day, counts] of Object.entries(history)) {
    if (Object.values(counts).some((n) => n > 0)) years.add(day.slice(0, 4));
  }
  const months = Array.from({ length: 12 }, (_, i) => {
    const month = 11 - i;
    const name = new Date(year, month, 1).toLocaleString("en-US", { month: "short" });
    return {
      id: year + "-" + String(month + 1).padStart(2, "0"),
      label: name + " '" + String(year).slice(-2),
    };
  });
  const current = months.splice(11 - today.getMonth(), 1)[0];
  return [
    { id: "all", label: "All time" },
    { id: "7", label: "7 days" },
    { id: "30", label: "30 days" },
    current,
    ...[...years]
      .sort()
      .reverse()
      .map((id) => ({ id, label: id })),
    ...months,
  ];
}

export function periodCounts(history: History = {}, period: string, today: Date) {
  // Android stores local calendar dates. Compare day boundaries independently of DST.
  const end = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const rolling = period === "7" || period === "30";
  const out: Counts = {};
  for (const [day, values] of Object.entries(history)) {
    const date = Date.parse(day);
    if (date > end) continue;
    if (rolling ? date <= end - Number(period) * 86400000 : !day.startsWith(period + "-")) continue;
    for (const [id, n] of Object.entries(values)) out[id] = (out[id] || 0) + n;
  }
  return out;
}
