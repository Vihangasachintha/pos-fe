import { provideHttpClient } from '@angular/common/http';
import { bootstrapApplication } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { Account } from './app/account';
import { App } from './app/app';
import { FieldSettings } from './app/field-settings';
import { Login } from './app/login';
import { requireAnonymous, requireSession } from './app/session';
import { Suppliers } from './app/suppliers';
import { CatalogueSetup } from './app/catalogue-setup';
import { ProductEditor } from './app/product-editor';
import { Products } from './app/products';
import { StockLocations } from './app/stock-locations';
import { StockReceipt } from './app/stock-receipt';
import { StockReceiptHistory } from './app/stock-receipt-history';
import { ReceiveStock } from './app/receive-stock';
import { StockControls } from './app/stock-controls';
import { SalesHistory } from './app/sales-history';
import { SaleDetail } from './app/sale-detail';

void bootstrapApplication(App, {
  providers: [
    provideHttpClient(),
    provideRouter([
      { path: '', pathMatch: 'full', redirectTo: 'account' },
      { path: 'login', component: Login, canActivate: [requireAnonymous] },
      { path: 'account', component: Account, canActivate: [requireSession] },
      { path: 'settings/fields', component: FieldSettings, canActivate: [requireSession] },
      { path: 'suppliers', component: Suppliers, canActivate: [requireSession] },
      { path: 'products', component: Products, canActivate: [requireSession] },
      { path: 'products/setup', component: CatalogueSetup, canActivate: [requireSession] },
      { path: 'products/new', component: ProductEditor, canActivate: [requireSession] },
      { path: 'products/:id/edit', component: ProductEditor, canActivate: [requireSession] },
      { path: 'inventory/locations', component: StockLocations, canActivate: [requireSession] },
      { path: 'inventory/receive', component: ReceiveStock, canActivate: [requireSession] },
      { path: 'inventory/receive/:productId', component: ReceiveStock, canActivate: [requireSession] },
      { path: 'inventory/receipts', component: StockReceiptHistory, canActivate: [requireSession] },
      { path: 'inventory/receipts/:id', component: StockReceipt, canActivate: [requireSession] },
      { path: 'inventory', pathMatch: 'full', component: StockControls, canActivate: [requireSession] },
      { path: 'inventory/movements', component: StockControls, data: { movements: true }, canActivate: [requireSession] },
      { path: 'sales', pathMatch: 'full', component: SalesHistory, canActivate: [requireSession] },
      { path: 'sales/:id', component: SaleDetail, canActivate: [requireSession] },
      { path: '**', redirectTo: 'account' },
    ]),
  ],
});
