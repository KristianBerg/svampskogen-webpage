import type { FreeShippingOffer, ShippingMethod } from './shippingMethodTypes'

export type { DeliveryMethod, FreeShippingOffer, ShippingMethod } from './shippingMethodTypes'

// DHL only: PostNord was ruled out (80 kr even for small packages).
export const shippingMethod: ShippingMethod = {
  id: 'dhl',
  priceOre: 7900,
  // Growing kits are heavy enough to put the parcel in DHL's next price band
  // (115 kr to us against 73 kr for the lightest parcel).
  heavyPriceOre: 11900,
  heavyCategories: ['odlingskit'],
  vatRate: 0.25,
  name: { sv: 'DHL', en: 'DHL' },
}

// Launch and Christmas offer. The last day is Sunday 13 Dec, a couple of days before
// the last order date for delivery before Christmas. Set to null to switch the offer off.
export const freeShippingOffer: FreeShippingOffer | null = {
  minSubtotalOre: 40000,
  endsAt: '2026-12-14T00:00:00+01:00',
  lastDay: { sv: '13 december', en: '13 December' },
}

export function isFreeShippingActive(now: Date = new Date()): boolean {
  return freeShippingOffer !== null && now < new Date(freeShippingOffer.endsAt)
}

// One parcel per order, so a single heavy product moves the whole order up a band.
export function regularShippingPriceOre(categories: readonly (string | undefined)[]): number {
  return categories.some((category) => category !== undefined && shippingMethod.heavyCategories.includes(category))
    ? shippingMethod.heavyPriceOre
    : shippingMethod.priceOre
}

// The Worker charges this and the cart shows it, so both read the same rule.
// The subtotal is the products only, before any discount code; the categories are
// those of the products in the order.
export function shippingPriceOre(
  subtotalOre: number,
  categories: readonly (string | undefined)[],
  now: Date = new Date(),
): number {
  if (freeShippingOffer && isFreeShippingActive(now) && subtotalOre >= freeShippingOffer.minSubtotalOre) return 0
  return regularShippingPriceOre(categories)
}
