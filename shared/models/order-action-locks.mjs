// Missing metafields are idle; malformed data must fail closed.
const state=field=>field==null?null:JSON.parse(field.value);
export function paymentInProgress(field){const x=state(field);return x!==null&&!['completed','rejected'].includes(x.status);}
export function cancellationInProgress(field){const x=state(field);return x!==null&&x.status!=='ready';}
export function returnInProgress(field){const x=state(field);return x!==null&&x.phase!=='idle';}
export function editInProgress(field){const x=state(field);return x!==null&&x.pending!==false;}
