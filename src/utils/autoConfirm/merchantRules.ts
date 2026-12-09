/**
 * Normaliza un nombre de comercio: quita acentos, pasa a minúsculas es-CO y
 * colapsa espacios repetidos.
 */
export function normalizeMerchant(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('es-CO')
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * Limpia prefijos habituales de pasarelas de pago, datáfonos y sufijos societarios
 * para emparejar contra historial y reglas de comercio.
 */
export function cleanMerchantForAnalysis(value: string): string {
  let cleaned = normalizeMerchant(value);
  if (!cleaned) return '';

  cleaned = cleaned
    .replace(
      /^(?:bold|dlo?|payu|wompi|mercadopago|mp|stripe|sq|sumup|google|apple\.com\/bill)\s*[*·\-:]+\s*/i,
      '',
    )
    .replace(
      /^(?:compra\s+en|pago\s+en|pago\s+a|transferencia\s+a|compra\s+pos|compra)\s+/i,
      '',
    );

  cleaned = cleaned
    .replace(/(?:^|\s)(?:s\.?a\.?s\.?|s\.?a\.?|ltda\.?|inc\.?|llc\.?)(?=\s|$)/gi, ' ')
    .replace(/(?:\s+(?:suc(?:ursal)?|local|loc|terminal|term|pos)\s*#?\d+|\s+#\d+)$/i, '')
    .replace(/[*"']/g, ' ')
    .replace(/^[.,;:\-\s]+|[.,;:\-\s]+$/g, '')
    .trim()
    .replace(/\s+/g, ' ');

  return cleaned || normalizeMerchant(value);
}

export function recordCount(
  map: Map<string, Map<string, number>>,
  key: string,
  value: string,
): void {
  if (!key || !value) return;
  const counts = map.get(key) ?? new Map<string, number>();
  counts.set(value, (counts.get(value) ?? 0) + 1);
  map.set(key, counts);
}

export function pickMostFrequentKey(counts: Map<string, number> | undefined): string | null {
  if (!counts || counts.size === 0) return null;
  let best: string | null = null;
  let bestCount = -1;
  for (const [key, count] of counts) {
    if (count > bestCount || (count === bestCount && best !== null && key < best)) {
      best = key;
      bestCount = count;
    }
  }
  return best;
}

export function containsWholePhrase(haystack: string, needle: string): boolean {
  if (!haystack || !needle) return false;
  if (haystack === needle) return true;
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|\\b|\\s)${escaped}(?:$|\\b|\\s)`).test(haystack);
}

export const MERCHANT_PATTERN_RULES: ReadonlyArray<{
  keywords: readonly string[];
  category: string;
}> = [
  {
    keywords: [
      'uber eats', 'didi food', 'rappi', 'ifood',
      'd1', 'tiendas d1', 'ara', 'tiendas ara', 'exito', 'olimpica', 'jumbo',
      'carulla', 'makro', 'alkosto', 'surtimax', 'merqueo', 'euro supermercado',
      'justo & bueno', 'justo y bueno', 'supermercado', 'minimarket', 'fruver',
      'panaderia', 'pasteleria', 'reposteria', 'cafeteria', 'heladeria', 'popsy',
      'mcdonald', 'burger king', 'el corral', 'presto', 'restaurante', 'asadero',
      'pizzeria', 'sushi', 'frisby', 'kfc', 'crepes', 'wok', 'archies', 'subway',
      'domino', 'papa john', 'little caesars', 'kokoriko', 'ppc', 'juan valdez',
      'starbucks', 'tostao', 'oma', 'cosechas', 'dunkin',
    ],
    category: 'Alimentación',
  },
  {
    keywords: [
      'uber', 'didi', 'cabify', 'beat', 'indrive', 'picap', 'yango', 'taxi',
      'terpel', 'primax', 'biomax', 'texaco', 'esso', 'mobil', 'zeuss',
      'gasolina', 'estacion de servicio', 'flypass', 'gopass', 'peaje',
      'parqueadero', 'parking', 'metro de medellin', 'civica', 'transmilenio',
      'tullave', 'sitp', 'avianca', 'latam', 'wingo', 'jetsmart', 'copa airlines',
      'pinbus', 'redbus',
    ],
    category: 'Transporte',
  },
  {
    keywords: [
      'comcel', 'claro', 'movistar', 'tigo', 'wom', 'virgin mobile', 'etb',
      'epm', 'une', 'enel', 'codensa', 'vanti', 'acueducto', 'triple a',
      'air-e', 'afinia', 'gases de occidente', 'efigas', 'surtigas', 'emcali',
      'directv', 'aws', 'google cloud', 'icloud', 'google one', 'microsoft 365',
    ],
    category: 'Servicios',
  },
  {
    keywords: [
      'farmacia', 'drogueria', 'cruz verde', 'farmatodo', 'la rebaja', 'pasteur',
      'cafam', 'colsubsidio', 'locatel', 'bella piel', 'medipiel', 'sura',
      'sanitas', 'compensar', 'clinica', 'hospital', 'laboratorio', 'odontologia',
      'optica', 'smart fit', 'smartfit', 'bodytech', 'spinning center', 'action black',
    ],
    category: 'Salud',
  },
  {
    keywords: [
      'openai', 'chatgpt', 'anthropic', 'claude', 'cursor', 'platzi', 'udemy',
      'coursera', 'duolingo', 'edteam', 'domestika', 'universidad', 'colegio',
      'instituto', 'libreria nacional', 'panamericana',
    ],
    category: 'Educación',
  },
  {
    keywords: [
      'netflix', 'spotify', 'disney', 'hbo', 'max', 'prime video', 'amazon prime',
      'youtube premium', 'crunchyroll', 'paramount', 'apple tv', 'apple music',
      'deezer', 'playstation', 'xbox', 'nintendo', 'steam', 'epic games',
      'riot games', 'cine colombia', 'cinecolombia', 'cinemark', 'procinal',
      'royal films', 'cinepolis', 'tuboleta', 'eticket', 'taquillalive',
    ],
    category: 'Entretenimiento',
  },
  {
    keywords: [
      'homecenter', 'sodimac', 'easy', 'ikea', 'tugo', 'ferreteria',
      'arriendo', 'administracion', 'conjunto residencial',
    ],
    category: 'Vivienda',
  },
  {
    keywords: [
      'mercadolibre', 'mercado libre', 'amazon', 'aliexpress', 'temu', 'shein',
      'falabella', 'ktronix', 'alkomprar', 'ishop', 'mac center', 'zara',
      'bershka', 'stradivarius', 'pull & bear', 'h&m', 'arturo calle', 'gef',
      'punto blanco', 'baby fresh', 'mattelsa', 'koaj', 'offcorss', 'tennis',
      'studio f', 'velez', 'bosi', 'adidas', 'nike', 'puma', 'decathlon',
      'miniso', 'dollarcity',
    ],
    category: 'Compras Personales',
  },
  {
    keywords: ['floristeria', 'jugueteria', 'pepeganga'],
    category: 'Regalos',
  },
];

export const BANK_PACKAGE_KEYWORDS: ReadonlyArray<{
  packageToken: string;
  accountKeywords: readonly string[];
}> = [
  { packageToken: 'nequi', accountKeywords: ['nequi'] },
  { packageToken: 'daviplata', accountKeywords: ['daviplata'] },
  { packageToken: 'nu', accountKeywords: ['nu', 'nubank'] },
  { packageToken: 'bancolombia', accountKeywords: ['bancolombia'] },
  { packageToken: 'davivienda', accountKeywords: ['davivienda'] },
  { packageToken: 'bbva', accountKeywords: ['bbva'] },
  { packageToken: 'colpatria', accountKeywords: ['colpatria', 'scotiabank'] },
  { packageToken: 'scotiabank', accountKeywords: ['scotiabank', 'colpatria'] },
  { packageToken: 'avvillas', accountKeywords: ['av villas', 'avvillas'] },
  { packageToken: 'bogota', accountKeywords: ['banco de bogota', 'bogota'] },
  { packageToken: 'occidente', accountKeywords: ['occidente'] },
  { packageToken: 'popular', accountKeywords: ['popular'] },
  { packageToken: 'lulo', accountKeywords: ['lulo'] },
  { packageToken: 'rappi', accountKeywords: ['rappipay', 'rappi'] },
  { packageToken: 'uala', accountKeywords: ['uala'] },
  { packageToken: 'movii', accountKeywords: ['movii'] },
  { packageToken: 'dale', accountKeywords: ['dale'] },
];
