import type { AgentId, RunStatus } from './types'

export interface AgentMeta {
  id: AgentId
  title: string
  emoji: string
  /** Основной цвет агента — свечение карточки, частицы на рёбрах, тепловая карта. */
  color: string
  trigger: string
  /** Для агентов по расписанию — строка на карточке вместо отдельного узла-таймера. */
  schedule?: string
  description: string
}

export const AGENTS: Record<AgentId, AgentMeta> = {
  shopping: {
    id: 'shopping',
    title: 'Покупки',
    emoji: '🛒',
    color: '#3d8bff',
    trigger: 'по сообщению: «купи», «найди», «закажи»',
    description: 'Топ-5 по цене, рейтингу и отзывам на Ozon, WB и Я.Маркете',
  },
  grocery: {
    id: 'grocery',
    title: 'Продукты',
    emoji: '🥕',
    color: '#4cc96b',
    trigger: 'по сообщению: «продукты», «вкусвилл»',
    description: 'Собирает корзину во ВкусВилле через официальный MCP',
  },
  travel: {
    id: 'travel',
    title: 'Поездки',
    emoji: '🚆',
    color: '#26c6da',
    trigger: 'по сообщению: «билет», «поезд», «самолёт»',
    description: 'Ищет поезда, рейсы и автобусы на Туту, даёт ссылку на покупку',
  },
  booking: {
    id: 'booking',
    title: 'Жильё',
    emoji: '🏡',
    color: '#ff8a65',
    trigger: 'по сообщению: «отель», «квартира», «коттедж», «посуточно»',
    description: 'Топ-3 на Суточно, Островке, Авито и Туту + риски и рекомендация',
  },
  nearby: {
    id: 'nearby',
    title: 'Рядом',
    emoji: '📍',
    color: '#f06292',
    trigger: 'по сообщению: «кафе», «аптека», «… рядом», геопозиция',
    description: 'Места в OpenStreetMap: адрес, часы из OSM и сколько идти пешком',
  },
  documents: {
    id: 'documents',
    title: 'Документы',
    emoji: '📄',
    color: '#64d8cb',
    trigger: 'файл до 10 МБ с уникальным словом «почитай»',
    description: 'Читает PDF, DOCX, TXT, MD, CSV, JSON, HTML и RTF; содержимое не пишет в журнал',
  },
  reminders: {
    id: 'reminders',
    title: 'Напоминания',
    emoji: '⏰',
    color: '#ffd166',
    trigger: '«напомни…», «мои напоминания», «отмени…»',
    schedule: '⏰ доставка каждую минуту',
    description: 'Kimi разбирает дату и время; планировщик на VPS доставляет без LLM',
  },
  uptime: {
    id: 'uptime',
    title: 'Uptime',
    emoji: '🚨',
    color: '#ff5c7a',
    trigger: 'проверка Worker, Runner и сайта каждые 5 минут',
    schedule: '⏰ каждые 5 мин · только сбой/восстановление',
    description: 'Два подряд сбоя → алерт в Telegram; после восстановления — ещё один',
  },
  'news-digest': {
    id: 'news-digest',
    title: 'Новости',
    emoji: '📰',
    color: '#ffb347',
    trigger: 'по воскресеньям в 08:00 (Москва)',
    schedule: '⏰ воскресенье, 08:00 (Москва)',
    description: 'Главное за неделю: банки и IT, топ-7 новостей',
  },
  watchdog: {
    id: 'watchdog',
    title: 'Надзиратель',
    emoji: '🛡️',
    color: '#b18cff',
    trigger: 'фоном каждые 6 часов, отчёт в 09:00',
    schedule: '⏰ каждые 6 ч · отчёт в 09:00',
    description: 'Ловит циклы и зависания: ставит агента на паузу, повторяет зависший запрос',
  },
}

export const AGENT_ORDER: AgentId[] = ['shopping', 'grocery', 'travel', 'booking', 'nearby', 'documents', 'reminders', 'news-digest', 'watchdog', 'uptime']

export function isAgentId(value: string): value is AgentId {
  return value in AGENTS
}

export const STATUS_LABEL: Record<RunStatus, string> = {
  running: 'работает…',
  stale: 'завис?',
  success: 'успех',
  error: 'ошибка',
  skipped: 'пропуск',
}

export const STATUS_COLOR: Record<RunStatus, string> = {
  running: '#58a6ff',
  stale: '#f0b429',
  success: '#3fb950',
  error: '#ef4444',
  skipped: '#8b93a7',
}
