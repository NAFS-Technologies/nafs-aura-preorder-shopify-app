import {render} from 'preact';
import {LocationProvider,ErrorBoundary,Router,Route} from 'preact-iso';
import {RequestIndex} from './pages/RequestIndex.jsx';
import {RequestDetail,RequestJourney} from './pages/RequestDetail.jsx';
import {StaffCreate,ImportRequest} from './pages/CreateRequest.jsx';
import {CampaignIndex,CampaignDetail,CampaignCreate,CampaignEdit} from './pages/Campaigns.jsx';
import {ProductIndex,CampaignProducts,VariantDetail,BulkConfigure,ProductRate} from './pages/Products.jsx';
import {ProcurementIndex,SupplierTotals,ExportPreview,HistoryIndex,HistoryDetail,SettingsIndex,Rules,SystemHealth,ReleaseReadiness} from './pages/Workspaces.jsx';
import {Analytics} from './pages/Analytics.jsx';
function NotFound(){return <s-page heading="Page not found"><s-link slot="breadcrumb-actions" href="/">Preorders</s-link><s-section><s-paragraph>This page is unavailable. Return to the preorder list.</s-paragraph><s-button href="/">Preorders</s-button></s-section></s-page>;}
export default async()=>{render(<App/>,document.body);};
function App(){return <LocationProvider><s-app-nav>
<s-link href="/">Preorders</s-link><s-link href="/campaigns">Campaigns</s-link><s-link href="/products">Products</s-link><s-link href="/exports">Procurement</s-link><s-link href="/history">History</s-link><s-link href="/analytics">Analytics</s-link><s-link href="/settings">Settings</s-link>
</s-app-nav><ErrorBoundary><Router>
<Route path="/" component={RequestIndex}/><Route path="/new/import" component={ImportRequest}/><Route path="/new" component={StaffCreate}/>
<Route path="/request/:id/:action" component={RequestJourney}/><Route path="/request/:id" component={RequestDetail}/>
<Route path="/campaigns/new" component={CampaignCreate}/><Route path="/campaigns/:id/edit" component={CampaignEdit}/><Route path="/campaigns/:id/products" component={CampaignProducts}/><Route path="/campaigns/:id" component={CampaignDetail}/><Route path="/campaigns" component={CampaignIndex}/>
<Route path="/products/bulk/:id" component={BulkConfigure}/><Route path="/products/bulk" component={BulkConfigure}/><Route path="/products/rate" component={ProductRate}/><Route path="/products/variant/:id" component={VariantDetail}/><Route path="/products" component={ProductIndex}/>
<Route path="/exports/suppliers" component={SupplierTotals}/><Route path="/exports/preview" component={ExportPreview}/><Route path="/exports" component={ProcurementIndex}/>
<Route path="/history/:reference" component={HistoryDetail}/><Route path="/history" component={HistoryIndex}/><Route path="/analytics" component={Analytics}/>
<Route path="/settings/rules" component={Rules}/><Route path="/settings/health" component={SystemHealth}/><Route path="/settings/setup" component={ReleaseReadiness}/><Route path="/settings" component={SettingsIndex}/><Route default component={NotFound}/>
</Router></ErrorBoundary></LocationProvider>;}
