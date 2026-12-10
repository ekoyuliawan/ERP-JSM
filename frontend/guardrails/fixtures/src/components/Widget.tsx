interface Props {
  label: string;
}

export function Widget(props: unknown) {
  // want: no-restricted-syntax
  const { label } = props as Props;
  return <span>{label}</span>;
}
