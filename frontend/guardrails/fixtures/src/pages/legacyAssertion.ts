interface Payload {
  id: string;
}

export function legacyCast(raw: unknown): Payload {
  // want: no-restricted-syntax
  return <Payload>raw;
}
