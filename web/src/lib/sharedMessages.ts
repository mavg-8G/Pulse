import { ApiError } from './api'
import type { SharedLanguage } from './sharedLanguage'

/** Translate shared-expense errors without changing the server's error contract. */
export function sharedErrorMessage(error: unknown, language: SharedLanguage): string {
  if (language === 'es') return error instanceof Error ? error.message : 'Error inesperado'
  if (!(error instanceof ApiError)) return 'Something went wrong. Please try again.'
  if (error.status === 0) return 'Connection failed. Please try again.'
  if (error.status === 404) return 'The requested item or account could not be found.'
  if (error.status === 400) {
    if (error.code === 'shared_amount_invalid') return 'Invalid amount.'
    if (error.message.includes('grupo necesita un nombre')) return 'Enter a group name.'
    if (error.message.includes('descripción')) return 'Enter a description.'
    return 'Please check the information you entered.'
  }
  if (error.status === 409) {
    const translations: [string, string][] = [
      ['al menos dos miembros en la fecha', 'At least two members must belong to the group on the expense date.'],
      ['Quien pagó debe ser miembro', 'The payer must belong to the group on the expense date.'],
      ['fecha del gasto no puede estar en el futuro', 'The expense date cannot be in the future (UTC calendar).'],
      ['cerrar una fecha futura', 'A future date cannot be closed (UTC calendar).'],
      ['No se puede calcular el periodo', 'This period cannot be calculated from the recorded membership dates. Review the expense dates and membership history.'],
      ['último miembro debe', 'The last member must close open expenses and record outstanding payments before leaving.'],
      ['aportaciones cambiaron', 'Contributions changed. Refresh and review the summary before closing.'],
      ['gasto cambió', 'This expense changed. Refresh and try again.'],
      ['Gasto inválido', 'Check the expense date, amount and category.'],
      ['se solapa', 'Select the exact dates of a closed period or a period that has not been closed.'],
      ['periodo ya está cerrado', 'This period is already closed.'],
      ['ya pertenece al grupo', 'This person is already a member or has an invitation.'],
      ['pagos pendientes', 'Record your outstanding payments before leaving.'],
      ['Periodo inválido', 'Choose a valid date range.'],
      ['No hay gastos para cerrar', 'There are no expenses to close in this period.'],
      ['Método inválido', 'Choose a valid payment method.'],
    ]
    return translations.find(([fragment]) => error.message.includes(fragment))?.[1] ?? 'This action conflicts with the current group or period.'
  }
  return 'Something went wrong. Please try again.'
}
