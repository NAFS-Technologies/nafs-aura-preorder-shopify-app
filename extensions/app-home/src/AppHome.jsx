import {render} from 'preact';
import {LocationProvider, ErrorBoundary, Router, Route} from 'preact-iso';
import {Worklist,Request,NewRequest,Campaigns,Products,Exports,Settings} from './pages/Preorders.jsx';
export default async () => {render(<App/>,document.body);};
function App(){return <LocationProvider><s-app-nav>
<s-link href="/">Preorders</s-link><s-link href="/campaigns">Campaigns</s-link><s-link href="/products">Products</s-link><s-link href="/exports">Exports</s-link><s-link href="/settings">Settings</s-link>
</s-app-nav><ErrorBoundary><Router>
<Route path="/" component={Worklist}/><Route path="/new" component={NewRequest}/><Route path="/request/:id" component={Request}/><Route path="/campaigns" component={Campaigns}/><Route path="/products" component={Products}/><Route path="/exports" component={Exports}/><Route path="/settings" component={Settings}/><Route default component={Worklist}/>
</Router></ErrorBoundary></LocationProvider>;}
