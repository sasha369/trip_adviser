/**
 * Категории списка вещей. Backend хранит и принимает русские значения
 * (choices модели PackingItem), поэтому наружу отправляем именно их,
 * а в UI показываем перевод по i18n-ключу.
 */
export const PACKING_CATEGORIES = [
  { value: 'Одежда', slug: 'clothing', key: 'packing.category_clothing' },
  { value: 'Техника', slug: 'tech', key: 'packing.category_tech' },
  { value: 'Документы', slug: 'docs', key: 'packing.category_docs' },
  { value: 'Еда', slug: 'food', key: 'packing.category_food' },
  { value: 'Другое', slug: 'other', key: 'packing.category_other' },
]

const ALIASES = {
  clothing: 'Одежда',
  одежда: 'Одежда',
  tech: 'Техника',
  техника: 'Техника',
  docs: 'Документы',
  документы: 'Документы',
  food: 'Еда',
  еда: 'Еда',
  other: 'Другое',
  другое: 'Другое',
}

export const DEFAULT_CATEGORY = 'Другое'

export function normalizeCategory(value) {
  if (!value) return DEFAULT_CATEGORY
  const found = ALIASES[String(value).trim().toLowerCase()]
  return found ?? DEFAULT_CATEGORY
}

export function categoryKey(value) {
  const normalized = normalizeCategory(value)
  const meta = PACKING_CATEGORIES.find((item) => item.value === normalized)
  return meta?.key ?? 'packing.category_other'
}

export function categoryOrder(value) {
  const normalized = normalizeCategory(value)
  const index = PACKING_CATEGORIES.findIndex((item) => item.value === normalized)
  return index === -1 ? PACKING_CATEGORIES.length : index
}
