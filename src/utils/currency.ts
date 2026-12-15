const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
})

export function formatPaise(amount: number): string {
  return inrFormatter.format(amount / 100)
}
