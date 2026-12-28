// Date-only listings cover whole calendar days in the organizer's time zone.
// Build absolute boundaries once so browsers in different zones agree.
function localMidnight(day, zone, nextDay = false) {
  const target = Date.parse(day + 'T00:00:00Z') + (nextDay ? 86_400_000 : 0);
  const clock = new Intl.DateTimeFormat('en-US', {
    timeZone: zone, year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', hourCycle: 'h23', minute: 'numeric',
  });
  let instant = target;
  // Re-evaluate the offset if the first estimate crossed a DST transition.
  for (let i = 0; i < 2; i++) {
    const p = Object.fromEntries(clock.formatToParts(instant).map(({ type, value }) => [type, Number(value)]));
    const difference = target - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    if (!difference) break;
    instant += difference;
  }
  return instant;
}

export function eventTimes(item, zone) {
  return {
    start: item.startAt ? Date.parse(item.startAt) : localMidnight(item.startDay, zone),
    end: item.endAt ? Date.parse(item.endAt) : localMidnight(item.endDay ?? item.startDay, zone, true),
  };
}

export function groupEvents(events, now) {
  const ongoing = [], upcoming = [], recent = [];
  for (const event of events) {
    if (event.end <= now) recent.push(event);
    else if (event.start <= now) ongoing.push(event);
    else upcoming.push(event);
  }
  ongoing.sort((a, b) => a.end - b.end || a.start - b.start);
  upcoming.sort((a, b) => a.start - b.start || a.end - b.end);
  recent.sort((a, b) => b.end - a.end || b.start - a.start);
  return { ongoing, upcoming, recent };
}
