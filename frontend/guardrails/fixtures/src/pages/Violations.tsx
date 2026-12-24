// Red fixture: every line after a "// want: <rule>" marker must be reported by that rule,
// and nothing else in this file may trip a guardrail rule.
import * as React from 'react';
// want: no-restricted-syntax
import { useEffect } from 'react';
// want: no-restricted-syntax
import { useLayoutEffect as layoutEffect } from 'react';
// want: no-restricted-imports
import axios from 'axios';

interface Payload {
  id: string;
}

// want: @typescript-eslint/no-explicit-any
export function loose(value: any): unknown {
  return value;
}

export function cast(raw: unknown): Payload {
  // want: no-restricted-syntax
  return raw as Payload;
}

export function nonNull(value: string | null): string {
  // want: no-restricted-syntax
  return value!;
}

export const roles = ['ADMINISTRATOR'] as const;

export function Effectful() {
  // want: no-restricted-syntax
  React.useEffect(() => undefined, []);
  useEffect(() => undefined, []);
  layoutEffect(() => undefined, []);
  return null;
}

export async function load(): Promise<unknown> {
  // want: no-restricted-globals
  await fetch('/api/v1/me');
  // want: no-restricted-syntax
  await window.fetch('/api/v1/me');
  return axios;
}

export function DateInputs({ kind, today }: { kind: boolean; today: string }) {
  return (
    <>
      {/* want: ui/native-date */}
      <input type="date" />
      {/* want: ui/native-date */}
      <input type={kind ? 'datetime-local' : 'text'} />
      {/* want: ui/native-date */}
      <input type={`month`} />
      <input type="text" defaultValue={today} />
    </>
  );
}
