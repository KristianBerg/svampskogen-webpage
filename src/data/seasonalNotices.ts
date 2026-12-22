// Christmas 2026 notices. Each one shows until its end time (Swedish time) and then
// disappears by itself. Delete this file, its uses and its translation keys
// (hours_extra, hours_christmas, christmas_closed_banner, gift_exchange_banner)
// after 31 January 2027.
const endsAt = {
  // "Extraöppet mån 21 och tis 22 dec": until the end of Tue 22 Dec.
  extraOpening: '2026-12-23T00:00:00+01:00',
  // Closed 23 Dec to 6 Jan: until the end of Wed 6 Jan.
  christmasClosure: '2027-01-07T00:00:00+01:00',
  // Gifts can be exchanged until 31 Jan: until the end of Sun 31 Jan.
  giftExchange: '2027-02-01T00:00:00+01:00',
} as const

export type SeasonalNotice = keyof typeof endsAt

export function isNoticeActive(notice: SeasonalNotice, now: Date = new Date()): boolean {
  return now < new Date(endsAt[notice])
}
