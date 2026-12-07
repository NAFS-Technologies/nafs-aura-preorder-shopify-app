import {Button, ErrorBanner, useReadList, useTask} from '../ui/Native.jsx';
import {readCodRule, enableCodRule} from '../../../../shared/models/preorder-cod.mjs';

const load = () => readCodRule();

export function PreorderCod() {
  const rule = useReadList(load, 'aura-preorder-cod');
  const task = useTask();
  const active = rule.data?.enabled;
  const enable = () => task.run(async () => {
    await enableCodRule();
    rule.reload();
  });
  return <s-section heading="Cash on delivery">
    <s-stack gap="base">
      <s-paragraph>Offer Shopify cash on delivery for ready stock. Hide it whenever checkout contains an Aura pre-order or a test deposit.</s-paragraph>
      <ErrorBanner error={task.error || rule.error}/>
      {rule.data && <s-badge tone={active ? 'success' : 'warning'}>{active ? 'Pre-order rule active' : rule.data.available ? 'Inactive' : 'Function not released'}</s-badge>}
      {rule.data?.available && !active && <Button busy={task.busy} onClick={enable}>Enable pre-order rule</Button>}
    </s-stack>
  </s-section>;
}
