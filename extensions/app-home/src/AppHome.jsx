import {render} from 'preact';
import {useLayoutEffect} from 'preact/hooks';
import {LocationProvider,ErrorBoundary,useLocation} from 'preact-iso';
import {OverviewV2,ProcurementV2} from './pages/StoreOperations.jsx';
import {PurchasesV2,NewPurchaseV2,PurchaseV2} from './pages/StorePurchases.jsx';
import {OrdersV2,OrderV2} from './pages/StoreOrders.jsx';
import {ProductsV2,ProductV2,CampaignsV2,CampaignV2,NewProductV2,NewCampaignV2} from './pages/StoreCatalog.jsx';
import {AnalyticsV2,ReportsV2,ReportV2} from './pages/StoreAnalytics.jsx';
import {SettingsV2,GeneralV2,PaymentsV2,ExportSettingsV2,OrderProcessingV2,NotificationsV2,StorefrontV2} from './pages/StoreSettings.jsx';
import {AutomationCenterV2} from './pages/AutomationCenter.jsx';
import {AcceptanceV2} from './pages/Acceptance.jsx';
import {LocalPaymentSettingsV2} from './pages/LocalPayments.jsx';
import {PaymentWorklistV2} from './pages/PaymentWorklist.jsx';
import {SuppliersV2,SupplierV2} from './pages/Suppliers.jsx';
import {AllocationsV2} from './pages/Allocations.jsx';
import {ShipmentsV2,ShipmentV2} from './pages/Shipments.jsx';
import {CustomerUpdates} from './pages/CustomerUpdates.jsx';
import {CampaignOperations} from './pages/CampaignOperations.jsx';
import {BusinessAnalyticsV2} from './pages/BusinessAnalytics.jsx';
import {NativeOrderHandoff} from './pages/NativeOrderHandoff.jsx';

function NotFound(){
 return <s-page heading="Page not found">
  <s-link slot="breadcrumb-actions" href="/">Preorders</s-link>
  <s-section><s-button href="/">Return to preorders</s-button></s-section>
 </s-page>;
}

const pages={
 '/':OrdersV2,
 '/overview':OverviewV2,
 '/orders/:id':OrderV2,
 '/products':ProductsV2,
 '/products/new':NewProductV2,
 '/products/:id':ProductV2,
 '/campaigns':CampaignsV2,
 '/campaigns/new':NewCampaignV2,
 '/campaigns/:id':CampaignV2,
 '/procurement':PurchasesV2,
 '/procurement/new':NewPurchaseV2,
 '/procurement/requirements':ProcurementV2,
 '/procurement/:id':PurchaseV2,
 '/analytics':AnalyticsV2,
 '/analytics/business':BusinessAnalyticsV2,
 '/analytics/reports':ReportsV2,
 '/analytics/reports/:id':ReportV2,
 '/settings':SettingsV2,
 '/settings/general':GeneralV2,
 '/settings/payments':PaymentsV2,
 '/settings/export':ExportSettingsV2,
 '/settings/order-processing':OrderProcessingV2,
 '/settings/notifications':NotificationsV2,
 '/settings/storefront':StorefrontV2,
 '/settings/automations':AutomationCenterV2,
 '/settings/acceptance':AcceptanceV2,
 '/settings/local-payments':LocalPaymentSettingsV2,
 '/payments':PaymentWorklistV2,
 '/payments/:id':NativeOrderHandoff,
 '/procurement/suppliers':SuppliersV2,
 '/procurement/suppliers/:id':SupplierV2,
 '/procurement/allocations':AllocationsV2,
 '/procurement/shipments':ShipmentsV2,
 '/procurement/shipments/:id':ShipmentV2,
 '/customer-updates/:id':CustomerUpdates,
 '/campaign-operations/:id':CampaignOperations,
 '/audit/:id':NativeOrderHandoff,
};

function CurrentPage(){
 const {path,wasPush}=useLocation();
 useLayoutEffect(()=>{if(wasPush)scrollTo(0,0);},[path]);
 const [base,id]=path.match(/^(.*)\/([^/]+)$/)?.slice(1)||[];
 const Page=pages[path]||pages[base+'/:id']||NotFound;
 let decoded;try{decoded=decodeURIComponent(id||'');}catch{return <NotFound/>;}
 return <Page key={path} id={decoded}/>;
}

export default async()=>{render(<App/>,document.body);};
function App(){
 return <LocationProvider>
  <s-app-nav>
   <s-link href="/overview">Overview</s-link>
   <s-link href="/">Preorders</s-link>
   <s-link href="/payments">Local payments</s-link>
   <s-link href="/products">Products</s-link>
   <s-link href="/campaigns">Campaigns</s-link>
   <s-link href="/procurement">Procurement</s-link>
   <s-link href="/analytics">Analytics</s-link>
   <s-link href="/settings">Settings</s-link>
  </s-app-nav>
  <ErrorBoundary><CurrentPage/></ErrorBoundary>
 </LocationProvider>;
}
