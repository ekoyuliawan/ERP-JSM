// What the hooks fixture imports; the answer helpers live beside the problem mapping.
export function failureOf(response: Response, subject: string): Error {
  return new Error(`${subject}: ${String(response.status)}`);
}

export function unwrap<Data>(data: Data | undefined, subject: string): Data {
  if (data === undefined) {
    throw new Error(subject);
  }
  return data;
}
