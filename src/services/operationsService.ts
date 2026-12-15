import { apiRequest } from './apiClient'
import type { DigitalTicket } from '../types/payments'

export function verifyTicket(qrIdentifier: string, key: string): Promise<{ valid: boolean; ticket: DigitalTicket }> {
  return apiRequest('/api/inspector/verify', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, body: JSON.stringify({ qrIdentifier }),
  })
}

export interface DashboardData {
  issued: number
  paid: number
  pending: number
  categories: Array<{ category: string; tickets: number; revenuePaise: number }>
  routes: Array<{ route: string; tickets: number; revenuePaise: number }>
}

export function getDashboard(key: string): Promise<DashboardData> {
  return apiRequest('/api/admin/dashboard', { headers: { Authorization: `Bearer ${key}` } })
}
