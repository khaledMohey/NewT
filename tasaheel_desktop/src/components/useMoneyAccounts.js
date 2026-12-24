import { useEffect, useState } from 'react'
import { getPaymentAccounts } from '../api/dataApi'

/** Active extra accounts, to add next to cash and bank in a payment choice. */
export default function useMoneyAccounts() {
  const [accounts, setAccounts] = useState([])
  useEffect(() => {
    getPaymentAccounts().then((rows) => setAccounts(rows.filter((a) => !a.builtin && a.active)))
  }, [])
  return accounts
}
