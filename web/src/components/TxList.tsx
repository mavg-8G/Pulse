import { dayKey, dayLabel, deviceTimezone, timeLabel, timezoneCity } from '../lib/dates'
import { money } from '../lib/money'
import { foreignFeeCents } from '../lib/foreignFee'
import { accountResolver } from '../lib/accounts'
import type { Account, Category, Transaction } from '../lib/types'
import { useTxSheet } from './AppShell'
import { useSharedLanguage } from '../lib/sharedLanguage'

export function TxRow({ tx, cat, acc, tz }: { tx: Transaction; cat?: Category; acc?: Account; tz: string }) {
  const open = useTxSheet()
  const language = useSharedLanguage()
  const t = (es: string, en: string) => language === 'en' ? en : es
  const title = tx.merchant || cat?.name || t('Gasto','Expense')
  const fee = foreignFeeCents(tx)
  const localZone = tx.occurred_timezone || tz
  const time = timeLabel(tx.occurred_at, localZone)
  const place = timezoneCity(localZone)
  return (
    <button className="tx" onClick={() => open(tx)}>
      <span className="tx-icon" style={{ background: `color-mix(in srgb, ${cat?.color ?? '#888'} 18%, transparent)` }} aria-hidden="true">
        {cat?.icon || '•'}
      </span>
      <span className="tx-main">
        <span className="tx-title">
          {title} {tx.status === 'pending_review' && <span className="badge warn">{t('Por revisar','Needs review')}</span>}
          {tx.pending && <span className="badge pending">{t('Pendiente de enviar','Pending sync')}</span>}
        </span>
        <span className="tx-meta">
          {cat?.name}
          {acc ? ` ${t('en','on')} ${acc.name}` : ''} {t('a las','at')} {time} ({place})
        </span>
      </span>
      <span className="tx-col tx-col-cat">{cat ? <><i style={{ background: cat.color }} aria-hidden="true" />{cat.name}</> : '—'}</span>
      <span className="tx-col tx-col-acc">{acc?.name ?? '—'}</span>
      <span className="tx-col tx-col-time num" title={localZone}>{time} <small>{place}</small></span>
      <span className={`tx-amount ${tx.kind === 'refund' ? 'refund' : ''}`}>
        {tx.kind === 'refund' ? '+' : ''}
        {money(tx.amount_cents, tx.currency)}
        {fee > 0 && <span className="tx-fee">{t('Comisión','Fee')} +{money(fee)} USD</span>}
      </span>
    </button>
  )
}

export function TxGroups({ items, categories, accounts, tz }: { items: Transaction[]; categories: Category[]; accounts: Account[]; tz: string }) {
  useSharedLanguage()
  const cats = new Map(categories.map((c) => [c.id, c]))
  const account = accountResolver(accounts)
  const today = dayKey(new Date().toISOString(), deviceTimezone(tz))
  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 864e5).toISOString().slice(0, 10)
  const groups = new Map<string, Transaction[]>()
  for (const t of items) {
    const k = dayKey(t.occurred_at, t.occurred_timezone || tz)
    const group = groups.get(k)
    if (group) group.push(t)
    else groups.set(k, [t])
  }
  return (
    <>
      {[...groups].sort(([a], [b]) => b.localeCompare(a)).map(([day, items]) => {
        const sums = new Map<string, number>()
        for (const t of items) sums.set(t.currency, (sums.get(t.currency) ?? 0) + (t.kind === 'refund' ? -t.amount_cents : t.amount_cents))
        return (
          <section key={day} aria-label={dayLabel(day, today, yesterday)}>
            <div className="day-head">
              <span>{dayLabel(day, today, yesterday)}</span>
              <span className="num">{[...sums].map(([currency, sum]) => money(sum, currency)).join(' · ')}</span>
            </div>
            <ul className="list">
              {items.map((t) => (
                <li key={t.id}>
                  <TxRow tx={t} cat={cats.get(t.category_id)} acc={account(t.account_id)} tz={tz} />
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </>
  )
}
