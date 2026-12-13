// The action's form in the flow builder. Automation keeps what `view.submit` last sent as the
// action's inputs, so every change sends all of them, keyed by the manifest's input names. When
// Automation found inputs invalid it says so in the context (`errors.invalidInputs`): each such
// field shows the message until it is edited.
import React, { useEffect, useRef, useState } from 'react';
import ForgeReconciler, {
  ErrorMessage,
  HelperMessage,
  Label,
  RequiredAsterisk,
  SectionMessage,
  Select,
  Stack,
  Text,
  Textfield,
  useProductContext,
} from '@forge/react';
import { view } from '@forge/bridge';
import { licensed } from './shared/license.mjs';
import { unlicensedMessage } from './messages';

type Values = Record<string, string>;
const sources = [
  { label: 'Base64 data', value: 'base64' },
  { label: 'HTTPS URL', value: 'url' },
];
const fields: [name: string, label: string, help: string, required: boolean][] = [
  // eslint-disable-next-line forge-local/host-terms -- {{issue.key}} is Automation's smart value
  ['workItemKey', 'Work item key', 'Usually {{issue.key}}.', true],
  [
    'source',
    'File',
    'The Base64 data or the HTTPS URL, usually a smart value. Base64 from a smart value carries up to about 380 KB of file, pasted Base64 about 75 KB; a URL up to 10 MB, from an approved domain.',
    true,
  ],
  ['filename', 'File name', 'Up to 255 characters, such as report.pdf.', true],
  [
    'mimeType',
    'Media type (optional)',
    'Such as application/pdf; application/octet-stream when empty.',
    false,
  ],
];
const required: Record<string, string> = {
  sourceMode: 'Choose Base64 data or HTTPS URL.',
  workItemKey: 'Enter the work item key.',
  source: 'Enter the file.',
  filename: 'Enter the file name.',
};

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

/** The saved inputs and Automation's messages for invalid ones, keeping only strings. */
function fromExtension(extension: unknown) {
  const ext = record(extension);
  const inputs: Values = {};
  for (const [name, value] of Object.entries(record(record(ext.data).inputs)))
    if (typeof value === 'string') inputs[name] = value;
  const invalid: Values = {};
  for (const [name, entry] of Object.entries(record(record(ext.errors).invalidInputs))) {
    const message = record(entry).message;
    if (typeof message === 'string' && message) invalid[name] = message;
  }
  return { inputs, invalid };
}

function Config() {
  const context = useProductContext();
  const values = useRef<Values | null>(null);
  const [errors, setErrors] = useState<Values>({});
  const [saveFailed, setSaveFailed] = useState(false);
  // Only the latest submit's answer decides the banner; earlier ones may settle after it.
  const submits = useRef(0);
  const saved = context ? fromExtension(context.extension) : null;
  if (saved && !values.current) values.current = { sourceMode: 'base64', ...saved.inputs };
  // Automation's messages, shown once the context arrives.
  const invalid = saved ? JSON.stringify(saved.invalid) : null;
  useEffect(() => {
    if (invalid) setErrors(JSON.parse(invalid) as Values);
  }, [invalid]);

  function send(change: Values) {
    values.current = { ...values.current, ...change };
    setErrors((now) => {
      const next = { ...now };
      for (const [name, value] of Object.entries(change)) {
        delete next[name];
        if (required[name] && !value.trim()) next[name] = required[name];
      }
      return next;
    });
    const submit = ++submits.current;
    view.submit(values.current).then(
      () => submit === submits.current && setSaveFailed(false),
      () => submit === submits.current && setSaveFailed(true),
    );
  }
  // A new action has no source yet: save the default the form shows.
  const unsaved = Boolean(saved) && !saved?.inputs.sourceMode;
  useEffect(() => {
    if (unsaved) send({});
  }, [unsaved]);
  if (!context || !values.current) return <Text>Loading…</Text>;
  const mode = sources.find((s) => s.value === values.current?.sourceMode);
  const sourceError = errors.sourceMode ?? (mode ? undefined : required.sourceMode);
  const unlicensed = !licensed({
    environmentType: context.environmentType,
    license: context.license,
  });
  return (
    <Stack space="space.150">
      {unlicensed ? (
        <SectionMessage appearance="warning">
          <Text>{unlicensedMessage}</Text>
        </SectionMessage>
      ) : null}
      {saveFailed ? (
        <SectionMessage appearance="error">
          <Text>Your last change wasn't saved. Edit the field again, or reload the flow.</Text>
        </SectionMessage>
      ) : null}
      <Stack space="space.050">
        <Label labelFor="sourceMode">
          Source
          <RequiredAsterisk />
        </Label>
        <Select
          inputId="sourceMode"
          options={sources}
          isRequired
          isInvalid={Boolean(sourceError)}
          defaultValue={mode}
          onChange={(option: { value: string }) => send({ sourceMode: option.value })}
        />
        {sourceError ? <ErrorMessage>{sourceError}</ErrorMessage> : null}
      </Stack>
      {fields.map(([name, label, help, isRequired]) => (
        <Stack key={name} space="space.050">
          <Label labelFor={name}>
            {label}
            {isRequired ? <RequiredAsterisk /> : null}
          </Label>
          <Textfield
            id={name}
            name={name}
            isRequired={isRequired}
            isInvalid={Boolean(errors[name])}
            defaultValue={values.current?.[name] ?? ''}
            onChange={(e) => send({ [name]: e.target.value })}
          />
          {errors[name] ? (
            <ErrorMessage>{errors[name]}</ErrorMessage>
          ) : (
            <HelperMessage>{help}</HelperMessage>
          )}
        </Stack>
      ))}
    </Stack>
  );
}

ForgeReconciler.render(<Config />);
