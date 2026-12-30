import { useSharedLanguage } from '../lib/sharedLanguage'

/** A clearly labelled, fictional example shared by the public and access pages. */
export function MoneyScene() {
  const language = useSharedLanguage()
  const t = (es: string, en: string) => language === 'en' ? en : es
  return (
    <figure className="money-scene" aria-label={t('Ejemplo ilustrativo de un resumen mensual de gastos','Illustrative example of a monthly spending summary')}>
      <figcaption><span>{t('Un mes, en equilibrio','A balanced month')}</span><span className="scene-badge">{t('Ejemplo','Example')}</span></figcaption>
      <div className="scene-summary"><span>{t('Gasto del mes','Monthly spending')}</span><strong>{t('$684,50','$684.50')}</strong><span>{t('de $1.200,00 de presupuesto','of a $1,200.00 budget')}</span><div className="scene-track"><i /></div><p>{t('57% utilizado','57% used')} <span>{t('Quedan $515,50','$515.50 remaining')}</span></p></div>
      <div className="scene-chart" aria-hidden="true"><span>{t('Tu ritmo, día a día','Your pace, day by day')}</span><svg viewBox="0 0 360 110" fill="none"><path className="scene-grid" d="M0 25h360M0 65h360M0 105h360" /><path className="scene-area" d="M0 98 30 85 60 88 90 63 120 69 150 48 180 57 210 30 240 42 270 20 300 28 330 10 360 16V110H0Z" /><path className="scene-line" d="M0 98 30 85 60 88 90 63 120 69 150 48 180 57 210 30 240 42 270 20 300 28 330 10 360 16" /></svg></div>
      <div className="scene-categories"><span><i />{t('Hogar','Home')} <strong>$280</strong></span><span><i />{t('Comida','Food')} <strong>$214</strong></span><span><i />{t('Transporte','Transport')} <strong>$96</strong></span></div>
    </figure>
  )
}
