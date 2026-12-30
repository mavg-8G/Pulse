import { Link } from 'react-router-dom'
import { PulseMark } from '../components/icons'
import { MoneyScene } from '../components/MoneyScene'
import { setSharedLanguage, useSharedLanguage } from '../lib/sharedLanguage'
import { legalPage, useText } from '../lib/i18n'

// Un mes de ejemplo (centavos por día). Solo ilustra: no son datos de nadie.
const SAMPLE = [0, 1240, 0, 450, 0, 0, 3890, 820, 0, 0, 1675, 0, 560, 0, 9450, 0, 0, 1320, 0, 2210, 640, 0, 0, 4150, 0, 780, 0, 0, 1980, 0]
const TODAY = 24

function heroTrace() {
  const W = 960
  const base = 150
  const step = W / SAMPLE.length
  const max = Math.max(...SAMPLE)
  let d = `M0 ${base}`
  SAMPLE.forEach((v, i) => {
    if (i >= TODAY) return
    const mid = i * step + step / 2
    if (v > 0) {
      const h = Math.max(10, (v / max) * 120)
      d += ` L${(mid - step * 0.3).toFixed(1)} ${base} L${(mid - step * 0.12).toFixed(1)} ${(base - h).toFixed(1)} L${(mid + step * 0.06).toFixed(1)} ${(base + Math.min(14, h * 0.14)).toFixed(1)} L${(mid + step * 0.24).toFixed(1)} ${base}`
    }
    d += ` L${((i + 1) * step).toFixed(1)} ${base}`
  })
  return { d, W, base, todayX: (TODAY - 0.5) * step }
}

export function Landing() {
  const trace = heroTrace()
  const language = useSharedLanguage()
  const t = useText()
  return (
    <div className="landing">
      <header className="landing-bar">
        <Link to="/" className="landing-brand" aria-label={t('Pulse, inicio','Pulse, home')}>
          <PulseMark />
          <span translate="no">Pulse</span>
        </Link>
        <nav aria-label={t('Acceso','Sign in')}>
          <button type="button" className="btn btn-sm" onClick={() => setSharedLanguage(language === 'es' ? 'en' : 'es')}>{language === 'es' ? 'English' : 'Español'}</button>
          <Link to="/entrar" className="btn btn-sm">{t('Entrar','Sign in')}</Link>
        </nav>
      </header>

      <main id="contenido">
        <section className="landing-hero" aria-labelledby="landing-title">
          <div className="landing-copy">
          <p className="page-kicker">{t('Dale espacio a lo que importa','Make room for what matters')}</p>
          <h1 id="landing-title">{t('Tu dinero tiene pulso.','Your money has a pulse.')}</h1>
          <p className="landing-lead">
            {t('Registra cada gasto, ponle un tope a cada categoría y mira tu mes en un solo trazo. Pulse es un registro personal de gastos, privado y solo por invitación.','Record each expense, set a limit for each category, and see your month at a glance. Pulse is a private, invitation-only personal expense tracker.')}
          </p>
          <div className="landing-actions">
            <Link to="/entrar" className="btn btn-primary">{t('Entrar','Sign in')}</Link>
            <Link to="/registro" className="btn">{t('Tengo una invitación','I have an invitation')}</Link>
          </div>
          <p className="landing-caption">{t('Personal, privado y a tu ritmo.','Personal, private and at your pace.')}</p>
          </div>
          <MoneyScene />
        </section>

        <figure className="landing-trace" aria-label={t('Ejemplo: el pulso de un mes, un pico por cada día con gastos','Example: the pulse of a month, with a spike for each day with expenses')}>
          <div className="landing-trace-plot">
            <svg viewBox={`0 0 ${trace.W} 190`} preserveAspectRatio="none" aria-hidden="true">
              <line className="landing-trace-base" x1="0" x2={trace.W} y1={trace.base} y2={trace.base} vectorEffect="non-scaling-stroke" />
              <path className="landing-trace-line" d={trace.d} vectorEffect="non-scaling-stroke" />
            </svg>
            <span className="landing-trace-dot" style={{ left: `${(trace.todayX / trace.W) * 100}%`, top: `${(trace.base / 190) * 100}%` }} />
          </div>
          <figcaption>
            <span>{t('Día 1','Day 1')}</span>
            <span className="landing-trace-today" style={{ left: `${(trace.todayX / trace.W) * 100}%` }}>{t('Hoy','Today')}</span>
          </figcaption>
        </figure>

        <section className="landing-steps" aria-labelledby="h-como">
          <h2 id="h-como">{t('Cómo funciona','How it works')}</h2>
          <ol>
            <li>
              <h3>{t('Registra','Record')}</h3>
              <p>{t('Anota un gasto en segundos desde el teléfono o la computadora: monto, categoría y listo. Si quieres, Pulse lo trae solo desde el correo de tu banco.','Record an expense in seconds from your phone or computer: amount, category, done. If you choose, Pulse can retrieve it from your bank emails.')}</p>
            </li>
            <li>
              <h3>{t('Planifica','Plan')}</h3>
              <p>{t('Define cuánto quieres gastar en comida, transporte o lo que importe para ti. Pulse calcula cuánto te queda y cómo cerrarías el mes.','Set how much you want to spend on food, transport or what matters to you. Pulse calculates what remains and estimates your month-end spending.')}</p>
            </li>
            <li>
              <h3>{t('Recibe avisos','Get notifications')}</h3>
              <p>{t('Te avisa al 80 % y al 100 % de cada presupuesto, y cuando llega un gasto nuevo para revisar.','Get alerts at 80% and 100% of each budget and when a new expense needs review.')}</p>
            </li>
          </ol>
        </section>

        <section className="landing-gmail" aria-labelledby="h-banco">
          <div>
            <h2 id="h-banco">{t('Tu banco ya te avisa de cada compra','Your bank already notifies you of each purchase')}</h2>
            <p>
              {t('Conecta Gmail y Pulse convierte las notificaciones de Banco Pichincha, Produbanco y Diners Club en gastos por revisar. Es opcional y lo puedes desconectar cuando quieras.','Connect Gmail and Pulse turns notifications from Banco Pichincha, Produbanco and Diners Club into expenses for review. It is optional and you can disconnect at any time.')}
            </p>
            <ul>
              <li>{t('Solo lee los correos de tus bancos: la búsqueda se filtra en Google por remitente.','It only reads emails from your banks: the Google search is filtered by sender.')}</li>
              <li>{t('No guarda tus correos: extrae monto, fecha y comercio, y los descarta.','It does not store emails: it extracts the amount, date and merchant, then discards them.')}</li>
              <li>{t('Nada se confirma sin ti: cada gasto importado queda por revisar.','Nothing is confirmed without you: every imported expense awaits review.')}</li>
            </ul>
            <p><a href={legalPage('privacy','#gmail')}>{t('Qué datos usa Pulse','What data Pulse uses')}</a></p>
          </div>
          <div className="landing-demo" aria-hidden="true">
            <div className="landing-mail">
              <span className="landing-mail-from">Banco Pichincha</span>
              <strong>{t('Consumo con tu tarjeta …4821','Purchase on your card …4821')}</strong>
              <span>{t('$24,90 en Supermaxi, hoy a las 18:42','$24.90 at Supermaxi, today at 18:42')}</span>
            </div>
            <svg className="landing-demo-arrow" viewBox="0 0 24 40"><path d="M12 2v34m-7-7 7 7 7-7" /></svg>
            <div className="tx landing-tx">
              <span className="tx-icon">🛒</span>
              <span className="tx-main">
                <span className="tx-title">Supermaxi <span className="badge warn">{t('Por revisar','Needs review')}</span></span>
                <span className="tx-meta">{t('Supermercado en Visa Pichincha','Groceries on Visa Pichincha')}</span>
              </span>
              <span className="tx-amount">{t('$24,90','$24.90')}</span>
            </div>
          </div>
        </section>

        <section className="landing-trust" aria-labelledby="h-datos">
          <h2 id="h-datos">{t('Tus datos son tuyos','Your data belongs to you')}</h2>
          <p>
            {t('Sin publicidad, sin analítica y sin vender nada. Segundo factor obligatorio, cifrado por persona de los datos sensibles y servidor en la Unión Europea. Puedes pedir una copia de tus datos o borrarlos cuando quieras.','No advertising, analytics or data sales. A second factor is required, sensitive data is encrypted per person, and the server is in the European Union. You can request or delete your data at any time.')}
          </p>
          <Link to="/entrar" className="btn btn-primary">{t('Entrar a Pulse','Sign in to Pulse')}</Link>
        </section>
      </main>

      <footer className="landing-foot">
        <span><PulseMark /> <span translate="no">Pulse</span></span>
        <nav aria-label="Legal">
          <a href={legalPage('privacy')}>{t('Privacidad','Privacy')}</a>
          <a href={legalPage('terms')}>{t('Términos','Terms')}</a>
          <button type="button" className="btn btn-sm" onClick={() => setSharedLanguage(language === 'es' ? 'en' : 'es')}>{language === 'es' ? 'English' : 'Español'}</button>
        </nav>
      </footer>
    </div>
  )
}
