import {render} from 'preact';
import {LocationProvider,ErrorBoundary,Router,Route} from 'preact-iso';
import {OrdersV2,OrderV2} from './pages/StoreOrders.jsx';
import {ProductsV2,ProductV2,CampaignsV2,CampaignV2} from './pages/StoreCatalog.jsx';
import {AnalyticsV2,SettingsV2,GeneralV2,PaymentsV2,ExportSettingsV2} from './pages/StoreSettings.jsx';
function NotFound(){return <s-page heading="Page not found"><s-link slot="breadcrumb-actions" href="/">Preorders</s-link><s-section><s-paragraph>Return to Preorders.</s-paragraph><s-button href="/">Preorders</s-button></s-section></s-page>;}
export default async()=>{render(<App/>,document.body);};
function App(){return <LocationProvider><s-app-nav><s-link href="/">Preorders</s-link><s-link href="/products">Products</s-link><s-link href="/campaigns">Campaigns</s-link><s-link href="/analytics">Analytics</s-link><s-link href="/settings">Settings</s-link></s-app-nav><ErrorBoundary><Router><Route path="/" component={OrdersV2}/><Route path="/orders/:id" component={OrderV2}/><Route path="/products" component={ProductsV2}/><Route path="/products/:id" component={ProductV2}/><Route path="/campaigns" component={CampaignsV2}/><Route path="/campaigns/:id" component={CampaignV2}/><Route path="/analytics" component={AnalyticsV2}/><Route path="/settings" component={SettingsV2}/><Route path="/settings/general" component={GeneralV2}/><Route path="/settings/payments" component={PaymentsV2}/><Route path="/settings/export" component={ExportSettingsV2}/><Route default component={NotFound}/></Router></ErrorBoundary></LocationProvider>;}
