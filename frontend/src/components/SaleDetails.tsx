
import { useEffect, useState } from 'react'
import { isAxiosError } from 'axios'
import { ArrowLeft, Printer, CheckCircle } from 'lucide-react'
import { salesApi } from '../api/sales'
import type { Sale } from '../types/sales'

interface SaleDetailsProps {
  saleId: string
  branchId: string | null
  canViewProfit: boolean
  canManageSales: boolean
  onBack: () => void
}

const formatMoney = (value: number) =>
  `\u20B9 ${Number(value).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`

export default function SaleDetails({
  saleId,
  branchId,
  canViewProfit,
  canManageSales,
  onBack,
}: SaleDetailsProps) {
  const [sale, setSale] = useState<Sale | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [posting, setPosting] = useState(false)
  const [postError, setPostError] = useState('')
  const [postSuccess, setPostSuccess] = useState('')
  const [showInternalView, setShowInternalView] = useState(canViewProfit)

  useEffect(() => {
    let ignore = false

    const loadDetails = async () => {
      setLoading(true)
      setError('')

      try {
        const response = await salesApi.getSaleDetails(saleId, branchId)
        if (!ignore) setSale(response)
      } catch (err) {
        console.error('Sale details loading failed:', err)
        if (!ignore) {
          const message = isAxiosError(err)
            ? err.response?.data?.detail
            : null
          setError(
            typeof message === 'string'
              ? message
              : 'Unable to load invoice details. Please try again.',
          )
        }
      } finally {
        if (!ignore) setLoading(false)
      }
    }

    loadDetails()

    return () => {
      ignore = true
    }
  }, [saleId, branchId])

  const handlePostSale = async () => {
    if (!sale || sale.sale_status !== 'draft' || posting) return

    const confirmed = window.confirm(
      `Are you sure you want to post invoice ${sale.sale_number}?\n\nOnce posted, the sale will update stock records and cannot be edited as a draft.`
    )

    if (!confirmed) return

    setPosting(true)
    setPostError('')
    setPostSuccess('')

    try {
      await salesApi.postSale(sale.id, branchId)

      // Update the status immediately after successful posting.
      setSale((current) =>
        current ? { ...current, sale_status: 'posted' } : current
      )

      setPostSuccess('Sale posted successfully.')

      // Refresh invoice details from the backend.
      try {
        const refreshedSale = await salesApi.getSaleDetails(sale.id, branchId)
        setSale(refreshedSale)
      } catch (refreshError) {
        console.error('Invoice refresh failed:', refreshError)
      }
    } catch (err) {
      console.error('Sale posting failed:', err)

      const apiError = err as {
        response?: {
          data?: {
            detail?: string
          }
        }
      }

      setPostError(
        apiError.response?.data?.detail ||
          'Sale cannot be posted. Please check stock availability and sale status.'
      )
    } finally {
      setPosting(false)
    }
  }

  if (loading) {
    return (
      <section className="content-section">
        <p>Loading invoice details...</p>
      </section>
    )
  }

  if (error || !sale) {
    return (
      <section className="content-section">
        <p role="alert">{error || 'Sale not found.'}</p>
        <button className="secondary-button" onClick={onBack}>
          <ArrowLeft size={16} /> Back to Sales
        </button>
      </section>
    )
  }

  const totalCostOfGoods = canViewProfit ? sale.items.reduce((total, item) => {
    if (!item.track_inventory_snapshot) return total
    return total + Math.round(
      Number(item.quantity) * Number(item.cost_price_snapshot ?? 0) * 100
    ) / 100
  }, 0) : 0
  const isPosted = sale.sale_status !== 'draft'
  const hasActualProfit = canViewProfit && sale.sale_status === 'posted'
  const showInternalDetails = canViewProfit && showInternalView
  const grossProfit = sale.subtotal - sale.discount_amount - totalCostOfGoods
  const grossMargin = sale.subtotal > 0
    ? (grossProfit / sale.subtotal) * 100
    : 0
  const shopInitials = sale.shop_name_snapshot
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')

  return (
    <section className="content-section sale-details-panel">
      <div className="invoice-toolbar no-print">
        <button className="invoice-back-button" onClick={onBack}>
          <ArrowLeft size={16} /> Back
        </button>

        {canViewProfit && (
          <div className="invoice-view-switch" role="group" aria-label="Invoice view">
            <button
              type="button"
              className={!showInternalView ? 'active customer-view' : ''}
              onClick={() => setShowInternalView(false)}
              aria-pressed={!showInternalView}
            >
              Customer View
              <span>Hide internal costs</span>
            </button>
            <button
              type="button"
              className={showInternalView ? 'active internal-view' : ''}
              onClick={() => setShowInternalView(true)}
              aria-pressed={showInternalView}
            >
              Internal View
              <span>Show FIFO &amp; profit</span>
            </button>
          </div>
        )}

        <div className="sale-details-actions">
          {sale.sale_status === 'draft' && canManageSales && (
            <button
              className="invoice-post-button"
              onClick={handlePostSale}
              disabled={posting}
            >
              <CheckCircle size={16} />
              {posting ? 'Posting...' : 'Post Sale'}
            </button>
          )}
          <button className="invoice-print-button" onClick={() => window.print()}>
            <Printer size={16} /> Print Invoice
          </button>
        </div>
      </div>

      {postError && (
        <p className="form-error no-print" role="alert">
          {postError}
        </p>
      )}

      {postSuccess && (
        <p className="form-success no-print" role="status">
          {postSuccess}
        </p>
      )}

      {showInternalDetails && (
        <div className="invoice-internal-banner no-print" role="status">
          <strong>Internal View Active:</strong> FIFO costs and gross profit are visible.
          Switch to Customer View before printing a customer copy.
        </div>
      )}

      <div className="invoice-container">
        <div className="invoice-accent-bar" />
        <div className="invoice-heading">
          <div className="invoice-business-identity">
            <div className="invoice-brand-mark">{shopInitials || 'NG'}</div>
            <div>
              <h1>{sale.shop_name_snapshot}</h1>
              {sale.shop_address_snapshot && <p>{sale.shop_address_snapshot}</p>}
              {sale.shop_gstin_snapshot && <span>GSTIN: {sale.shop_gstin_snapshot}</span>}
            </div>
          </div>

          <div className="invoice-number">
            <span className="invoice-kicker">Sales Invoice</span>
            <strong>{sale.sale_number}</strong>
            <span className="invoice-date">Date: {sale.sale_date}</span>
            <div className="invoice-statuses">
              <span className={`invoice-status-pill sale-${sale.sale_status}`}>
                <i />{sale.sale_status}
              </span>
              <span className={`invoice-status-pill payment-${sale.payment_status.toLowerCase()}`}>
                <i />{sale.payment_status}
              </span>
            </div>
          </div>
        </div>

        <div className="invoice-customer">
          <div>
            <span className="invoice-label">CUSTOMER</span>
            <strong>{sale.customer_name_snapshot}</strong>
            {sale.customer_phone_snapshot && <span className="invoice-customer-phone">{sale.customer_phone_snapshot}</span>}
            {sale.customer_gstin_snapshot && <span>GSTIN: {sale.customer_gstin_snapshot}</span>}
          </div>

          <div className="invoice-payment-status">
            <span className="invoice-label">PAYMENT STATUS</span>
            <strong>{sale.payment_status}</strong>
            <span>Amount received: {formatMoney(sale.paid_amount)}</span>
          </div>

          {sale.due_date && (
            <div className="invoice-due-date">
              <span className="invoice-label">DUE DATE</span>
              <strong>{sale.due_date}</strong>
            </div>
          )}
        </div>

        <div className="table-wrapper">
          <table className="transaction-table invoice-items-table">
            <thead>
              <tr>
                <th>PRODUCT</th>
                <th>SKU</th>
                <th className="invoice-qty-cell">QTY</th>
                <th className="invoice-number-cell">PRICE</th>
                {showInternalDetails && (
                  <>
                    <th className="invoice-costing">{isPosted ? 'FIFO UNIT COST' : 'EST. UNIT COST'}</th>
                    <th className="invoice-costing">{isPosted ? 'FIFO COST' : 'EST. COST'}</th>
                  </>
                )}
                <th className="invoice-number-cell">TAX</th>
                <th className="invoice-number-cell">AMOUNT</th>
              </tr>
            </thead>

            <tbody>
              {sale.items.map((item) => (
                <tr key={item.id}>
                  <td className="invoice-product-name">{item.product_name_snapshot}</td>
                  <td className="invoice-sku">{item.sku_snapshot || '\u2014'}</td>
                  <td className="invoice-qty-cell">{Number(item.quantity)}</td>
                  <td className="invoice-number-cell">{formatMoney(item.unit_price)}</td>
                  {showInternalDetails && (
                    <>
                      <td className="invoice-costing">
                        {item.track_inventory_snapshot ? (
                          <>
                            {formatMoney(item.cost_price_snapshot ?? 0)}
                            {(item.fifo_allocations?.length ?? 0) > 0 && (
                              <small className="invoice-cost-layers">
                                {item.fifo_allocations?.map((layer) => `${Number(layer.quantity)} × ${formatMoney(layer.unit_cost)}`)
                                  .join(' + ')}
                              </small>
                            )}
                          </>
                        ) : '\u2014'}
                      </td>
                      <td className="invoice-costing">
                        {item.track_inventory_snapshot
                          ? formatMoney(
                            Math.round(
                              Number(item.quantity)
                              * Number(item.cost_price_snapshot)
                              * 100
                            ) / 100
                          )
                          : '\u2014'}
                      </td>
                    </>
                  )}
                  <td className="invoice-number-cell">{formatMoney(item.tax_amount)}</td>
                  <td className="invoice-number-cell invoice-line-amount">
                    {formatMoney(item.line_total)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <section className="invoice-bottom-section">
          {showInternalDetails ? (
            <div className="invoice-profitability">
              <div className="invoice-profitability-heading">
                <div><i /> <h2>Internal Profitability Analysis</h2></div>
                <span>Confidential</span>
              </div>
              <div className="invoice-profitability-row">
                <span>{isPosted ? 'FIFO Cost of Goods' : 'Estimated Cost of Goods'}</span>
                <strong>{formatMoney(totalCostOfGoods)}</strong>
              </div>
              <div className="invoice-profit-result">
                <div>
                  <strong>{hasActualProfit ? 'Gross Profit' : 'Estimated Gross Profit'}</strong>
                  <span>Gross margin (% of subtotal)</span>
                </div>
                <div>
                  <strong>{formatMoney(grossProfit)}</strong>
                  <span>{grossMargin.toFixed(2)}%</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="invoice-terms">
              <h2>Terms &amp; Notes</h2>
              <p>
                {sale.notes || 'This is a computer-generated sales invoice and serves as an official record of your purchase.'}
              </p>
            </div>
          )}

          <div className="invoice-summary-card">
            <div className="invoice-summary-row">
              <span>Subtotal</span><strong>{formatMoney(sale.subtotal)}</strong>
            </div>
            <div className="invoice-summary-row">
              <span>Discount</span><strong>{formatMoney(sale.discount_amount)}</strong>
            </div>
            <div className="invoice-summary-row">
              <span>Tax</span><strong>{formatMoney(sale.tax_amount)}</strong>
            </div>
            <div className="invoice-summary-row">
              <span>Shipping</span><strong>{formatMoney(sale.shipping_charge)}</strong>
            </div>
            <div className="invoice-summary-row">
              <span>Other Charges</span><strong>{formatMoney(sale.other_charges)}</strong>
            </div>
            <div className="invoice-summary-row invoice-roundoff">
              <span>Round Off</span><strong>{formatMoney(sale.round_off)}</strong>
            </div>
            <div className="invoice-grand-total">
              <span>Grand Total</span><strong>{formatMoney(sale.total_amount)}</strong>
            </div>
            <div className="invoice-payment-totals">
              <div><span>Paid Amount</span><strong>{formatMoney(sale.paid_amount)}</strong></div>
              <div>
                <span>Balance Due</span>
                <strong>{formatMoney(Math.max(0, sale.total_amount - sale.paid_amount))}</strong>
              </div>
            </div>
          </div>
        </section>

        <footer className="invoice-footer">
          <span>{sale.shop_name_snapshot} &bull; Invoice {sale.sale_number}</span>
          <span>Thank you for your business!</span>
        </footer>
      </div>
    </section>
  )
}
