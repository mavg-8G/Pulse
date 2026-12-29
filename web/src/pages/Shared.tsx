import { useEffect, useState } from 'react'
import { api, ApiError } from '../lib/api'
import { parseAmount } from '../lib/money'
import { useMe } from '../lib/queries'
import { setSharedLanguage, sharedDate, useSharedLanguage } from '../lib/sharedLanguage'
import { sharedErrorMessage } from '../lib/sharedMessages'

type Group = { id: string; name: string; currency: string; status: string; created_by: string }
type Member = { user_id: string; email: string; status: string; periods?: { start: string; end: string }[] }
type Expense = { id: string; payer_id: string; amount_cents: number; date: string; category: string; description: string }
type Payment = { from_user_id: string; to_user_id: string; amount_cents: number }
type Recorded = Payment & { id: string; closure_id: string; method: string | null; paid_at: string | null }
type Snapshot = { closure_id: string; user_id: string; amount_cents: number }
type Closure = { id: string; start_date: string; end_date: string }
type Summary = { contributions: { user_id: string; amount_cents: number }[]; payments: Payment[]; cohorts: { members: string[]; contributions: { user_id: string; amount_cents: number }[]; payments: Payment[] }[] }

export function Shared() {
 const { data: me } = useMe()
 const lang = useSharedLanguage()
 const en = lang === 'en'
 const t = (es: string, english: string) => en ? english : es
 const [groups,setGroups] = useState<Group[]>([])
 const [groupId,setGroupId] = useState('')
 const [members,setMembers] = useState<Member[]>([])
 const [expenses,setExpenses] = useState<Expense[]>([])
 const [summary,setSummary] = useState<Summary | null>(null)
 const [summaryError,setSummaryError] = useState<unknown>(null)
 const [closures,setClosures] = useState<Closure[]>([])
 const [payments,setPayments] = useState<Recorded[]>([])
 const [snapshots,setSnapshots] = useState<Snapshot[]>([])
 const [error,setError] = useState<unknown>(null)
 const [name,setName] = useState('')
 const [currency,setCurrency] = useState('EUR')
 const [email,setEmail] = useState('')
 const [payer,setPayer] = useState('')
 const [amount,setAmount] = useState('')
 const [category,setCategory] = useState('')
 const [description,setDescription] = useState('')
 const now = new Date()
 const today = now.toISOString().slice(0,10)
 const [date,setDate] = useState(today)
 const [start,setStart] = useState(today.slice(0,7)+'-01')
 const [end,setEnd] = useState(today)
 const [revision,setRevision] = useState(0)
 const group = groups.find(g=>g.id===groupId)
 const refresh=()=>setRevision(v=>v+1)
 const message=(e:unknown)=>sharedErrorMessage(e,lang)
 const run=async (fn:()=>Promise<unknown>)=>{try {setError(null);await fn();refresh()} catch(e){setError(e);if(e instanceof ApiError && e.message.includes('aportaciones cambiaron')) refresh()}}
 useEffect(()=>{let alive=true;const lifetime=new AbortController();api<Group[]>('GET','/api/shared',undefined,undefined,lifetime.signal).then(v=>{if(alive)setGroups(v)}).catch(e=>{if(alive)setError(e)});return ()=>{alive=false;lifetime.abort()}},[revision])
 useEffect(()=>{
  if(!groupId || group?.status!=='accepted') {setMembers([]);setExpenses([]);setSummary(null);setClosures([]);setPayments([]);setSnapshots([]);return}
  let alive=true
  const lifetime=new AbortController()
  setMembers([]); setExpenses([]); setSummary(null); setClosures([]); setPayments([]); setSnapshots([])
  const base=`/api/shared/${encodeURIComponent(groupId)}`
  const query=`?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`
  setSummaryError(null)
  api<Member[]>('GET',base+'/members',undefined,undefined,lifetime.signal).then(m=>{if(alive)setMembers(m)}).catch(e=>{if(alive)setError(e)})
  api<Expense[]>('GET',base+'/expenses'+query,undefined,undefined,lifetime.signal).then(items=>{if(alive)setExpenses(items)}).catch(e=>{if(alive)setError(e)})
  api<{closures:Closure[];payments:Recorded[];contributions:Snapshot[]}>('GET',base+'/closures',undefined,undefined,lifetime.signal).then(c=>{if(alive){setClosures(c.closures);setPayments(c.payments);setSnapshots(c.contributions)}}).catch(e=>{if(alive)setError(e)})
  api<Summary>('GET',base+'/summary'+query,undefined,undefined,lifetime.signal).then(s=>{if(alive)setSummary(s)}).catch(e=>{if(alive)setSummaryError(e)})
  return ()=>{alive=false;lifetime.abort()}
 },[groupId,group?.status,start,end,revision])
 const person=(id:string)=>{ const member=members.find(m=>m.user_id===id); return member ? (member.email || t('Cuenta eliminada','Deleted account')) : id }
 const eligibleMembers=members.filter(m=>(m.periods ?? []).some(p=>p.start<=date && (!p.end || date<=p.end)))
 const money=(n:number)=>new Intl.NumberFormat(en?'en-US':'es-ES',{style:'currency',currency:group?.currency ?? 'EUR'}).format(n/100)
 const base=`/api/shared/${encodeURIComponent(groupId)}`
 return <section lang={lang}>
  <h1>{t('Gastos compartidos','Shared expenses')}</h1>
  <label>{t('Idioma','Language')} <select value={lang} onChange={e=>setSharedLanguage(e.target.value as 'es'|'en')}><option value="es">Español</option><option value="en">English</option></select></label>
  {error !== null && <p role="alert">{message(error)}</p>}
  <form onSubmit={e=>{e.preventDefault();void run(async()=>{const g=await api<Group>('POST','/api/shared',{name,currency});setName('');setGroupId(g.id)})}}>
   <h2>{t('Crear grupo','Create group')}</h2><label>{t('Nombre','Name')} <input required maxLength={60} value={name} onChange={e=>setName(e.target.value)}/></label>{' '}
   <label>{t('Moneda','Currency')} <select value={currency} onChange={e=>setCurrency(e.target.value)}><option>EUR</option><option>USD</option></select></label>{' '}<button className="btn">{t('Crear','Create')}</button>
  </form>
  <h2>{t('Mis grupos','My groups')}</h2><label htmlFor="shared-group">{t('Grupo','Group')}</label>{' '}<select id="shared-group" value={groupId} onChange={e=>{setError(null);setGroupId(e.target.value)}}><option value="">{t('Seleccionar','Select')}</option>{groups.map(g=><option key={g.id} value={g.id}>{g.name} ({g.currency}){g.status==='invited'?' ✉':''}</option>)}</select>
  {group?.status==='invited' && <p><button className="btn" onClick={()=>void run(()=>api('POST',base+'/accept'))}>{t('Aceptar invitación','Accept invitation')}</button>{' '}<button className="btn" onClick={()=>void run(async()=>{await api('DELETE',base+'/invite');setGroupId('')})}>{t('Rechazar','Decline')}</button></p>}
  {group?.status==='accepted' && <>
   <p><button className="btn" type="button" onClick={()=>{setError(null);refresh()}}>{t('Actualizar grupo','Refresh group')}</button></p>
   {me?.id === group.created_by && <form onSubmit={e=>{e.preventDefault();void run(async()=>{await api('POST',base+'/invite',{email});setEmail('')})}}><h2>{t('Invitar a una persona','Invite a person')}</h2><label>{t('Correo de su cuenta Pulse','Their Pulse account email')} <input required type="email" value={email} onChange={e=>setEmail(e.target.value)}/></label>{' '}<button className="btn">{t('Invitar','Invite')}</button></form>}
   <h2>{t('Miembros','Members')}</h2><p>{t('En grupos anteriores a esta actualización, se supone que los miembros pertenecían desde la creación del grupo.','For groups created before this update, members are assumed to have belonged since the group was created.')}</p><ul>{members.map(m=><li key={m.user_id}>{person(m.user_id)} {m.status==='invited' && t('(pendiente)','(pending)')}{m.status==='left' && t('(salió)','(left)')}{m.status==='reinvited' && t('(salió; invitación pendiente)','(left; invitation pending)')}{(m.periods?.length ?? 0) > 0 && <ul>{m.periods?.map((p,i)=><li key={i}><time dateTime={p.start}>{sharedDate(p.start,lang)}</time> – {p.end ? <time dateTime={p.end}>{sharedDate(p.end,lang)}</time> : t('actualidad','present')} (UTC)</li>)}</ul>}</li>)}</ul><p>{t('Antes de salir, registra tus pagos pendientes. Los gastos aún abiertos podrán generar pagos después de tu salida; el propietario puede registrarlos. Perderás el acceso al grupo.','Before leaving, record your outstanding payments. Open expenses may create payments after you leave; the owner can record them. You will lose access to the group.')}</p><button className="btn" onClick={()=>{if(window.confirm(t('¿Salir de este grupo? Perderás el acceso a su historial.','Leave this group? You will lose access to its history.')))void run(async()=>{await api('POST',base+'/leave');setGroupId('')})}}>{t('Salir del grupo','Leave group')}</button>
   <form onSubmit={e=>{e.preventDefault();const cents=parseAmount(amount);if(!cents){setError(new ApiError(400,'shared_amount_invalid','Importe inválido.'));return}void run(async()=>{await api('POST',base+'/expenses',{payer_id:payer,amount_cents:cents,date,category,description});setAmount('');setDescription('')})}}>
    <h2>{t('Añadir gasto','Add expense')}</h2><p>{t('Se usarán los miembros de la fecha del gasto. Las incorporaciones y salidas incluyen su día en el calendario UTC.','Members on the expense date will be used. Joining and leaving dates are inclusive, using the UTC calendar.')}</p>
    <p>{t('Miembros en esa fecha','Members on that date')}: {eligibleMembers.map(m=>person(m.user_id)).join(', ') || t('ninguno','none')}</p><label>{t('Quién pagó','Paid by')} <select required value={eligibleMembers.some(m=>m.user_id===payer) ? payer : ''} onChange={e=>setPayer(e.target.value)}><option value="">{t('Seleccionar','Select')}</option>{eligibleMembers.map(m=><option key={m.user_id} value={m.user_id}>{person(m.user_id)}</option>)}</select></label>{' '}
    <label>{t('Importe','Amount')} <input required inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/></label>{' '}
    <label>{t('Fecha','Date')} <input required type="date" max={new Date().toISOString().slice(0,10)} value={date} onChange={e=>setDate(e.target.value)}/></label>{' '}
    <label>{t('Tipo','Type')} <input required maxLength={60} value={category} onChange={e=>setCategory(e.target.value)}/></label>{' '}
    <label>{t('Descripción','Description')} <input required maxLength={500} value={description} onChange={e=>setDescription(e.target.value)}/></label>{' '}<button className="btn" disabled={eligibleMembers.length<2}>{t('Guardar','Save')}</button>
   </form>
   <h2>{t('Periodo','Period')}</h2><label>{t('Desde','From')} <input type="date" value={start} onChange={e=>setStart(e.target.value)}/></label>{' '}<label>{t('Hasta','To')} <input type="date" max={new Date().toISOString().slice(0,10)} value={end} onChange={e=>setEnd(e.target.value)}/></label>
   <h3>{t('Gastos','Expenses')}</h3><ul>{expenses.map(x=><li key={x.id}><time dateTime={x.date}>{sharedDate(x.date,lang)}</time> — {person(x.payer_id)} — {x.category}: {x.description} — {money(x.amount_cents)}</li>)}</ul>
   {summaryError !== null && <p role="status">{message(summaryError)}</p>}
   {summary && <>{(summary.cohorts ?? []).length > 1 && <div><h3>{t('Grupos de miembros por fecha','Membership sets by date')}</h3>{summary.cohorts.map((c,i)=><div key={i}><strong>{c.members.map(person).join(', ')}</strong><ul>{c.contributions.map(x=><li key={x.user_id}>{person(x.user_id)}: {money(x.amount_cents)}</li>)}</ul><p>{closures.some(x=>x.start_date===start && x.end_date===end) ? t('Diferencias originales de este grupo','Original differences for this set') : t('Diferencias de este grupo','Differences for this set')}</p><ul>{c.payments.map(p=><li key={p.from_user_id+p.to_user_id}>{person(p.from_user_id)} → {person(p.to_user_id)}: {money(p.amount_cents)}</li>)}</ul></div>)}</div>}<h3>{t('Aportaciones','Contributions')}</h3><ul>{summary.contributions.map(c=><li key={c.user_id}>{person(c.user_id)}: {money(c.amount_cents)}</li>)}</ul><h3>{closures.some(c=>c.start_date===start && c.end_date===end) ? t('Pagos pendientes','Outstanding payments') : t('Diferencias','Differences')}</h3><ul>{summary.payments.map(p=><li key={p.from_user_id+p.to_user_id}>{person(p.from_user_id)} → {person(p.to_user_id)}: {money(p.amount_cents)}</li>)}</ul><button className="btn" disabled={summary.contributions.length < 2 || closures.some(c=>c.start_date===start && c.end_date===end)} onClick={()=>{if(window.confirm(t('¿Cerrar este periodo? No podrás añadir gastos en esas fechas.','Close this period? You cannot add expenses on these dates.')))void run(()=>api('POST',base+'/closures',{start,end,expected:summary.contributions,expected_payments:summary.payments,expected_cohorts:summary.cohorts ?? []}))}}>{t('Cerrar periodo','Close period')}</button></>}
   <h2>{t('Cierres','Closures')}</h2>{closures.map(c=><div key={c.id}><h3><time dateTime={c.start_date}>{sharedDate(c.start_date,lang)}</time> – <time dateTime={c.end_date}>{sharedDate(c.end_date,lang)}</time></h3><button className="btn" onClick={()=>{setStart(c.start_date);setEnd(c.end_date)}}>{t('Ver detalle','View breakdown')}</button><ul>{snapshots.filter(s=>s.closure_id===c.id).map(s=><li key={s.user_id}>{person(s.user_id)}: {money(s.amount_cents)}</li>)}</ul><ul>{payments.filter(p=>p.closure_id===c.id).map(p=><li key={p.id}>{person(p.from_user_id)} → {person(p.to_user_id)}: {money(p.amount_cents)} {p.paid_at ? `(${p.method === 'cash' ? t('efectivo','cash') : t('transferencia','bank transfer')})` : (me?.id === p.from_user_id || me?.id === p.to_user_id || (me?.id === group.created_by && members.some(m=>(m.user_id===p.from_user_id || m.user_id===p.to_user_id) && (m.status==='left' || m.status==='reinvited')))) ? <>{' '}<button className="btn" onClick={()=>void run(()=>api('POST',base+'/payments/'+p.id,{method:'cash'}))}>{t('Pagado en efectivo','Paid cash')}</button>{' '}<button className="btn" onClick={()=>void run(()=>api('POST',base+'/payments/'+p.id,{method:'bank'}))}>{t('Pagado por transferencia','Paid by bank')}</button></> : ""}</li>)}</ul></div>)}
  </>}
 </section>
}
