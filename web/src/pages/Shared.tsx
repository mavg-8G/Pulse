import { useEffect, useState } from 'react'
import { api, ApiError } from '../lib/api'
import { parseAmount } from '../lib/money'
import { useCategories, useMe } from '../lib/queries'
import { sharedDate, useSharedLanguage } from '../lib/sharedLanguage'
import { sharedErrorMessage } from '../lib/sharedMessages'
import { SharedAlerts } from '../components/SharedAlerts'
import { CategoryChoices } from '../components/CategoryChoices'
import { previousMonth, sharedCsv, type SharedExportRow } from '../lib/sharedExport'

type Group = { id: string; name: string; currency: string; status: string; created_by: string }
type Member = { user_id: string; email: string; status: string; periods?: { start: string; end: string }[] }
const emptyMembers: Member[] = []
type Expense = { id: string; payer_id: string; amount_cents: number; date: string; category: string; description: string }
type Payment = { from_user_id: string; to_user_id: string; amount_cents: number }
type Recorded = Payment & { id: string; closure_id: string; method: string | null; paid_at: string | null }
type Snapshot = { closure_id: string; user_id: string; amount_cents: number }
type Closure = { id: string; start_date: string; end_date: string }
type Summary = { contributions: { user_id: string; amount_cents: number }[]; payments: Payment[]; cohorts: { members: string[]; contributions: { user_id: string; amount_cents: number }[]; payments: Payment[] }[] }
type Change = { id: string; expense_id: string; actor_id: string; action: 'edited' | 'deleted'; fields: string; created_at: string }

export function Shared() {
 const { data: me } = useMe()
 const { data: expenseCategories = [] } = useCategories()
 const lang = useSharedLanguage()
 const en = lang === 'en'
 const t = (es: string, english: string) => en ? english : es
 const [groups,setGroups] = useState<Group[]>([])
 const [groupId,setGroupId] = useState('')
 const [memberRoster,setMemberRoster] = useState<{ groupId: string; members: Member[] } | null>(null)
 const [memberLoadFailed,setMemberLoadFailed] = useState(false)
 const [expenses,setExpenses] = useState<Expense[]>([])
 const [expensesLoaded,setExpensesLoaded] = useState(false)
 const [summary,setSummary] = useState<Summary | null>(null)
 const [summaryError,setSummaryError] = useState<unknown>(null)
 const [closures,setClosures] = useState<Closure[]>([])
 const [closuresLoaded,setClosuresLoaded] = useState(false)
 const [payments,setPayments] = useState<Recorded[]>([])
 const [snapshots,setSnapshots] = useState<Snapshot[]>([])
 const [error,setError] = useState<unknown>(null)
 const [name,setName] = useState('')
 const [currency,setCurrency] = useState('EUR')
 const [email,setEmail] = useState('')
 const [payer,setPayer] = useState('')
 const [amount,setAmount] = useState('')
 const [category,setCategory] = useState<{ id?: string; name: string } | null>(null)
 const [description,setDescription] = useState('')
 const [editing,setEditing] = useState<string | null>(null)
 const [filterPayer,setFilterPayer] = useState('')
 const [filterCategory,setFilterCategory] = useState('')
 const [showChanges,setShowChanges] = useState(false)
 const [changes,setChanges] = useState<Change[]>([])
 const now = new Date()
 const today = now.toISOString().slice(0,10)
 const [date,setDate] = useState(today)
 const [start,setStart] = useState(today.slice(0,7)+'-01')
 const [end,setEnd] = useState(today)
 const [revision,setRevision] = useState(0)
 const group = groups.find(g=>g.id===groupId)
 const membersLoaded = memberRoster?.groupId === groupId
 const members = membersLoaded ? memberRoster.members : emptyMembers
 const refresh=()=>setRevision(v=>v+1)
 const message=(e:unknown)=>sharedErrorMessage(e,lang)
 const run=async (fn:()=>Promise<unknown>)=>{try {setError(null);await fn();refresh()} catch(e){setError(e);if(e instanceof ApiError && e.message.includes('aportaciones cambiaron')) refresh()}}
 useEffect(()=>{let alive=true;const lifetime=new AbortController();api<Group[]>('GET','/api/shared',undefined,undefined,lifetime.signal).then(v=>{if(alive)setGroups(v)}).catch(e=>{if(alive)setError(e)});return ()=>{alive=false;lifetime.abort()}},[revision])
 useEffect(()=>{
  setMemberLoadFailed(false)
  if(!groupId || group?.status!=='accepted') {setMemberRoster(null);return}
  let alive=true
  const lifetime=new AbortController()
  api<Member[]>('GET',`/api/shared/${encodeURIComponent(groupId)}/members`,undefined,undefined,lifetime.signal)
   .then(m=>{if(alive)setMemberRoster({groupId,members:m})})
   .catch(e=>{if(alive){setMemberLoadFailed(true);setError(e)}})
  return ()=>{alive=false;lifetime.abort()}
 },[groupId,group?.status,revision])
 useEffect(()=>{
  if(!groupId || group?.status!=='accepted') {setExpenses([]);setExpensesLoaded(false);setSummary(null);setClosures([]);setClosuresLoaded(false);setPayments([]);setSnapshots([]);return}
  let alive=true
  const lifetime=new AbortController()
  setExpenses([]); setExpensesLoaded(false); setSummary(null); setClosures([]); setClosuresLoaded(false); setPayments([]); setSnapshots([])
  const base=`/api/shared/${encodeURIComponent(groupId)}`
  const query=`?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`
  setSummaryError(null)
  api<Expense[]>('GET',base+'/expenses'+query,undefined,undefined,lifetime.signal).then(items=>{if(alive){setExpenses(items);setExpensesLoaded(true)}}).catch(e=>{if(alive)setError(e)})
  api<{closures:Closure[];payments:Recorded[];contributions:Snapshot[]}>('GET',base+'/closures',undefined,undefined,lifetime.signal).then(c=>{if(alive){setClosures(c.closures);setPayments(c.payments);setSnapshots(c.contributions);setClosuresLoaded(true)}}).catch(e=>{if(alive)setError(e)})
  api<Summary>('GET',base+'/summary'+query,undefined,undefined,lifetime.signal).then(s=>{if(alive)setSummary(s)}).catch(e=>{if(alive)setSummaryError(e)})
  return ()=>{alive=false;lifetime.abort()}
 },[groupId,group?.status,start,end,revision])
 useEffect(()=>{
  if (!groupId || group?.status !== 'accepted' || !showChanges) { setChanges([]); return }
  let alive=true; const controller=new AbortController()
  api<Change[]>('GET',`/api/shared/${encodeURIComponent(groupId)}/changes`,undefined,undefined,controller.signal).then(v=>{if(alive)setChanges(v)}).catch(e=>{if(alive)setError(e)})
  return ()=>{alive=false;controller.abort()}
 },[groupId,group?.status,showChanges,revision])
 const person=(id:string)=>{ const member=members.find(m=>m.user_id===id); return member ? (member.email || t('Cuenta eliminada','Deleted account')) : id }
 const eligibleMembers=members.filter(m=>(m.periods ?? []).some(p=>p.start && p.start<=date && (!p.end || date<=p.end)))
 const preferredPayer = payer || me?.id
 const selectedPayer = eligibleMembers.find(m=>m.user_id===preferredPayer)?.user_id ?? ''
 const payerHint = !membersLoaded
  ? memberLoadFailed ? t('No se pudieron cargar las personas. Pulsa «Actualizar grupo».','Unable to load people. Select “Refresh group”.') : t('Cargando personas del grupo…','Loading group members…')
  : !date ? t('Elige la fecha del gasto.','Choose the expense date.')
  : eligibleMembers.length === 0 ? t('Nadie pertenecía al grupo en esa fecha. Elige otra fecha.','Nobody belonged to the group on that date. Choose another date.')
  : ''
 const selectedCategory = expenseCategories.find(c=>!c.archived && (category?.id ? c.id===category.id : c.name===category?.name))
 const money=(n:number)=>new Intl.NumberFormat(en?'en-US':'es-ES',{style:'currency',currency:group?.currency ?? 'EUR'}).format(n/100)
 const base=`/api/shared/${encodeURIComponent(groupId)}`
 const visibleExpenses=expenses.filter(e=>(!filterPayer || e.payer_id===filterPayer) && (!filterCategory || e.category===filterCategory))
 const categories=[...new Set(expenses.map(e=>e.category))].sort((a,b)=>a.localeCompare(b,lang))
 const byCategory=visibleExpenses.reduce<Record<string,number>>((acc,e)=>{acc[e.category]=(acc[e.category] ?? 0)+e.amount_cents;return acc},{})
 const resetExpense=()=>{setEditing(null);setAmount('');setDescription('');setCategory(null);setPayer('');setDate(today)}
 const editExpense = (expense: Expense) => {
  setEditing(expense.id)
  setPayer(expense.payer_id)
  setAmount((expense.amount_cents / 100).toFixed(2))
  setDate(expense.date)
  setCategory({ name: expense.category })
  setDescription(expense.description)
  document.getElementById('shared-add')?.scrollIntoView({ behavior: 'smooth' })
 }
 const exportCsv=()=>{
  const rows: SharedExportRow[]=visibleExpenses.map(e=>({type:t('Gasto','Expense'),date:e.date,person:person(e.payer_id),category:e.category,description:e.description,amount:(e.amount_cents/100).toFixed(2),status:group?.currency ?? ''}))
  for (const c of closures.filter(c=>c.start_date<=end && c.end_date>=start)) {
   rows.push({type:t('Cierre','Closure'),date:`${c.start_date} – ${c.end_date}`,person:'',category:'',description:'',amount:'',status:group?.currency ?? ''})
   for (const s of snapshots.filter(s=>s.closure_id===c.id)) rows.push({type:t('Aportación','Contribution'),date:`${c.start_date} – ${c.end_date}`,person:person(s.user_id),category:'',description:'',amount:(s.amount_cents/100).toFixed(2),status:group?.currency ?? ''})
   for (const p of payments.filter(p=>p.closure_id===c.id)) rows.push({type:t('Pago','Payment'),date:p.paid_at ?? '',person:`${person(p.from_user_id)} → ${person(p.to_user_id)}`,category:'',description:'',amount:(p.amount_cents/100).toFixed(2),status:p.paid_at ? (p.method==='cash' ? t('Efectivo','Cash') : t('Transferencia','Bank transfer')) : t('Pendiente','Pending')})
  }
  const blob=new Blob([sharedCsv(rows,[t('Tipo','Type'),t('Fecha','Date'),t('Persona','Person'),t('Categoría','Category'),t('Descripción','Description'),t('Importe','Amount'),t('Estado / moneda','Status / currency')])],{type:'text/csv;charset=utf-8'})
  const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download=`pulse-shared-${start}-${end}.csv`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 return <section lang={lang} className="shared-page">
  <div className="page-head">
   <div><p className="page-kicker">{t('En común','Together')}</p><h1>{t('Gastos compartidos','Shared expenses')}</h1><p className="page-description">{t('Organiza los gastos en común y consulta las diferencias de cada periodo.','Organize shared expenses and review the differences for each period.')}</p></div>
  </div>
  {error !== null && <div className="shared-alert" role="alert">{message(error)}</div>}
  <SharedAlerts lang={lang} revision={revision} onSelect={id=>{setError(null);resetExpense();setGroupId(id);refresh()}} />
  <div className="shared-setup">
   <section className="panel shared-panel shared-group-select">
    <div className="shared-section-head"><div><p className="shared-eyebrow">{t('Tu espacio','Your space')}</p><h2>{t('Mis grupos','My groups')}</h2></div><span className="shared-icon" aria-hidden="true">↗</span></div>
    <p className="muted">{t('Selecciona un grupo para ver sus gastos y cierres.','Choose a group to see its expenses and closures.')}</p>
    <div className="field"><label htmlFor="shared-group">{t('Grupo','Group')}</label><select className="select" id="shared-group" value={groupId} onChange={e=>{setError(null);resetExpense();setFilterPayer('');setFilterCategory('');setShowChanges(false);setGroupId(e.target.value)}}><option value="">{t('Seleccionar','Select')}</option>{groups.map(g=><option key={g.id} value={g.id}>{g.name} ({g.currency}){g.status==='invited'?' ✉':''}</option>)}</select></div>
    {groups.length === 0 && <p className="shared-hint">{t('Aún no tienes grupos. Crea uno para empezar o espera una invitación.','You have no groups yet. Create one to get started or wait for an invitation.')}</p>}
   </section>
   <form className="panel shared-panel shared-create" onSubmit={e=>{e.preventDefault();void run(async()=>{const g=await api<Group>('POST','/api/shared',{name,currency});setName('');setGroupId(g.id)})}}>
    <div className="shared-section-head"><div><p className="shared-eyebrow">{t('Empezar juntos','Get started')}</p><h2>{t('Crear grupo','Create group')}</h2></div></div>
    <p className="muted">{t('Elige un nombre y la moneda para los gastos del grupo.','Choose a name and a currency for the group’s expenses.')}</p>
    <div className="shared-create-fields"><label className="field"><span>{t('Nombre','Name')}</span><input className="input" required maxLength={60} value={name} onChange={e=>setName(e.target.value)} placeholder={t('Por ejemplo, Casa','For example, Home')}/></label>
    <label className="field"><span>{t('Moneda','Currency')}</span><select className="select" value={currency} onChange={e=>setCurrency(e.target.value)}><option>EUR</option><option>USD</option></select></label><button className="btn btn-primary">{t('Crear','Create')}</button></div>
   </form>
  </div>
  {group?.status==='invited' && <section className="panel shared-panel shared-invitation"><div><p className="shared-eyebrow">{t('Invitación pendiente','Pending invitation')}</p><h2>{group.name}</h2><p className="muted">{t('Acepta la invitación para acceder a este grupo.','Accept the invitation to access this group.')}</p></div><div className="row-actions"><button className="btn btn-primary" onClick={()=>void run(()=>api('POST',base+'/accept'))}>{t('Aceptar invitación','Accept invitation')}</button><button className="btn" onClick={()=>void run(async()=>{await api('DELETE',base+'/invite');setGroupId('')})}>{t('Rechazar','Decline')}</button></div></section>}
  {group?.status==='accepted' && <>
   <div className="shared-group-heading"><div><p className="shared-eyebrow">{t('Grupo seleccionado','Selected group')} · {group.currency}</p><h2>{group.name}</h2></div><div className="row-actions"><a className="btn btn-primary btn-sm" href="#shared-add">{t('Añadir gasto','Add expense')}</a><button className="btn btn-sm" type="button" onClick={()=>{setError(null);refresh()}}>{t('Actualizar grupo','Refresh group')}</button></div></div>
   <div className="shared-workspace">
    <div className="shared-main">
     <section className="panel shared-panel"><div className="shared-section-head"><div><p className="shared-eyebrow">{t('De un vistazo','At a glance')}</p><h2>{t('Resumen del grupo','Group overview')}</h2></div></div><div className="shared-overview"><div><span>{t('Gastado en el periodo','Spent in this period')}</span><strong className="num">{expensesLoaded ? money(expenses.reduce((total,e)=>total+e.amount_cents,0)) : '—'}</strong></div><div><span>{t('Pagos pendientes de cierres','Outstanding closure payments')}</span><strong className="num">{closuresLoaded ? money(payments.filter(p=>!p.paid_at).reduce((total,p)=>total+p.amount_cents,0)) : '—'}</strong></div></div><p className="shared-hint">{t('Los pagos pendientes pueden corresponder a otros periodos. Consulta cada cierre para ver quién paga a quién.','Outstanding payments may belong to other periods. Check each closure to see who pays whom.')}</p></section>
     <section className="panel shared-panel shared-period">
      <div className="shared-section-head"><div><p className="shared-eyebrow">{t('Tu balance','Your balance')}</p><h2>{t('Periodo','Period')}</h2></div></div>
      <p className="muted">{t('Elige las fechas que quieres consultar o cerrar.','Choose the dates you want to review or close.')}</p>
      <div className="row-actions shared-period-presets"><button type="button" className="btn btn-sm" onClick={()=>{setStart(today.slice(0,7)+'-01');setEnd(today)}}>{t('Mes actual','Current month')}</button><button type="button" className="btn btn-sm" onClick={()=>{const period=previousMonth(today);setStart(period.start);setEnd(period.end)}}>{t('Mes anterior','Previous month')}</button></div>
      <div className="shared-fields"><label className="field"><span>{t('Desde','From')}</span><input className="input" type="date" value={start} onChange={e=>setStart(e.target.value)}/></label><label className="field"><span>{t('Hasta','To')}</span><input className="input" type="date" max={today} value={end} onChange={e=>setEnd(e.target.value)}/></label></div>
      {summaryError !== null && <p className="shared-notice" role="status">{message(summaryError)}</p>}
      {summary && <div className="shared-summary">
       <div><h3>{t('Aportaciones','Contributions')}</h3>{summary.contributions.length ? <ul className="shared-lines">{summary.contributions.map(c=><li key={c.user_id}><span>{person(c.user_id)}</span><strong className="num">{money(c.amount_cents)}</strong></li>)}</ul> : <p className="shared-hint">{t('Aún no hay aportaciones en este periodo.','No contributions in this period yet.')}</p>}</div>
       <div><h3>{closures.some(c=>c.start_date===start && c.end_date===end) ? t('Pagos pendientes','Outstanding payments') : t('Diferencias','Differences')}</h3>{summary.payments.length ? <ul className="shared-lines">{summary.payments.map(p=><li key={p.from_user_id+p.to_user_id}><span>{person(p.from_user_id)} → {person(p.to_user_id)}</span><strong className="num">{money(p.amount_cents)}</strong></li>)}</ul> : <p className="shared-hint">{t('No hay diferencias pendientes.','There are no outstanding differences.')}</p>}</div>
       {(summary.cohorts ?? []).length > 1 && <div className="shared-cohorts"><h3>{t('Grupos de miembros por fecha','Membership sets by date')}</h3>{summary.cohorts.map((c,i)=><div className="shared-cohort" key={i}><strong>{c.members.map(person).join(', ')}</strong><ul className="shared-lines">{c.contributions.map(x=><li key={x.user_id}><span>{person(x.user_id)}</span><strong className="num">{money(x.amount_cents)}</strong></li>)}</ul><p className="shared-hint">{closures.some(x=>x.start_date===start && x.end_date===end) ? t('Diferencias originales de este grupo','Original differences for this set') : t('Diferencias de este grupo','Differences for this set')}</p><ul className="shared-lines">{c.payments.map(p=><li key={p.from_user_id+p.to_user_id}><span>{person(p.from_user_id)} → {person(p.to_user_id)}</span><strong className="num">{money(p.amount_cents)}</strong></li>)}</ul></div>)}</div>}
       <div className="shared-summary-action"><p className="shared-hint">{t('Revisa las aportaciones y diferencias de arriba antes de cerrar. Los pagos reflejan la diferencia entre aportaciones.','Review the contributions and differences above before closing. Payments reflect the difference between contributions.')}</p><button className="btn" disabled={summary.contributions.length === 0 || closures.some(c=>c.start_date===start && c.end_date===end)} onClick={()=>{if(window.confirm(t('¿Cerrar este periodo? No podrás añadir gastos en esas fechas.','Close this period? You cannot add expenses on these dates.')))void run(()=>api('POST',base+'/closures',{start,end,expected:summary.contributions,expected_payments:summary.payments,expected_cohorts:summary.cohorts ?? []}))}}>{t('Cerrar periodo','Close period')}</button></div>
      </div>}
     </section>
     <section className="panel shared-panel"><div className="shared-section-head"><div><p className="shared-eyebrow">{t('Actividad','Activity')}</p><h2>{t('Gastos','Expenses')}</h2></div><span className="shared-count">{expenses.length}</span></div>
      <div className="shared-fields shared-filters"><div className="field"><label htmlFor="shared-filter-person">{t('Persona','Person')}</label><select id="shared-filter-person" className="select" value={filterPayer} onChange={e=>setFilterPayer(e.target.value)}><option value="">{t('Todas las personas','All people')}</option>{members.map(m=><option key={m.user_id} value={m.user_id}>{person(m.user_id)}</option>)}</select></div><div className="field"><label htmlFor="shared-filter-category">{t('Categoría','Category')}</label><select id="shared-filter-category" className="select" value={filterCategory} onChange={e=>setFilterCategory(e.target.value)}><option value="">{t('Todas las categorías','All categories')}</option>{categories.map(c=><option key={c} value={c}>{c}</option>)}</select></div></div>
      {!expensesLoaded ? <p className="shared-hint">{t('Cargando gastos o esperando una nueva actualización.','Loading expenses or waiting for a refresh.')}</p> : visibleExpenses.length ? <ul className="shared-expenses">{visibleExpenses.map(x=><li key={x.id}><span className="shared-expense-icon" aria-hidden="true">↗</span><div className="shared-expense-info"><strong>{x.description}</strong><span>{x.category} · {person(x.payer_id)}</span><time dateTime={x.date}>{sharedDate(x.date,lang)}</time>{closuresLoaded && !closures.some(c=>c.start_date<=x.date && c.end_date>=x.date) && <div className="row-actions"><button className="btn btn-sm" type="button" onClick={()=>editExpense(x)}>{t('Editar','Edit')}</button><button className="btn btn-sm btn-danger" type="button" onClick={()=>{if(window.confirm(t('¿Eliminar este gasto compartido?','Delete this shared expense?')))void run(()=>api('DELETE',`${base}/expenses/${encodeURIComponent(x.id)}`))}}>{t('Eliminar','Delete')}</button></div>}</div><strong className="num shared-amount">{money(x.amount_cents)}</strong></li>)}</ul> : <p className="shared-empty">{expenses.length ? t('No hay gastos para estos filtros.','No expenses match these filters.') : t('Todavía no hay gastos en este periodo.','There are no expenses in this period yet.')}</p>}
      {Object.keys(byCategory).length>0 && <div className="shared-category-summary"><h3>{t('Por categoría','By category')}</h3><ul className="shared-lines">{Object.entries(byCategory).map(([category,total])=><li key={category}><span>{category}</span><strong className="num">{money(total)}</strong></li>)}</ul></div>}
      <div className="shared-export"><p className="shared-hint">{t('El CSV incluye los gastos filtrados y los cierres que coincidan con el periodo seleccionado.','The CSV includes filtered expenses and closures that overlap the selected period.')}</p><button type="button" className="btn btn-sm" disabled={!expensesLoaded || !closuresLoaded} onClick={exportCsv}>{t('Descargar CSV','Download CSV')}</button></div>
     </section>
     <section className="panel shared-panel"><div className="shared-section-head"><div><p className="shared-eyebrow">{t('Historial','History')}</p><h2>{t('Cierres','Closures')}</h2></div></div>
      {closuresLoaded && closures.length === 0 && <p className="shared-empty">{t('Los periodos que cierres aparecerán aquí.','Closed periods will appear here.')}</p>}
      <div className="shared-closures">{closures.map(c=><article className="shared-closure" key={c.id}><div className="shared-section-head"><h3><time dateTime={c.start_date}>{sharedDate(c.start_date,lang)}</time> – <time dateTime={c.end_date}>{sharedDate(c.end_date,lang)}</time></h3><button className="btn btn-sm" onClick={()=>{setStart(c.start_date);setEnd(c.end_date)}}>{t('Ver detalle','View breakdown')}</button></div><ul className="shared-lines">{snapshots.filter(s=>s.closure_id===c.id).map(s=><li key={s.user_id}><span>{person(s.user_id)}</span><strong className="num">{money(s.amount_cents)}</strong></li>)}</ul><ul className="shared-payments">{payments.filter(p=>p.closure_id===c.id).map(p=><li key={p.id}><div className="shared-payment-title"><span>{person(p.from_user_id)} → {person(p.to_user_id)}</span><strong className="num">{money(p.amount_cents)}</strong></div>{p.paid_at ? <span className="shared-paid">{p.method === 'cash' ? t('Pagado en efectivo','Paid cash') : t('Pagado por transferencia','Paid by bank')} · <time dateTime={p.paid_at}>{new Date(p.paid_at).toLocaleDateString(en?'en-US':'es-ES')}</time></span> : (me?.id === p.from_user_id || me?.id === p.to_user_id || (me?.id === group.created_by && members.some(m=>(m.user_id===p.from_user_id || m.user_id===p.to_user_id) && (m.status==='left' || m.status==='reinvited')))) ? <div className="row-actions"><button className="btn btn-sm" onClick={()=>void run(()=>api('POST',base+'/payments/'+p.id,{method:'cash'}))}>{t('Pagado en efectivo','Paid cash')}</button><button className="btn btn-sm" onClick={()=>void run(()=>api('POST',base+'/payments/'+p.id,{method:'bank'}))}>{t('Pagado por transferencia','Paid by bank')}</button></div> : null}</li>)}</ul></article>)}</div>
     </section>
     <section className="panel shared-panel"><div className="shared-section-head"><div><p className="shared-eyebrow">{t('Seguimiento','Activity')}</p><h2>{t('Historial de cambios','Change history')}</h2></div><button type="button" className="btn btn-sm" aria-expanded={showChanges} onClick={()=>setShowChanges(v=>!v)}>{showChanges ? t('Ocultar','Hide') : t('Mostrar','Show')}</button></div>{showChanges && (changes.length ? <ul className="shared-history-list">{changes.map(c=><li key={c.id}><strong>{person(c.actor_id)}</strong> {c.action==='deleted' ? t('eliminó un gasto','deleted an expense') : t('editó un gasto','edited an expense')} (#{c.expense_id.slice(0,8)}) · <time dateTime={c.created_at}>{new Date(c.created_at).toLocaleString(en?'en-US':'es-ES')}</time>{c.action==='edited' && <span className="shared-hint">{t('Campos','Fields')}: {c.fields.split(',').map(field=>({description:t('descripción','description'),date:t('fecha','date'),payer:t('persona','payer'),amount:t('importe','amount'),category:t('categoría','category')}[field] ?? field)).join(', ')}</span>}</li>)}</ul> : <p className="shared-empty">{t('Todavía no hay cambios registrados.','There are no recorded changes yet.')}</p>)}</section>
    </div>
    <aside className="shared-side">
     <form id="shared-add" className="panel shared-panel" onSubmit={e=>{e.preventDefault();if(!selectedPayer || !category)return;const cents=parseAmount(amount);if(!cents){setError(new ApiError(400,'shared_amount_invalid','Importe inválido.'));return}void run(async()=>{await api(editing ? 'PUT' : 'POST',editing ? `${base}/expenses/${encodeURIComponent(editing)}` : base+'/expenses',{payer_id:selectedPayer,amount_cents:cents,date,category:category.name,description});resetExpense()})}}>
      <div className="shared-section-head"><div><p className="shared-eyebrow">{t('Registrar','Record')}</p><h2>{editing ? t('Editar gasto','Edit expense') : t('Añadir gasto','Add expense')}</h2></div><span className="shared-icon" aria-hidden="true">+</span></div>
      <p className="muted">{t('Registra aquí solo los gastos que compartís.','Record only the expenses you share here.')}</p>
      <div className="shared-form-fields"><label className="field"><span>{t('Fecha','Date')}</span><input className="input" required type="date" max={today} value={date} onChange={e=>setDate(e.target.value)}/></label>
       <div className="field"><label htmlFor="shared-payer">{t('Quién pagó','Paid by')}</label><select id="shared-payer" className="select" required disabled={eligibleMembers.length === 0} aria-describedby={payerHint ? 'shared-payer-hint' : undefined} value={selectedPayer} onChange={e=>setPayer(e.target.value)}><option value="" disabled>{t('Seleccionar','Select')}</option>{eligibleMembers.map(m=><option key={m.user_id} value={m.user_id}>{person(m.user_id)}</option>)}</select>{payerHint && <p id="shared-payer-hint" className="shared-hint" role="status">{payerHint}</p>}</div>
       <label className="field"><span>{t('Importe','Amount')} ({group.currency})</span><input className="input" required inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="0,00"/></label>
       <fieldset className="shared-category-field">
        <legend>{t('Categoría','Category')}</legend>
        {category && !selectedCategory && <p className="shared-hint">{t('Categoría actual','Current category')}: {category.name}</p>}
        <CategoryChoices categories={expenseCategories} selectedId={selectedCategory?.id ?? ''} onSelect={setCategory} />
       </fieldset>
       <label className="field"><span>{t('Descripción','Description')}</span><input className="input" required maxLength={500} value={description} onChange={e=>setDescription(e.target.value)}/></label>
      </div><p className="shared-hint">{t('Miembros en esa fecha','Members on that date')}: {eligibleMembers.map(m=>person(m.user_id)).join(', ') || t('ninguno','none')}</p><p className="shared-hint">{t('Se usarán los miembros de la fecha del gasto. Las incorporaciones y salidas incluyen su día en el calendario UTC.','Members on the expense date will be used. Joining and leaving dates are inclusive, using the UTC calendar.')}</p><button className="btn btn-primary btn-block" disabled={!selectedPayer || !category}>{editing ? t('Guardar cambios','Save changes') : t('Guardar','Save')}</button>{editing && <button className="btn btn-block shared-cancel" type="button" onClick={resetExpense}>{t('Cancelar edición','Cancel editing')}</button>}
     </form>
     <section className="panel shared-panel"><div className="shared-section-head"><div><p className="shared-eyebrow">{t('Personas','People')}</p><h2>{t('Miembros','Members')}</h2></div><span className="shared-count">{members.length}</span></div>
      <ul className="shared-members">{members.map(m=><li key={m.user_id}><span className="shared-avatar" aria-hidden="true">{(m.email || '?').slice(0,1).toUpperCase()}</span><div><strong>{person(m.user_id)}</strong><span className="shared-member-status">{m.status==='invited' ? t('Invitación pendiente','Invitation pending') : m.status==='left' ? t('Salió del grupo','Left the group') : m.status==='reinvited' ? t('Salió; invitación pendiente','Left; invitation pending') : t('Miembro','Member')}</span>{(m.periods?.length ?? 0) > 0 && <ul className="shared-history">{m.periods?.map((p,i)=><li key={i}><time dateTime={p.start}>{sharedDate(p.start,lang)}</time> – {p.end ? <time dateTime={p.end}>{sharedDate(p.end,lang)}</time> : t('actualidad','present')} (UTC)</li>)}</ul>}</div></li>)}</ul>
      <p className="shared-hint">{t('Cada gasto usa las personas que pertenecían al grupo en su fecha. Si cambia la composición, las diferencias se calculan por separado y después se combinan. En los grupos antiguos se supone que los miembros pertenecían desde su creación.','Each expense uses the people who belonged to the group on its date. When membership changes, differences are calculated separately and then combined. In older groups, members are assumed to have belonged since creation.')}</p>
      {me?.id === group.created_by && <form className="shared-invite-form" onSubmit={e=>{e.preventDefault();void run(async()=>{await api('POST',base+'/invite',{email});setEmail('')})}}><h3>{t('Invitar a una persona','Invite a person')}</h3><label className="field"><span>{t('Correo de su cuenta Pulse','Their Pulse account email')}</span><input className="input" required type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="nombre@correo.com"/></label><button className="btn">{t('Invitar','Invite')}</button></form>}
      <div className="shared-leave"><p className="shared-hint">{t('Antes de salir, registra tus pagos pendientes. Los gastos aún abiertos podrán generar pagos después de tu salida; el propietario puede registrarlos. Perderás el acceso al grupo.','Before leaving, record your outstanding payments. Open expenses may create payments after you leave; the owner can record them. You will lose access to the group.')}</p><button className="btn btn-danger btn-sm" onClick={()=>{if(window.confirm(t('¿Salir de este grupo? Perderás el acceso a su historial.','Leave this group? You will lose access to its history.')))void run(async()=>{await api('POST',base+'/leave');setGroupId('')})}}>{t('Salir del grupo','Leave group')}</button></div>
     </section>
    </aside>
   </div>
  </>}
 </section>
}
