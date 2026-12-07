import {Button, ErrorBanner, useReadList, useTask} from '../ui/Native.jsx';
import {readCodRule, enableCodRule} from '../../../../shared/models/preorder-cod.mjs';

export function PreorderCod() {
  const rule = useReadList(readCodRule, 'aura-preorder-cod');
  const task = useTask();
  const active = rule.data?.enabled;
  const enable = () => task.run(async () => {
    await enableCodRule();
    rule.reload();
  });
  return <s-section heading="Cash on delivery">
      <s-paragraph>Hide cash on delivery for pre-order items.</s-paragraph>
      <ErrorBanner error={task.error || rule.error}/>
      {active && <s-badge tone="success">Pre-order rule active</s-badge>}
      {rule.data && !active && <Button disabled={!rule.data.available} busy={task.busy} onClick={enable}>Enable pre-order rule</Button>}
  </s-section>;
}
