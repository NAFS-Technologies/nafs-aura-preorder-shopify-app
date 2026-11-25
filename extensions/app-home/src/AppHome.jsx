import {render} from 'preact';
import {LocationProvider, ErrorBoundary, Router, Route} from 'preact-iso';
import {Worklist,Request} from './pages/Preorders.jsx';
import {StaffCreate,CampaignManagement,BulkProducts,Procurement,History,Health,Analytics} from './pages/Operations.jsx';
export default async () => {render(<App/>,document.body);};
function App(){return <LocationProvider><s-app-nav>
<s-link href="/">Preorders</s-link><s-link href="/campaigns">Campaigns</s-link><s-link href="/products">Products</s-link><s-link href="/exports">Procurement</s-link><s-link href="/history">History</s-link><s-link href="/analytics">Analytics</s-link><s-link href="/settings">Settings</s-link>
</s-app-nav><ErrorBoundary><Router>
<Route path="/" component={Worklist}/><Route path="/new" component={StaffCreate}/><Route path="/request/:id" component={Request}/><Route path="/campaigns" component={CampaignManagement}/><Route path="/products" component={BulkProducts}/><Route path="/exports" component={Procurement}/><Route path="/history" component={History}/><Route path="/analytics" component={Analytics}/><Route path="/settings" component={Health}/><Route default component={Worklist}/>
</Router></ErrorBoundary></LocationProvider>;}
