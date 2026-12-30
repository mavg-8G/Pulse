import { useConfirm } from '../components/Confirm'
import { useState, type FormEvent, type CSSProperties } from 'react'
import { useQuery } from '@tanstack/react-query'
import { get } from '../lib/api'
import { Link } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Sheet } from '../components/Sheet'
import { QueryFeedback } from '../components/QueryFeedback'
import { useToast } from '../components/Toast'
import { del, errorMessage, patch, post } from '../lib/api'
import { financeKeys, useCategories } from '../lib/queries'
import type { Category } from '../lib/types'
import { useSharedLanguage } from '../lib/sharedLanguage'

function useText() { const language=useSharedLanguage(); return (es:string,en:string)=>language === 'en' ? en : es }

export function Categories() {
  const t=useText()
  const { data: cats = [], error, refetch, isFetching } = useCategories()
  const [edit, setEdit] = useState<{ open: boolean; cat?: Category }>({ open: false })
  const tops = cats.filter((c) => !c.parent_id)
  return (
    <>
      <p className="small"><Link to="/ajustes">{t('Ajustes','Settings')}</Link></p>
      <div className="page-head">
        <div><p className="page-kicker">{t('Tu organización','Your organization')}</p><h1>{t('Categorías','Categories')}</h1><p className="page-description">{t('Dale a tus gastos un orden que tenga sentido para ti.','Organize your expenses in a way that makes sense to you.')}</p></div>
        <button className="btn btn-primary" onClick={() => setEdit({ open: true })}>{t('Agregar categoría','Add category')}</button>
      </div>
      <QueryFeedback error={error} retry={refetch} updating={isFetching} />
      <ul className="list category-collection">
        {tops.map((c) => (
          <li key={c.id} style={{ '--cat': c.color } as CSSProperties}>
            <button className="tx" onClick={() => setEdit({ open: true, cat: c })}>
              <span className="tx-icon" style={{ background: `color-mix(in srgb, ${c.color} 20%, transparent)` }} aria-hidden="true">{c.icon}</span>
              <span className="tx-main">
                <span className="tx-title">{c.name}</span>
                <span className="tx-meta">
                  {c.is_system
                    ? t('Aquí caen los gastos de categorías borradas','Expenses from deleted categories go here')
                    : cats.filter((x) => x.parent_id === c.id).map((x) => x.name).join(', ') || t('Sin subcategorías','No subcategories')}
                </span>
              </span>
              <span className="faint">›</span>
            </button>
          </li>
        ))}
      </ul>
      <RulesSection cats={cats} />
      <Sheet open={edit.open} title={edit.cat ? t('Editar categoría','Edit category') : t('Nueva categoría','New category')} onClose={() => setEdit({ open: false })}>
        <CategoryForm key={edit.cat?.id ?? 'new'} cat={edit.cat} all={cats} onDone={() => setEdit({ open: false })} onEdit={(c) => setEdit({ open: true, cat: c })} />
      </Sheet>
    </>
  )
}

function CategoryForm({ cat, all, onDone, onEdit }: { cat?: Category; all: Category[]; onDone: () => void; onEdit: (c: Category) => void }) {
  const t=useText()
  const ask = useConfirm()
  const qc = useQueryClient()
  const toast = useToast()
  const [name, setName] = useState(cat?.name ?? '')
  const [icon, setIcon] = useState(cat?.icon ?? '🏷️')
  const [color, setColor] = useState(cat?.color ?? '#618675')
  const [parent, setParent] = useState(cat?.parent_id ?? '')
  const [error, setError] = useState('')
  const subs = cat ? all.filter((c) => c.parent_id === cat.id) : []
  const parents = all.filter((c) => !c.parent_id && c.id !== cat?.id && !c.is_system)
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['categories'] })
    financeKeys.forEach((k) => qc.invalidateQueries({ queryKey: k }))
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    try {
      const body = { name, icon, color, parent_id: parent }
      if (cat) await patch(`/api/categories/${cat.id}`, body)
      else await post('/api/categories', body)
      refresh()
      toast(t('Categoría guardada','Category saved'))
      onDone()
    } catch (err) {
      setError(errorMessage(err))
    }
  }
  async function remove() {
    if (!cat || !(await ask({ title: t(`¿Borrar ${cat.name}?`,`Delete ${cat.name}?`), body: t('Sus gastos pasarán a “Otros”.','Its expenses will move to the fallback category.'), confirm: t('Borrar categoría','Delete category'), danger: true }))) return
    try {
      const r = await del<{ moved_transactions: number }>(`/api/categories/${cat.id}`)
      refresh()
      toast(r.moved_transactions ? t(`Categoría borrada. ${r.moved_transactions} gastos pasaron a Otros.`,`Category deleted. ${r.moved_transactions} expenses moved to the fallback category.`) : t('Categoría borrada','Category deleted'))
      onDone()
    } catch (err) {
      setError(errorMessage(err))
    }
  }
  return (
    <form onSubmit={submit} className="stack">
      <label className="field">
        <span>{t('Nombre','Name')}</span>
        <input className="input" required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="grid-2">
        <label className="field">
          <span>{t('Ícono','Icon')}</span>
          <input className="input" maxLength={4} value={icon} onChange={(e) => setIcon(e.target.value)} />
        </label>
        <label className="field">
          <span>Color</span>
          <input className="input" type="color" value={color} onChange={(e) => setColor(e.target.value)} style={{ padding: 4 }} />
        </label>
      </div>
      {!cat?.is_system && subs.length === 0 && (
        <label className="field">
          <span>{t('Dentro de','Within')}</span>
          <select className="select" value={parent} onChange={(e) => setParent(e.target.value)}>
            <option value="">{t('Ninguna (categoría principal)','None (top-level category)')}</option>
            {parents.map((c) => (
              <option key={c.id} value={c.id}>{c.icon} {c.name}</option>
            ))}
          </select>
        </label>
      )}
      {subs.length > 0 && (
        <div>
          <p className="small muted" style={{ marginBottom: 6 }}>{t('Subcategorías','Subcategories')}</p>
          <div className="chips">
            {subs.map((s) => (
              <button type="button" className="chip" key={s.id} onClick={() => onEdit(s)}>{s.name}</button>
            ))}
          </div>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn btn-primary btn-block">{t('Guardar categoría','Save category')}</button>
      {cat && !cat.is_system && (
        <button type="button" className="btn btn-danger btn-block" onClick={remove}>{t('Borrar categoría','Delete category')}</button>
      )}
    </form>
  )
}

function RulesSection({ cats }: { cats: Category[] }) {
  const t=useText()
  const qc = useQueryClient()
  const toast = useToast()
  const rules = useQuery({ queryKey: ['rules'], queryFn: () => get<{ id: string; pattern: string; category_id: string }[]>('/api/merchant-rules') })
  const byId = new Map(cats.map((c) => [c.id, c]))
  async function remove(id: string) {
    await del(`/api/merchant-rules/${id}`)
    qc.invalidateQueries({ queryKey: ['rules'] })
    toast(t('Regla quitada','Rule removed'))
  }
  return (
    <section className="section" aria-labelledby="h-rules">
      {rules.error && <QueryFeedback error={rules.error} retry={rules.refetch} />}
      <div className="section-head"><h2 id="h-rules">{t('Reglas automáticas','Automatic rules')}</h2></div>
      <p className="muted small" style={{ marginBottom: 10 }}>
        {t('Los gastos importados de correos usan estas reglas para elegir la categoría. Se crean al corregir la categoría de un gasto y marcar “Usar siempre”.','Expenses imported from email use these rules to choose a category. Rules are created when you correct an expense category and select “Always use”.')}
      </p>
      {(rules.data ?? []).length === 0 ? (
        <div className="panel empty"><p>{t('Todavía no hay reglas.','There are no rules yet.')}</p></div>
      ) : (
        <ul className="list">
          {rules.data!.map((r) => {
            const c = byId.get(r.category_id)
            return (
              <li key={r.id} className="settings-row">
                <span className="grow">“{r.pattern}” {t('va a','goes to')} {c?.icon} {c?.name ?? t('categoría borrada','deleted category')}</span>
                <button className="btn btn-sm btn-danger" onClick={() => remove(r.id)}>{t('Quitar','Remove')}</button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
