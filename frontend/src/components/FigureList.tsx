import { theme } from 'antd';

export interface Figure {
  label: string;
  value: string;
  /** The figure the list is read for, e.g. the Selisih. */
  strong?: boolean;
  tone?: 'success' | 'error';
}

interface FigureListProps {
  figures: readonly Figure[];
}

/** Labelled amounts, the label at the start and the amount at the end of each line. */
export function FigureList({ figures }: FigureListProps) {
  const { token } = theme.useToken();
  const colors = { success: token.colorSuccessText, error: token.colorErrorText };
  return (
    <dl
      style={{
        display: 'grid',
        gridTemplateColumns: '1fr auto',
        columnGap: token.marginMD,
        rowGap: token.marginXS,
        margin: 0,
      }}
    >
      {figures.map(({ label, value, strong = false, tone }) => (
        <div key={label} style={{ display: 'contents' }}>
          <dt style={{ fontWeight: strong ? token.fontWeightStrong : undefined }}>{label}</dt>
          <dd
            style={{
              margin: 0,
              textAlign: 'end',
              fontVariantNumeric: 'tabular-nums',
              fontWeight: strong ? token.fontWeightStrong : undefined,
              color: tone === undefined ? undefined : colors[tone],
            }}
          >
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
