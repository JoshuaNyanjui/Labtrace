/**
 * index.jsx — LabTrace UI Kit 2 issue panel.
 */
import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  Checkbox,
  Lozenge,
  Stack,
  Text
} from '@forge/react';
import { invoke } from '@forge/bridge';

const App = () => {
  const [state, setState] = useState(null);
  const [auditMessage, setAuditMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    invoke('getState').then(setState);
  }, []);

  if (!state) {
    return <Text>Loading...</Text>;
  }

  const items = Array.isArray(state.items) ? state.items : [];
  const missing = Array.isArray(state.missing) ? state.missing : [];

  const handleToggle = async (id, done) => {
    const next = await invoke('setItem', { id, done });
    setState(next);
  };

  const handleGenerateAudit = async () => {
    setBusy(true);
    try {
      const res = await invoke('generateAudit');
      setAuditMessage(res && res.message ? res.message : 'Done.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack space="space.150">
      <Lozenge appearance={missing.length === 0 ? 'success' : 'removed'}>
        {missing.length === 0 ? 'Ready to close' : `${missing.length} items missing`}
      </Lozenge>

      <Stack space="space.075">
        {items.map((i) => (
          <Checkbox
            key={i.id}
            label={i.label}
            isChecked={Boolean(i.done)}
            isDisabled={!i.manual}
            onChange={(e) => handleToggle(i.id, e.target.checked)}
          />
        ))}
      </Stack>

      <Button appearance="primary" isDisabled={busy} onClick={handleGenerateAudit}>
        Generate audit page
      </Button>

      {auditMessage ? <Text>{auditMessage}</Text> : null}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
