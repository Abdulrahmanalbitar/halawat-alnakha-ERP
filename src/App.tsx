import { lazy, Suspense, type ReactNode } from 'react';
import { HashRouter, Routes, Route } from 'react-router-dom';
import { Shell } from './components/layout/Shell';
import { NotThere } from './components/ui';
import { SERVER, useSession } from './data/remote';
import { useStore } from './data/store';

const P = (f: () => Promise<{ default: React.ComponentType }>) => {
  const C = lazy(f);
  return <C />;
};
const Loading = () => (
  <div className="flex h-[60vh] items-center justify-center">
    <div className="h-8 w-8 animate-spin rounded-full border-2 border-plum-200 border-t-plum-800" />
  </div>
);
const routes: [string, ReactNode][] = [
  ['/', P(() => import('./pages/Dashboard'))],
  ['/my', P(() => import('./pages/my/Day'))],
  ['/my/visits/new', P(() => import('./pages/my/VisitNow'))],
  ['/my/visits/:id', P(() => import('./pages/my/Visit'))],
  ['/my/order', P(() => import('./pages/my/Order'))],
  ['/my/orders', P(() => import('./pages/my/Orders'))],
  ['/my/orders/:id', P(() => import('./pages/my/Paper'))],
  ['/my/collect', P(() => import('./pages/my/Collect'))],
  ['/my/receipts/:id', P(() => import('./pages/my/Receipt'))],
  ['/my/customers', P(() => import('./pages/my/Customers'))],
  ['/my/customers/:id', P(() => import('./pages/my/Customer'))],
  ['/my/customers/:id/statement', P(() => import('./pages/my/Statement'))],
  ['/my/leads/:id', P(() => import('./pages/my/Lead'))],
  ['/my/new', P(() => import('./pages/my/New'))],
  ['/my/branch', P(() => import('./pages/my/Branch'))],
  ['/my/numbers', P(() => import('./pages/my/Numbers'))],
  ['/my/news', P(() => import('./pages/my/News'))],
  ['/shipments', P(() => import('./pages/shipments/LiveTracking'))],
  ['/shipments/list', P(() => import('./pages/shipments/ShipmentsList'))],
  ['/shipments/new', P(() => import('./pages/shipments/ShipmentEditor'))],
  ['/shipments/:id', P(() => import('./pages/shipments/ShipmentDetail'))],
  ['/shipments/:id/edit', P(() => import('./pages/shipments/ShipmentEditor'))],
  ['/shipments/:id/receive', P(() => import('./pages/shipments/ShipmentReceive'))],
  ['/purchasing/orders', P(() => import('./pages/purchasing/PurchaseOrders'))],
  ['/purchasing/landed-cost', P(() => import('./pages/purchasing/LandedCost'))],
  ['/purchasing/customs', P(() => import('./pages/purchasing/Customs'))],
  ['/purchasing/suppliers', P(() => import('./pages/purchasing/Suppliers'))],
  ['/inventory/expiry', P(() => import('./pages/inventory/ExpiryCenter'))],
  ['/inventory/batches', P(() => import('./pages/inventory/Batches'))],
  ['/inventory/products', P(() => import('./pages/inventory/Products'))],
  ['/inventory/products/:id', P(() => import('./pages/inventory/ProductDetail'))],
  ['/inventory/warehouse', P(() => import('./pages/inventory/Warehouse'))],
  ['/inventory/picking', P(() => import('./pages/inventory/Picking'))],
  ['/inventory/picking/:id', P(() => import('./pages/inventory/PickOrder'))],
  ['/inventory/movements', P(() => import('./pages/inventory/Movements'))],
  ['/inventory/stocktake', P(() => import('./pages/inventory/Stocktake'))],
  ['/inventory/turnover', P(() => import('./pages/inventory/Turnover'))],
  ['/inventory/receive', P(() => import('./pages/inventory/Receive'))],
  ['/sales/invoices', P(() => import('./pages/sales/Invoices'))],
  ['/sales/invoices/:id', P(() => import('./pages/sales/InvoiceDetail'))],
  ['/sales/pos', P(() => import('./pages/sales/POS'))],
  ['/sales/orders', P(() => import('./pages/sales/Orders'))],
  ['/sales/orders/:id', P(() => import('./pages/sales/OrderDetail'))],
  ['/sales/quotes/:id', P(() => import('./pages/sales/QuoteDetail'))],
  ['/sales/returns', P(() => import('./pages/sales/Returns'))],
  ['/sales/returns/:id', P(() => import('./pages/sales/NoteDetail'))],
  ['/sales/promotions', P(() => import('./pages/sales/Promotions'))],
  ['/customers', P(() => import('./pages/customers/Customers'))],
  ['/customers/leads', P(() => import('./pages/customers/Leads'))],
  ['/customers/branches', P(() => import('./pages/customers/Branches'))],
  ['/customers/collection', P(() => import('./pages/customers/Collection'))],
  ['/customers/:id', P(() => import('./pages/customers/CustomerProfile'))],
  ['/distribution', P(() => import('./pages/distribution/Reps'))],
  ['/distribution/plan', P(() => import('./pages/distribution/Plan'))],
  ['/distribution/visits', P(() => import('./pages/distribution/Visits'))],
  ['/distribution/fleet', P(() => import('./pages/distribution/Fleet'))],
  ['/distribution/app', P(() => import('./pages/distribution/RepApp'))],
  ['/finance/vouchers', P(() => import('./pages/finance/Vouchers'))],
  ['/finance/vouchers/new', P(() => import('./pages/finance/VoucherEditor'))],
  ['/finance/vouchers/:id', P(() => import('./pages/finance/VoucherView'))],
  ['/finance/journal', P(() => import('./pages/finance/Journal'))],
  ['/finance/accounts', P(() => import('./pages/finance/Accounts'))],
  ['/finance/ledger/:code', P(() => import('./pages/finance/Ledger'))],
  ['/finance/trial-balance', P(() => import('./pages/finance/TrialBalance'))],
  ['/finance/statements', P(() => import('./pages/finance/Statements'))],
  ['/finance/banks', P(() => import('./pages/finance/Banks'))],
  ['/finance/payables', P(() => import('./pages/finance/Payables'))],
  ['/finance/vat', P(() => import('./pages/finance/Vat'))],
  ['/hr', P(() => import('./pages/hr/Employees'))],
  ['/hr/payroll', P(() => import('./pages/hr/Payroll'))],
  ['/hr/attendance', P(() => import('./pages/hr/Attendance'))],
  ['/compliance', P(() => import('./pages/Compliance'))],
  ['/reports', P(() => import('./pages/Reports'))],
  ['/assistant', P(() => import('./pages/Assistant'))],
  ['/import', P(() => import('./pages/import/Import'))],
  ['/settings', P(() => import('./pages/Settings'))],
  ...(SERVER ? [['/account', P(() => import('./pages/account/Account'))] as [string, ReactNode]] : []),
];

const Door = lazy(() => import('./pages/door/Door'));

export default function App() {
  const { need } = useSession(),
    loaded = useStore(s => s.loaded),
    shut = !!SERVER && (!loaded || !!need);
  return (
    <HashRouter>
      {/* When a session ends, the door closes over the page and everything typed on it stays where it is */}
      {loaded && need !== 'books' && (
        <div inert={shut}>
          <Shell>
            <Suspense fallback={<Loading />}>
              <Routes>
                {routes.map(([path, el]) => (
                  <Route key={path} path={path} element={el} />
                ))}
                <Route path="*" element={<NotThere title="الصفحة غير موجودة" list="العودة إلى الرئيسية" to="/" />} />
              </Routes>
            </Suspense>
          </Shell>
        </div>
      )}
      {shut && (
        <div className="fixed inset-0 z-[80] overflow-auto bg-white">
          <Suspense fallback={<Loading />}>
            <Door />
          </Suspense>
        </div>
      )}
    </HashRouter>
  );
}
