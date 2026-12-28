import { supabase } from './supabase'
import type { Product, Transaction } from './types'

const PAGE = 1000 // Supabase คืนข้อมูลสูงสุด 1000 แถวต่อครั้ง จึงต้องดึงเป็นหน้า

export async function fetchAllProducts(): Promise<{ data: Product[]; error: string | null }> {
  const all: Product[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('products')
      .select('*')
      .order('code')
      .range(from, from + PAGE - 1)
    if (error) return { data: all, error: error.message }
    const rows = (data as Product[]) ?? []
    all.push(...rows)
    if (rows.length < PAGE) break
  }
  return { data: all, error: null }
}

export interface TxStatRow {
  tx_type: 'IN' | 'OUT'
  qty_change: number
  total_value: number
}

export async function fetchAllTxStats(): Promise<{ data: TxStatRow[]; error: string | null }> {
  const all: TxStatRow[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('transactions')
      .select('tx_type, qty_change, total_value')
      .order('id')
      .range(from, from + PAGE - 1)
    if (error) return { data: all, error: error.message }
    const rows = (data as TxStatRow[]) ?? []
    all.push(...rows)
    if (rows.length < PAGE) break
  }
  return { data: all, error: null }
}

export async function fetchAllTransactions(): Promise<{ data: Transaction[]; error: string | null }> {
  const all: Transaction[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('transactions')
      .select('*')
      .order('id')
      .range(from, from + PAGE - 1)
    if (error) return { data: all, error: error.message }
    const rows = (data as Transaction[]) ?? []
    all.push(...rows)
    if (rows.length < PAGE) break
  }
  return { data: all, error: null }
}
