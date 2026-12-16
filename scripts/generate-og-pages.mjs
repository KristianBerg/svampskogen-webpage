// Generates static HTML files for routes that need their own Open Graph
// preview (title/description/image) when shared on social media. GitHub
// Pages serves whatever file sits at a given path, and Facebook's crawler
// never executes JavaScript, so a per-route file with baked-in <meta> tags
// is the only way to get a distinct preview without running a server.
// React still renders the page normally for real visitors.
//
// Each page also gets plain readable content inside #root (see
// lib/staticPageContent.mjs) for crawlers that don't run JavaScript.
import { existsSync } from 'node:fs'
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import {
  aboutBody,
  courseBody,
  escapeHtml,
  formatPrice,
  privacyBody,
  productBody,
  returnsBody,
  storeBody,
  withdrawBody,
} from './lib/staticPageContent.mjs'
import { llmsTxt, storeFromTemplate } from './lib/llmsTxt.mjs'
import { merchantFeed } from './lib/merchantFeed.mjs'

const distDir = path.resolve(import.meta.dirname, '..', 'dist')
const catalogPath = path.resolve(import.meta.dirname, '..', 'src', 'data', 'products.json')
const categoriesPath = path.resolve(import.meta.dirname, '..', 'src', 'data', 'categories.json')
const siteUrl = 'https://svampskogen.com'
const maxDescriptionLength = 160

// On since the store launched. Turn off to stop publishing a static page and
// sitemap entry per product.
const generateProductPages = true

// Each page is a .html file, not <route>/index.html: Pages serves a .html file
// with 200 at the extensionless path, while a directory URL gets a 301 to its
// trailing-slash form, which redirects away from the canonical URL.
const staticPages = [
  {
    route: 'course',
    outputFile: 'course.html',
    title: 'Kurser och turer – Svampskogen',
    description:
      'Säsongens svampkurser är avslutade. Nya kurser kommer under svampsäsongen 2027.',
    image: `${siteUrl}/og/course.jpg`,
    body: courseBody(),
  },
  {
    route: 'about',
    outputFile: 'about.html',
    title: 'Om oss – Svampskogen',
    description:
      'Svampskogen är en specialbutik för svampplockning och friluftsliv i Mitt Möllan i Malmö. Öppettider, kontakt och mer om butiken.',
    image: `${siteUrl}/og/home.jpg`,
    body: aboutBody(),
  },
  {
    route: 'returns',
    outputFile: 'returns.html',
    title: 'Retur och villkor – Svampskogen',
    description: 'Ångerrätt, reklamation, leverans och köpvillkor för Svampskogens webbutik.',
    image: `${siteUrl}/og/home.jpg`,
    body: returnsBody(),
  },
  {
    route: 'withdraw',
    outputFile: 'withdraw.html',
    title: 'Ångra köp – Svampskogen',
    description: 'Ångra ditt köp från Svampskogens webbutik.',
    image: `${siteUrl}/og/home.jpg`,
    body: withdrawBody(),
    // A form, not something anyone searches for. Also left out of the sitemap.
    noindex: true,
  },
  {
    route: 'privacy',
    outputFile: 'privacy.html',
    title: 'Integritetspolicy – Svampskogen',
    description: 'Så behandlar Svampskogen dina personuppgifter.',
    image: `${siteUrl}/og/home.jpg`,
    body: privacyBody(),
  },
]

function replaceTag(html, pattern, replacement) {
  if (!pattern.test(html)) {
    throw new Error(`Expected to find ${pattern} in template`)
  }
  return html.replace(pattern, () => replacement)
}

function productDescription(product) {
  const text = product.description.sv.replace(/\s+/g, ' ').trim()
  if (!text) {
    return `${product.name.sv} från Svampskogen, din butik i Malmö för svampplockning och friluftsliv.`
  }
  if (text.length <= maxDescriptionLength) return text

  const cut = text.slice(0, maxDescriptionLength - 1)
  const lastSpace = cut.lastIndexOf(' ')
  return `${(lastSpace > 0 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:.]+$/, '')}…`
}

// Matches the policy on the returns page (src/locales/sv/translation.json,
// returns_*), the DHL rates in src/data/shippingMethods.ts and the shipping
// rate table in Google Merchant Center. Update together.
const shippingPriceSek = 79
const heavyShippingPriceSek = 119
const heavyShippingCategories = ['odlingskit']
const offerPolicies = (product) => ({
  shippingDetails: {
    '@type': 'OfferShippingDetails',
    shippingRate: {
      '@type': 'MonetaryAmount',
      value: heavyShippingCategories.includes(product.category) ? heavyShippingPriceSek : shippingPriceSek,
      currency: 'SEK',
    },
    shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'SE' },
    deliveryTime: {
      '@type': 'ShippingDeliveryTime',
      handlingTime: { '@type': 'QuantitativeValue', minValue: 0, maxValue: 4, unitCode: 'DAY' },
      transitTime: { '@type': 'QuantitativeValue', minValue: 1, maxValue: 3, unitCode: 'DAY' },
    },
  },
  hasMerchantReturnPolicy: {
    '@type': 'MerchantReturnPolicy',
    applicableCountry: 'SE',
    returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
    merchantReturnDays: 14,
    returnMethod: ['https://schema.org/ReturnByMail', 'https://schema.org/ReturnInStore'],
    returnFees: 'https://schema.org/ReturnFeesCustomerResponsibility',
    merchantReturnLink: `${siteUrl}/returns`,
  },
})

// Product photos are numbered 1-full.webp, 2-full.webp, ... (see src/lib/productImages.ts).
async function productPhotoPaths(slug) {
  const dir = path.join(distDir, 'products', slug)
  if (!existsSync(dir)) return []
  return (await readdir(dir))
    .map((file) => file.match(/^(\d+)-full\.webp$/))
    .filter(Boolean)
    .sort((a, b) => Number(a[1]) - Number(b[1]))
    .map((match) => `products/${slug}/${match[0]}`)
}

// schema.org Product markup, so search engines can show price and stock, and so
// crawlers that don't run JavaScript still get the full product facts.
function productJsonLd(product, url, photoPaths, categoryNames) {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name.sv,
    description: product.description.sv.replace(/\s+/g, ' ').trim() || undefined,
    sku: product.slug,
    brand: product.brand ? { '@type': 'Brand', name: product.brand } : undefined,
    gtin: product.gtin,
    url,
    image: photoPaths.length > 0 ? photoPaths.map((photo) => `${siteUrl}/${photo}`) : undefined,
    category: categoryNames.get(product.category),
    offers: {
      '@type': 'Offer',
      url,
      price: (product.priceOre / 100).toFixed(2),
      priceCurrency: 'SEK',
      availability: product.inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      itemCondition: 'https://schema.org/NewCondition',
      seller: { '@type': 'Organization', name: 'Svampskogen', url: `${siteUrl}/` },
      ...offerPolicies(product),
    },
  }
  // "<" is escaped so catalog text can never close the script tag.
  return JSON.stringify(data, null, 2).replace(/</g, '\\u003c')
}

// Same filter as src/data/products.ts, read as JSON because this runs under plain Node.
async function readCatalog() {
  const catalog = JSON.parse(await readFile(catalogPath, 'utf8'))
  const categories = JSON.parse(await readFile(categoriesPath, 'utf8'))
  return { products: catalog.filter((product) => product.published), categories }
}

async function buildProductPages({ products, categories }) {
  const categoryNames = new Map(categories.map((category) => [category.id, category.name.sv]))

  return Promise.all(
    products.map(async (product) => {
      const page = {
        route: `store/${product.slug}`,
        // Not <slug>/index.html: Pages answers a directory URL with a 301 to the
        // trailing-slash form, which would redirect away from the canonical URL.
        // A .html file is served with 200 at the extensionless path.
        outputFile: `store/${product.slug}.html`,
        title: `${product.name.sv} – Svampskogen`,
        description: productDescription(product),
        image: `${siteUrl}/og/home.jpg`,
      }

      const photoPaths = await productPhotoPaths(product.slug)
      if (photoPaths.length > 0) {
        // The template declares home.jpg's 1200x630, which photos don't share.
        const { width, height } = await sharp(path.join(distDir, photoPaths[0])).metadata()
        page.image = `${siteUrl}/${photoPaths[0]}`
        page.imageSize = { width, height }
      }
      page.jsonLd = productJsonLd(product, `${siteUrl}/${page.route}`, photoPaths, categoryNames)
      const photo = page.imageSize && { path: photoPaths[0], ...page.imageSize }
      page.body = productBody(product, categoryNames.get(product.category), photo)
      return page
    }),
  )
}

// public/sitemap.xml lists the fixed routes. Product URLs are added here so the
// sitemap always matches the pages this script actually emitted.
async function addToSitemap(pages) {
  const sitemapPath = path.join(distDir, 'sitemap.xml')
  const entries = pages.map((page) => `  <url>\n    <loc>${siteUrl}/${page.route}</loc>\n  </url>\n`).join('')
  const sitemap = await readFile(sitemapPath, 'utf8')
  await writeFile(sitemapPath, replaceTag(sitemap, /<\/urlset>/, `${entries}</urlset>`))
}

function withBody(html, body) {
  return replaceTag(html, /<div id="root"><\/div>/, `<div id="root">\n${body}\n    </div>`)
}

async function main() {
  // dist/index.html is the template for every page and gets the front page's
  // content last, so read it before anything is written. 404.html was copied
  // from it by postbuild and stays empty: it serves /cart, /checkout/* and
  // unknown URLs, which shouldn't carry the product list.
  const templatePath = path.join(distDir, 'index.html')
  const template = await readFile(templatePath, 'utf8')
  const catalog = await readCatalog()
  const productPages = generateProductPages ? await buildProductPages(catalog) : []
  const pages = [...staticPages, ...productPages]

  for (const page of pages) {
    const url = `${siteUrl}/${page.route}`
    const title = escapeHtml(page.title)
    const description = escapeHtml(page.description)
    let html = template
    html = replaceTag(html, /<title>.*?<\/title>/, `<title>${title}</title>`)
    html = replaceTag(html, /<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${url}" />`)
    html = replaceTag(html, /<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${description}" />`)
    html = replaceTag(html, /<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${title}" />`)
    html = replaceTag(
      html,
      /<meta property="og:description" content="[^"]*" \/>/,
      `<meta property="og:description" content="${description}" />`,
    )
    html = replaceTag(html, /<meta property="og:url" content="[^"]*" \/>/, `<meta property="og:url" content="${url}" />`)
    html = replaceTag(html, /<meta property="og:image" content="[^"]*" \/>/, `<meta property="og:image" content="${page.image}" />`)
    if (page.imageSize) {
      html = replaceTag(html, /<meta property="og:image:width" content="[^"]*" \/>/, `<meta property="og:image:width" content="${page.imageSize.width}" />`)
      html = replaceTag(html, /<meta property="og:image:height" content="[^"]*" \/>/, `<meta property="og:image:height" content="${page.imageSize.height}" />`)
    }
    html = replaceTag(html, /<meta name="twitter:title" content="[^"]*" \/>/, `<meta name="twitter:title" content="${title}" />`)
    html = replaceTag(
      html,
      /<meta name="twitter:description" content="[^"]*" \/>/,
      `<meta name="twitter:description" content="${description}" />`,
    )
    html = replaceTag(html, /<meta name="twitter:image" content="[^"]*" \/>/, `<meta name="twitter:image" content="${page.image}" />`)
    if (page.noindex) {
      html = replaceTag(html, /<\/head>/, `  <meta name="robots" content="noindex" />\n  </head>`)
    }
    if (page.jsonLd) {
      html = replaceTag(html, /<\/head>/, `  <script type="application/ld+json">\n${page.jsonLd}\n    </script>\n  </head>`)
    }
    html = withBody(html, page.body)

    const outputPath = path.join(distDir, page.outputFile)
    await mkdir(path.dirname(outputPath), { recursive: true })
    await writeFile(outputPath, html)
  }

  await addToSitemap(productPages)
  await writeFile(
    path.join(distDir, 'llms.txt'),
    llmsTxt({
      siteUrl,
      store: storeFromTemplate(template),
      products: generateProductPages ? catalog.products : [],
      categories: catalog.categories,
      pages: staticPages
        .filter((page) => !page.noindex)
        .map((page) => ({ ...page, linkText: page.title.replace(/ – Svampskogen$/, '') })),
      shippingPriceSek,
      heavyShippingPriceSek,
      // Plain spaces: the non-breaking one Intl puts before "kr" means nothing in Markdown.
      formatPrice: (amountOre) => formatPrice(amountOre).replace(/\s/g, ' '),
    }),
  )
  // Follows generateProductPages: every feed item links to its product page.
  const feedProducts = generateProductPages ? catalog.products : []
  const photoPathsBySlug = new Map(
    await Promise.all(feedProducts.map(async (product) => [product.slug, await productPhotoPaths(product.slug)])),
  )
  await writeFile(
    path.join(distDir, 'merchant-feed.xml'),
    merchantFeed({
      siteUrl,
      products: feedProducts,
      categories: catalog.categories,
      photoPathsBySlug,
      heavyShippingCategories,
    }),
  )
  const storeProducts = generateProductPages ? catalog.products : []
  await writeFile(templatePath, withBody(template, storeBody(storeProducts, catalog.categories)))
}

main()
