export type ProductCategory =
  | 'home_care'
  | 'tratamentos'
  | 'coloracao'
  | 'ecotherapy'
  | 'finalizadores';

export type AccountProfileType = 'consumer' | 'professional';

export interface ProductVariant {
  id: string;
  label: string;
  detail: string;
  priceCents: number;
  costPriceCents?: number;
  salonPriceCents?: number;
  distributorPriceCents?: number;
  compareAtCents?: number;
  sku: string;
  ean?: string;
  stockQuantity?: number;
  inStock: boolean;
}

export interface ProductTechnicalSheet {
  url: string;
  fileName: string;
  sizeBytes?: number;
  updatedAt: string;
  notes?: string;
}

export interface Product {
  id: string;
  slug: string;
  name: string;
  line: string;
  category: ProductCategory;
  categoryLabel: string;
  shortDescription: string;
  description: string;
  detailedDescription?: string;
  highlights: string[];
  usage: string;
  image: string;
  secondaryImage?: string;
  isBundle?: boolean;
  tag?: string;
  weightKg?: number;
  widthCm?: number;
  heightCm?: number;
  lengthCm?: number;
  technicalSheet?: ProductTechnicalSheet;
  variants: ProductVariant[];
}

export function resolveVariantPriceCents(
  variant: Pick<
    ProductVariant,
    'priceCents' | 'salonPriceCents' | 'distributorPriceCents' | 'costPriceCents'
  >,
  profile: AccountProfileType,
  professionalDiscountRate = PROFESSIONAL_DISCOUNT_RATE
): number {
  if (profile === 'professional') {
    if (typeof variant.salonPriceCents === 'number' && variant.salonPriceCents >= 100) {
      return variant.salonPriceCents;
    }
    if (
      typeof variant.distributorPriceCents === 'number' &&
      variant.distributorPriceCents >= 100
    ) {
      return variant.distributorPriceCents;
    }
    return Math.round(variant.priceCents * (1 - professionalDiscountRate));
  }
  return variant.priceCents;
}

export const PROFESSIONAL_DISCOUNT_RATE = 0.25; // 25% tabela profissional salão (CNPJ/Certificado)
export const PIX_DISCOUNT_RATE = 0.05; // 5% OFF no Pix via InfinitePay
export const FREE_SHIPPING_THRESHOLD_CENTS = 29900; // Frete grátis acima de R$ 299,00
export const MAX_INSTALLMENTS = 12;

export const PRODUCTS: Product[] = [
  {
    id: 'all-impact-spell',
    slug: 'all-impact-spell-reconstructor',
    name: 'All Impact Spell Reconstructor',
    line: 'Engenharia Capilar',
    category: 'tratamentos',
    categoryLabel: 'Tratamentos',
    shortDescription:
      'Reconstrução molecular imediata para fios elásticos, porosos e sensibilizados por química.',
    description:
      'Desenvolvido para resgate intensivo da fibra capilar, o All Impact Spell Reconstructor repõe massa proteica e aminoácidos essenciais desde a primeira aplicação, devolvendo resistência, brilho espelhado e toque sedoso sem pesar.',
    highlights: [
      'Reposição lipídica e proteica de ação instantânea',
      'Sela cutículas e reduz porosidade pós-descoloração',
      'Uso profissional no lavatório ou manutenção home care',
    ],
    usage:
      'Após lavar os fios, retire o excesso de água com toalha e aplique mecha a mecha. Deixe agir de 5 a 10 minutos e enxágue completamente.',
    image: '/src/assets/images/product_all_impact_1796348738492.jpg',
    tag: 'Mais Vendido',
    variants: [
      {
        id: 'all-impact-300ml',
        label: '300 ml · Home Care',
        detail: 'Ideal para manutenção semanal',
        priceCents: 7744,
        compareAtCents: 8990,
        sku: 'KNZ-AI-300',
        inStock: true,
      },
      {
        id: 'all-impact-1l',
        label: '1 Litro · Lavatório Pro',
        detail: 'Alto rendimento para salões',
        priceCents: 15328,
        compareAtCents: 17900,
        sku: 'KNZ-AI-1000',
        inStock: true,
      },
    ],
  },
  {
    id: 'absolut-fluido',
    slug: 'absolut-fluido-reconstrutor',
    name: 'Absolut Fluído Reconstrutor',
    line: 'Finalização Térmica',
    category: 'finalizadores',
    categoryLabel: 'Finalizadores',
    shortDescription:
      'Fluído bifásico termoativado com proteção até 230°C, blindagem antifrizz e brilho imediato.',
    description:
      'Indispensável antes da escova ou prancha, o Absolut Fluído Reconstrutor cria um filme protetor ultraleve que preserva a hidratação interna, controla o frizz por até 48 horas e acelera o tempo de escovação.',
    highlights: [
      'Proteção térmica certificada até 230°C',
      'Ação antifrizz e desembaraço instantâneo',
      'Acabamento luminoso sem deixar resíduos oleosos',
    ],
    usage:
      'Borrife nos cabelos úmidos do comprimento às pontas antes de escovar ou finalize nos fios secos para selagem extra.',
    image: '/src/assets/images/product_absolut_fluido_1796348738034.jpg',
    tag: 'Proteção 230°C',
    variants: [
      {
        id: 'absolut-fluido-200ml',
        label: '200 ml · Spray',
        detail: 'Embalagem profissional de alta precisão',
        priceCents: 10816,
        sku: 'KNZ-AF-200',
        inStock: true,
      },
      {
        id: 'absolut-bb-200ml',
        label: '200 ml · BB Cream Finisher',
        detail: 'Versão cremosa multifuncional 10 em 1',
        priceCents: 9280,
        sku: 'KNZ-BB-200',
        inStock: true,
      },
    ],
  },
  {
    id: 'kcolor-permanente',
    slug: 'kcolor-coloracao-permanente-60ml',
    name: 'Coloração Creme KColor',
    line: 'Cor & Pigmento',
    category: 'coloracao',
    categoryLabel: 'Coloração KColor',
    shortDescription:
      'Coloração permanente com micropigmentos de alta fixação, 100% de cobertura de brancos e brilho intenso.',
    description:
      'A linha KColor entrega fidelidade absoluta de cor com baixo teor de amônia e ativos condicionantes que protegem o córtex durante o processo de oxidação, garantindo reflexos vibrantes e durabilidade superior.',
    highlights: [
      '100% de cobertura de fios brancos',
      'Micropigmentos italianos de alta durabilidade',
      'Textura cremosa de fácil emulsão 1:1,5',
    ],
    usage:
      'Misture na proporção 1:1,5 com Emulsão Oxidante Kenzza (10, 20, 30 ou 40 vol). Tempo de pausa de 35 minutos.',
    image: '/src/assets/images/product_kcolor_tube_1796348737843.jpg',
    tag: 'Linha Técnica',
    variants: [
      {
        id: 'kcolor-1-0',
        label: '1.0 Preto · 60 ml',
        detail: 'Preto profundo intenso',
        priceCents: 4448,
        sku: 'KNZ-KC-10',
        inStock: true,
      },
      {
        id: 'kcolor-4-0',
        label: '4.0 Castanho Médio · 60 ml',
        detail: 'Base natural equilibrada',
        priceCents: 3808,
        sku: 'KNZ-KC-40',
        inStock: true,
      },
      {
        id: 'kcolor-10-12',
        label: '10.12 Louro Claríssimo Pérola · 60 ml',
        detail: 'Neutralização fria e brilho perolado',
        priceCents: 3808,
        sku: 'KNZ-KC-1012',
        inStock: true,
      },
    ],
  },
  {
    id: 'ecotherapy-macadamia',
    slug: 'ecotherapy-macadamia-kit-duo',
    name: 'Ecotherapy Macadâmia Duo',
    line: 'Nutrição Botânica',
    category: 'ecotherapy',
    categoryLabel: 'Ecotherapy',
    shortDescription:
      'Shampoo nutritivo e máscara de reposição lipídica com óleo de macadâmia puro para fios ressecados.',
    description:
      'Formulado com óleos nobres prensados a frio, o Duo Ecotherapy Macadâmia higieniza suavemente sem ressecar e nutre profundamente a fibra capilar, devolvendo elasticidade, maciez e movimento natural.',
    highlights: [
      'Limpeza equilibrada livre de petrolatos e parabenos',
      'Rico em ômega 7 e antioxidantes naturais',
      'Indicado para manutenção de fios quimicamente tratados',
    ],
    usage:
      'Lave duas vezes com o Shampoo Ecotherapy. Aplique a Máscara do comprimento às pontas, enluve por 5 minutos e enxágue.',
    image: '/src/assets/images/product_ecotherapy_duo_1796348740110.jpg',
    variants: [
      {
        id: 'ecotherapy-duo-300',
        label: 'Kit Duo · 2x 300 ml',
        detail: 'Shampoo 300ml + Máscara 300ml',
        priceCents: 10208,
        compareAtCents: 11800,
        sku: 'KNZ-ECO-DUO',
        inStock: true,
      },
      {
        id: 'ecotherapy-active-300',
        label: 'Active Prolong · 2x 300 ml',
        detail: 'Para manutenção pós-alisamento e química',
        priceCents: 10848,
        sku: 'KNZ-ECO-ACT',
        inStock: true,
      },
    ],
  },
  {
    id: 'bioplastia-deep-crystal',
    slug: 'bioplastia-capilar-deep-crystal',
    name: 'Bioplastia Capilar Deep Crystal',
    line: 'Alinhamento & Salão',
    category: 'tratamentos',
    categoryLabel: 'Tratamentos',
    shortDescription:
      'Sistema profissional em dois passos de realinhamento térmico, redução de volume e brilho tridimensional.',
    description:
      'Protocolo completo de engenharia capilar para salões de alto padrão. Promove alinhamento natural das cutículas, controle absoluto de volume e reposição de queratina biomimética sem ardência ou fumaça.',
    highlights: [
      'Rendimento médio de 18 a 22 aplicações profissionais',
      'Fórmula orgânica enriquecida com aminoácidos e cacau',
      'Compatível com cabelos coloridos e descoloridos',
    ],
    usage:
      'Passo 1: higienize com Shampoo Dilatador. Passo 2: aplique o Ativo Bioplastia respeitando 1cm da raiz, pause 40 min, escove e pranche mechas finas.',
    image: '/src/assets/images/product_bioplastia_kit_1796348742812.jpg',
    tag: 'Uso Salão',
    variants: [
      {
        id: 'bioplastia-2x1l',
        label: 'Kit Profissional · 2x 1 Litro',
        detail: 'Shampoo Preparatório 1L + Ativo 1L',
        priceCents: 28990,
        compareAtCents: 33900,
        sku: 'KNZ-BIO-2L',
        inStock: true,
      },
      {
        id: 'bioplastia-ativo-1l',
        label: 'Ativo Individual · 1 Litro',
        detail: 'Reposição de bancada para salão',
        priceCents: 19850,
        sku: 'KNZ-BIO-1L',
        inStock: true,
      },
    ],
  },
  {
    id: 'ritual-resgate-absolut',
    slug: 'kit-ritual-resgate-all-impact-absolut',
    name: 'Ritual Resgate & Blindagem',
    line: 'Kit Curadoria K\'enzza',
    category: 'finalizadores',
    categoryLabel: 'Finalizadores',
    shortDescription:
      'Combinação dos dois best-sellers K\'enzza: All Impact Reconstructor 300ml + Absolut Fluído 200ml.',
    description:
      'O protocolo completo para transformar cabelos fragilizados em casa ou no salão. Reconstrução profunda no banho com All Impact seguida de selagem e proteção térmica 230°C com o Absolut Fluído.',
    highlights: [
      'Economia exclusiva no kit combinado',
      'Protocolo completo em 2 passos rápidos',
      'Frete otimizado e envio imediato',
    ],
    usage:
      'Aplique All Impact no banho por 5 minutos, enxágue e finalize borrifando Absolut Fluído antes de secar.',
    image: '/src/assets/images/product_all_impact_1796348738492.jpg',
    secondaryImage: '/src/assets/images/product_absolut_fluido_1796348738034.jpg',
    isBundle: true,
    tag: 'Kit Exclusivo',
    variants: [
      {
        id: 'ritual-home-care',
        label: 'Kit Home Care · 300ml + 200ml',
        detail: 'All Impact 300ml + Absolut Fluído 200ml',
        priceCents: 16990,
        compareAtCents: 18560,
        sku: 'KNZ-KIT-HC',
        inStock: true,
      },
      {
        id: 'ritual-pro-1l',
        label: 'Kit Bancada · 1L + 200ml',
        detail: 'All Impact 1L + Absolut Fluído 200ml',
        priceCents: 24290,
        compareAtCents: 26144,
        sku: 'KNZ-KIT-PRO',
        inStock: true,
      },
    ],
  },
];

export function getUnitPriceCents(
  basePriceCents: number,
  profile: AccountProfileType
): number {
  if (profile === 'professional') {
    return Math.round(basePriceCents * (1 - PROFESSIONAL_DISCOUNT_RATE));
  }
  return basePriceCents;
}

export function formatBRL(cents: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(cents / 100);
}

export function findCatalogVariant(productId: string, variantId: string) {
  const product = PRODUCTS.find((p) => p.id === productId);
  if (!product) return null;
  const variant = product.variants.find((v) => v.id === variantId);
  if (!variant) return null;
  return { product, variant };
}
