import {useState} from 'preact/hooks';
import {acceptanceContextKey,acceptanceSummary,capabilityAssessment,getAcceptance,recordAcceptance} from '../../../../shared/models/acceptance.mjs';
import {Area,Button,Check,ErrorBanner,Field,Loading,LocalTable,Row,Select,useReadList,toast} from '../ui/Native.jsx';
import {ConfirmDialog} from './StoreCatalog.jsx';
import {formatDate} from '../ui/presentation.mjs';

function EvidenceEditor({scenario,mode,data,onClose,onSaved}){
 const old=scenario.evidence,[result,setResult]=useState('Passed'),[reference,setReference]=useState(''),[note,setNote]=useState(''),[attested,setAttested]=useState(false);
 return <ConfirmDialog title={scenario.title} description={scenario.detail} confirmLabel="Save test result" onClose={onClose} onConfirm={async()=>{
  await recordAcceptance({caseId:scenario.id,mode,result,reference,note,attested,contextKey:acceptanceContextKey(data.context)},data.digest);
  toast('Acceptance evidence saved');onClose();onSaved();
 }}>
  <Select label="Observed result" value={result} onChange={setResult} options={['Passed','Failed']}/>
  <Field label="Test order or run reference" value={reference} onChange={setReference} required details="Use an order number, Flow run reference or release test identifier. Do not enter customer details."/>
  <Area label="What was observed" value={note} onChange={setNote} required/>
  <Check label="I performed this test in the displayed store and checked the result." checked={attested} onChange={setAttested}/>
  {old?<s-text color="subdued">Previous result: {old.result} · {old.reference} · {formatDate(old.at)}</s-text>:null}
 </ConfirmDialog>;
}
export function AcceptanceV2(){
 const res=useReadList(getAcceptance,'release-acceptance'),[mode,setMode]=useState('native'),[selected,setSelected]=useState(null),data=res.data;
 const summary=data&&acceptanceSummary(data.record,data.context,mode);
 const scenario=summary?.rows.find(row=>row.id===selected);
 return <s-page heading="Store acceptance" inlineSize="large">
  <s-link slot="breadcrumb-actions" href="/settings">Settings</s-link>
  <Button slot="secondary-actions" busy={res.loading} onClick={res.reload}>Refresh checks</Button>
  <ErrorBanner error={res.error}/>
  {!data&&res.loading?<Loading label="Reading store capabilities"/>:null}
  {data?<s-stack gap="base">
   <s-section heading={data.context.domain}><s-stack gap="base">
    <Row label="Shopify plan">{data.context.plan}</Row><Row label="Currency and timezone">{data.context.currency} · {data.context.timezone}</Row>
    <s-paragraph>{summary.environment}. Test results are recorded by staff and apply to this store and configuration.</s-paragraph>
   </s-stack></s-section>
   <LocalTable heading="Platform capabilities" label="Platform capabilities" columns={['Capability','Status','Details']} rows={capabilityAssessment(data.context).map(item=>({key:item.id,cells:[item.title,item.status,item.detail]}))}/>
   <s-section heading="Acceptance evidence"><s-stack gap="base">
    <Select label="Payment journey to verify" value={mode} onChange={value=>{setMode(value);setSelected(null);}} options={[{value:'native',label:'Native selling-plan checkout'},{value:'manual',label:'Local manual-payment checkout'}]}/>
    <s-text>{summary.passed} of {summary.total} scenarios passed for the current configuration.</s-text>
    <s-text color="subdued">Configuration changes invalidate earlier results. Recording evidence does not activate a gateway, publish a product or enable a workflow.</s-text>
   </s-stack></s-section>
   <LocalTable label="Acceptance scenarios" busy={res.loading} error={!!res.error} resetKey={mode}
    columns={['Scenario','Result','Last reference','Action']} rows={summary.rows.map(row=>({key:row.id,cells:[
     <s-stack gap="small"><s-text type="strong">{row.title}</s-text><s-text color="subdued">{row.detail}</s-text></s-stack>,
     <s-badge tone={row.state==='Passed'?'success':row.state==='Failed'?'critical':row.state==='Recheck required'?'warning':'auto'}>{row.state}</s-badge>,
     row.evidence?<s-stack gap="small"><s-text>{row.evidence.reference}</s-text><s-text color="subdued">{formatDate(row.evidence.at)}</s-text></s-stack>:'—',
     <Button disabled={res.loading||!!res.error} onClick={()=>setSelected(row.id)}>Record result</Button>
    ]}))}/>
  </s-stack>:null}
  {scenario?<EvidenceEditor scenario={scenario} mode={mode} data={data} onClose={()=>setSelected(null)} onSaved={res.reload}/>:null}
 </s-page>;
}
