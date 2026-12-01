import React, { useState } from 'react';
import ForgeReconciler, { Heading, LoadingButton, Stack, Text } from '@forge/react';
import { invoke } from '@forge/bridge';
import { PublicResponseError, isRecord, unwrapResponse } from './shared/response.mjs';

function App() {
  const [message, setMessage] = useState('Ready.');
  const [busy, setBusy] = useState(false);
  async function load() {
    setBusy(true);
    try {
      const value = unwrapResponse(await invoke<unknown>('load'));
      setMessage(
        isRecord(value) && typeof value.projectKey === 'string'
          ? `You can read ${value.projectKey}.`
          : 'Space access verified.',
      );
    } catch (error) {
      setMessage(
        error instanceof PublicResponseError ? error.message : 'Connection failed. Try again.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Stack space="space.200">
      <Heading as="h2">Attach File for Jira Automation</Heading>
      <Text>{message}</Text>
      {/* Loading, not disabled, while it runs, so the pressed button keeps keyboard focus. */}
      <LoadingButton onClick={() => void load()} isLoading={busy}>
        Check space access
      </LoadingButton>
    </Stack>
  );
}
ForgeReconciler.render(<App />);
